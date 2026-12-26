pragma circom 2.2.2;

// Hushfold proof of funds.
//
// Proves that the prover owns up to two unspent notes in a Stellar Private
// Payments pool whose amounts add up to at least `threshold`, without revealing
// the amounts, the notes, their commitments or the owner's address.
//
// Public:  root (a pool Merkle root), nullifier[2] (each used note's nullifier, 0 for an
//          empty slot, so a verifier can check on chain that the notes are unspent),
//          threshold, contextHash (who the proof is for and a fresh nonce).
// Private: each note's amount, private key, blinding and Merkle path.
//
// Notes are opened exactly as the pool's own circuits open them (Poseidon2 commitment
// of amount, public key and blinding; nullifier from commitment, path and signature),
// using the pool's templates in ./spp (Apache-2.0, from NethermindEth/stellar-private-payments).

include "./spp/merkleProof.circom";
include "./spp/poseidon2/poseidon2_hash.circom";
include "./spp/keypair.circom";
include "circomlib/circuits/comparators.circom";
include "circomlib/circuits/bitify.circom";

template HushfoldFunds(levels, nNotes) {
    /** PUBLIC INPUTS **/
    signal input root;
    signal input nullifier[nNotes];
    signal input threshold;
    signal input contextHash;

    /** PRIVATE INPUTS **/
    signal input inAmount[nNotes];
    signal input inPrivateKey[nNotes];
    signal input inBlinding[nNotes];
    signal input inPathIndices[nNotes];
    signal input inPathElements[nNotes][levels];

    component amountBits[nNotes];
    component used[nNotes];
    component keypair[nNotes];
    component commitment[nNotes];
    component signature[nNotes];
    component nullifierHash[nNotes];
    component tree[nNotes];
    component rootCheck[nNotes];
    signal isUsed[nNotes];
    signal shownNullifier[nNotes];
    signal partial[nNotes + 1];
    partial[0] <== 0;

    for (var i = 0; i < nNotes; i++) {
        // Amounts are 64-bit, so the sum can't wrap the field.
        amountBits[i] = Num2Bits(64);
        amountBits[i].in <== inAmount[i];

        // A slot with amount 0 is empty: nothing about it is checked, and its nullifier must be 0.
        used[i] = IsZero();
        used[i].in <== inAmount[i];
        isUsed[i] <== 1 - used[i].out;

        keypair[i] = Keypair();
        keypair[i].privateKey <== inPrivateKey[i];

        commitment[i] = Poseidon2(3);
        commitment[i].inputs[0] <== inAmount[i];
        commitment[i].inputs[1] <== keypair[i].publicKey;
        commitment[i].inputs[2] <== inBlinding[i];
        commitment[i].domainSeparation <== 0x01;

        signature[i] = Signature();
        signature[i].privateKey <== inPrivateKey[i];
        signature[i].commitment <== commitment[i].out;
        signature[i].merklePath <== inPathIndices[i];

        nullifierHash[i] = Poseidon2(3);
        nullifierHash[i].inputs[0] <== commitment[i].out;
        nullifierHash[i].inputs[1] <== inPathIndices[i];
        nullifierHash[i].inputs[2] <== signature[i].out;
        nullifierHash[i].domainSeparation <== 0x02;
        shownNullifier[i] <== isUsed[i] * nullifierHash[i].out;
        nullifier[i] === shownNullifier[i];

        tree[i] = MerkleProof(levels);
        tree[i].leaf <== commitment[i].out;
        tree[i].pathIndices <== inPathIndices[i];
        for (var j = 0; j < levels; j++) {
            tree[i].pathElements[j] <== inPathElements[i][j];
        }
        rootCheck[i] = ForceEqualIfEnabled();
        rootCheck[i].enabled <== isUsed[i];
        rootCheck[i].in[0] <== root;
        rootCheck[i].in[1] <== tree[i].root;

        partial[i + 1] <== partial[i] + inAmount[i];
    }

    // The first slot must hold a note.
    isUsed[0] === 1;

    // Two used slots can't be the same note.
    component same = IsEqual();
    same.in[0] <== nullifier[0];
    same.in[1] <== nullifier[1];
    signal bothUsed <== isUsed[0] * isUsed[1];
    bothUsed * same.out === 0;

    // Sum of the amounts >= threshold.
    component thresholdBits = Num2Bits(64);
    thresholdBits.in <== threshold;
    component enough = GreaterEqThan(66);
    enough.in[0] <== partial[nNotes];
    enough.in[1] <== threshold;
    enough.out === 1;

    // Bind the context into the proof.
    signal contextSquare <== contextHash * contextHash;
}

component main {public [root, nullifier, threshold, contextHash]} = HushfoldFunds(20, 2);
