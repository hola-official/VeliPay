//! Pedersen commitments to payout amounts, on BN254 G1.
//!
//! A sealed slot stores `C = amount·G + blinding·H` instead of the amount. Two
//! properties matter:
//!
//! * **Hiding.** With a uniformly random blinding, `C` reveals nothing about the
//!   amount, so the salary split in a sealed batch stays private.
//! * **Binding, and homomorphic.** `Σ Cᵢ = (Σ amountᵢ)·G + (Σ blindingᵢ)·H`, so
//!   the contract can check that the hidden amounts sum to the batch's public
//!   total using only curve additions and one multi-scalar multiplication. The
//!   employer publishes `R = Σ blindingᵢ` to open the sum. Forging a different
//!   set of amounts with the same sum would require knowing `logG(H)`.
//!
//! The same commitment is opened at claim time, so the amounts proven to sum to
//! the total are exactly the amounts that can be claimed — see `verify_opening`.

use soroban_sdk::{
    crypto::bn254::{Bn254Fr, Bn254G1Affine},
    vec, BytesN, Env, Vec,
};

/// The standard BN254 G1 generator, (1, 2).
const G: [u8; 64] = [
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x01,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x02,
];

/// The blinding generator. Derived by try-and-increment from
/// `sha256("veilpay/pedersen/H/v1" || 0u32be)`, which lands on the curve at the
/// very first counter. Nothing up our sleeve: because `H` comes out of a hash
/// rather than out of `G`, nobody knows `logG(H)`, which is what makes the
/// commitment binding. Reproduce it with `node scripts/derive-pedersen-h.mjs`;
/// `h_matches_the_published_derivation` pins the bytes.
const H: [u8; 64] = [
    0x09, 0xb1, 0xd5, 0xbf, 0x53, 0x04, 0x08, 0x7d, 0x0c, 0xbb, 0x5a, 0x71, 0x29, 0x39, 0xa7, 0x68,
    0x14, 0x63, 0x87, 0x01, 0x90, 0xbf, 0xba, 0x62, 0x71, 0x95, 0x98, 0xc3, 0x40, 0x1c, 0x51, 0x06,
    0x07, 0x76, 0x71, 0x29, 0xa5, 0x8c, 0x47, 0x9e, 0x63, 0x24, 0xde, 0x0b, 0xdf, 0x59, 0xbe, 0x3e,
    0xdc, 0x55, 0xaf, 0x10, 0xb7, 0xaf, 0x95, 0x38, 0xf2, 0x70, 0x94, 0xcf, 0xee, 0xc7, 0x1d, 0x39,
];

pub fn generator(env: &Env) -> Bn254G1Affine {
    Bn254G1Affine::from_bytes(BytesN::from_array(env, &G))
}

pub fn blinding_generator(env: &Env) -> Bn254G1Affine {
    Bn254G1Affine::from_bytes(BytesN::from_array(env, &H))
}

/// A non-negative amount as a scalar. Amounts are `i128` and callers reject
/// non-positive ones, so the value always fits the low 16 bytes.
pub fn amount_scalar(env: &Env, amount: i128) -> Bn254Fr {
    let mut be = [0u8; 32];
    be[16..].copy_from_slice(&amount.to_be_bytes());
    Bn254Fr::from_bytes(BytesN::from_array(env, &be))
}

/// A blinding factor as a scalar. The host reduces values at or above the
/// scalar modulus, so any 32 bytes are accepted.
pub fn blinding_scalar(blinding: &BytesN<32>) -> Bn254Fr {
    Bn254Fr::from_bytes(blinding.clone())
}

/// `amount·G + blinding·H`.
pub fn commit(env: &Env, amount: i128, blinding: &BytesN<32>) -> Bn254G1Affine {
    let points = vec![env, generator(env), blinding_generator(env)];
    let scalars = vec![
        env,
        amount_scalar(env, amount),
        blinding_scalar(blinding),
    ];
    env.crypto().bn254().g1_msm(points, scalars)
}

/// Whether `commitment` opens to exactly this amount and blinding. Used at claim
/// time, so a claimant cannot name an amount the employer did not commit to.
pub fn verify_opening(
    env: &Env,
    commitment: &BytesN<64>,
    amount: i128,
    blinding: &BytesN<32>,
) -> bool {
    commit(env, amount, blinding).to_bytes() == *commitment
}

/// Whether the commitments sum to `total` under the published blinding sum, i.e.
/// `Σ commitments == total·G + blinding_sum·H`.
///
/// Rejects any commitment that is not a curve point, so a malformed batch fails
/// here rather than inside a later host call.
pub fn verify_sum(
    env: &Env,
    commitments: &Vec<BytesN<64>>,
    total: i128,
    blinding_sum: &BytesN<32>,
) -> bool {
    let bn = env.crypto().bn254();
    let mut iter = commitments.iter();
    let first = match iter.next() {
        Some(c) => Bn254G1Affine::from_bytes(c),
        None => return false,
    };
    if !bn.g1_is_on_curve(&first) {
        return false;
    }
    let mut sum = first;
    for c in iter {
        let point = Bn254G1Affine::from_bytes(c);
        if !bn.g1_is_on_curve(&point) {
            return false;
        }
        sum = bn.g1_add(&sum, &point);
    }
    sum.to_bytes() == commit(env, total, blinding_sum).to_bytes()
}
