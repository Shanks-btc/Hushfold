#![cfg(test)]
extern crate std;

use crate::{attest, Error, PrivateInbox, PrivateInboxClient, MAX_FEE_BPS};
use k256::ecdsa::SigningKey;
use sha3::{Digest, Keccak256};
use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, panic_with_error,
    testutils::{Address as _, Events as _},
    token::{StellarAssetClient, TokenClient},
    Address, Bytes, BytesN, Env, String, Vec,
};
use std::vec::Vec as StdVec;

// ---------------------------------------------------------------- mocks ----

#[contracttype]
enum TKey {
    Used(BytesN<32>),
    Threshold,
    Attester(BytesN<20>),
}

/// Stand-in for Circle's MessageTransmitter: tracks used nonces and the
/// enabled attester set.
#[contract]
pub struct MockTransmitter;

#[contractimpl]
impl MockTransmitter {
    pub fn is_nonce_used(e: Env, nonce: BytesN<32>) -> bool {
        e.storage().persistent().has(&TKey::Used(nonce))
    }
    pub fn get_signature_threshold(e: Env) -> Option<u32> {
        e.storage().instance().get(&TKey::Threshold)
    }
    pub fn is_enabled_attester(e: Env, attester: BytesN<20>) -> bool {
        e.storage().persistent().has(&TKey::Attester(attester))
    }
    pub fn mark_used(e: Env, nonce: BytesN<32>) {
        e.storage().persistent().set(&TKey::Used(nonce), &true);
    }
    pub fn setup(e: Env, threshold: u32, attesters: Vec<BytesN<20>>) {
        e.storage().instance().set(&TKey::Threshold, &threshold);
        for a in attesters.iter() {
            e.storage().persistent().set(&TKey::Attester(a), &true);
        }
    }
}

#[contracttype]
enum FKey {
    Transmitter,
    Usdc,
}

/// Stand-in for Circle's CctpForwarder: marks the nonce used, mints
/// (amount - feeExecuted) * 10 to the hook's forward recipient. It is
/// permissionless, like the real one.
#[contract]
pub struct MockForwarder;

