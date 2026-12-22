#![no_std]
//! # Private Inbox
//!
//! USDC sent to Stellar from another chain with Circle's CCTP V2 lands
//! straight in the recipient's **confidential** balance (an OpenZeppelin
//! Confidential Token wrapping USDC), in the same transaction as the mint.
//! The recipient needs no USDC trustline and never holds a public balance.
//!
//! The sender burns USDC on the source chain with a hook that tells Circle's
//! `CctpForwarder` to forward the minted USDC to this contract, plus a payload
//! (see [`message`]) saying who it is for:
//!
//! * **Direct**: a `G...` account. The inbox deposits into that account's
//!   confidential balance. If the account has not registered with the
//!   confidential token yet, the amount is held as a pending credit; anyone
//!   can push it in later with [`PrivateInbox::claim`], or the recipient can
//!   take it as plain USDC with [`PrivateInbox::withdraw_pending`].
//! * **Invoice**: a 32-byte opaque id. The inbox deposits into the operator's
//!   pool account, which pays the business with a confidential transfer, so
//!   the business address never appears in the public CCTP message.
//!
//! `relay` is permissionless: anyone may submit an attested message. Because
//! Circle's forwarder is permissionless too, someone can mint a message to the
//! inbox without crediting anyone; `relay` then verifies Circle's attestation
//! itself (see [`attest`]) and credits the recipient from the inbox's
//! unaccounted balance. Every message is credited at most once.
mod attest;
mod message;
#[cfg(test)]
mod test;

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
/// extended at all: new ones get the network's minimum lifetime (120 days on
/// mainnet). An archived `Credited` entry cannot be read without a restore,
/// so it can never be mistaken for an uncredited message.
const BUMP_THRESHOLD: u32 = DAY_IN_LEDGERS;
const BUMP_TO: u32 = 7 * DAY_IN_LEDGERS;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    /// The message is too short, malformed, or its amounts do not fit.
    BadMessage = 1,
    /// The payload is neither a `G...` strkey nor a 32-byte invoice id.
    BadRecipient = 2,
    /// The forwarder minted nothing to the inbox.
    NothingReceived = 3,
    /// No pending credit for this account.
    NothingPending = 4,
    /// The account is still not registered with the confidential token.
    NotRegistered = 5,
    /// The message is for another Stellar address, not this inbox.
    NotForInbox = 6,
    /// The message was already credited.
    AlreadyCredited = 7,
    /// The attestation does not verify against Circle's enabled attesters.
    BadAttestation = 8,
    /// The message is not addressed to Stellar.
    WrongDomain = 9,
    /// An invoice payment arrived but no pool account is configured.
    PoolNotConfigured = 10,
    /// Deposit into the pool account's confidential balance failed.
    PoolDepositFailed = 11,
    /// Fee above [`MAX_FEE_BPS`].
    FeeTooHigh = 12,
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
    pub usdc: Address,
    pub forwarder: Address,
    pub transmitter: Address,
    pub ctoken: Address,
    pub pool: Option<Address>,
    pub fee_bps: u32,
    pub treasury: Address,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct DepositedPrivately {
    #[topic]
    pub recipient: Address,
    pub nonce: BytesN<32>,
    pub amount: i128,
    pub fee: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct HeldPending {
    #[topic]
    pub recipient: Address,
    pub nonce: BytesN<32>,
    pub amount: i128,
    pub fee: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct InvoicePaid {
    #[topic]
    pub invoice: BytesN<32>,
    pub nonce: BytesN<32>,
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

fn admin(e: &Env) -> Address {
    let a: Address = e.storage().instance().get(&Key::Admin).unwrap();
    a.require_auth();
    a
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

fn add_pending(e: &Env, recipient: &Address, amount: i128) {
    let k = Key::Pending(recipient.clone());
    let cur: i128 = e.storage().persistent().get(&k).unwrap_or(0);
    e.storage().persistent().set(&k, &(cur + amount));
    set_held_total(e, held_total(e) + amount);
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
    #[allow(clippy::too_many_arguments)]
    pub fn __constructor(
        e: Env,
        admin: Address,
        usdc: Address,
        forwarder: Address,
        transmitter: Address,
        ctoken: Address,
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
            &Config { usdc, forwarder, transmitter, ctoken, pool, fee_bps, treasury },
        );
        Ok(())
    }

    /// Relays an attested CCTP message whose hook forwards to this inbox, and
    /// credits the recipient it names. Anyone may call it. Returns the amount
    /// credited after the fee.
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

        let usdc = token::Client::new(&e, &cfg.usdc);
        let before = usdc.balance(&me);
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
            let got = usdc.balance(&me) - before;
            if got <= 0 {
                return Err(Error::NothingReceived);
            }
            got
        };
        e.storage().persistent().set(&credited, &true);

        let fee = minted * (cfg.fee_bps as i128) / 10_000;
        let net = minted - fee;
        if fee > 0 {
            usdc.transfer(&me, &cfg.treasury, &fee);
        }
        let nonce = p.nonce;
        match p.route {
            Route::Direct(recipient) => {
                if private_deposit(&e, &cfg, &recipient, net) {
                    DepositedPrivately { recipient, nonce, amount: net, fee }.publish(&e);
                } else {
                    add_pending(&e, &recipient, net);
                    HeldPending { recipient, nonce, amount: net, fee }.publish(&e);
                }
            }
            Route::Invoice(invoice) => {
                let pool = cfg.pool.clone().unwrap();
                if !private_deposit(&e, &cfg, &pool, net) {
                    return Err(Error::PoolDepositFailed);
                }
                InvoicePaid { invoice, nonce, amount: net, fee }.publish(&e);
            }
        }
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

    pub fn is_credited(e: Env, nonce: BytesN<32>) -> bool {
        e.storage().persistent().has(&Key::Credited(nonce))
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

    /// The inbox's own address as the strkey senders put in the hook.
    pub fn hook_recipient(e: Env) -> String {
        e.current_contract_address().to_string()
    }

    pub fn set_fee(e: Env, fee_bps: u32) -> Result<(), Error> {
        admin(&e);
        if fee_bps > MAX_FEE_BPS {
            return Err(Error::FeeTooHigh);
        }
        let mut cfg = config(&e);
        cfg.fee_bps = fee_bps;
        e.storage().instance().set(&Key::Config, &cfg);
        Ok(())
    }

    pub fn set_treasury(e: Env, treasury: Address) {
        admin(&e);
        let mut cfg = config(&e);
        cfg.treasury = treasury;
        e.storage().instance().set(&Key::Config, &cfg);
    }

    pub fn set_pool(e: Env, pool: Option<Address>) {
        admin(&e);
        let mut cfg = config(&e);
        cfg.pool = pool;
        e.storage().instance().set(&Key::Config, &cfg);
    }

    /// Hands the admin role to `new_admin`, who must sign too.
    pub fn set_admin(e: Env, new_admin: Address) {
        admin(&e);
        new_admin.require_auth();
        e.storage().instance().set(&Key::Admin, &new_admin);
    }
}
