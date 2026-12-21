#![cfg(test)]
//! Sealed batches, the solvency reserve and stealth claims.
extern crate std;

use ed25519_dalek::{Signer, SigningKey};
use soroban_sdk::{
    testutils::{Address as _, Ledger as _},
    token::{StellarAssetClient, TokenClient},
    Address, Bytes, BytesN, Env, Vec,
};

use crate::{Error, PayoutItem, SealedSlot, VeilPay, VeilPayClient, CLAIM_WINDOW_SECS};

const START: u64 = 1_800_000_000;
const FUNDS: i128 = 1_000_000;

struct Ctx {
    env: Env,
    client: VeilPayClient<'static>,
    token: TokenClient<'static>,
    admin: Address,
    operator: Address,
}

/// Limits: 1000 per batch, 2500 per rolling day. Treasury: FUNDS.
fn setup() -> Ctx {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(START);
    let admin = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(Address::generate(&env));
    StellarAssetClient::new(&env, &sac.address()).mint(&admin, &FUNDS);
    let client = VeilPayClient::new(&env, &env.register(VeilPay, ()));
    let operator = Address::generate(&env);
    client.initialize(&admin, &sac.address(), &BytesN::from_array(&env, &[7; 32]));
    client.deposit_treasury(&admin, &FUNDS);
    client.set_spend_policy(&operator, &1000, &2500, &Vec::new(&env));
    Ctx {
        token: TokenClient::new(&env, &sac.address()),
        env,
        client,
        admin,
        operator,
    }
}

/// What a claim link carries: the claim key's secret, the amount and the salt.
struct Link {
    key: SigningKey,
    amount: i128,
    salt: BytesN<32>,
}

impl Ctx {
    fn commitment(&self, amount: i128, salt: &BytesN<32>) -> BytesN<32> {
        let mut pre = Bytes::from_slice(&self.env, b"veilpay-claim-v1");
        pre.extend_from_array(&amount.to_be_bytes());
        pre.append(&Bytes::from(salt.clone()));
        self.env.crypto().sha256(&pre).to_bytes()
    }

    fn slot(&self, amount: i128, seed: u8) -> (SealedSlot, Link) {
        let key = SigningKey::from_bytes(&[seed; 32]);
        let salt = BytesN::from_array(&self.env, &[seed.wrapping_add(100); 32]);
        let slot = SealedSlot {
            commitment: self.commitment(amount, &salt),
            claim_key: BytesN::from_array(&self.env, &key.verifying_key().to_bytes()),
            ciphertext: Bytes::from_array(&self.env, &[seed; 48]),
        };
        (slot, Link { key, amount, salt })
    }

    fn batch(&self, amounts: &[i128], total: i128) -> (u32, std::vec::Vec<Link>) {
        let mut slots = Vec::new(&self.env);
        let mut links = std::vec::Vec::new();
        for (i, a) in amounts.iter().enumerate() {
            let (s, l) = self.slot(*a, i as u8 + 1);
            slots.push_back(s);
            links.push(l);
        }
        (
            self.client
                .create_sealed_batch(&self.operator, &total, &slots),
            links,
        )
    }

    fn sign(&self, slot_id: u32, to: &Address, link: &Link) -> BytesN<64> {
        let digest = self.client.get_claim_digest(&slot_id, to);
        BytesN::from_array(&self.env, &link.key.sign(&digest.to_array()).to_bytes())
    }

    fn claim(&self, slot_id: u32, to: &Address, link: &Link) -> Result<(), Error> {
        let sig = self.sign(slot_id, to, link);
        match self
            .client
            .try_claim(&slot_id, to, &link.amount, &link.salt, &sig)
        {
            Ok(Ok(())) => Ok(()),
            Ok(Err(e)) => panic!("conversion error {e:?}"),
            Err(Ok(e)) => Err(e),
            Err(Err(e)) => panic!("host error {e:?}"),
        }
    }
}

#[test]
fn sealed_batch_reserves_total_and_claims_pay_fresh_addresses() {
    let c = setup();
    let (batch_id, links) = c.batch(&[300, 200], 500);
    assert_eq!(batch_id, 0);
    assert_eq!(c.client.get_reserved(), 500);
    // No money moves until someone claims.
    assert_eq!(c.token.balance(&c.client.address), FUNDS);

    let fresh = Address::generate(&c.env);
    c.claim(0, &fresh, &links[0]).unwrap();
    assert_eq!(c.token.balance(&fresh), 300);
    assert_eq!(c.client.get_reserved(), 200);
    let b = c.client.get_sealed_batch(&0);
    assert_eq!((b.remaining, b.claimed_count, b.slot_count), (200, 1, 2));
    assert!(c.client.get_slot(&0).claimed);
    assert!(!c.client.get_slot(&1).claimed);
}

#[test]
fn a_slot_can_be_claimed_only_once() {
    let c = setup();
    let (_, links) = c.batch(&[300], 300);
    let to = Address::generate(&c.env);
    c.claim(0, &to, &links[0]).unwrap();
    assert_eq!(c.claim(0, &to, &links[0]), Err(Error::AlreadyClaimed));
}

#[test]
fn claiming_a_different_amount_is_refused() {
    let c = setup();
    let (_, mut links) = c.batch(&[300], 300);
    links[0].amount = 301;
    assert_eq!(
        c.claim(0, &Address::generate(&c.env), &links[0]),
        Err(Error::InvalidClaim)
    );
}

