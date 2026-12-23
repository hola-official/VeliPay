#![cfg(test)]
//! Post-quantum attestations: releasing a milestone on an ML-DSA-65 signature.
//!
//! ML-DSA is the lattice signature scheme NIST standardised in FIPS 204, and
//! Protocol 30 (CAP-87) lets a contract verify one through the host. The point
//! of using it here is narrow and worth stating: a milestone attestor signs a
//! promise that releases money, and that key may sit in a CI system for years.
//! Everything else about the flow is unchanged -- the recipient is still fixed
//! at creation, so the proof still cannot redirect the payment.
//!
//! The signatures in these tests are real: `fips204` is a pure-Rust FIPS 204
//! implementation, used as a dev-dependency so the test signs exactly what the
//! host verifies, rather than a fixture that could drift from it.
extern crate std;

use ed25519_dalek::SigningKey;
use fips204::ml_dsa_65;
use fips204::traits::{SerDes, Signer as _};
use soroban_sdk::{
    testutils::{
        cost_estimate::{InvocationResourceLimits, NetworkInvocationResourceLimits as _},
        Address as _,
    },
    token::StellarAssetClient,
    Address, Bytes, BytesN, Env, Vec,
};

use crate::{Error, ProofKind, VeilPay, VeilPayClient};

const FUNDS: i128 = 1_000_000;
/// Must match `ML_DSA_CONTEXT` in `lib.rs`. A signature made with any other
/// context is not a VeilPay attestation and must not verify as one.
const CONTEXT: &[u8] = b"veilpay-mldsa-v1";

struct Ctx {
    env: Env,
    client: VeilPayClient<'static>,
    operator: Address,
    payee: Address,
}

fn setup() -> Ctx {
    let env = Env::default();
    env.mock_all_auths();
    let admin = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(Address::generate(&env));
    StellarAssetClient::new(&env, &sac.address()).mint(&admin, &FUNDS);
    let client = VeilPayClient::new(&env, &env.register(VeilPay, ()));
    let operator = Address::generate(&env);
    let payee = Address::generate(&env);
    client.initialize(&admin, &sac.address(), &BytesN::from_array(&env, &[7; 32]));
    client.deposit_treasury(&admin, &FUNDS);
    client.set_spend_policy(&operator, &1000, &2500, &Vec::new(&env));
    Ctx {
        env,
        client,
        operator,
        payee,
    }
}

/// An ML-DSA-65 attestor keypair, as the 1952-byte verifying key the host wants
/// plus the private key to sign with.
fn attestor() -> (ml_dsa_65::PrivateKey, [u8; 1952]) {
    let (pk, sk) = ml_dsa_65::try_keygen().expect("keygen");
    (sk, pk.into_bytes())
}

impl Ctx {
    fn artifact(&self) -> BytesN<32> {
        BytesN::from_array(&self.env, &[42; 32])
    }

    /// A milestone that only this attestor's post-quantum signature releases.
    fn ml_dsa_milestone(&self, amount: i128, public_key: &[u8; 1952]) -> u32 {
        let expect = self
            .client
            .ml_dsa_key_hash(&BytesN::from_array(&self.env, public_key));
        self.client.create_milestone(
            &self.operator,
            &self.payee,
            &amount,
            &ProofKind::MlDsaAttestation,
            &expect,
            &BytesN::from_array(&self.env, &[3; 32]),
            &Bytes::from_array(&self.env, &[9; 48]),
        )
    }

    /// Sign the digest the contract will rebuild, with the context it will use.
    fn sign(
        &self,
        milestone_id: u32,
        artifact: &BytesN<32>,
        sk: &ml_dsa_65::PrivateKey,
        context: &[u8],
    ) -> BytesN<3309> {
        let digest = self.client.get_attestation_digest(&milestone_id, artifact);
        let sig = sk.try_sign(&digest.to_array(), context).expect("sign");
        BytesN::from_array(&self.env, &sig)
    }
}

/// The whole point: a real ML-DSA-65 signature over the contract's own digest
/// releases the money, and the recipient is paid.
#[test]
fn a_post_quantum_attestation_releases_a_milestone() {
    let c = setup();
    let (sk, pk) = attestor();
    let id = c.ml_dsa_milestone(500, &pk);
    let artifact = c.artifact();
    let sig = c.sign(id, &artifact, &sk, CONTEXT);

    let record = c.client.settle_with_ml_dsa_attestation(
        &id,
        &artifact,
        &BytesN::from_array(&c.env, &pk),
        &sig,
    );

    assert_eq!(c.client.get_milestone(&id).settled, true);
    assert_eq!(c.client.get_record_count(), record + 1);
}

/// A key that hashes to something else is the wrong attestor, and is refused
/// before any verification is attempted.
#[test]
fn another_attestors_key_is_refused() {
    let c = setup();
    let (_, pk) = attestor();
    let (other_sk, other_pk) = attestor();
    let id = c.ml_dsa_milestone(500, &pk);
    let artifact = c.artifact();
    // A perfectly valid signature -- by the wrong attestor.
    let sig = c.sign(id, &artifact, &other_sk, CONTEXT);

    let got = c.client.try_settle_with_ml_dsa_attestation(
        &id,
        &artifact,
        &BytesN::from_array(&c.env, &other_pk),
        &sig,
    );

    assert_eq!(got, Err(Ok(Error::MlDsaKeyMismatch)));
    assert_eq!(c.client.get_milestone(&id).settled, false);
}

