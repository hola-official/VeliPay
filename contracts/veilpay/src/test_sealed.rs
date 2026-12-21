#![cfg(test)]
//! Sealed batches, the solvency reserve and stealth claims.
extern crate std;

use ed25519_dalek::{Signer, SigningKey};
use soroban_sdk::{
    testutils::{
        cost_estimate::{InvocationResourceLimits, NetworkInvocationResourceLimits},
        Address as _, Ledger as _,
    },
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

/// What a claim link carries: the claim key's secret, the amount and the
/// commitment's blinding factor.
struct Link {
    key: SigningKey,
    amount: i128,
    blinding: BytesN<32>,
}

impl Ctx {
    /// Blinding factors are kept small here so that a batch's blinding sum is
    /// plain `u128` addition; real ones are 32 random bytes.
    fn blinding(&self, value: u128) -> BytesN<32> {
        let mut be = [0u8; 32];
        be[16..].copy_from_slice(&value.to_be_bytes());
        BytesN::from_array(&self.env, &be)
    }

    fn commitment(&self, amount: i128, blinding: &BytesN<32>) -> BytesN<64> {
        crate::pedersen::commit(&self.env, amount, blinding).to_bytes()
    }

    fn slot(&self, amount: i128, seed: u8) -> (SealedSlot, Link) {
        let key = SigningKey::from_bytes(&[seed; 32]);
        let blinding = self.blinding(Self::blinding_value(seed));
        let slot = SealedSlot {
            commitment: self.commitment(amount, &blinding),
            claim_key: BytesN::from_array(&self.env, &key.verifying_key().to_bytes()),
            ciphertext: Bytes::from_array(&self.env, &[seed; 48]),
        };
        (
            slot,
            Link {
                key,
                amount,
                blinding,
            },
        )
    }

    fn blinding_value(seed: u8) -> u128 {
        // Distinct per slot, and small enough that sums never reach the scalar
        // modulus.
        1_000_000 + seed as u128
    }

    fn batch(&self, amounts: &[i128], total: i128) -> (u32, std::vec::Vec<Link>) {
        let (slots, links, blinding_sum) = self.slots(amounts);
        (
            self.client
                .create_sealed_batch(&self.operator, &total, &slots, &blinding_sum),
            links,
        )
    }

    /// Slots for these amounts, plus the matching blinding sum.
    fn slots(&self, amounts: &[i128]) -> (Vec<SealedSlot>, std::vec::Vec<Link>, BytesN<32>) {
        let mut slots = Vec::new(&self.env);
        let mut links = std::vec::Vec::new();
        let mut sum: u128 = 0;
        for (i, a) in amounts.iter().enumerate() {
            let seed = i as u8 + 1;
            let (s, l) = self.slot(*a, seed);
            slots.push_back(s);
            links.push(l);
            sum += Self::blinding_value(seed);
        }
        (slots, links, self.blinding(sum))
    }

    fn sign(&self, slot_id: u32, to: &Address, link: &Link) -> BytesN<64> {
        let digest = self.client.get_claim_digest(&slot_id, to);
        BytesN::from_array(&self.env, &link.key.sign(&digest.to_array()).to_bytes())
    }

    fn claim(&self, slot_id: u32, to: &Address, link: &Link) -> Result<(), Error> {
        let sig = self.sign(slot_id, to, link);
        match self
            .client
            .try_claim(&slot_id, to, &link.amount, &link.blinding, &sig)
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
        .try_claim(&0, &thief, &links[0].amount, &links[0].blinding, &sig)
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
        blinding: links[0].blinding.clone(),
    };
    let to = Address::generate(&c.env);
    let sig = c.sign(0, &to, &forged);
    assert!(c
        .client
        .try_claim(&0, &to, &300, &forged.blinding, &sig)
        .is_err());
}

#[test]
fn sealed_totals_count_against_the_operator_caps() {
    let c = setup();
    let (slots, _, bsum) = c.slots(&[1001]);
    assert_eq!(
        c.client
            .try_create_sealed_batch(&c.operator, &1001, &slots, &bsum),
        Err(Ok(Error::ExceedsMaxPerTx))
    );
    c.batch(&[1000], 1000);
    c.batch(&[1000], 1000);
    let (slots, _, bsum) = c.slots(&[600]);
    assert_eq!(
        c.client
            .try_create_sealed_batch(&c.operator, &600, &slots, &bsum),
        Err(Ok(Error::ExceedsDailyCap))
    );
}

#[test]
fn a_revoked_operator_cannot_create_sealed_batches() {
    let c = setup();
    c.client.revoke_operator(&c.operator);
    let (slots, _, bsum) = c.slots(&[10]);
    assert_eq!(
        c.client
            .try_create_sealed_batch(&c.operator, &10, &slots, &bsum),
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
    let (slots, _, bsum) = c.slots(&[1]);
    assert_eq!(
        c.client
            .try_create_sealed_batch(&c.operator, &1, &slots, &bsum),
        Err(Ok(Error::InsufficientTreasury))
    );
}

/// The point of the commitment sum check: a batch whose hidden amounts promise
/// more than its public total is refused outright. Before the check, such a
/// batch was accepted and the shortfall only surfaced when a late claimant hit
/// `ClaimExceedsBatch` — by which time earlier claimants had been paid in full
/// and no recipient could have known in advance.
#[test]
fn a_batch_promising_more_than_its_total_is_refused() {
    let c = setup();
    // Slots promise 800; the batch declares 500.
    let (slots, _, bsum) = c.slots(&[400, 400]);
    assert_eq!(
        c.client
            .try_create_sealed_batch(&c.operator, &500, &slots, &bsum),
        Err(Ok(Error::BatchNotBalanced))
    );
    assert_eq!(c.client.get_reserved(), 0);
    assert_eq!(c.client.get_batch_count(), 0);
    assert_eq!(c.token.balance(&c.client.address), FUNDS);
}

/// The mirror case: a batch that reserves more than it hands out would strand
/// treasury in `Reserved` until the window expired.
#[test]
fn a_batch_reserving_more_than_it_pays_out_is_refused() {
    let c = setup();
    let (slots, _, bsum) = c.slots(&[100, 100]);
    assert_eq!(
        c.client
            .try_create_sealed_batch(&c.operator, &500, &slots, &bsum),
        Err(Ok(Error::BatchNotBalanced))
    );
}

/// The blinding sum is what opens the commitment sum, so a wrong one is as
/// fatal as a wrong amount: an employer cannot publish a sum they cannot open.
#[test]
fn a_wrong_blinding_sum_is_refused() {
    let c = setup();
    let (slots, _, _) = c.slots(&[300, 200]);
    assert_eq!(
        c.client
            .try_create_sealed_batch(&c.operator, &500, &slots, &c.blinding(42)),
        Err(Ok(Error::BatchNotBalanced))
    );
}

/// Garbage in a commitment field must be rejected by the contract, not passed
/// into a host call that traps.
#[test]
fn a_commitment_that_is_not_a_curve_point_is_refused() {
    let c = setup();
    let (mut slots, _, bsum) = c.slots(&[500]);
    let mut bad = slots.get(0).unwrap();
    bad.commitment = BytesN::from_array(&c.env, &[9; 64]);
    slots.set(0, bad);
    assert_eq!(
        c.client
            .try_create_sealed_batch(&c.operator, &500, &slots, &bsum),
        Err(Ok(Error::BatchNotBalanced))
    );
}

/// Anyone can repeat the solvency check against stored state, rather than
/// trusting that it ran at creation time.
#[test]
fn an_accepted_batch_still_verifies_from_stored_state() {
    let c = setup();
    let (batch_id, _) = c.batch(&[300, 150, 50], 500);
    assert!(c.client.verify_batch_sum(&batch_id));
    let b = c.client.get_sealed_batch(&batch_id);
    assert_eq!(b.total, 500);
    // The blinding sum is kept so the check is reproducible off-chain too.
    assert_eq!(b.blinding_sum, c.blinding(3_000_006));
}

/// What makes the sum check work at all: commitments add.
#[test]
fn commitments_are_additively_homomorphic() {
    let c = setup();
    let sum = crate::pedersen::commit(&c.env, 300, &c.blinding(11));
    let other = crate::pedersen::commit(&c.env, 200, &c.blinding(4));
    let added = c.env.crypto().bn254().g1_add(&sum, &other);
    assert_eq!(
        added.to_bytes(),
        c.client.commit_amount(&500, &c.blinding(15))
    );
}

/// The sum check does real curve arithmetic — one on-curve test and one
/// addition per slot, plus a two-point multi-scalar multiplication — so a
/// full-size batch has to stay inside the network's per-invocation limits, not
/// just inside the test harness's generous defaults.
#[test]
fn a_full_size_sealed_batch_fits_mainnet_resource_limits() {
    let c = setup();
    c.env
        .cost_estimate()
        .enforce_resource_limits(InvocationResourceLimits::mainnet());
    let amounts = [10i128; crate::MAX_BATCH as usize];
    let (slots, _, bsum) = c.slots(&amounts);
    let total: i128 = amounts.iter().sum();
    let id = c
        .client
        .create_sealed_batch(&c.operator, &total, &slots, &bsum);
    assert_eq!(c.client.get_sealed_batch(&id).slot_count, crate::MAX_BATCH);
    std::println!(
        "20-slot sealed batch: {} CPU instructions",
        c.env.cost_estimate().resources().instructions
    );
}

/// `H` must stay exactly what `scripts/derive-pedersen-h.mjs` publishes: the
/// commitment is only binding because nobody knows `logG(H)`, and an `H` that
/// someone derived from `G` would let an employer open a commitment to any
/// amount they liked. Pins the bytes against an accidental edit and confirms
/// the point is on the curve.
#[test]
fn h_matches_the_published_derivation() {
    let c = setup();
    let h = crate::pedersen::blinding_generator(&c.env);
    let mut expected = [0u8; 64];
    // sha256("veilpay/pedersen/H/v1" || 0u32be), mapped by try-and-increment.
    expected[..32].copy_from_slice(&hex32(
        "09b1d5bf5304087d0cbb5a712939a7681463870190bfba62719598c3401c5106",
    ));
    expected[32..].copy_from_slice(&hex32(
        "07767129a58c479e6324de0bdf59be3edc55af10b7af9538f27094cfeec71d39",
    ));
    assert_eq!(h.to_bytes(), BytesN::from_array(&c.env, &expected));
    assert!(c.env.crypto().bn254().g1_is_on_curve(&h));
    // And it is not the standard generator.
    assert_ne!(
        h.to_bytes(),
        crate::pedersen::generator(&c.env).to_bytes()
    );
}

fn hex32(s: &str) -> [u8; 32] {
    let bytes = s.as_bytes();
    let mut out = [0u8; 32];
    for (i, slot) in out.iter_mut().enumerate() {
        let hi = (bytes[i * 2] as char).to_digit(16).unwrap() as u8;
        let lo = (bytes[i * 2 + 1] as char).to_digit(16).unwrap() as u8;
        *slot = (hi << 4) | lo;
    }
    out
}

/// The amount stays hidden: the same amount under different blindings gives
/// unrelated commitments, so nobody can match a commitment to a salary.
#[test]
fn the_same_amount_commits_differently_under_different_blindings() {
    let c = setup();
    assert_ne!(
        c.client.commit_amount(&300, &c.blinding(1)),
        c.client.commit_amount(&300, &c.blinding(2))
    );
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