#[test]
fn a_signature_for_one_destination_cannot_be_redirected() {
    let c = setup();
    let (_, links) = c.batch(&[300], 300);
    let intended = Address::generate(&c.env);
    let thief = Address::generate(&c.env);
    let sig = c.sign(0, &intended, &links[0]);
    // Signature check traps, so the call fails as a host error.
    assert!(c
        .client
        .try_claim(&0, &thief, &links[0].amount, &links[0].salt, &sig)
        .is_err());
    assert_eq!(c.token.balance(&thief), 0);
    c.claim(0, &intended, &links[0]).unwrap();
}

#[test]
fn a_wrong_claim_key_is_refused() {
    let c = setup();
    let (_, links) = c.batch(&[300], 300);
    let forged = Link {
        key: SigningKey::from_bytes(&[99; 32]),
        amount: 300,
        salt: links[0].salt.clone(),
    };
    let to = Address::generate(&c.env);
    let sig = c.sign(0, &to, &forged);
    assert!(c
        .client
        .try_claim(&0, &to, &300, &forged.salt, &sig)
        .is_err());
}

#[test]
fn sealed_totals_count_against_the_operator_caps() {
    let c = setup();
    let (s, _) = c.slot(1001, 1);
    let slots = Vec::from_array(&c.env, [s]);
    assert_eq!(
        c.client.try_create_sealed_batch(&c.operator, &1001, &slots),
        Err(Ok(Error::ExceedsMaxPerTx))
    );
    c.batch(&[1000], 1000);
    c.batch(&[1000], 1000);
    let (s, _) = c.slot(600, 3);
    let slots = Vec::from_array(&c.env, [s]);
    assert_eq!(
        c.client.try_create_sealed_batch(&c.operator, &600, &slots),
        Err(Ok(Error::ExceedsDailyCap))
    );
}

#[test]
fn a_revoked_operator_cannot_create_sealed_batches() {
    let c = setup();
    c.client.revoke_operator(&c.operator);
    let (s, _) = c.slot(10, 1);
    let slots = Vec::from_array(&c.env, [s]);
    assert_eq!(
        c.client.try_create_sealed_batch(&c.operator, &10, &slots),
        Err(Ok(Error::OperatorRevoked))
    );
}

#[test]
fn reserved_funds_cannot_be_withdrawn_or_spent_twice() {
    let c = setup();
    c.batch(&[700], 700);
    assert_eq!(
        c.client.try_withdraw_treasury(&c.admin, &FUNDS),
        Err(Ok(Error::InsufficientTreasury))
    );
    c.client.withdraw_treasury(&c.admin, &(FUNDS - 700));
    // Only the reserved 700 is left, and it belongs to the claim.
    let item = PayoutItem {
        recipient: Address::generate(&c.env),
        amount: 1,
        commitment: BytesN::from_array(&c.env, &[1; 32]),
        ciphertext: Bytes::from_array(&c.env, &[1; 8]),
    };
    assert_eq!(
        c.client
            .try_execute_confidential_payout(&c.operator, &Vec::from_array(&c.env, [item])),
        Err(Ok(Error::InsufficientTreasury))
    );
    let (s, _) = c.slot(1, 9);
    let slots = Vec::from_array(&c.env, [s]);
    assert_eq!(
        c.client.try_create_sealed_batch(&c.operator, &1, &slots),
        Err(Ok(Error::InsufficientTreasury))
    );
}

#[test]
fn an_over_committed_batch_can_never_pay_more_than_its_total() {
    let c = setup();
    // Slots promise 800 but the batch only reserves 500.
    let (_, links) = c.batch(&[400, 400], 500);
    c.claim(0, &Address::generate(&c.env), &links[0]).unwrap();
    assert_eq!(
        c.claim(1, &Address::generate(&c.env), &links[1]),
        Err(Error::ClaimExceedsBatch)
    );
    assert_eq!(c.client.get_reserved(), 100);
    assert_eq!(c.token.balance(&c.client.address), FUNDS - 400);
}

#[test]
fn expired_batches_release_unclaimed_funds_to_the_admin_only_after_the_window() {
    let c = setup();
    let (_, links) = c.batch(&[300, 200], 500);
    c.claim(0, &Address::generate(&c.env), &links[0]).unwrap();
    assert_eq!(
        c.client.try_close_expired_batch(&0),
        Err(Ok(Error::BatchNotExpired))
    );

    c.env.ledger().set_timestamp(START + CLAIM_WINDOW_SECS + 1);
    assert_eq!(
        c.claim(1, &Address::generate(&c.env), &links[1]),
        Err(Error::BatchExpired)
    );
    assert_eq!(c.client.close_expired_batch(&0), 200);
    assert_eq!(c.client.get_reserved(), 0);
    assert!(c.client.get_sealed_batch(&0).closed);
    c.client.withdraw_treasury(&c.admin, &(FUNDS - 300));
}

#[test]
fn pages_of_batches_and_slots_are_readable() {
    let c = setup();
    c.batch(&[10, 20, 30], 60);
    c.batch(&[5], 5);
    assert_eq!(c.client.get_batch_count(), 2);
    let page = c.client.get_sealed_batches(&0, &10);
    assert_eq!(page.len(), 2);
    assert_eq!(page.get(1).unwrap().first_slot, 3);
    assert_eq!(c.client.get_batch_slots(&0).len(), 3);
    assert_eq!(c.client.try_get_slot(&99), Err(Ok(Error::SlotNotFound)));
}
