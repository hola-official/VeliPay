#![cfg(test)]
//! Pay-on-proof milestones: money committed to a deliverable and released only
//! against a proof that it landed.
extern crate std;

use ed25519_dalek::{Signer, SigningKey};
use soroban_sdk::{
    testutils::{Address as _, Ledger as _},
    token::{StellarAssetClient, TokenClient},
    Address, Bytes, BytesN, Env, Vec,
};

use crate::{Error, ProofKind, VeilPay, VeilPayClient, MILESTONE_WINDOW_SECS};

const START: u64 = 1_800_000_000;
const FUNDS: i128 = 1_000_000;

struct Ctx {
    env: Env,
    client: VeilPayClient<'static>,
    token: TokenClient<'static>,
    admin: Address,
    operator: Address,
    payee: Address,
}

/// Limits: 1000 per milestone, 2500 per rolling day. Treasury: FUNDS.
fn setup() -> Ctx {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(START);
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
        token: TokenClient::new(&env, &sac.address()),
        env,
        client,
        admin,
        operator,
        payee,
    }
}

impl Ctx {
    fn cipher(&self) -> Bytes {
        Bytes::from_array(&self.env, &[9; 48])
    }

    fn commitment(&self) -> BytesN<32> {
        BytesN::from_array(&self.env, &[3; 32])
    }

    /// A milestone released by presenting `artifact`.
    fn preimage_milestone(&self, amount: i128, artifact: &[u8]) -> u32 {
        let expect = self
            .env
            .crypto()
            .sha256(&Bytes::from_slice(&self.env, artifact))
            .to_bytes();
        self.client.create_milestone(
            &self.operator,
            &self.payee,
            &amount,
            &ProofKind::Preimage,
            &expect,
            &self.commitment(),
            &self.cipher(),
        )
    }

    /// A milestone released by `attestor`'s signature.
    fn attested_milestone(&self, amount: i128, attestor: &SigningKey) -> u32 {
        let expect = BytesN::from_array(&self.env, &attestor.verifying_key().to_bytes());
        self.client.create_milestone(
            &self.operator,
            &self.payee,
            &amount,
            &ProofKind::Attestation,
            &expect,
            &self.commitment(),
            &self.cipher(),
        )
    }

    fn attest(&self, milestone_id: u32, artifact: &BytesN<32>, key: &SigningKey) -> BytesN<64> {
        let digest = self
            .client
            .get_attestation_digest(&milestone_id, artifact);
        BytesN::from_array(&self.env, &key.sign(&digest.to_array()).to_bytes())
    }

    fn settle_attested(
        &self,
        milestone_id: u32,
        artifact: &BytesN<32>,
        key: &SigningKey,
    ) -> Result<u32, Error> {
        let sig = self.attest(milestone_id, artifact, key);
        match self
            .client
            .try_settle_with_attestation(&milestone_id, artifact, &sig)
        {
            Ok(Ok(id)) => Ok(id),
            Ok(Err(e)) => panic!("conversion error {e:?}"),
            Err(Ok(e)) => Err(e),
            Err(Err(e)) => panic!("host error {e:?}"),
        }
    }

    fn settle_preimage(&self, milestone_id: u32, artifact: &[u8]) -> Result<u32, Error> {
        let bytes = Bytes::from_slice(&self.env, artifact);
        match self.client.try_settle_with_preimage(&milestone_id, &bytes) {
            Ok(Ok(id)) => Ok(id),
            Ok(Err(e)) => panic!("conversion error {e:?}"),
            Err(Ok(e)) => Err(e),
            Err(Err(e)) => panic!("host error {e:?}"),
        }
    }
}

#[test]
fn creating_a_milestone_reserves_the_money_but_pays_nobody() {
    let c = setup();
    let id = c.preimage_milestone(400, b"pr-1234-merged");
    assert_eq!(id, 0);
    assert_eq!(c.client.get_reserved(), 400);
    // Promising the money already spends the budget, before anyone is paid:
    // the funds are withheld from every other payout for the whole window.
    // Nothing refunds that charge, not even reclaiming an expired milestone,
    // or an operator could park money to dodge its daily cap.
    assert_eq!(c.client.get_remaining_budget(&c.operator), 2100);
    assert_eq!(c.token.balance(&c.payee), 0);
    assert_eq!(c.token.balance(&c.client.address), FUNDS);

    let m = c.client.get_milestone(&0);
    assert_eq!((m.amount, m.settled, m.closed), (400, false, false));
    assert_eq!(m.recipient, c.payee);
    assert_eq!(m.expires_at, START + MILESTONE_WINDOW_SECS);
    // Nothing about the proof is revealed before it arrives.
    assert_eq!(m.artifact, BytesN::from_array(&c.env, &[0; 32]));
}

