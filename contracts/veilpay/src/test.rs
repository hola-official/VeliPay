#![cfg(test)]
extern crate std;

use soroban_sdk::{
    testutils::{Address as _, Events as _, Ledger as _, MockAuth, MockAuthInvoke},
    token::{StellarAssetClient, TokenClient},
    vec,
    xdr::{ContractEventBody, ScVal},
    Address, Bytes, BytesN, Env, IntoVal, Vec,
};

use crate::{Error, PayoutItem, VeilPay, VeilPayClient, MAX_BATCH, MAX_CIPHERTEXT_LEN};

const START: u64 = 1_800_000_000; // exactly on an hour boundary
const HOUR: u64 = 3600;
const FUNDS: i128 = 1_000_000;

struct Ctx {
    env: Env,
    client: VeilPayClient<'static>,
    token: TokenClient<'static>,
    admin: Address,
    operator: Address,
    alice: Address,
    bob: Address,
}

/// Initialized contract, funded treasury, operator limits 1000 per tx / 2500 per day.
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
        alice: Address::generate(&env),
        bob: Address::generate(&env),
        env,
        client,
        admin,
        operator,
    }
}

impl Ctx {
    fn item(&self, to: &Address, amount: i128, tag: u8) -> PayoutItem {
        PayoutItem {
            recipient: to.clone(),
            amount,
            commitment: BytesN::from_array(&self.env, &[tag; 32]),
            ciphertext: Bytes::from_array(&self.env, &[tag; 64]),
        }
    }
    fn try_pay(&self, amount: i128) -> Result<u32, Error> {
        self.try_batch(vec![&self.env, self.item(&self.alice, amount, 1)])
    }
    fn try_batch(&self, batch: Vec<PayoutItem>) -> Result<u32, Error> {
        match self
            .client
            .try_execute_confidential_payout(&self.operator, &batch)
        {
            Ok(id) => Ok(id.unwrap()),
            Err(e) => Err(e.unwrap()),
        }
    }
}

// --- initialization ---

#[test]
fn initialize_stores_config_and_runs_once() {
    let c = setup();
    let cfg = c.client.get_config();
    assert_eq!(cfg.admin, c.admin);
    assert_eq!(cfg.token, c.token.address);
    assert_eq!(cfg.auditor_key_version, 1);
    let again = c
        .client
        .try_initialize(&c.alice, &c.token.address, &cfg.auditor_pubkey);
    assert_eq!(again, Err(Ok(Error::AlreadyInitialized)));
}

#[test]
fn uninitialized_contract_rejects_calls() {
    let env = Env::default();
    env.mock_all_auths();
    let client = VeilPayClient::new(&env, &env.register(VeilPay, ()));
    let a = Address::generate(&env);
    assert_eq!(
        client.try_deposit_treasury(&a, &1),
        Err(Ok(Error::NotInitialized))
    );
    assert_eq!(
        client.try_revoke_operator(&a),
        Err(Ok(Error::NotInitialized))
    );
}

// --- payouts ---

#[test]
fn batch_payout_settles_and_records() {
    let c = setup();
    let batch = vec![&c.env, c.item(&c.alice, 600, 1), c.item(&c.bob, 400, 2)];
    assert_eq!(c.try_batch(batch), Ok(0));
    assert_eq!(c.token.balance(&c.alice), 600);
    assert_eq!(c.token.balance(&c.bob), 400);
    assert_eq!(c.token.balance(&c.client.address), FUNDS - 1000);
    assert_eq!(c.client.get_remaining_budget(&c.operator), 1500);

    let records = c.client.get_audit_records(&0, &10);
    assert_eq!(records.len(), 2);
    let second = records.get(1).unwrap();
    assert_eq!(second.id, 1);
    assert_eq!(second.operator, c.operator);
    assert_eq!(second.recipient, c.bob);
    assert_eq!(second.commitment, BytesN::from_array(&c.env, &[2; 32]));
    assert_eq!(second.ciphertext, Bytes::from_array(&c.env, &[2; 64]));
    assert_eq!(second.timestamp, START);
}

#[test]
fn max_per_tx_applies_to_the_batch_total() {
    let c = setup();
    assert_eq!(c.try_pay(1001), Err(Error::ExceedsMaxPerTx));
    let split = vec![&c.env, c.item(&c.alice, 600, 1), c.item(&c.alice, 401, 2)];
    assert_eq!(c.try_batch(split), Err(Error::ExceedsMaxPerTx));
    assert_eq!(c.token.balance(&c.alice), 0);
    assert_eq!(c.client.get_record_count(), 0);
    assert!(c.try_pay(1000).is_ok());
}

#[test]
fn daily_cap_is_enforced_across_payouts() {
    let c = setup();
    c.try_pay(1000).unwrap();
    c.try_pay(1000).unwrap();
    assert_eq!(c.try_pay(501), Err(Error::ExceedsDailyCap));
    assert!(c.try_pay(500).is_ok());
    assert_eq!(c.try_pay(1), Err(Error::ExceedsDailyCap));
    assert_eq!(c.client.get_remaining_budget(&c.operator), 0);
}

