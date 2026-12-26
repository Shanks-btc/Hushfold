pragma circom 2.2.2;
// Test helper: computes a note's root and nullifier the way the pool does, so
// tests can build valid proofs of funds over notes they make up.
include "../spp/merkleProof.circom";
include "../spp/poseidon2/poseidon2_hash.circom";
include "../spp/keypair.circom";

template Helper(levels) {
    signal input amount;
    signal input privateKey;
    signal input blinding;
    signal input pathIndices;
    signal input pathElements[levels];
    signal output root;
    signal output nullifier;
    component k = Keypair();
    k.privateKey <== privateKey;
    component c = Poseidon2(3);
    c.inputs[0] <== amount; c.inputs[1] <== k.publicKey; c.inputs[2] <== blinding; c.domainSeparation <== 0x01;
    component s = Signature();
    s.privateKey <== privateKey; s.commitment <== c.out; s.merklePath <== pathIndices;
    component n = Poseidon2(3);
    n.inputs[0] <== c.out; n.inputs[1] <== pathIndices; n.inputs[2] <== s.out; n.domainSeparation <== 0x02;
    nullifier <== n.out;
    component t = MerkleProof(levels);
    t.leaf <== c.out; t.pathIndices <== pathIndices;
    for (var i = 0; i < levels; i++) t.pathElements[i] <== pathElements[i];
    root <== t.root;
}
component main = Helper(20);
