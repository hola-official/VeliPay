#![cfg(test)]
//! The account is only worth having if it refuses everything but its own
//! signer's post-quantum signature, so that is what these check.
extern crate std;

use fips204::ml_dsa_65;
use fips204::traits::{SerDes, Signer as _};
use soroban_sdk::{
    testutils::cost_estimate::{InvocationResourceLimits, NetworkInvocationResourceLimits as _},
    Address, Bytes, BytesN, Env, IntoVal,
};

use crate::{Error, PqAccount, PqAccountClient, PqSignature, CONTEXT};

struct Ctx {
    env: Env,
    client: PqAccountClient<'static>,
    address: Address,
}

/// An account enrolled to one fresh ML-DSA-65 key.
fn setup() -> (Ctx, ml_dsa_65::PrivateKey, [u8; 1952]) {
    let env = Env::default();
    let address = env.register(PqAccount, ());
    let client = PqAccountClient::new(&env, &address);
    let (pk, sk) = ml_dsa_65::try_keygen().expect("keygen");
    let public_key = pk.into_bytes();
    client.init(&client.key_hash(&BytesN::from_array(&env, &public_key)));
    (
        Ctx {
            env,
            client,
            address,
        },
        sk,
        public_key,
    )
}

impl Ctx {
    /// Sign a payload the way the account expects, with its context string.
    fn sign(&self, payload: &[u8; 32], sk: &ml_dsa_65::PrivateKey, pk: &[u8; 1952], context: &[u8]) -> PqSignature {
        let sig = sk.try_sign(payload, context).expect("sign");
        PqSignature {
            public_key: BytesN::from_array(&self.env, pk),
            signature: BytesN::from_array(&self.env, &sig),
        }
    }

    /// Run `__check_auth` as the host would, inside the account's own frame.
    fn check(&self, payload: &[u8; 32], sig: &PqSignature) {
        self.env.as_contract(&self.address, || {
            <PqAccount as soroban_sdk::auth::CustomAccountInterface>::__check_auth(
                self.env.clone(),
                self.env.crypto().sha256(&Bytes::from_array(&self.env, payload)),
                sig.clone(),
                soroban_sdk::Vec::new(&self.env),
            )
        })
        .expect("auth");
    }
}

/// The payload the host would build is a `Hash<32>`, which we cannot forge from
/// a test; hashing our own bytes gives us one of the same shape and means the
/// signature covers exactly what `__check_auth` verifies.
fn payload_of(env: &Env, bytes: &[u8; 32]) -> [u8; 32] {
    env.crypto()
        .sha256(&Bytes::from_array(env, bytes))
        .to_bytes()
        .to_array()
}

#[test]
fn the_enrolled_signer_authorises() {
    let (c, sk, pk) = setup();
    let payload = payload_of(&c.env, &[1; 32]);
    let sig = c.sign(&payload, &sk, &pk, CONTEXT);

    c.check(&[1; 32], &sig);
}

#[test]
fn another_key_does_not_authorise() {
    let (c, _, _) = setup();
    let (other_pk_key, other_sk) = ml_dsa_65::try_keygen().expect("keygen");
    let other_pk = other_pk_key.into_bytes();
    let payload = payload_of(&c.env, &[1; 32]);
    // Valid, just not this account's signer.
    let sig = c.sign(&payload, &other_sk, &other_pk, CONTEXT);

    let got = c.env.as_contract(&c.address, || {
        <PqAccount as soroban_sdk::auth::CustomAccountInterface>::__check_auth(
            c.env.clone(),
            c.env.crypto().sha256(&Bytes::from_array(&c.env, &[1; 32])),
            sig,
            soroban_sdk::Vec::new(&c.env),
        )
    });

    assert_eq!(got, Err(Error::WrongSigner));
}

#[test]
#[should_panic]
fn a_forged_signature_does_not_authorise() {
    let (c, sk, pk) = setup();
    let payload = payload_of(&c.env, &[1; 32]);
    let mut sig = c.sign(&payload, &sk, &pk, CONTEXT);
    let mut raw = sig.signature.to_array();
    raw[0] ^= 1;
    sig.signature = BytesN::from_array(&c.env, &raw);

    c.check(&[1; 32], &sig);
}

/// A signature over a different invocation must not authorise this one, which
/// is the whole purpose of signing the payload rather than a constant.
#[test]
#[should_panic]
fn a_signature_for_another_payload_does_not_authorise() {
    let (c, sk, pk) = setup();
    let other = payload_of(&c.env, &[2; 32]);
    let sig = c.sign(&other, &sk, &pk, CONTEXT);

    c.check(&[1; 32], &sig);
}

/// The signer's own signature, made under another project's context string,
/// is not an authorisation here.
#[test]
#[should_panic]
fn a_signature_from_another_project_does_not_authorise() {
    let (c, sk, pk) = setup();
    let payload = payload_of(&c.env, &[1; 32]);
    let sig = c.sign(&payload, &sk, &pk, b"manatee-wallet/v1");

    c.check(&[1; 32], &sig);
}

/// The signer is set once. Otherwise anyone could re-key the account by calling
/// `init` again, and the address would mean nothing.
#[test]
fn the_signer_cannot_be_replaced() {
    let (c, _, _) = setup();
    let (other, _) = ml_dsa_65::try_keygen().expect("keygen");
    let _ = other;

    let got = c
        .client
        .try_init(&BytesN::from_array(&c.env, &[9; 32]));

    assert_eq!(got, Err(Ok(Error::AlreadyInitialized)));
}

#[test]
fn an_uninitialised_account_authorises_nothing() {
    let env = Env::default();
    let address = env.register(PqAccount, ());
    let (pk_key, sk) = ml_dsa_65::try_keygen().expect("keygen");
    let pk = pk_key.into_bytes();
    let payload = payload_of(&env, &[1; 32]);
    let sig = PqSignature {
        public_key: BytesN::from_array(&env, &pk),
        signature: BytesN::from_array(&env, &sk.try_sign(&payload, CONTEXT).expect("sign")),
    };

    let got = env.as_contract(&address, || {
        <PqAccount as soroban_sdk::auth::CustomAccountInterface>::__check_auth(
            env.clone(),
            env.crypto().sha256(&Bytes::from_array(&env, &[1; 32])),
            sig,
            soroban_sdk::Vec::new(&env),
        )
    });

    assert_eq!(got, Err(Error::NotInitialized));
}

/// An ML-DSA key is 1952 bytes and a signature 3309, so the question for a real
/// account is whether authorising a call fits in a transaction at all.
#[test]
fn authorising_fits_mainnet_resource_limits() {
    let (c, sk, pk) = setup();
    let payload = payload_of(&c.env, &[1; 32]);
    let sig = c.sign(&payload, &sk, &pk, CONTEXT);

    c.env
        .cost_estimate()
        .enforce_resource_limits(InvocationResourceLimits::mainnet());
    c.check(&[1; 32], &sig);

    std::println!(
        "ML-DSA-65 __check_auth: {} CPU instructions",
        c.env.cost_estimate().resources().instructions
    );
}

/// `key_hash` is what an enroller commits to, so it has to be plain SHA-256 of
/// the key and nothing cleverer.
#[test]
fn the_published_key_hash_is_sha256_of_the_key() {
    let (c, _, pk) = setup();
    let key = BytesN::from_array(&c.env, &pk);

    let published = c.client.key_hash(&key);

    assert_eq!(
        published,
        c.env.crypto().sha256(&Bytes::from(key)).to_bytes()
    );
    assert_eq!(published, c.client.signer_hash());
    let _: soroban_sdk::Val = published.into_val(&c.env);
}
