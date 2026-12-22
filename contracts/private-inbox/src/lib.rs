#![no_std]
//! # Private Inbox
//!
//! Pay anyone on Stellar in USDC so the money lands in their **confidential**
//! balance: an OpenZeppelin Confidential Token wrapping USDC, where balances
//! and transfer amounts are hidden on chain and only the owner (and an
//! auditor key the owner's business chooses) can read them.
//!
//! The confidential token can only credit accounts that have registered their
//! keys with it; a deposit to anyone else fails. The inbox closes that gap:
//!
//! * [`PrivateInbox::pay`]: pay a `G...` account. If it is registered, the
//!   USDC goes straight into its confidential balance in the same
//!   transaction. If not, the inbox holds it as a pending credit; anyone can
//!   push it in with [`PrivateInbox::claim`] once the recipient registers, or
//!   the recipient can take it as plain USDC with
//!   [`PrivateInbox::withdraw_pending`].
//! * [`PrivateInbox::pay_invoice`]: pay an opaque 32-byte invoice id. The
//!   inbox deposits into the operator's pool account, which pays the business
//!   with a confidential transfer, so the payment never names the business
//!   on chain.
//!
//! The payer's public USDC transfer into the inbox is visible, as every
//! Stellar payment is; what the inbox hides is everything after it.
use soroban_sdk::{
    auth::{ContractContext, InvokerContractAuthEntry, SubContractInvocation},
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype, token, vec, Address,
    BytesN, Env, IntoVal, Symbol,
};

#[cfg(test)]
mod test;

/// Fees above 1% are refused.
pub const MAX_FEE_BPS: u32 = 100;
const DAY_IN_LEDGERS: u32 = 17_280;
/// The instance is extended only when it has less than a day left, and only
/// to a week: short bumps keep each call's rent small (the operator keeps the
/// contract alive with `stellar contract extend`). Pending credits are not
/// extended: new entries get the network's minimum lifetime (120 days on
/// mainnet) and an archived one is restored by the next call that needs it.
const BUMP_THRESHOLD: u32 = DAY_IN_LEDGERS;
const BUMP_TO: u32 = 7 * DAY_IN_LEDGERS;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    /// Amount is zero or negative, or too small to leave anything after the fee.
    BadAmount = 1,
    /// No pending credit for this account.
    NothingPending = 2,
    /// The account is still not registered with the confidential token.
    NotRegistered = 3,
    /// An invoice payment was made but no pool account is configured.
    PoolNotConfigured = 4,
    /// Deposit into the pool account's confidential balance failed.
    PoolDepositFailed = 5,
    /// Fee above [`MAX_FEE_BPS`].
    FeeTooHigh = 6,
    /// Payer and recipient are the same account.
    SelfPayment = 7,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Admin,
    Config,
    HeldTotal,
    Pending(Address),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    pub usdc: Address,
    pub ctoken: Address,
    pub pool: Option<Address>,
    pub fee_bps: u32,
    pub treasury: Address,
}

/// The payment went straight into the recipient's confidential balance.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct DepositedPrivately {
    #[topic]
    pub recipient: Address,
    pub amount: i128,
    pub fee: i128,
}

