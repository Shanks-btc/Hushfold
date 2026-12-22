//! Verification of Circle attestations, mirroring the CCTP V2
//! `MessageTransmitter`: `threshold` 65-byte ECDSA signatures over
//! keccak256(message), from enabled attesters, signers strictly increasing.
//!
//! The inbox only needs this on the recovery path, when someone called the
//! permissionless `CctpForwarder::mint_and_forward` directly and the USDC is
//! already sitting in the inbox. There the transmitter only tells us the nonce
//! was used, so the inbox must check for itself that the message it is about
//! to credit is the authentic one.
use soroban_sdk::{Address, Bytes, BytesN, Env};

use crate::{Error, TransmitterClient};

const SIG_LEN: u32 = 65;

pub fn verify(e: &Env, transmitter: &Address, message: &Bytes, attestation: &Bytes) -> Result<(), Error> {
    let t = TransmitterClient::new(e, transmitter);
    let threshold = t.get_signature_threshold().ok_or(Error::BadAttestation)?;
    if threshold == 0 || attestation.len() != threshold * SIG_LEN {
        return Err(Error::BadAttestation);
    }
    let digest = e.crypto().keccak256(message);
    let mut last = [0u8; 20];
    for i in 0..threshold {
        let sig = attestation.slice(i * SIG_LEN..(i + 1) * SIG_LEN);
        let mut rs = [0u8; 64];
        sig.slice(0..64).copy_into_slice(&mut rs);
        let v = sig.get_unchecked(64);
        let recovery_id = match v {
            27 | 28 => (v - 27) as u32,
            0 | 1 => v as u32,
            _ => return Err(Error::BadAttestation),
        };
        let pubkey = e
            .crypto()
            .secp256k1_recover(&digest, &BytesN::from_array(e, &rs), recovery_id);
        // Ethereum address = last 20 bytes of keccak256(uncompressed key without the 0x04 prefix).
        let key = Bytes::from(pubkey).slice(1..65);
        let hash = e.crypto().keccak256(&key).to_array();
        let mut signer = [0u8; 20];
        signer.copy_from_slice(&hash[12..32]);
        if signer <= last {
            return Err(Error::BadAttestation);
        }
        if !t.is_enabled_attester(&BytesN::from_array(e, &signer)) {
            return Err(Error::BadAttestation);
        }
        last = signer;
    }
    Ok(())
}