#[test]
fn the_right_preimage_pays_the_recipient() {
    let c = setup();
    c.preimage_milestone(400, b"pr-1234-merged");
    let record = c.settle_preimage(0, b"pr-1234-merged").unwrap();

    assert_eq!(c.token.balance(&c.payee), 400);
    assert_eq!(c.client.get_reserved(), 0);
    let m = c.client.get_milestone(&0);
    assert!(m.settled);
    assert_eq!(m.record_id, record);
    // The artifact that released it is kept, so the payment ties to the work.
    assert_eq!(
        m.artifact,
        c.env.crypto()
            .sha256(&Bytes::from_slice(&c.env, b"pr-1234-merged"))
            .to_bytes()
    );
}

#[test]
fn a_wrong_preimage_pays_nothing() {
    let c = setup();
    c.preimage_milestone(400, b"pr-1234-merged");
    assert_eq!(
        c.settle_preimage(0, b"pr-9999-merged"),
        Err(Error::ProofRejected)
    );
    assert_eq!(c.token.balance(&c.payee), 0);
    assert_eq!(c.client.get_reserved(), 400);
    assert!(!c.client.get_milestone(&0).settled);
}

#[test]
fn a_milestone_settles_only_once() {
    let c = setup();
    c.preimage_milestone(400, b"artifact");
    c.settle_preimage(0, b"artifact").unwrap();
    assert_eq!(
        c.settle_preimage(0, b"artifact"),
        Err(Error::AlreadySettled)
    );
    assert_eq!(c.token.balance(&c.payee), 400);
}

#[test]
fn an_attestor_signature_releases_the_money() {
    let c = setup();
    let attestor = SigningKey::from_bytes(&[11; 32]);
    c.attested_milestone(250, &attestor);
    let artifact = BytesN::from_array(&c.env, &[0xab; 32]);
    c.settle_attested(0, &artifact, &attestor).unwrap();

    assert_eq!(c.token.balance(&c.payee), 250);
    assert_eq!(c.client.get_milestone(&0).artifact, artifact);
}

#[test]
fn a_signature_from_the_wrong_attestor_is_refused() {
    let c = setup();
    let attestor = SigningKey::from_bytes(&[11; 32]);
    let impostor = SigningKey::from_bytes(&[12; 32]);
    c.attested_milestone(250, &attestor);
    let artifact = BytesN::from_array(&c.env, &[0xab; 32]);
    // A bad signature traps in the host rather than returning a contract error,
    // so this goes through `try_` directly.
    let sig = c.attest(0, &artifact, &impostor);
    assert!(c
        .client
        .try_settle_with_attestation(&0, &artifact, &sig)
        .is_err());
    assert_eq!(c.token.balance(&c.payee), 0);
    assert!(!c.client.get_milestone(&0).settled);
    assert_eq!(c.client.get_reserved(), 250);
}

/// The attestation covers the artifact, so a signature for one deliverable
/// cannot release a milestone by presenting a different one.
#[test]
fn an_attestation_cannot_be_moved_to_another_artifact() {
    let c = setup();
    let attestor = SigningKey::from_bytes(&[11; 32]);
    c.attested_milestone(250, &attestor);
    let signed = BytesN::from_array(&c.env, &[0xab; 32]);
    let other = BytesN::from_array(&c.env, &[0xcd; 32]);
    let sig = c.attest(0, &signed, &attestor);
    assert!(c
        .client
        .try_settle_with_attestation(&0, &other, &sig)
        .is_err());
    assert_eq!(c.token.balance(&c.payee), 0);
}

