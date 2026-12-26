#![cfg(test)]
extern crate std;

use super::*;
use soroban_sdk::{contract, contractimpl, symbol_short, testutils::Address as _, Map};

#[path = "test_vectors.rs"]
mod v;

/// A stand-in for a Stellar Private Payments pool: knows one root, and a set of spent nullifiers.
#[contract]
struct MockPool;

#[contractimpl]
impl MockPool {
    pub fn set(env: Env, root: U256) {
        env.storage().instance().set(&symbol_short!("root"), &root);
    }
    pub fn spend(env: Env, n: U256) {
        let mut m: Map<U256, bool> = env.storage().instance().get(&symbol_short!("spent")).unwrap_or(Map::new(&env));
        m.set(n, true);
        env.storage().instance().set(&symbol_short!("spent"), &m);
    }
    pub fn is_known_root(env: Env, root: U256) -> bool {
        env.storage().instance().get::<_, U256>(&symbol_short!("root")) == Some(root)
    }
    pub fn is_spent(env: Env, n: U256) -> bool {
        let m: Map<U256, bool> = env.storage().instance().get(&symbol_short!("spent")).unwrap_or(Map::new(&env));
        m.get(n).unwrap_or(false)
    }
}

struct T {
    env: Env,
    funds: HushfoldFundsClient<'static>,
    pool: Address,
    pool_c: MockPoolClient<'static>,
}

fn u(env: &Env, b: &[u8; 32]) -> U256 {
    U256::from_be_bytes(env, &Bytes::from_array(env, b))
}

fn setup() -> T {
    let env = Env::default();
    env.cost_estimate().budget().reset_unlimited();
    let pool = env.register(MockPool, ());
    let pool_c = MockPoolClient::new(&env, &pool);
    pool_c.set(&u(&env, &v::ROOT));
    let funds_id = env.register(HushfoldFunds, (vec![&env, pool.clone()],));
    let funds = HushfoldFundsClient::new(&env, &funds_id);
    T { env, funds, pool, pool_c }
}

fn proof(env: &Env) -> Proof {
    Proof { a: BytesN::from_array(env, &v::A), b: BytesN::from_array(env, &v::B), c: BytesN::from_array(env, &v::C) }
}

fn nulls(env: &Env) -> Vec<U256> {
    vec![env, u(env, &v::NULLIFIER), U256::from_u32(env, 0)]
}

#[test]
fn a_real_proof_of_funds_is_attested_and_readable() {
    let t = setup();
    let e = &t.env;
    let att = t.funds.attest(&t.pool, &proof(e), &u(e, &v::ROOT), &nulls(e), &v::THRESHOLD, &u(e, &v::CONTEXT));
    assert_eq!(att.threshold, v::THRESHOLD);
    assert_eq!(t.funds.get(&u(e, &v::CONTEXT)), Some(att));
    assert!(t.funds.still_unspent(&u(e, &v::CONTEXT)));
    assert_eq!(t.funds.count(), 1);
}

#[test]
fn claiming_a_higher_threshold_than_proven_is_refused() {
    let t = setup();
    let e = &t.env;
    let r = t.funds.try_attest(&t.pool, &proof(e), &u(e, &v::ROOT), &nulls(e), &(v::THRESHOLD + 1), &u(e, &v::CONTEXT));
    assert_eq!(r, Err(Ok(Error::InvalidProof)));
}

#[test]
fn moving_the_proof_to_another_context_is_refused() {
    let t = setup();
    let e = &t.env;
    let mut other = v::CONTEXT;
    other[31] ^= 1;
    let r = t.funds.try_attest(&t.pool, &proof(e), &u(e, &v::ROOT), &nulls(e), &v::THRESHOLD, &u(e, &other));
    assert_eq!(r, Err(Ok(Error::InvalidProof)));
}