#[contractimpl]
impl MockForwarder {
    pub fn init(e: Env, transmitter: Address, usdc: Address) {
        e.storage().instance().set(&FKey::Transmitter, &transmitter);
        e.storage().instance().set(&FKey::Usdc, &usdc);
    }
    pub fn mint_and_forward(e: Env, message: Bytes, _attestation: Bytes) {
        let t: Address = e.storage().instance().get(&FKey::Transmitter).unwrap();
        let usdc: Address = e.storage().instance().get(&FKey::Usdc).unwrap();
        let tc = MockTransmitterClient::new(&e, &t);
        let p = crate::message::parse(&e, &message).ok().unwrap();
        assert!(!tc.is_nonce_used(&p.nonce), "nonce used");
        tc.mark_used(&p.nonce);
        let to = Address::from_string_bytes(&p.forward_recipient);
        StellarAssetClient::new(&e, &usdc).mint(&to, &p.minted_amount().ok().unwrap());
    }
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum CtError {
    AccountNotRegistered = 3501,
}

#[contracttype]
enum CKey {
    Usdc,
    Registered(Address),
    Bal(Address),
}

/// Stand-in for the OpenZeppelin confidential token's `deposit`, with the same
/// auth and transfer behaviour: `from.require_auth()`, then
/// `usdc.transfer(from, self, amount)`; unregistered recipients fail with 3501.
/// It records plain balances so tests can check who was credited.
#[contract]
pub struct MockCToken;

#[contractimpl]
impl MockCToken {
    pub fn init(e: Env, usdc: Address) {
        e.storage().instance().set(&CKey::Usdc, &usdc);
    }
    pub fn register(e: Env, who: Address) {
        e.storage().persistent().set(&CKey::Registered(who), &true);
    }
    pub fn deposit(e: Env, from: Address, to: Address, amount: i128) {
        from.require_auth();
        if !e.storage().persistent().has(&CKey::Registered(to.clone())) {
            panic_with_error!(&e, CtError::AccountNotRegistered);
        }
        let usdc: Address = e.storage().instance().get(&CKey::Usdc).unwrap();
        TokenClient::new(&e, &usdc).transfer(&from, e.current_contract_address(), &amount);
        let k = CKey::Bal(to);
        let cur: i128 = e.storage().persistent().get(&k).unwrap_or(0);
        e.storage().persistent().set(&k, &(cur + amount));
    }
    pub fn credited(e: Env, who: Address) -> i128 {
        e.storage().persistent().get(&CKey::Bal(who)).unwrap_or(0)
    }
}

// -------------------------------------------------------------- helpers ----

struct Attester {
    key: SigningKey,
    addr: [u8; 20],
}

fn keccak(b: &[u8]) -> [u8; 32] {
    Keccak256::digest(b).into()
}

fn attester(seed: u8) -> Attester {
    let key = SigningKey::from_slice(&[seed; 32]).unwrap();
    let pt = key.verifying_key().to_encoded_point(false);
    let h = keccak(&pt.as_bytes()[1..]);
    let mut addr = [0u8; 20];
    addr.copy_from_slice(&h[12..]);
    Attester { key, addr }
}

/// Signs like Circle's attesters: keccak256(message), sorted by signer address.
fn attest(msg: &[u8], signers: &[&Attester]) -> StdVec<u8> {
    let digest = keccak(msg);
    let mut sorted: StdVec<&&Attester> = signers.iter().collect();
    sorted.sort_by_key(|a| a.addr);
    let mut out = StdVec::new();
    for a in sorted {
        let (sig, rid) = a.key.sign_prehash_recoverable(&digest).unwrap();
        out.extend_from_slice(&sig.to_bytes());
        out.push(27 + rid.to_byte());
    }
    out
}

fn put_u32(v: &mut [u8], at: usize, x: u32) {
    v[at..at + 4].copy_from_slice(&x.to_be_bytes());
}
fn put_u256(v: &mut [u8], at: usize, x: u128) {
    v[at + 16..at + 32].copy_from_slice(&x.to_be_bytes());
}

/// Builds a CCTP V2 message to Stellar with a forwarder hook.
fn cctp_message(dst: u32, nonce: u8, amount: u128, fee: u128, forward_to: &str, payload: &[u8]) -> StdVec<u8> {
    let mut m = std::vec![0u8; 148 + 228];
    put_u32(&mut m, 0, 1);
    put_u32(&mut m, 4, 26); // Arc
    put_u32(&mut m, 8, dst);
    m[12..44].copy_from_slice(&[nonce; 32]);
    put_u32(&mut m, 148, 1);
    put_u256(&mut m, 148 + 68, amount);
    put_u256(&mut m, 148 + 164, fee);
    let mut hook = std::vec![0u8; 32];
    put_u32(&mut hook, 28, forward_to.len() as u32);
    m.extend_from_slice(&hook);
    m.extend_from_slice(forward_to.as_bytes());
    m.extend_from_slice(payload);
    m
}

fn strkey(_e: &Env, a: &Address) -> std::string::String {
    let s: String = a.to_string();
    let mut buf = std::vec![0u8; s.len() as usize];
    s.copy_into_slice(&mut buf);
    std::string::String::from_utf8(buf).unwrap()
}

fn b(e: &Env, v: &[u8]) -> Bytes {
    Bytes::from_slice(e, v)
}

struct Setup<'a> {
    e: Env,
    inbox: PrivateInboxClient<'a>,
    inbox_id: std::string::String,
    usdc: TokenClient<'a>,
    ct: MockCTokenClient<'a>,
    tr: MockTransmitterClient<'a>,
    fwd: MockForwarderClient<'a>,
    treasury: Address,
    admin: Address,
    pool: Address,
    a1: Attester,
    a2: Attester,
}

