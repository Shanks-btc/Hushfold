#![no_std]
//! Hushfold proof of funds.
//!
//! Someone with money in one of Hushfold's private pools (Stellar Private
//! Payments) proves they hold at least `threshold` there, without revealing the
//! amount, their notes or their address. The proof comes from Hushfold's own
//! Circom circuit (`circuits/hushfoldFunds.circom`) and is verified here with
//! Soroban's BN254 host functions, against the verifying key from Hushfold's own
//! trusted setup, embedded in this contract (`src/vk.rs`).
//!
//! Before recording anything this contract also asks the pool itself that the
//! proof's Merkle root is one of its roots, and that none of the proven notes has
//! been spent. The result is an attestation stored under the checker's context
//! hash (who it is for and a fresh nonce), which anyone can read back with `get`,
//! and re-check with `still_unspent`.
//!
//! No admin: the allowed pools are fixed at deploy time.

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype,
    crypto::bn254::{Bn254Fr, Bn254G1Affine as G1, Bn254G2Affine as G2},
    vec, Address, Bytes, BytesN, Env, IntoVal, Symbol, Vec, U256,
};

mod vk;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// The pool isn't one of the pools this contract was deployed for.
    UnknownPool = 1,
    /// The proof's Merkle root isn't in the pool's root history.
    UnknownRoot = 2,
    /// A proven note has already been spent in the pool.
    NoteSpent = 3,
    /// The Groth16 proof doesn't verify for these public inputs.
    InvalidProof = 4,
    /// An attestation already exists for this context.
    AlreadyAttested = 5,
    /// Wrong number of nullifiers, or a zero first nullifier.
    BadInputs = 6,
}

/// A Groth16 proof: A and C are uncompressed G1 points (x || y, 32 bytes each, big-endian);
/// B is an uncompressed G2 point in Soroban's order (x.c1 || x.c0 || y.c1 || y.c0).
#[contracttype]
#[derive(Clone)]
pub struct Proof {
    pub a: BytesN<64>,
    pub b: BytesN<128>,
    pub c: BytesN<64>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Attestation {
    pub pool: Address,
    pub root: U256,
    pub threshold: u64,
    pub nullifiers: Vec<U256>,
    pub ledger: u32,
    pub timestamp: u64,
}

/// Published when a proof of funds is recorded.
#[contractevent]
pub struct Attested {
    #[topic]
    pub context: U256,
    pub pool: Address,
    pub threshold: u64,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Pools,
    Count,
    Att(U256),
}

/// The BN254 scalar field modulus r, big-endian.
const FR_MODULUS: [u8; 32] = [
    0x30, 0x64, 0x4e, 0x72, 0xe1, 0x31, 0xa0, 0x29, 0xb8, 0x50, 0x45, 0xb6, 0x81, 0x81, 0x58, 0x5d,
    0x28, 0x33, 0xe8, 0x48, 0x79, 0xb9, 0x70, 0x91, 0x43, 0xe1, 0xf5, 0x93, 0xf0, 0x00, 0x00, 0x01,
];

const DAY: u32 = 17_280;
const KEEP: u32 = 90 * DAY;

#[contract]
pub struct HushfoldFunds;

#[contractimpl]
impl HushfoldFunds {
    pub fn __constructor(env: Env, pools: Vec<Address>) {
        env.storage().instance().set(&Key::Pools, &pools);
        env.storage().instance().set(&Key::Count, &0u64);
    }