#[test]
fn budget_returns_after_24h() {
    let c = setup();
    c.try_pay(1000).unwrap();
    c.try_pay(1000).unwrap();
    c.try_pay(500).unwrap();
    c.env.ledger().set_timestamp(START + 24 * HOUR - 1);
    assert_eq!(c.try_pay(1), Err(Error::ExceedsDailyCap));
    c.env.ledger().set_timestamp(START + 25 * HOUR);
    assert_eq!(c.client.get_remaining_budget(&c.operator), 2500);
    assert!(c.try_pay(1000).is_ok());
}

/// A fixed window would allow 2x the cap around its reset. A rolling one must not.
#[test]
fn window_rolls_instead_of_resetting() {
    let c = setup();
    c.try_pay(500).unwrap();
    c.env.ledger().set_timestamp(START + 23 * HOUR);
    c.try_pay(1000).unwrap();
    c.try_pay(1000).unwrap();
    c.env.ledger().set_timestamp(START + 25 * HOUR);
    // Only the first 500 has aged out.
    assert_eq!(c.client.get_remaining_budget(&c.operator), 500);
    assert_eq!(c.try_pay(501), Err(Error::ExceedsDailyCap));
}

#[test]
fn changing_policy_does_not_erase_recent_spend() {
    let c = setup();
    c.try_pay(1000).unwrap();
    c.client.revoke_operator(&c.operator);
    c.client
        .set_spend_policy(&c.operator, &1000, &1200, &Vec::new(&c.env));
    assert_eq!(c.try_pay(201), Err(Error::ExceedsDailyCap));
    assert!(c.try_pay(200).is_ok());
}

#[test]
fn recipient_allowlist_is_enforced_atomically() {
    let c = setup();
    c.client
        .set_spend_policy(&c.operator, &1000, &2500, &vec![&c.env, c.alice.clone()]);
    let mixed = vec![&c.env, c.item(&c.alice, 10, 1), c.item(&c.bob, 10, 2)];
    assert_eq!(c.try_batch(mixed), Err(Error::RecipientNotAllowed));
    assert_eq!(c.token.balance(&c.alice), 0);
    assert!(c.try_pay(10).is_ok());
}

#[test]
fn malformed_batches_are_rejected() {
    let c = setup();
    assert_eq!(c.try_batch(Vec::new(&c.env)), Err(Error::EmptyBatch));
    assert_eq!(c.try_pay(0), Err(Error::InvalidAmount));
    assert_eq!(c.try_pay(-5), Err(Error::InvalidAmount));

    let mut big = Vec::new(&c.env);
    for _ in 0..=MAX_BATCH {
        big.push_back(c.item(&c.alice, 1, 1));
    }
    assert_eq!(c.try_batch(big), Err(Error::BatchTooLarge));

    let overflow = vec![
        &c.env,
        c.item(&c.alice, i128::MAX, 1),
        c.item(&c.alice, i128::MAX, 1),
    ];
    assert_eq!(c.try_batch(overflow), Err(Error::InvalidAmount));

    let mut item = c.item(&c.alice, 1, 1);
    item.ciphertext = Bytes::new(&c.env);
    assert_eq!(
        c.try_batch(vec![&c.env, item.clone()]),
        Err(Error::InvalidCiphertext)
    );
    item.ciphertext = Bytes::from_slice(&c.env, &std::vec![0u8; MAX_CIPHERTEXT_LEN as usize + 1]);
    assert_eq!(
        c.try_batch(vec![&c.env, item]),
        Err(Error::InvalidCiphertext)
    );
}

#[test]
fn full_size_batch_succeeds() {
    let c = setup();
    let mut batch = Vec::new(&c.env);
    for i in 0..MAX_BATCH {
        batch.push_back(c.item(&Address::generate(&c.env), 10, i as u8));
    }
    assert!(c.try_batch(batch).is_ok());
    assert_eq!(c.client.get_record_count(), MAX_BATCH);
}

// --- treasury ---

#[test]
fn treasury_deposit_and_withdraw() {
    let c = setup();
    assert_eq!(
        c.client.try_deposit_treasury(&c.admin, &0),
        Err(Ok(Error::InvalidAmount))
    );
    assert_eq!(
        c.client.try_withdraw_treasury(&c.bob, &(FUNDS + 1)),
        Err(Ok(Error::InsufficientTreasury))
    );
    c.client.withdraw_treasury(&c.bob, &(FUNDS - 100));
    assert_eq!(c.token.balance(&c.bob), FUNDS - 100);
    assert_eq!(c.try_pay(101), Err(Error::InsufficientTreasury));
}

// --- authorization ---