fn setup<'a>() -> Setup<'a> {
    let e = Env::default();
    e.mock_all_auths_allowing_non_root_auth();
    let tr_id = e.register(MockTransmitter, ());
    let fwd_id = e.register(MockForwarder, ());
    let usdc_sac = e.register_stellar_asset_contract_v2(fwd_id.clone());
    let usdc = usdc_sac.address();
    let ct_id = e.register(MockCToken, ());
    let tr = MockTransmitterClient::new(&e, &tr_id);
    let fwd = MockForwarderClient::new(&e, &fwd_id);
    let ct = MockCTokenClient::new(&e, &ct_id);
    fwd.init(&tr_id, &usdc);
    ct.init(&usdc);
    let (a1, a2) = (attester(1), attester(2));
    tr.setup(
        &2,
        &Vec::from_array(&e, [BytesN::from_array(&e, &a1.addr), BytesN::from_array(&e, &a2.addr)]),
    );
    let admin = Address::generate(&e);
    let treasury = Address::generate(&e);
    let pool = Address::generate(&e);
    ct.register(&pool);
    let inbox_addr = e.register(
        PrivateInbox,
        (&admin, &usdc, &fwd_id, &tr_id, &ct_id, Some(pool.clone()), 25u32, &treasury),
    );
    let inbox = PrivateInboxClient::new(&e, &inbox_addr);
    let inbox_id = strkey(&e, &inbox_addr);
    Setup { usdc: TokenClient::new(&e, &usdc), inbox, inbox_id, ct, tr, fwd, treasury, admin, pool, a1, a2, e }
}

impl Setup<'_> {
    fn direct(&self, nonce: u8, amount: u128, who: &Address) -> StdVec<u8> {
        cctp_message(27, nonce, amount, 0, &self.inbox_id, strkey(&self.e, who).as_bytes())
    }
    fn sig(&self, m: &[u8]) -> Bytes {
        b(&self.e, &attest(m, &[&self.a1, &self.a2]))
    }
}

fn user(e: &Env) -> Address {
    // A real G account: confidential-token accounts are Stellar accounts.
    Address::from_str(e, "GD4CW3JPTAN3IVDYUSRH2TYGI5C3ZNJHDNISB56CZXWBEIHQMEMUSXDN")
}
fn user2(e: &Env) -> Address {
    Address::from_str(e, "GAXCJNCYHFGOXLGCMNZPQMBIP7CUM3NQMLB6JO4UG76WZGOYYOWGNP5H")
}

// ---------------------------------------------------------------- tests ----

#[test]
fn direct_payment_lands_in_confidential_balance_minus_fee() {
    let s = setup();
    let r = user(&s.e);
    s.ct.register(&r);
    let m = s.direct(1, 1_000_000, &r); // 1 USDC on Arc = 10_000_000 on Stellar
    let net = s.inbox.relay(&b(&s.e, &m), &s.sig(&m));
    assert_eq!(s.e.events().all().filter_by_contract(&s.inbox.address).events().len(), 1, "one DepositedPrivately event");
    assert_eq!(net, 9_975_000);
    assert_eq!(s.ct.credited(&r), 9_975_000);
    assert_eq!(s.usdc.balance(&s.treasury), 25_000);
    assert_eq!(s.usdc.balance(&s.inbox.address), 0);
    assert!(s.usdc.try_balance(&r).is_err(), "recipient has no USDC trustline and never held public USDC");
    assert!(s.inbox.is_credited(&BytesN::from_array(&s.e, &[1; 32])));
}

#[test]
fn unregistered_recipient_is_held_then_claimed() {
    let s = setup();
    let r = user(&s.e);
    let m = s.direct(2, 2_000_000, &r);
    let net = s.inbox.relay(&b(&s.e, &m), &s.sig(&m));
    assert_eq!(s.inbox.pending(&r), net);
    assert_eq!(s.inbox.held_total(), net);
    assert_eq!(s.inbox.try_claim(&r), Err(Ok(Error::NotRegistered)));
    s.ct.register(&r);
    assert_eq!(s.inbox.claim(&r), net);
    assert_eq!(s.ct.credited(&r), net);
    assert_eq!(s.inbox.pending(&r), 0);
    assert_eq!(s.inbox.held_total(), 0);
    assert_eq!(s.inbox.try_claim(&r), Err(Ok(Error::NothingPending)));
}