/// The recipient is not registered yet; the inbox holds the payment.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct HeldPending {
    #[topic]
    pub recipient: Address,
    pub amount: i128,
    pub fee: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct InvoicePaid {
    #[topic]
    pub invoice: BytesN<32>,
    pub amount: i128,
    pub fee: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Claimed {
    #[topic]
    pub recipient: Address,
    pub amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PendingWithdrawn {
    #[topic]
    pub recipient: Address,
    pub to: Address,
    pub amount: i128,
}

/// The parts of the OpenZeppelin confidential token the inbox calls.
#[contractclient(name = "CTokenClient")]
pub trait CToken {
    fn deposit(env: Env, from: Address, to: Address, amount: i128);
}

#[contract]
pub struct PrivateInbox;

fn config(e: &Env) -> Config {
    e.storage().instance().get(&Key::Config).unwrap()
}

fn held_total(e: &Env) -> i128 {
    e.storage().instance().get(&Key::HeldTotal).unwrap_or(0)
}

fn set_held_total(e: &Env, v: i128) {
    e.storage().instance().set(&Key::HeldTotal, &v);
}

fn bump_instance(e: &Env) {
    e.storage().instance().extend_ttl(BUMP_THRESHOLD, BUMP_TO);
}

fn require_admin(e: &Env) {
    let a: Address = e.storage().instance().get(&Key::Admin).unwrap();
    a.require_auth();
}

/// Deposits `amount` of the inbox's USDC into `to`'s confidential balance.
///
/// The confidential token's `deposit(from, to, amount)` calls
/// `from.require_auth()` and then `usdc.transfer(from, ctoken, amount)`, so
/// the inbox pre-authorizes exactly that nested transfer and nothing else.
/// Returns false, moving nothing, if `to` is not registered.
fn private_deposit(e: &Env, cfg: &Config, to: &Address, amount: i128) -> bool {
    let me = e.current_contract_address();
    e.authorize_as_current_contract(vec![
        e,
        InvokerContractAuthEntry::Contract(SubContractInvocation {
            context: ContractContext {
                contract: cfg.usdc.clone(),
                fn_name: Symbol::new(e, "transfer"),
                args: (me.clone(), cfg.ctoken.clone(), amount).into_val(e),
            },
            sub_invocations: vec![e],
        }),
    ]);
    matches!(CTokenClient::new(e, &cfg.ctoken).try_deposit(&me, to, &amount), Ok(Ok(())))
}

/// Pulls `amount` USDC from the payer, sends the fee to the treasury and
/// returns what is left.
fn collect(e: &Env, cfg: &Config, from: &Address, amount: i128) -> Result<(i128, i128), Error> {
    if amount <= 0 {
        return Err(Error::BadAmount);
    }
    let fee = amount * (cfg.fee_bps as i128) / 10_000;
    let net = amount - fee;
    if net <= 0 {
        return Err(Error::BadAmount);
    }
    let usdc = token::Client::new(e, &cfg.usdc);
    let me = e.current_contract_address();
    usdc.transfer(from, &me, &amount);
    if fee > 0 {
        usdc.transfer(&me, &cfg.treasury, &fee);
    }
    Ok((net, fee))
}

fn take_pending(e: &Env, recipient: &Address) -> Result<i128, Error> {
    let k = Key::Pending(recipient.clone());
    let amount: i128 = e.storage().persistent().get(&k).unwrap_or(0);
    if amount <= 0 {
        return Err(Error::NothingPending);
    }
    e.storage().persistent().remove(&k);
    set_held_total(e, held_total(e) - amount);
    Ok(amount)
}

#[contractimpl]
impl PrivateInbox {
    pub fn __constructor(
        e: Env,
        admin: Address,
        usdc: Address,
        ctoken: Address,
        pool: Option<Address>,
        fee_bps: u32,
        treasury: Address,
    ) -> Result<(), Error> {
        if fee_bps > MAX_FEE_BPS {
            return Err(Error::FeeTooHigh);
        }
        e.storage().instance().set(&Key::Admin, &admin);
        e.storage().instance().set(&Key::Config, &Config { usdc, ctoken, pool, fee_bps, treasury });
        Ok(())
    }

    /// Pays `amount` USDC from `from` to `to`'s confidential balance, or holds
    /// it for `to` until they register. Returns the amount after the fee.
    pub fn pay(e: Env, from: Address, to: Address, amount: i128) -> Result<i128, Error> {
        from.require_auth();
        if from == to {
            return Err(Error::SelfPayment);
        }
        bump_instance(&e);
        let cfg = config(&e);
        let (net, fee) = collect(&e, &cfg, &from, amount)?;
        if private_deposit(&e, &cfg, &to, net) {
            DepositedPrivately { recipient: to, amount: net, fee }.publish(&e);
        } else {
            let k = Key::Pending(to.clone());
            let cur: i128 = e.storage().persistent().get(&k).unwrap_or(0);
            e.storage().persistent().set(&k, &(cur + net));
            set_held_total(&e, held_total(&e) + net);
            HeldPending { recipient: to, amount: net, fee }.publish(&e);
        }
        Ok(net)
    }

    /// Pays an invoice by its opaque id. The USDC goes to the operator's pool
    /// account, which forwards it to the business confidentially.
    pub fn pay_invoice(e: Env, from: Address, invoice: BytesN<32>, amount: i128) -> Result<i128, Error> {
        from.require_auth();
        bump_instance(&e);
        let cfg = config(&e);
        let pool = cfg.pool.clone().ok_or(Error::PoolNotConfigured)?;
        let (net, fee) = collect(&e, &cfg, &from, amount)?;
        if !private_deposit(&e, &cfg, &pool, net) {
            return Err(Error::PoolDepositFailed);
        }
        InvoicePaid { invoice, amount: net, fee }.publish(&e);
        Ok(net)
    }

    /// Pushes a pending credit into the recipient's confidential balance once
    /// they have registered. Anyone may call it.
    pub fn claim(e: Env, recipient: Address) -> Result<i128, Error> {
        bump_instance(&e);
        let cfg = config(&e);
        let amount = take_pending(&e, &recipient)?;
        if !private_deposit(&e, &cfg, &recipient, amount) {
            return Err(Error::NotRegistered);
        }
        Claimed { recipient, amount }.publish(&e);
        Ok(amount)
    }

    /// Lets a recipient who does not want to register take a pending credit
    /// as plain USDC (the destination needs a USDC trustline).
    pub fn withdraw_pending(e: Env, recipient: Address, to: Address) -> Result<i128, Error> {
        recipient.require_auth();
        bump_instance(&e);
        let cfg = config(&e);
        let amount = take_pending(&e, &recipient)?;
        token::Client::new(&e, &cfg.usdc).transfer(&e.current_contract_address(), &to, &amount);
        PendingWithdrawn { recipient, to, amount }.publish(&e);
        Ok(amount)
    }

    pub fn pending(e: Env, recipient: Address) -> i128 {
        e.storage().persistent().get(&Key::Pending(recipient)).unwrap_or(0)
    }

    pub fn held_total(e: Env) -> i128 {
        held_total(&e)
    }

    pub fn config(e: Env) -> Config {
        config(&e)
    }

    pub fn get_admin(e: Env) -> Address {
        e.storage().instance().get(&Key::Admin).unwrap()
    }

    pub fn set_fee(e: Env, fee_bps: u32) -> Result<(), Error> {
        require_admin(&e);
        if fee_bps > MAX_FEE_BPS {
            return Err(Error::FeeTooHigh);
        }
        let mut cfg = config(&e);
        cfg.fee_bps = fee_bps;
        e.storage().instance().set(&Key::Config, &cfg);
        Ok(())
    }

    pub fn set_treasury(e: Env, treasury: Address) {
        require_admin(&e);
        let mut cfg = config(&e);
        cfg.treasury = treasury;
        e.storage().instance().set(&Key::Config, &cfg);
    }

    pub fn set_pool(e: Env, pool: Option<Address>) {
        require_admin(&e);
        let mut cfg = config(&e);
        cfg.pool = pool;
        e.storage().instance().set(&Key::Config, &cfg);
    }

    /// Hands the admin role to `new_admin`, who must sign too.
    pub fn set_admin(e: Env, new_admin: Address) {
        require_admin(&e);
        new_admin.require_auth();
        e.storage().instance().set(&Key::Admin, &new_admin);
    }
}