    /// Verifies a proof of funds and records it under `context`. Anyone can submit
    /// it (Hushfold's relay does, so the prover's address isn't in the transaction).
    pub fn attest(
        env: Env,
        pool: Address,
        proof: Proof,
        root: U256,
        nullifiers: Vec<U256>,
        threshold: u64,
        context: U256,
    ) -> Result<Attestation, Error> {
        let pools: Vec<Address> = env.storage().instance().get(&Key::Pools).unwrap_or(vec![&env]);
        if !pools.contains(&pool) {
            return Err(Error::UnknownPool);
        }
        let zero = U256::from_u32(&env, 0);
        if nullifiers.len() != 2 || nullifiers.get_unchecked(0) == zero {
            return Err(Error::BadInputs);
        }
        let key = Key::Att(context.clone());
        if env.storage().persistent().has(&key) {
            return Err(Error::AlreadyAttested);
        }

        // Every field input must already be below the BN254 scalar modulus, so one proof
        // can't be replayed under a second, aliased context or nullifier.
        let r = U256::from_be_bytes(&env, &Bytes::from_array(&env, &FR_MODULUS));
        if root >= r || context >= r || nullifiers.iter().any(|n| n >= r) {
            return Err(Error::BadInputs);
        }

        // 1. The proof: public inputs in the circuit's order.
        let inputs = vec![
            &env,
            root.clone(),
            nullifiers.get_unchecked(0),
            nullifiers.get_unchecked(1),
            U256::from_u128(&env, threshold as u128),
            context.clone(),
        ];
        if !verify(&env, &proof, &inputs) {
            return Err(Error::InvalidProof);
        }

        // 2. The pool: the root is one of its roots, and no proven note is spent.
        let known: bool = env.invoke_contract(&pool, &Symbol::new(&env, "is_known_root"), vec![&env, root.clone().into_val(&env)]);
        if !known {
            return Err(Error::UnknownRoot);
        }
        for n in nullifiers.iter() {
            if n != zero && spent(&env, &pool, &n) {
                return Err(Error::NoteSpent);
            }
        }

        let att = Attestation {
            pool: pool.clone(),
            root,
            threshold,
            nullifiers,
            ledger: env.ledger().sequence(),
            timestamp: env.ledger().timestamp(),
        };
        env.storage().persistent().set(&key, &att);
        env.storage().persistent().extend_ttl(&key, KEEP, KEEP);
        let count: u64 = env.storage().instance().get(&Key::Count).unwrap_or(0) + 1;
        env.storage().instance().set(&Key::Count, &count);
        env.storage().instance().extend_ttl(30 * DAY, 30 * DAY);
        Attested { context, pool, threshold }.publish(&env);
        Ok(att)
    }

    /// The attestation recorded for `context`, if any.
    pub fn get(env: Env, context: U256) -> Option<Attestation> {
        env.storage().persistent().get(&Key::Att(context))
    }

    /// Whether every note behind the attestation for `context` is still unspent now.
    pub fn still_unspent(env: Env, context: U256) -> bool {
        let Some(att): Option<Attestation> = env.storage().persistent().get(&Key::Att(context)) else {
            return false;
        };
        let zero = U256::from_u32(&env, 0);
        att.nullifiers.iter().all(|n| n == zero || !spent(&env, &att.pool, &n))
    }

    pub fn pools(env: Env) -> Vec<Address> {
        env.storage().instance().get(&Key::Pools).unwrap_or(vec![&env])
    }

    pub fn count(env: Env) -> u64 {
        env.storage().instance().get(&Key::Count).unwrap_or(0)
    }
}

fn spent(env: &Env, pool: &Address, n: &U256) -> bool {
    env.invoke_contract(pool, &Symbol::new(env, "is_spent"), vec![env, n.clone().into_val(env)])
}

/// Groth16 verification over BN254: e(-A, B) * e(alpha, beta) * e(vk_x, gamma) * e(C, delta) == 1.
fn verify(env: &Env, proof: &Proof, inputs: &Vec<U256>) -> bool {
    let bn = env.crypto().bn254();
    if inputs.len() as usize + 1 != vk::IC.len() {
        return false;
    }
    let mut acc = G1::from_bytes(BytesN::from_array(env, &vk::IC[0]));
    for (i, x) in inputs.iter().enumerate() {
        let ic = G1::from_bytes(BytesN::from_array(env, &vk::IC[i + 1]));
        acc = bn.g1_add(&acc, &bn.g1_mul(&ic, &Bn254Fr::from_u256(x)));
    }
    let a = G1::from_bytes(proof.a.clone());
    let g1 = vec![env, -a, G1::from_bytes(BytesN::from_array(env, &vk::ALPHA)), acc, G1::from_bytes(proof.c.clone())];
    let g2 = vec![
        env,
        G2::from_bytes(proof.b.clone()),
        G2::from_bytes(BytesN::from_array(env, &vk::BETA)),
        G2::from_bytes(BytesN::from_array(env, &vk::GAMMA)),
        G2::from_bytes(BytesN::from_array(env, &vk::DELTA)),
    ];
    bn.pairing_check(g1, g2)
}

#[cfg(test)]
mod test;