#[test]
fn recipient_can_take_pending_as_plain_usdc() {
    let s = setup();
    let r = user(&s.e);
    let to = Address::generate(&s.e);
    let m = s.direct(3, 1_000_000, &r);
    let net = s.inbox.relay(&b(&s.e, &m), &s.sig(&m));
    assert_eq!(s.inbox.withdraw_pending(&r, &to), net);
    assert_eq!(s.e.auths()[0].0, r, "recipient must sign");
    assert_eq!(s.usdc.balance(&to), net);
    assert_eq!(s.inbox.held_total(), 0);
}

#[test]
fn invoice_payment_goes_to_pool_without_naming_the_business() {
    let s = setup();
    let m = cctp_message(27, 4, 3_000_000, 0, &s.inbox_id, &[0xab; 32]);
    let net = s.inbox.relay(&b(&s.e, &m), &s.sig(&m));
    assert_eq!(s.ct.credited(&s.pool), net);
    assert_eq!(net, 29_925_000);
}

#[test]
fn invoice_without_pool_is_refused_before_minting() {
    let s = setup();
    s.inbox.set_pool(&None);
    let m = cctp_message(27, 5, 1_000_000, 0, &s.inbox_id, &[0xab; 32]);
    assert_eq!(s.inbox.try_relay(&b(&s.e, &m), &s.sig(&m)), Err(Ok(Error::PoolNotConfigured)));
    assert!(!s.tr.is_nonce_used(&BytesN::from_array(&s.e, &[5; 32])));
}

#[test]
fn source_fee_executed_is_respected() {
    let s = setup();
    let r = user(&s.e);
    s.ct.register(&r);
    let m = cctp_message(27, 6, 1_000_000, 500, &s.inbox_id, strkey(&s.e, &r).as_bytes());
    let net = s.inbox.relay(&b(&s.e, &m), &s.sig(&m));
    assert_eq!(net, 9_995_000 - 9_995_000 * 25 / 10_000);
}

// --------------------------------------------------------- attack tests ----

#[test]
fn replaying_a_message_is_refused() {
    let s = setup();
    let r = user(&s.e);
    s.ct.register(&r);
    let m = s.direct(7, 1_000_000, &r);
    s.inbox.relay(&b(&s.e, &m), &s.sig(&m));
    assert_eq!(s.inbox.try_relay(&b(&s.e, &m), &s.sig(&m)), Err(Ok(Error::AlreadyCredited)));
    assert_eq!(s.ct.credited(&r), 9_975_000);
}

#[test]
fn front_run_mint_through_forwarder_is_still_credited_once() {
    let s = setup();
    let r = user(&s.e);
    s.ct.register(&r);
    let m = s.direct(8, 1_000_000, &r);
    // Attacker (or a careless relayer) calls Circle's forwarder directly.
    s.fwd.mint_and_forward(&b(&s.e, &m), &s.sig(&m));
    assert_eq!(s.usdc.balance(&s.inbox.address), 10_000_000);
    // The honest relay now goes through the recovery path.
    assert_eq!(s.inbox.relay(&b(&s.e, &m), &s.sig(&m)), 9_975_000);
    assert_eq!(s.ct.credited(&r), 9_975_000);
    assert_eq!(s.usdc.balance(&s.inbox.address), 0);
    assert_eq!(s.inbox.try_relay(&b(&s.e, &m), &s.sig(&m)), Err(Ok(Error::AlreadyCredited)));
}

