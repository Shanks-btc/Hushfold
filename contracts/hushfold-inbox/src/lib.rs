#![no_std]
//! # Hushfold
//!
//! Get paid on Stellar so the money lands in your **confidential** balance:
//! an OpenZeppelin Confidential Token wrapping the asset (USDC, EURC or XLM;
//! one inbox per asset), where balances
//! and transfer amounts are hidden on chain and only the owner (and an
//! auditor key the owner's business chooses) can read them.
//!
//! The confidential token can only credit accounts that have registered their
//! keys with it; a deposit to anyone else fails. The inbox closes that gap and
//! opens two doors into confidential balances:
//!
//! **From Stellar**
//! * [`HushfoldInbox::pay`]: pay a `G...` account.
//! * [`HushfoldInbox::pay_invoice`]: pay an opaque 32-byte invoice id; the
//!   money goes to the operator's pool account, which pays the business with a
//!   confidential transfer, so the payment never names the business on chain.
//!
//! **From another chain**, USDC inbox only (Circle CCTP V2: Ethereum, Base, Arbitrum, Solana,
//! Arc and the other chains CCTP connects to Stellar)
//! * [`HushfoldInbox::relay`]: the sender burns USDC on their chain with a hook
//!   telling Circle's `CctpForwarder` to forward the minted USDC to this
//!   inbox, plus a payload naming a `G...` account or an invoice id (see
//!   [`message`]). Anyone may relay the attested message.
//!
//! Either way, if the recipient is registered, the USDC goes straight into its
//! confidential balance in the same transaction. If not, the inbox holds it as
//! a pending credit; anyone can push it in with [`HushfoldInbox::claim`] once
//! the recipient registers, or the recipient can take it as plain USDC with
//! [`HushfoldInbox::withdraw_pending`].
//!
//! Circle's forwarder is permissionless, so someone can mint a message to the
//! inbox without crediting anyone. `relay` then verifies Circle's attestation
//! itself (see [`attest`]) and credits the recipient from the inbox's
//! unaccounted balance. Every message is credited at most once.
//!
//! The payer's public USDC transfer into the inbox (or the burn on the source
//! chain) is visible, as every payment is; what the inbox hides is everything
//! after it.
mod attest;
mod message;
#[cfg(test)]
mod test;
#[cfg(test)]
mod test_cctp;

use message::Route;
use soroban_sdk::{
    auth::{ContractContext, InvokerContractAuthEntry, SubContractInvocation},
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype, token, vec, Address,
    Bytes, BytesN, Env, IntoVal, String, Symbol,
};

/// Fees above 1% are refused.
pub const MAX_FEE_BPS: u32 = 100;
const DAY_IN_LEDGERS: u32 = 17_280;
/// The instance is extended only when it has less than a day left, and only
/// to a week: short bumps keep each call's rent small (the operator keeps the
/// contract alive with `stellar contract extend`). Persistent entries are not
/// extended: new ones get the network's minimum lifetime (120 days on
/// mainnet). An archived pending credit is restored by the next call that
/// needs it, and an archived `Credited` marker cannot be read without a
/// restore, so it is never mistaken for an uncredited message.
const BUMP_THRESHOLD: u32 = DAY_IN_LEDGERS;
const BUMP_TO: u32 = 7 * DAY_IN_LEDGERS;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    /// Amount is zero or negative, or nothing is left after the fee.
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
    /// The CCTP message is too short, malformed, or its amounts do not fit.
    BadMessage = 8,
    /// The CCTP payload is neither a `G...` strkey nor a 32-byte invoice id.
    BadRecipient = 9,
    /// The forwarder minted nothing to the inbox.
    NothingReceived = 10,
    /// The CCTP message is for another Stellar address, not this inbox.
    NotForInbox = 11,
    /// The CCTP message was already credited.
    AlreadyCredited = 12,
    /// The attestation does not verify against Circle's enabled attesters.
    BadAttestation = 13,
    /// The CCTP message is not addressed to Stellar.
    WrongDomain = 14,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Admin,
    Config,
    HeldTotal,
    Pending(Address),
    Credited(BytesN<32>),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    /// The asset the inbox accepts (USDC, EURC, XLM...): its Stellar Asset Contract.
    pub asset: Address,
    pub ctoken: Address,
    /// Circle's CctpForwarder.
    pub forwarder: Address,
    /// Circle's CCTP V2 MessageTransmitter.
    pub transmitter: Address,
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