#[test]
fn revoked_and_unknown_operators_are_rejected() {
    let c = setup();
    c.client.revoke_operator(&c.operator);
    assert!(!c.client.get_policy(&c.operator).active);
    assert_eq!(c.client.get_remaining_budget(&c.operator), 0);
    assert_eq!(c.try_pay(1), Err(Error::OperatorRevoked));

    let stranger = Address::generate(&c.env);
    let batch = vec![&c.env, c.item(&c.alice, 1, 1)];
    assert_eq!(
        c.client.try_execute_confidential_payout(&stranger, &batch),
        Err(Ok(Error::PolicyNotFound))
    );
}

#[test]
fn every_privileged_call_needs_a_signature() {
    let c = setup();
    c.env.set_auths(&[]);
    let key = BytesN::from_array(&c.env, &[9; 32]);
    let batch = vec![&c.env, c.item(&c.alice, 1, 1)];
    let none = Vec::new(&c.env);
    assert!(c
        .client
        .try_set_spend_policy(&c.operator, &1, &1, &none)
        .is_err());
    assert!(c.client.try_revoke_operator(&c.operator).is_err());
    assert!(c.client.try_update_auditor_key(&key).is_err());
    assert!(c.client.try_withdraw_treasury(&c.bob, &1).is_err());
    assert!(c.client.try_deposit_treasury(&c.admin, &1).is_err());
    assert!(c
        .client
        .try_execute_confidential_payout(&c.operator, &batch)
        .is_err());
    assert_eq!(c.token.balance(&c.alice), 0);
    assert!(c.client.get_policy(&c.operator).active);
}

#[test]
fn operator_signature_cannot_perform_admin_actions() {
    let c = setup();
    let args = (
        c.operator.clone(),
        9999i128,
        9999i128,
        Vec::<Address>::new(&c.env),
    );
    let attempt = c
        .client
        .mock_auths(&[MockAuth {
            address: &c.operator,
            invoke: &MockAuthInvoke {
                contract: &c.client.address,
                fn_name: "set_spend_policy",
                args: args.clone().into_val(&c.env),
                sub_invokes: &[],
            },
        }])
        .try_set_spend_policy(&args.0, &args.1, &args.2, &args.3);
    assert!(attempt.is_err());
    assert_eq!(c.client.get_policy(&c.operator).max_per_tx, 1000);
}

#[test]
fn invalid_policies_are_rejected() {
    let c = setup();
    let none = Vec::new(&c.env);
    for (max, cap) in [(0, 10), (-1, 10), (11, 10)] {
        assert_eq!(
            c.client
                .try_set_spend_policy(&c.operator, &max, &cap, &none),
            Err(Ok(Error::InvalidPolicy))
        );
    }
}

// --- audit trail ---

#[test]
fn audit_records_paginate() {
    let c = setup();
    for i in 0..5u8 {
        let batch = vec![&c.env, c.item(&c.alice, 1, i)];
        assert_eq!(c.try_batch(batch), Ok(i as u32));
    }
    let page = c.client.get_audit_records(&3, &10);
    assert_eq!(page.len(), 2);
    assert_eq!(page.get(0).unwrap().id, 3);
    assert_eq!(c.client.get_audit_records(&0, &2).len(), 2);
    assert_eq!(c.client.get_audit_records(&5, &10).len(), 0);
    assert_eq!(c.client.get_audit_records(&u32::MAX, &u32::MAX).len(), 0);
}

#[test]
fn rotated_auditor_key_only_affects_new_records() {
    let c = setup();
    c.try_pay(1).unwrap();
    let key = BytesN::from_array(&c.env, &[9; 32]);
    c.client.update_auditor_key(&key);
    c.try_pay(1).unwrap();
    assert_eq!(c.client.get_config().auditor_pubkey, key);
    let records = c.client.get_audit_records(&0, &2);
    assert_eq!(records.get(0).unwrap().auditor_key_version, 1);
    assert_eq!(records.get(1).unwrap().auditor_key_version, 2);
}

/// Pins down the privacy boundary: VeilPay's own events carry no amount, but the
/// asset contract's transfer event does. If settlement moves to a confidential
/// token, the second assertion must flip.
#[test]
fn veilpay_events_hide_amount_but_sac_settlement_does_not() {
    let c = setup();
    c.try_pay(777).unwrap();
    let all = c.env.events().all();
    let has_amount = |addr: &Address| {
        let filtered = all.filter_by_contract(addr);
        assert!(!filtered.events().is_empty());
        filtered.events().iter().any(|e| {
            let ContractEventBody::V0(body) = &e.body;
            let is_amount = |v: &ScVal| matches!(v, ScVal::I128(p) if p.hi == 0 && p.lo == 777);
            let in_data = match &body.data {
                ScVal::Map(Some(m)) => m.iter().any(|kv| is_amount(&kv.val)),
                v => is_amount(v),
            };
            in_data || body.topics.iter().any(is_amount)
        })
    };
    assert!(!has_amount(&c.client.address));
    assert!(has_amount(&c.token.address));
}