#[test]
fn front_run_funds_cannot_be_redirected_with_a_forged_message() {
    let s = setup();
    let r = user(&s.e);
    let thief = user2(&s.e);
    s.ct.register(&r);
    s.ct.register(&thief);
    let m = s.direct(9, 1_000_000, &r);
    s.fwd.mint_and_forward(&b(&s.e, &m), &s.sig(&m));
    // Same nonce, thief as recipient, signed by keys Circle never enabled.
    let forged = s.direct(9, 1_000_000, &thief);
    let fake = attest(&forged, &[&attester(7), &attester(8)]);
    assert_eq!(s.inbox.try_relay(&b(&s.e, &forged), &b(&s.e, &fake)), Err(Ok(Error::BadAttestation)));
    // Reusing Circle's real signatures over a different message fails too.
    assert_eq!(s.inbox.try_relay(&b(&s.e, &forged), &s.sig(&m)), Err(Ok(Error::BadAttestation)));
    assert_eq!(s.ct.credited(&thief), 0);
    s.inbox.relay(&b(&s.e, &m), &s.sig(&m));
    assert_eq!(s.ct.credited(&r), 9_975_000);
}

#[test]
fn attestation_with_duplicate_or_too_few_signers_is_refused() {
    let s = setup();
    let r = user(&s.e);
    let m = s.direct(10, 1_000_000, &r);
    s.fwd.mint_and_forward(&b(&s.e, &m), &s.sig(&m));
    let dup = attest(&m, &[&s.a1, &s.a1]);
    assert_eq!(s.inbox.try_relay(&b(&s.e, &m), &b(&s.e, &dup)), Err(Ok(Error::BadAttestation)));
    let one = attest(&m, &[&s.a1]);
    assert_eq!(s.inbox.try_relay(&b(&s.e, &m), &b(&s.e, &one)), Err(Ok(Error::BadAttestation)));
    let mut bad_v = attest(&m, &[&s.a1, &s.a2]);
    bad_v[64] = 5;
    assert_eq!(s.inbox.try_relay(&b(&s.e, &m), &b(&s.e, &bad_v)), Err(Ok(Error::BadAttestation)));
}

#[test]
fn recovery_path_never_spends_held_credits() {
    let s = setup();
    let waiting = user(&s.e);
    let m1 = s.direct(11, 5_000_000, &waiting); // unregistered: held
    s.inbox.relay(&b(&s.e, &m1), &s.sig(&m1));
    let held = s.inbox.held_total();
    assert_eq!(s.usdc.balance(&s.inbox.address), held);
    // A genuine message whose nonce was used elsewhere, with nothing minted to the inbox.
    let r = user2(&s.e);
    s.ct.register(&r);
    let m2 = s.direct(12, 1_000_000, &r);
    s.tr.mark_used(&BytesN::from_array(&s.e, &[12; 32]));
    assert_eq!(s.inbox.try_relay(&b(&s.e, &m2), &s.sig(&m2)), Err(Ok(Error::NothingReceived)));
    assert_eq!(s.usdc.balance(&s.inbox.address), held);
    assert_eq!(s.inbox.pending(&waiting), held);
}

#[test]
fn messages_for_other_addresses_or_chains_are_refused() {
    let s = setup();
    let r = user(&s.e);
    let other = strkey(&s.e, &Address::generate(&s.e));
    let m = cctp_message(27, 13, 1_000_000, 0, &other, strkey(&s.e, &r).as_bytes());
    assert_eq!(s.inbox.try_relay(&b(&s.e, &m), &s.sig(&m)), Err(Ok(Error::NotForInbox)));
    let m = cctp_message(0, 14, 1_000_000, 0, &s.inbox_id, strkey(&s.e, &r).as_bytes());
    assert_eq!(s.inbox.try_relay(&b(&s.e, &m), &s.sig(&m)), Err(Ok(Error::WrongDomain)));
    let m = cctp_message(27, 15, 1_000_000, 0, &s.inbox_id, b"not a recipient");
    assert_eq!(s.inbox.try_relay(&b(&s.e, &m), &s.sig(&m)), Err(Ok(Error::BadRecipient)));
    let short = std::vec![0u8; 100];
    assert_eq!(s.inbox.try_relay(&b(&s.e, &short), &s.sig(&short)), Err(Ok(Error::BadMessage)));
}