#[test]
fn a_changed_proof_is_refused() {
    let t = setup();
    let e = &t.env;
    let mut c = v::C;
    c[63] ^= 1; // no longer on the curve, or a different point: either way it must not pass
    let p = Proof { a: BytesN::from_array(e, &v::A), b: BytesN::from_array(e, &v::B), c: BytesN::from_array(e, &c) };
    let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| t.funds.try_attest(&t.pool, &p, &u(e, &v::ROOT), &nulls(e), &v::THRESHOLD, &u(e, &v::CONTEXT))));
    assert!(!matches!(r, Ok(Ok(Ok(_)))), "a changed proof was accepted");
}

#[test]
fn a_root_the_pool_never_had_is_refused() {
    let t = setup();
    let e = &t.env;
    t.pool_c.set(&U256::from_u32(e, 7));
    let r = t.funds.try_attest(&t.pool, &proof(e), &u(e, &v::ROOT), &nulls(e), &v::THRESHOLD, &u(e, &v::CONTEXT));
    assert_eq!(r, Err(Ok(Error::UnknownRoot)));
}

#[test]
fn a_spent_note_is_refused_and_an_attestation_notices_a_later_spend() {
    let t = setup();
    let e = &t.env;
    t.funds.attest(&t.pool, &proof(e), &u(e, &v::ROOT), &nulls(e), &v::THRESHOLD, &u(e, &v::CONTEXT));
    t.pool_c.spend(&u(e, &v::NULLIFIER));
    assert!(!t.funds.still_unspent(&u(e, &v::CONTEXT)));
    // A fresh attestation over the now-spent note is refused (the proof is bound to its context,
    // so try the original one: it is already recorded, and a new context would need a new proof).
    let t2 = setup();
    t2.pool_c.spend(&u(&t2.env, &v::NULLIFIER));
    let e2 = &t2.env;
    let r = t2.funds.try_attest(&t2.pool, &proof(e2), &u(e2, &v::ROOT), &nulls(e2), &v::THRESHOLD, &u(e2, &v::CONTEXT));
    assert_eq!(r, Err(Ok(Error::NoteSpent)));
}

#[test]
fn another_pool_is_refused() {
    let t = setup();
    let e = &t.env;
    let r = t.funds.try_attest(&Address::generate(e), &proof(e), &u(e, &v::ROOT), &nulls(e), &v::THRESHOLD, &u(e, &v::CONTEXT));
    assert_eq!(r, Err(Ok(Error::UnknownPool)));
}

#[test]
fn the_same_context_can_be_attested_only_once() {
    let t = setup();
    let e = &t.env;
    t.funds.attest(&t.pool, &proof(e), &u(e, &v::ROOT), &nulls(e), &v::THRESHOLD, &u(e, &v::CONTEXT));
    let r = t.funds.try_attest(&t.pool, &proof(e), &u(e, &v::ROOT), &nulls(e), &v::THRESHOLD, &u(e, &v::CONTEXT));
    assert_eq!(r, Err(Ok(Error::AlreadyAttested)));
}

#[test]
fn an_aliased_context_above_the_field_modulus_is_refused() {
    let t = setup();
    let e = &t.env;
    // context + r reduces to the same scalar; it must not count as a new context.
    let r_mod = U256::from_be_bytes(e, &Bytes::from_array(e, &FR_MODULUS));
    let aliased = u(e, &v::CONTEXT).add(&r_mod);
    let res = t.funds.try_attest(&t.pool, &proof(e), &u(e, &v::ROOT), &nulls(e), &v::THRESHOLD, &aliased);
    assert_eq!(res, Err(Ok(Error::BadInputs)));
}

#[test]
fn an_empty_first_slot_or_wrong_nullifier_count_is_refused() {
    let t = setup();
    let e = &t.env;
    let zero = vec![e, U256::from_u32(e, 0), U256::from_u32(e, 0)];
    assert_eq!(t.funds.try_attest(&t.pool, &proof(e), &u(e, &v::ROOT), &zero, &v::THRESHOLD, &u(e, &v::CONTEXT)), Err(Ok(Error::BadInputs)));
    let one = vec![e, u(e, &v::NULLIFIER)];
    assert_eq!(t.funds.try_attest(&t.pool, &proof(e), &u(e, &v::ROOT), &one, &v::THRESHOLD, &u(e, &v::CONTEXT)), Err(Ok(Error::BadInputs)));
}