/// And the digest names the milestone, so an attestation for one milestone
/// cannot release another — even for the same artifact and attestor.
#[test]
fn an_attestation_cannot_be_replayed_onto_another_milestone() {
    let c = setup();
    let attestor = SigningKey::from_bytes(&[11; 32]);
    c.attested_milestone(250, &attestor);
    c.attested_milestone(250, &attestor);
    let artifact = BytesN::from_array(&c.env, &[0xab; 32]);
    let sig_for_0 = c.attest(0, &artifact, &attestor);
    assert!(c
        .client
        .try_settle_with_attestation(&1, &artifact, &sig_for_0)
        .is_err());
    assert_eq!(c.token.balance(&c.payee), 0);
}

#[test]
fn the_two_proof_kinds_do_not_mix() {
    let c = setup();
    let attestor = SigningKey::from_bytes(&[11; 32]);
    c.attested_milestone(250, &attestor); // id 0
    c.preimage_milestone(250, b"artifact"); // id 1
    assert_eq!(
        c.settle_preimage(0, b"artifact"),
        Err(Error::WrongProofKind)
    );
    let artifact = BytesN::from_array(&c.env, &[0xab; 32]);
    assert_eq!(
        c.settle_attested(1, &artifact, &attestor),
        Err(Error::WrongProofKind)
    );
}

#[test]
fn milestones_are_held_to_the_operator_caps_and_the_allowlist() {
    let c = setup();
    let expect = BytesN::from_array(&c.env, &[1; 32]);
    // Over the per-payout cap.
    assert_eq!(
        c.client.try_create_milestone(
            &c.operator,
            &c.payee,
            &1001,
            &ProofKind::Preimage,
            &expect,
            &c.commitment(),
            &c.cipher(),
        ),
        Err(Ok(Error::ExceedsMaxPerTx))
    );
    // Reserving eats the rolling budget even though nothing has been paid yet.
    c.preimage_milestone(1000, b"a");
    c.preimage_milestone(1000, b"b");
    assert_eq!(
        c.client.try_create_milestone(
            &c.operator,
            &c.payee,
            &600,
            &ProofKind::Preimage,
            &expect,
            &c.commitment(),
            &c.cipher(),
        ),
        Err(Ok(Error::ExceedsDailyCap))
    );
    assert_eq!(c.client.get_remaining_budget(&c.operator), 500);

    // And the allowlist applies, because a milestone names its recipient.
    let allowed = Address::generate(&c.env);
    c.client
        .set_spend_policy(&c.operator, &1000, &5000, &Vec::from_array(&c.env, [allowed.clone()]));
    assert_eq!(
        c.client.try_create_milestone(
            &c.operator,
            &c.payee,
            &10,
            &ProofKind::Preimage,
            &expect,
            &c.commitment(),
            &c.cipher(),
        ),
        Err(Ok(Error::RecipientNotAllowed))
    );
}

#[test]
fn a_revoked_operator_cannot_commit_more_money() {
    let c = setup();
    c.client.revoke_operator(&c.operator);
    let expect = BytesN::from_array(&c.env, &[1; 32]);
    assert_eq!(
        c.client.try_create_milestone(
            &c.operator,
            &c.payee,
            &10,
            &ProofKind::Preimage,
            &expect,
            &c.commitment(),
            &c.cipher(),
        ),
        Err(Ok(Error::OperatorRevoked))
    );
}

/// Milestone money is promised, so it is subject to the same solvency rule as
/// an unclaimed claim link: the admin cannot withdraw it and no other payout
/// can spend it.
#[test]
fn reserved_milestone_funds_cannot_be_withdrawn_or_spent_twice() {
    let c = setup();
    c.preimage_milestone(700, b"artifact");
    assert_eq!(
        c.client.try_withdraw_treasury(&c.admin, &FUNDS),
        Err(Ok(Error::InsufficientTreasury))
    );
    c.client.withdraw_treasury(&c.admin, &(FUNDS - 700));
    let expect = BytesN::from_array(&c.env, &[1; 32]);
    assert_eq!(
        c.client.try_create_milestone(
            &c.operator,
            &c.payee,
            &1,
            &ProofKind::Preimage,
            &expect,
            &c.commitment(),
            &c.cipher(),
        ),
        Err(Ok(Error::InsufficientTreasury))
    );
    // The promise is still payable in full.
    c.settle_preimage(0, b"artifact").unwrap();
    assert_eq!(c.token.balance(&c.payee), 700);
    assert_eq!(c.client.get_reserved(), 0);
}

