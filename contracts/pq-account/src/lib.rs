#![no_std]
//! A Stellar account whose signer is post-quantum.
//!
//! This is a contract account: it has a `C...` address, it can hold and spend
//! assets, and anything that calls `require_auth()` on it ends up in
//! `__check_auth` below. The only signature it accepts is ML-DSA-65, the
//! lattice scheme NIST standardised in FIPS 204, which Protocol 30 (CAP-87)
//! taught the host to verify.
//!
//! # Why VeilPay wants one
//!
//! VeilPay's operator is the address an AI agent or a payroll service spends
//! under, and `execute_confidential_payout` begins with `operator.require_auth()`.
//! Point that at one of these accounts and the agent's spending authority is
//! post-quantum, while the contract's spend caps and instant revocation go on
//! working exactly as before -- the contract does not know or care which scheme
//! authorised the call. The same holds for the admin, which is the key that
//! sets policy and can withdraw the treasury.
//!
//! # One signer, deliberately
//!
//! The account accepts an ML-DSA signature and nothing else. An account that
//! took *either* ML-DSA *or* ed25519 for the same action would be no safer than
//! ed25519: an attacker who can forge the weaker signature simply never touches
//! the stronger one. Adding a second scheme is therefore a decision about
//! requiring *both*, not about offering a choice, and this contract stays out
//! of that argument by having one signer.
//!
//! # Not audited
//!
//! Written for a hackathon. The verifier is as simple as it can be, but
//! read it before trusting money to it.

use soroban_sdk::{
    auth::{Context, CustomAccountInterface},
    contract, contracterror, contractimpl, contracttype,
    crypto::Hash,
    Bytes, BytesN, Env, Vec,
};

/// The domain separation string this account's signatures are made under.
///
/// FIPS 204 lets the signer choose up to 255 bytes of context, and every
/// project on Stellar chose differently, so a signature made for a Manatee
/// wallet or the ML-DSA Account example will not authorise anything here. That
/// is a feature: a signature is only valid for what it was made for.
const CONTEXT: &[u8] = b"veilpay-pq-account-v1";

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    /// `sha256` of the ML-DSA-65 verifying key.
    SignerHash,
}

/// What a caller presents to authorise an invocation.
///
/// The public key travels with every signature because the account stores only
/// its hash. A FIPS 204 ML-DSA-65 verifying key is 1952 bytes, which is far
/// more than account key material is meant to be, and hashing it is what the
/// ecosystem's other ML-DSA verifiers do for the same reason. Nothing is
/// weakened by it: a key that hashes to the stored value is the enrolled key.
#[contracttype]
#[derive(Clone)]
pub struct PqSignature {
    pub public_key: BytesN<1952>,
    pub signature: BytesN<3309>,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// `init` has already run. The signer is set once and never changes: an
    /// account that can be re-keyed by whoever calls it is not an account.
    AlreadyInitialized = 1,
    /// This account has no signer yet.
    NotInitialized = 2,
    /// The key presented is not the one this account was created with.
    WrongSigner = 3,
}

#[contract]
pub struct PqAccount;

#[contractimpl]
impl PqAccount {
    /// Enrol the one signer, by the hash of its ML-DSA-65 verifying key.
    ///
    /// Takes no auth because it can only ever run once, on an account that
    /// controls nothing until it does. Deploy and initialise in one
    /// transaction; an account left uninitialised is not yours.
    pub fn init(env: Env, signer_hash: BytesN<32>) -> Result<(), Error> {
        if env.storage().instance().has(&DataKey::SignerHash) {
            return Err(Error::AlreadyInitialized);
        }
        env.storage()
            .instance()
            .set(&DataKey::SignerHash, &signer_hash);
        Ok(())
    }

    /// The enrolled signer's key hash.
    pub fn signer_hash(env: Env) -> Result<BytesN<32>, Error> {
        env.storage()
            .instance()
            .get(&DataKey::SignerHash)
            .ok_or(Error::NotInitialized)
    }

    /// What to pass to `init`: the SHA-256 of a verifying key. Readable so the
    /// enroller commits to exactly what `__check_auth` will check.
    pub fn key_hash(env: Env, public_key: BytesN<1952>) -> BytesN<32> {
        env.crypto().sha256(&public_key.into()).to_bytes()
    }
}

#[contractimpl]
impl CustomAccountInterface for PqAccount {
    type Signature = PqSignature;
    type Error = Error;

    /// Soroban hands us the 32-byte payload it built for this invocation and
    /// whatever the caller passed as a signature. We check the key is ours and
    /// that it signed this payload; the host traps if it did not.
    ///
    /// `auth_contexts` is not inspected: this account authorises whatever its
    /// signer signed for, which is the behaviour of an ordinary keypair. Spend
    /// limits belong in the contract being called -- which, for VeilPay, is
    /// exactly where they are.
    fn __check_auth(
        env: Env,
        signature_payload: Hash<32>,
        signature: PqSignature,
        _auth_contexts: Vec<Context>,
    ) -> Result<(), Error> {
        let enrolled: BytesN<32> = env
            .storage()
            .instance()
            .get(&DataKey::SignerHash)
            .ok_or(Error::NotInitialized)?;

        let presented = env
            .crypto()
            .sha256(&signature.public_key.clone().into())
            .to_bytes();
        if presented != enrolled {
            return Err(Error::WrongSigner);
        }

        // Traps on a signature that does not verify.
        env.crypto().ml_dsa_65_verify(
            &signature.public_key,
            &Bytes::from(signature_payload.to_bytes()),
            &signature.signature,
            &Bytes::from_slice(&env, CONTEXT),
        );
        Ok(())
    }
}

mod test;