/// Presenting the committed key with a signature that is not its own fails in
/// the host, which traps rather than returning.
#[test]
#[should_panic]
fn a_forged_signature_is_refused() {
    let c = setup();
    let (sk, pk) = attestor();
    let id = c.ml_dsa_milestone(500, &pk);
    let artifact = c.artifact();
    let mut sig = c.sign(id, &artifact, &sk, CONTEXT).to_array();
    sig[0] ^= 1;

    c.client.settle_with_ml_dsa_attestation(
        &id,
        &artifact,
        &BytesN::from_array(&c.env, &pk),
        &BytesN::from_array(&c.env, &sig),
    );
}

/// The context string is load-bearing. A signature the attestor made for
/// another project, over these very bytes, is not an attestation here.
#[test]
#[should_panic]
fn a_signature_made_for_another_context_is_refused() {
    let c = setup();
    let (sk, pk) = attestor();
    let id = c.ml_dsa_milestone(500, &pk);
    let artifact = c.artifact();
    let sig = c.sign(id, &artifact, &sk, b"manatee-wallet/v1");

    c.client.settle_with_ml_dsa_attestation(
        &id,
        &artifact,
        &BytesN::from_array(&c.env, &pk),
        &sig,
    );
}

/// Signing a different artifact than the one presented proves nothing about
/// this one.
#[test]
#[should_panic]
fn a_signature_over_another_artifact_is_refused() {
    let c = setup();
    let (sk, pk) = attestor();
    let id = c.ml_dsa_milestone(500, &pk);
    let sig = c.sign(id, &BytesN::from_array(&c.env, &[7; 32]), &sk, CONTEXT);

    c.client.settle_with_ml_dsa_attestation(
        &id,
        &c.artifact(),
        &BytesN::from_array(&c.env, &pk),
        &sig,
    );
}

/// The schemes do not substitute for each other in either direction: an
/// employer who asked for post-quantum attestation gets it, and one who asked
/// for ed25519 cannot be settled by the newer path.
#[test]
fn the_two_attestation_schemes_do_not_substitute_for_each_other() {
    let c = setup();
    let (sk, pk) = attestor();
    let artifact = c.artifact();

    // ed25519 cannot settle a post-quantum milestone.
    let pq = c.ml_dsa_milestone(500, &pk);
    let ed = SigningKey::from_bytes(&[5; 32]);
    let got = c.client.try_settle_with_attestation(
        &pq,
        &artifact,
        &BytesN::from_array(&c.env, &[0; 64]),
    );
    assert_eq!(got, Err(Ok(Error::WrongProofKind)));

    // And the post-quantum path cannot settle an ed25519 milestone.
    let classic = c.client.create_milestone(
        &c.operator,
        &c.payee,
        &500,
        &ProofKind::Attestation,
        &BytesN::from_array(&c.env, &ed.verifying_key().to_bytes()),
        &BytesN::from_array(&c.env, &[3; 32]),
        &Bytes::from_array(&c.env, &[9; 48]),
    );
    let sig = c.sign(classic, &artifact, &sk, CONTEXT);
    let got = c.client.try_settle_with_ml_dsa_attestation(
        &classic,
        &artifact,
        &BytesN::from_array(&c.env, &pk),
        &sig,
    );
    assert_eq!(got, Err(Ok(Error::WrongProofKind)));
}

/// `ml_dsa_key_hash` exists so a caller can commit to exactly what the contract
/// will check. If it were not plain SHA-256 of the key, every client would have
/// to guess.
#[test]
fn the_published_key_hash_is_sha256_of_the_key() {
    let c = setup();
    let (_, pk) = attestor();
    let key = BytesN::from_array(&c.env, &pk);

    let published = c.client.ml_dsa_key_hash(&key);

    let expected = c.env.crypto().sha256(&Bytes::from(key)).to_bytes();
    assert_eq!(published, expected);
}

/// ML-DSA is far heavier than ed25519 -- a 1952-byte key and a 3309-byte
/// signature as arguments, and lattice arithmetic to verify -- so the question
/// is not whether it works but whether it fits. Enforces real mainnet limits
/// and prints the cost next to the ed25519 path for comparison.
#[test]
fn a_post_quantum_settlement_fits_mainnet_resource_limits() {
    let c = setup();
    let (sk, pk) = attestor();
    let id = c.ml_dsa_milestone(500, &pk);
    let artifact = c.artifact();
    let sig = c.sign(id, &artifact, &sk, CONTEXT);

    c.env
        .cost_estimate()
        .enforce_resource_limits(InvocationResourceLimits::mainnet());
    c.client.settle_with_ml_dsa_attestation(
        &id,
        &artifact,
        &BytesN::from_array(&c.env, &pk),
        &sig,
    );

    std::println!(
        "ML-DSA-65 milestone settlement: {} CPU instructions",
        c.env.cost_estimate().resources().instructions
    );
}