#[test]
fn an_expired_milestone_stops_paying_and_the_admin_can_reclaim_it() {
    let c = setup();
    c.preimage_milestone(400, b"artifact");
    c.env
        .ledger()
        .set_timestamp(START + MILESTONE_WINDOW_SECS + 1);
    assert_eq!(
        c.settle_preimage(0, b"artifact"),
        Err(Error::MilestoneExpired)
    );
    assert_eq!(c.client.close_expired_milestone(&0), 400);
    assert_eq!(c.client.get_reserved(), 0);
    assert_eq!(c.token.balance(&c.payee), 0);
    // Closing twice is a no-op rather than a second release.
    assert_eq!(c.client.close_expired_milestone(&0), 0);
    assert_eq!(c.client.get_reserved(), 0);
}

#[test]
fn a_live_milestone_cannot_be_reclaimed_early() {
    let c = setup();
    c.preimage_milestone(400, b"artifact");
    assert_eq!(
        c.client.try_close_expired_milestone(&0),
        Err(Ok(Error::MilestoneNotExpired))
    );
    assert_eq!(c.client.get_reserved(), 400);
}

#[test]
fn a_settled_milestone_cannot_be_reclaimed() {
    let c = setup();
    c.preimage_milestone(400, b"artifact");
    c.settle_preimage(0, b"artifact").unwrap();
    c.env
        .ledger()
        .set_timestamp(START + MILESTONE_WINDOW_SECS + 1);
    // Returns 0 rather than handing the admin money already paid out.
    assert_eq!(c.client.close_expired_milestone(&0), 0);
    assert_eq!(c.token.balance(&c.payee), 400);
}

/// A settled milestone joins the ordinary audit ledger, so the auditor's
/// existing export covers it with no special case.
#[test]
fn settling_writes_one_audit_record() {
    let c = setup();
    c.preimage_milestone(400, b"artifact");
    assert_eq!(c.client.get_record_count(), 0);
    let record_id = c.settle_preimage(0, b"artifact").unwrap();
    assert_eq!(c.client.get_record_count(), 1);

    let records = c.client.get_audit_records(&0, &10);
    assert_eq!(records.len(), 1);
    let r = records.get(0).unwrap();
    assert_eq!(r.id, record_id);
    assert_eq!(r.recipient, c.payee);
    assert_eq!(r.commitment, c.commitment());
    assert_eq!(r.operator, c.operator);
}

#[test]
fn malformed_milestones_are_rejected() {
    let c = setup();
    let expect = BytesN::from_array(&c.env, &[1; 32]);
    let bad = |amount: i128, cipher: Bytes| {
        c.client.try_create_milestone(
            &c.operator,
            &c.payee,
            &amount,
            &ProofKind::Preimage,
            &expect,
            &c.commitment(),
            &cipher,
        )
    };
    assert_eq!(bad(0, c.cipher()), Err(Ok(Error::InvalidAmount)));
    assert_eq!(bad(-1, c.cipher()), Err(Ok(Error::InvalidAmount)));
    assert_eq!(
        bad(10, Bytes::new(&c.env)),
        Err(Ok(Error::InvalidCiphertext))
    );
    assert_eq!(
        bad(10, Bytes::from_array(&c.env, &[0; 1025])),
        Err(Ok(Error::InvalidCiphertext))
    );
    // An empty or oversized artifact is refused before any hashing.
    c.preimage_milestone(10, b"x");
    assert_eq!(c.settle_preimage(0, b""), Err(Error::InvalidArtifact));
    assert_eq!(
        c.settle_preimage(0, &[0u8; 129]),
        Err(Error::InvalidArtifact)
    );
}

#[test]
fn unknown_milestones_are_reported_not_guessed() {
    let c = setup();
    assert_eq!(
        c.client.try_get_milestone(&7),
        Err(Ok(Error::MilestoneNotFound))
    );
    assert_eq!(
        c.settle_preimage(7, b"artifact"),
        Err(Error::MilestoneNotFound)
    );
}

#[test]
fn milestones_paginate() {
    let c = setup();
    for i in 0..5u8 {
        c.preimage_milestone(10, &[i]);
    }
    assert_eq!(c.client.get_milestone_count(), 5);
    assert_eq!(c.client.get_milestones(&0, &2).len(), 2);
    assert_eq!(c.client.get_milestones(&3, &10).len(), 2);
    assert_eq!(c.client.get_milestones(&99, &10).len(), 0);
}