/// A CCTP message was credited; published alongside the payment's own event.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Relayed {
    #[topic]
    pub source_domain: u32,
    pub nonce: BytesN<32>,
    pub minted: i128,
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

/// The parts of Circle's CCTP V2 `MessageTransmitter` the inbox reads.
#[contractclient(name = "TransmitterClient")]
pub trait Transmitter {
    fn is_nonce_used(env: Env, nonce: BytesN<32>) -> bool;
    fn get_signature_threshold(env: Env) -> Option<u32>;
    fn is_enabled_attester(env: Env, attester: BytesN<20>) -> bool;
}

/// Circle's `CctpForwarder`.
#[contractclient(name = "ForwarderClient")]
pub trait Forwarder {
    fn mint_and_forward(env: Env, message: Bytes, attestation: Bytes);
}

#[contract]
pub struct HushfoldInbox;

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
/// `from.require_auth()` and then `asset.transfer(from, ctoken, amount)`, so
/// the inbox pre-authorizes exactly that nested transfer and nothing else.
/// Returns false, moving nothing, if `to` is not registered.
fn private_deposit(e: &Env, cfg: &Config, to: &Address, amount: i128) -> bool {
    let me = e.current_contract_address();
    e.authorize_as_current_contract(vec![
        e,
        InvokerContractAuthEntry::Contract(SubContractInvocation {
            context: ContractContext {
                contract: cfg.asset.clone(),
                fn_name: Symbol::new(e, "transfer"),
                args: (me.clone(), cfg.ctoken.clone(), amount).into_val(e),
            },
            sub_invocations: vec![e],
        }),
    ]);
    matches!(CTokenClient::new(e, &cfg.ctoken).try_deposit(&me, to, &amount), Ok(Ok(())))
}

/// Takes the fee out of `amount` (already held by the inbox), sends it to the
/// treasury and returns `(net, fee)`.
fn take_fee(e: &Env, cfg: &Config, amount: i128) -> Result<(i128, i128), Error> {
    if amount <= 0 {
        return Err(Error::BadAmount);
    }
    let fee = amount * (cfg.fee_bps as i128) / 10_000;
    let net = amount - fee;
    if net <= 0 {
        return Err(Error::BadAmount);
    }
    if fee > 0 {
        token::Client::new(e, &cfg.asset).transfer(&e.current_contract_address(), &cfg.treasury, &fee);
    }
    Ok((net, fee))
}

/// Credits `net` to `to`'s confidential balance, or holds it as pending.
fn credit_account(e: &Env, cfg: &Config, to: Address, net: i128, fee: i128) {
    if private_deposit(e, cfg, &to, net) {
        DepositedPrivately { recipient: to, amount: net, fee }.publish(e);
    } else {
        let k = Key::Pending(to.clone());
        let cur: i128 = e.storage().persistent().get(&k).unwrap_or(0);
        e.storage().persistent().set(&k, &(cur + net));
        set_held_total(e, held_total(e) + net);
        HeldPending { recipient: to, amount: net, fee }.publish(e);
    }
}

