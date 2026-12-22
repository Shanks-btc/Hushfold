//! Parsing of attested CCTP V2 messages that reach Stellar through Circle's
//! `CctpForwarder` hook.
//!
//! Layout (all integers big-endian), from Circle's CCTP V2 spec:
//!
//! ```text
//! message header            burn message body (at 148)       hook data (at 148 + 228)
//! 0   version      u32      0   version          u32         0   reserved     24 bytes
//! 4   srcDomain    u32      4   burnToken        bytes32     24  hook version u32
//! 8   dstDomain    u32      36  mintRecipient    bytes32     28  fwd len      u32
//! 12  nonce        bytes32  68  amount           u256        32  forward recipient strkey (fwd len bytes)
//! 44  sender       bytes32  100 messageSender    bytes32     ..  our payload (rest)
//! 76  recipient    bytes32  132 maxFee           u256
//! 108 destCaller   bytes32  164 feeExecuted      u256
//! 140 minFinality  u32      196 expirationBlock  u256
//! 144 finalityExec u32      228 hookData         bytes
//! ```
//!
//! Our payload is one of:
//! * 56 bytes, a Stellar account strkey (`G...`): pay that account directly.
//! * 32 bytes, an opaque invoice id: pay the operator's pool account, which
//!   forwards confidentially (the recipient never appears on chain).
use soroban_sdk::{Address, Bytes, BytesN, Env};

use crate::Error;

pub const STELLAR_DOMAIN: u32 = 27;
pub const BODY: u32 = 148;
pub const HOOK: u32 = BODY + 228;
const HOOK_HEADER: u32 = 32;
const STRKEY_LEN: u32 = 56;
const INVOICE_LEN: u32 = 32;
/// EVM USDC has 6 decimals, Stellar USDC has 7.
pub const DECIMALS_SCALE: i128 = 10;

pub enum Route {
    Direct(Address),
    Invoice(BytesN<32>),
}

pub struct Parsed {
    pub source_domain: u32,
    pub nonce: BytesN<32>,
    pub forward_recipient: Bytes,
    pub amount: u128,
    pub fee_executed: u128,
    pub route: Route,
}

impl Parsed {
    /// Units of Stellar USDC the forwarder mints for this message.
    pub fn minted_amount(&self) -> Result<i128, Error> {
        let net = self.amount.checked_sub(self.fee_executed).ok_or(Error::BadMessage)?;
        let net = i128::try_from(net).map_err(|_| Error::BadMessage)?;
        net.checked_mul(DECIMALS_SCALE).ok_or(Error::BadMessage)
    }
}

pub fn be_u32(b: &Bytes, at: u32) -> u32 {
    let mut v = 0u32;
    for i in 0..4 {
        v = (v << 8) | b.get_unchecked(at + i) as u32;
    }
    v
}

/// Reads a u256 field that must fit in u128 (USDC amounts always do).
fn be_u256_as_u128(b: &Bytes, at: u32) -> Result<u128, Error> {
    for i in 0..16 {
        if b.get_unchecked(at + i) != 0 {
            return Err(Error::BadMessage);
        }
    }
    let mut v = 0u128;
    for i in 16..32 {
        v = (v << 8) | b.get_unchecked(at + i) as u128;
    }
    Ok(v)
}

pub fn parse(e: &Env, m: &Bytes) -> Result<Parsed, Error> {
    let n = m.len();
    if n < HOOK + HOOK_HEADER {
        return Err(Error::BadMessage);
    }
    if be_u32(m, 8) != STELLAR_DOMAIN {
        return Err(Error::WrongDomain);
    }
    let fwd_len = be_u32(m, HOOK + 28);
    let fwd_start = HOOK + HOOK_HEADER;
    let fwd_end = fwd_start.checked_add(fwd_len).ok_or(Error::BadMessage)?;
    if fwd_end > n {
        return Err(Error::BadMessage);
    }
    let payload = m.slice(fwd_end..n);
    let route = match payload.len() {
        STRKEY_LEN if payload.get_unchecked(0) == b'G' => {
            // Address::from_string_bytes traps on an invalid strkey (bad
            // checksum), which aborts the relay before anything moves.
            Route::Direct(Address::from_string_bytes(&payload))
        }
        INVOICE_LEN => {
            let mut id = [0u8; 32];
            payload.copy_into_slice(&mut id);
            Route::Invoice(BytesN::from_array(e, &id))
        }
        _ => return Err(Error::BadRecipient),
    };
    let mut nonce = [0u8; 32];
    m.slice(12..44).copy_into_slice(&mut nonce);
    Ok(Parsed {
        source_domain: be_u32(m, 4),
        nonce: BytesN::from_array(e, &nonce),
        forward_recipient: m.slice(fwd_start..fwd_end),
        amount: be_u256_as_u128(m, BODY + 68)?,
        fee_executed: be_u256_as_u128(m, BODY + 164)?,
        route,
    })
}