#[test]
fn oversized_amounts_are_refused() {
    let s = setup();
    let r = user(&s.e);
    let mut m = s.direct(16, 1, &r);
    m[148 + 68] = 1; // high half of the u256 amount set
    assert_eq!(s.inbox.try_relay(&b(&s.e, &m), &s.sig(&m)), Err(Ok(Error::BadMessage)));
}

#[test]
#[should_panic]
fn invalid_strkey_checksum_aborts() {
    let s = setup();
    let mut pk = strkey(&s.e, &user(&s.e)).into_bytes();
    pk[55] = if pk[55] == b'A' { b'B' } else { b'A' };
    let m = cctp_message(27, 17, 1_000_000, 0, &s.inbox_id, &pk);
    s.inbox.relay(&b(&s.e, &m), &s.sig(&m));
}

#[test]
fn admin_controls_are_bounded_and_authorised() {
    let s = setup();
    assert_eq!(s.inbox.try_set_fee(&(MAX_FEE_BPS + 1)), Err(Ok(Error::FeeTooHigh)));
    s.inbox.set_fee(&50);
    assert_eq!(s.e.auths()[0].0, s.admin);
    assert_eq!(s.inbox.config().fee_bps, 50);
    let next = Address::generate(&s.e);
    s.inbox.set_admin(&next);
    let signers: StdVec<Address> = s.e.auths().iter().map(|a| a.0.clone()).collect();
    assert!(signers.contains(&s.admin) && signers.contains(&next));
    assert_eq!(s.inbox.get_admin(), next);
}

#[test]
#[should_panic]
fn non_admin_cannot_change_fee() {
    let s = setup();
    s.e.set_auths(&[]);
    s.inbox.set_fee(&10);
}

#[test]
fn constructor_refuses_excessive_fee() {
    let e = Env::default();
    let a = Address::generate(&e);
    let res = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        e.register(PrivateInbox, (&a, &a, &a, &a, &a, None::<Address>, MAX_FEE_BPS + 1, &a));
    }));
    assert!(res.is_err());
}

// ------------------------------------------------ real Circle fixture ------

#[test]
fn verifies_a_real_circle_testnet_attestation() {
    let fixture: std::collections::HashMap<std::string::String, std::string::String> =
        serde_like_parse(include_str!("../test_fixtures/circle_testnet_message.json"));
    let msg = hex::decode(&fixture["message"]).unwrap();
    let att = hex::decode(&fixture["attestation"]).unwrap();
    let e = Env::default();
    let tr_id = e.register(MockTransmitter, ());
    let tr = MockTransmitterClient::new(&e, &tr_id);
    // Circle's enabled attesters on the Stellar testnet MessageTransmitter
    // (CBJ6MTCK...), read with get_enabled_attester on 2026-12-22, threshold 2.
    let enabled = ["8867a67cda4bc788c6e819baeaec60b867865287", "49fd63506e0d88e07511ad95bae7b2a31af98b28"];
    let mut v = Vec::new(&e);
    for h in enabled {
        let mut a = [0u8; 20];
        a.copy_from_slice(&hex::decode(h).unwrap());
        v.push_back(BytesN::from_array(&e, &a));
    }
    tr.setup(&2, &v);
    let host = e.register(MockCToken, ()); // any contract to run inside
    e.as_contract(&host, || {
        assert_eq!(attest::verify(&e, &tr_id, &b(&e, &msg), &b(&e, &att)), Ok(()));
        let mut tampered = msg.clone();
        tampered[148 + 99] ^= 1; // change the amount
        assert_eq!(attest::verify(&e, &tr_id, &b(&e, &tampered), &b(&e, &att)), Err(Error::BadAttestation));
    });
}

/// Minimal flat JSON object reader for the fixture (string values only).
fn serde_like_parse(s: &str) -> std::collections::HashMap<std::string::String, std::string::String> {
    let mut out = std::collections::HashMap::new();
    let parts: StdVec<&str> = s.split('"').collect();
    let mut i = 1;
    while i + 2 < parts.len() {
        if parts[i + 1].trim() == ":" {
            out.insert(parts[i].into(), parts[i + 2].into());
            i += 4;
        } else {
            i += 1;
        }
    }
    out
}