/// Credits `net` to the pool account for `invoice`.
fn credit_invoice(e: &Env, cfg: &Config, invoice: BytesN<32>, net: i128, fee: i128) -> Result<(), Error> {
    let pool = cfg.pool.clone().ok_or(Error::PoolNotConfigured)?;
    if !private_deposit(e, cfg, &pool, net) {
        return Err(Error::PoolDepositFailed);
    }
    InvoicePaid { invoice, amount: net, fee }.publish(e);
    Ok(())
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
impl HushfoldInbox {
    #[allow(clippy::too_many_arguments)]
    pub fn __constructor(
        e: Env,
        admin: Address,
        asset: Address,
        ctoken: Address,
        forwarder: Address,
        transmitter: Address,
        pool: Option<Address>,
        fee_bps: u32,
        treasury: Address,
    ) -> Result<(), Error> {
        if fee_bps > MAX_FEE_BPS {
            return Err(Error::FeeTooHigh);
        }
        e.storage().instance().set(&Key::Admin, &admin);
        e.storage().instance().set(
            &Key::Config,
            &Config { asset, ctoken, forwarder, transmitter, pool, fee_bps, treasury },
        );
        Ok(())
    }

    // ------------------------------------------------------- from Stellar ---

    /// Pays `amount` USDC from `from` to `to`'s confidential balance, or holds
    /// it for `to` until they register. Returns the amount after the fee.
    pub fn pay(e: Env, from: Address, to: Address, amount: i128) -> Result<i128, Error> {
        from.require_auth();
        if from == to {
            return Err(Error::SelfPayment);
        }
        if amount <= 0 {
            return Err(Error::BadAmount);
        }
        bump_instance(&e);
        let cfg = config(&e);
        token::Client::new(&e, &cfg.asset).transfer(&from, e.current_contract_address(), &amount);
        let (net, fee) = take_fee(&e, &cfg, amount)?;
        credit_account(&e, &cfg, to, net, fee);
        Ok(net)
    }

    /// Pays an invoice by its opaque id. The USDC goes to the operator's pool
    /// account, which forwards it to the business confidentially.
    pub fn pay_invoice(e: Env, from: Address, invoice: BytesN<32>, amount: i128) -> Result<i128, Error> {
        from.require_auth();
        if amount <= 0 {
            return Err(Error::BadAmount);
        }
        bump_instance(&e);
        let cfg = config(&e);
        if cfg.pool.is_none() {
            return Err(Error::PoolNotConfigured);
        }
        token::Client::new(&e, &cfg.asset).transfer(&from, e.current_contract_address(), &amount);
        let (net, fee) = take_fee(&e, &cfg, amount)?;
        credit_invoice(&e, &cfg, invoice, net, fee)?;
        Ok(net)
    }

    // --------------------------------------------------- from other chains ---

    /// Relays an attested CCTP message whose hook forwards to this inbox, and
    /// credits the account or invoice it names. Anyone may call it. Returns
    /// the amount credited after the fee.
    pub fn relay(e: Env, message: Bytes, attestation: Bytes) -> Result<i128, Error> {
        bump_instance(&e);
        let cfg = config(&e);
        let p = message::parse(&e, &message)?;
        let me = e.current_contract_address();
        if p.forward_recipient != me.to_string().to_bytes() {
            return Err(Error::NotForInbox);
        }
        let credited = Key::Credited(p.nonce.clone());
        if e.storage().persistent().has(&credited) {
            return Err(Error::AlreadyCredited);
        }
        if let Route::Invoice(_) = p.route {
            if cfg.pool.is_none() {
                return Err(Error::PoolNotConfigured);
            }
        }

        let asset = token::Client::new(&e, &cfg.asset);
        let before = asset.balance(&me);
        let minted = if TransmitterClient::new(&e, &cfg.transmitter).is_nonce_used(&p.nonce) {
            // Someone already minted this message to the inbox through the
            // forwarder. Check it is Circle's message before crediting it from
            // the inbox's unaccounted balance.
            attest::verify(&e, &cfg.transmitter, &message, &attestation)?;
            let expected = p.minted_amount()?;
            if expected <= 0 || before - held_total(&e) < expected {
                return Err(Error::NothingReceived);
            }
            expected
        } else {
            ForwarderClient::new(&e, &cfg.forwarder).mint_and_forward(&message, &attestation);
            let got = asset.balance(&me) - before;
            if got <= 0 {
                return Err(Error::NothingReceived);
            }
            got
        };
        e.storage().persistent().set(&credited, &true);
        Relayed { source_domain: p.source_domain, nonce: p.nonce, minted }.publish(&e);

        let (net, fee) = take_fee(&e, &cfg, minted)?;
        match p.route {
            Route::Direct(recipient) => credit_account(&e, &cfg, recipient, net, fee),
            Route::Invoice(invoice) => credit_invoice(&e, &cfg, invoice, net, fee)?,
        }
        Ok(net)
    }

    // ----------------------------------------------------- pending credits ---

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
        token::Client::new(&e, &cfg.asset).transfer(&e.current_contract_address(), &to, &amount);
        PendingWithdrawn { recipient, to, amount }.publish(&e);
        Ok(amount)
    }

    // -------------------------------------------------------------- views ---

    pub fn pending(e: Env, recipient: Address) -> i128 {
        e.storage().persistent().get(&Key::Pending(recipient)).unwrap_or(0)
    }

    pub fn held_total(e: Env) -> i128 {
        held_total(&e)
    }

    pub fn is_credited(e: Env, nonce: BytesN<32>) -> bool {
        e.storage().persistent().has(&Key::Credited(nonce))
    }

    pub fn config(e: Env) -> Config {
        config(&e)
    }

    pub fn get_admin(e: Env) -> Address {
        e.storage().instance().get(&Key::Admin).unwrap()
    }

    /// The inbox's own address as the strkey CCTP senders put in the hook.
    pub fn hook_recipient(e: Env) -> String {
        e.current_contract_address().to_string()
    }

    // -------------------------------------------------------------- admin ---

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
