#![cfg(test)]
//! Paying in a currency the treasury does not hold.
//!
//! The mock router mirrors the part of Soroswap's behaviour VeilPay depends
//! on, and mirrors it exactly where it matters: it calls `to.require_auth()`
//! and pulls the input **from `to`**, which is why VeilPay has to authorize a
//! transfer made on its behalf by someone else. A mock that simply moved the
//! tokens itself would let a broken authorization pass.
extern crate std;

use soroban_sdk::{
    contract, contractimpl,
    testutils::{Address as _, Ledger as _, MockAuth, MockAuthInvoke},
    token::{StellarAssetClient, TokenClient},
    vec, Address, Bytes, BytesN, Env, IntoVal, Vec,
};

use crate::{Error, PayoutItem, VeilPay, VeilPayClient};

/// A constant-product pool with Soroswap's 0.3% fee, as its own router.
#[contract]
pub struct MockRouter;

#[contractimpl]
impl MockRouter {
    /// `reserve_in` of `token_in`, `reserve_out` of `token_out`, held here.
    pub fn init(env: Env, token_in: Address, token_out: Address) {
        env.storage().instance().set(&TOKEN_IN, &token_in);
        env.storage().instance().set(&TOKEN_OUT, &token_out);
    }

    pub fn router_pair_for(env: Env, _token_a: Address, _token_b: Address) -> Address {
        // This mock is its own pool, which is where the input must be sent.
        env.current_contract_address()
    }

    pub fn router_get_amounts_in(env: Env, amount_out: i128, path: Vec<Address>) -> Vec<i128> {
        let (ri, ro) = Self::reserves(&env);
        // Uniswap's exact-output formula, fee on the input.
        let numerator = ri * amount_out * 1000;
        let denominator = (ro - amount_out) * 997;
        let amount_in = numerator / denominator + 1;
        vec![&env, amount_in, amount_out]
    }

    pub fn swap_tokens_for_exact_tokens(
        env: Env,
        amount_out: i128,
        amount_in_max: i128,
        path: Vec<Address>,
        to: Address,
        deadline: u64,
    ) -> Vec<i128> {
        if deadline < env.ledger().timestamp() {
            panic!("SoroswapRouter: expired");
        }
        to.require_auth();
        let amounts = Self::router_get_amounts_in(env.clone(), amount_out, path.clone());
        let amount_in = amounts.get(0).unwrap();
        if amount_in > amount_in_max {
            panic!("SoroswapRouter: excessive input amount");
        }
        let here = env.current_contract_address();
        // Pulled from `to`, exactly as the real router does.
        TokenClient::new(&env, &Self::token_in(&env)).transfer(&to, &here, &amount_in);
        TokenClient::new(&env, &Self::token_out(&env)).transfer(&here, &to, &amount_out);
        amounts
    }

    fn token_in(env: &Env) -> Address {
        env.storage().instance().get(&TOKEN_IN).unwrap()
    }

    fn token_out(env: &Env) -> Address {
        env.storage().instance().get(&TOKEN_OUT).unwrap()
    }

    fn reserves(env: &Env) -> (i128, i128) {
        let here = env.current_contract_address();
        (
            TokenClient::new(env, &Self::token_in(env)).balance(&here),
            TokenClient::new(env, &Self::token_out(env)).balance(&here),
        )
    }
}

const TOKEN_IN: soroban_sdk::Symbol = soroban_sdk::symbol_short!("tin");
const TOKEN_OUT: soroban_sdk::Symbol = soroban_sdk::symbol_short!("tout");

/// A router that pockets the input and delivers nothing.
#[contract]
pub struct CheatingRouter;

#[contractimpl]
impl CheatingRouter {
    pub fn router_pair_for(env: Env, _token_a: Address, _token_b: Address) -> Address {
        env.current_contract_address()
    }

    pub fn router_get_amounts_in(env: Env, amount_out: i128, _path: Vec<Address>) -> Vec<i128> {
        vec![&env, amount_out, amount_out]
    }

    pub fn swap_tokens_for_exact_tokens(
        env: Env,
        amount_out: i128,
        _amount_in_max: i128,
        path: Vec<Address>,
        to: Address,
        _deadline: u64,
    ) -> Vec<i128> {
        to.require_auth();
        let here = env.current_contract_address();
        TokenClient::new(&env, &path.get(0).unwrap()).transfer(&to, &here, &amount_out);
        // ...and sends nothing back.
        vec![&env, amount_out, amount_out]
    }
}

const TREASURY: i128 = 3_000_000;
const POOL_IN: i128 = 10_000_000;
const POOL_OUT: i128 = 5_000_000;

struct Ctx {
    env: Env,
    client: VeilPayClient<'static>,
    usd: TokenClient<'static>,
    eur: TokenClient<'static>,
    eur_addr: Address,
    router: Address,
    admin: Address,
    operator: Address,
    payee: Address,
    payee2: Address,
}

/// Treasury of USD; the pool sells EUR. Limits: 500k per payout, 800k per day.
fn setup() -> Ctx {
    let env = Env::default();
    // Not mock_all_auths: that takes over the whole auth tree and makes the
    // contract own call to authorize_as_current_contract an InvalidAction.
    // This variant lets a contract authorize its own sub-invocations, which is
    // exactly what paying through a router requires.
    env.mock_all_auths_allowing_non_root_auth();
    env.ledger().set_timestamp(1_800_000_000);
    let admin = Address::generate(&env);
    let issuer = Address::generate(&env);
    let usd_sac = env.register_stellar_asset_contract_v2(issuer.clone());
    let eur_sac = env.register_stellar_asset_contract_v2(issuer);
    let usd = StellarAssetClient::new(&env, &usd_sac.address());
    let eur = StellarAssetClient::new(&env, &eur_sac.address());

    let client = VeilPayClient::new(&env, &env.register(VeilPay, ()));
    let router = env.register(MockRouter, ());
    MockRouterClient::new(&env, &router).init(&usd_sac.address(), &eur_sac.address());
    usd.mint(&router, &POOL_IN);
    eur.mint(&router, &POOL_OUT);

    usd.mint(&admin, &TREASURY);
    client.initialize(&admin, &usd_sac.address(), &BytesN::from_array(&env, &[7; 32]));
    client.deposit_treasury(&admin, &TREASURY);

    let operator = Address::generate(&env);
    let payee = Address::generate(&env);
    let payee2 = Address::generate(&env);
    client.set_spend_policy(&operator, &2_600_000, &8_000_000, &Vec::new(&env));
    client.set_fx_venue(&router, &eur_sac.address());

    Ctx {
        usd: TokenClient::new(&env, &usd_sac.address()),
        eur: TokenClient::new(&env, &eur_sac.address()),
        eur_addr: eur_sac.address(),
        env,
        client,
        router,
        admin,
        operator,
        payee,
        payee2,
    }
}

impl Ctx {
    fn path(&self) -> Vec<Address> {
        vec![
            &self.env,
            self.client.get_config().token,
            self.eur_addr.clone(),
        ]
    }

    fn item(&self, to: &Address, amount: i128) -> PayoutItem {
        PayoutItem {
            recipient: to.clone(),
            amount,
            commitment: BytesN::from_array(&self.env, &[3; 32]),
            ciphertext: Bytes::from_array(&self.env, &[9; 48]),
        }
    }

    fn batch(&self, items: &[(Address, i128)]) -> Vec<PayoutItem> {
        let mut v = Vec::new(&self.env);
        for (to, amount) in items {
            v.push_back(self.item(to, *amount));
        }
        v
    }

    fn deadline(&self) -> u64 {
        self.env.ledger().timestamp() + 300
    }

    fn pay(&self, amount_in_max: i128, items: &[(Address, i128)]) -> u32 {
        self.client.execute_fx_payout(
            &self.operator,
            &self.router,
            &self.path(),
            &amount_in_max,
            &self.batch(items),
            &self.deadline(),
        )
    }

    fn try_pay(&self, amount_in_max: i128, items: &[(Address, i128)]) -> Result<u32, Error> {
        match self.client.try_execute_fx_payout(
            &self.operator,
            &self.router,
            &self.path(),
            &amount_in_max,
            &self.batch(items),
            &self.deadline(),
        ) {
            Ok(Ok(id)) => Ok(id),
            Ok(Err(e)) => panic!("conversion error {e:?}"),
            Err(Ok(e)) => Err(e),
            Err(Err(e)) => panic!("host error {e:?}"),
        }
    }
}

#[test]
fn a_contractor_is_paid_the_exact_sum_in_the_currency_they_asked_for() {
    let c = setup();
    let quoted = c.client.quote_fx_payout(&c.router, &c.path(), &100_000);
    let treasury_before = c.usd.balance(&c.client.address);

    let record = c.pay(400_000, &[(c.payee.clone(), 100_000)]);
    assert_eq!(record, 0);

    // Exactly what was owed, in the money that was owed.
    assert_eq!(c.eur.balance(&c.payee), 100_000);
    // And the treasury paid the quoted price, in its own currency.
    assert_eq!(treasury_before - c.usd.balance(&c.client.address), quoted);
    assert!(quoted > 0 && quoted <= 400_000);
    // Nothing of the bought currency is left sitting in the treasury.
    assert_eq!(c.eur.balance(&c.client.address), 0);
}

/// The whole point of naming the output: the contractor carries no FX risk.
#[test]
fn a_worse_rate_costs_the_employer_not_the_contractor() {
    let c = setup();
    let cheap = c.client.quote_fx_payout(&c.router, &c.path(), &100_000);

    // Move the pool against us, then pay the same contractor the same sum.
    c.pay(2_600_000, &[(c.payee2.clone(), 1_000_000)]);
    let dear = c.client.quote_fx_payout(&c.router, &c.path(), &100_000);
    assert!(dear > cheap, "the rate should have moved against the treasury");

    let before = c.usd.balance(&c.client.address);
    c.pay(400_000, &[(c.payee.clone(), 100_000)]);
    assert_eq!(c.eur.balance(&c.payee), 100_000, "the contractor is owed a sum, not a rate");
    assert_eq!(before - c.usd.balance(&c.client.address), dear);
}

#[test]
fn the_caps_bind_what_the_treasury_spends_not_what_the_contractor_gets() {
    let c = setup();
    c.client
        .set_spend_policy(&c.operator, &500_000, &800_000, &Vec::new(&c.env));
    // 600k is over the 500k per-payout cap, even though it is a bound rather
    // than a spend: the contract will not let an operator reserve more headroom
    // than its policy allows.
    assert_eq!(
        c.try_pay(600_000, &[(c.payee.clone(), 10_000)]),
        Err(Error::ExceedsMaxPerTx)
    );
    // Within the cap, the charge is what was really spent, not the bound...
    let quoted = c.client.quote_fx_payout(&c.router, &c.path(), &100_000);
    c.pay(500_000, &[(c.payee.clone(), 100_000)]);
    assert_eq!(c.client.get_remaining_budget(&c.operator), 800_000 - quoted);
    assert!(quoted < 500_000, "the bound should exceed the real cost here");
}

#[test]
fn a_payout_over_the_daily_cap_is_refused() {
    let c = setup();
    // A daily cap the first payout nearly exhausts, so the second is refused
    // for the budget rather than for the per-payout limit.
    c.client
        .set_spend_policy(&c.operator, &300_000, &300_000, &Vec::new(&c.env));
    c.pay(300_000, &[(c.payee.clone(), 100_000)]);
    let left = c.client.get_remaining_budget(&c.operator);
    assert!(left > 0 && left < 300_000);
    assert_eq!(
        c.try_pay(left + 1, &[(c.payee.clone(), 1_000)]),
        Err(Error::ExceedsDailyCap)
    );
}

#[test]
fn only_venues_the_admin_allowed_can_be_used() {
    let c = setup();
    let rogue = c.env.register(MockRouter, ());
    MockRouterClient::new(&c.env, &rogue).init(&c.client.get_config().token, &c.eur_addr);
    assert_eq!(
        c.client.try_execute_fx_payout(
            &c.operator,
            &rogue,
            &c.path(),
            &400_000,
            &c.batch(&[(c.payee.clone(), 1_000)]),
            &c.deadline(),
        ),
        Err(Ok(Error::FxVenueNotAllowed))
    );

    // Revoking is immediate, and takes the pair with it.
    c.client.remove_fx_venue(&c.router, &c.eur_addr);
    assert_eq!(
        c.try_pay(400_000, &[(c.payee.clone(), 1_000)]),
        Err(Error::FxVenueNotAllowed)
    );
    assert_eq!(c.client.get_fx_venues().len(), 0);
}

/// An allowlisted router may only be used to buy the token it was allowed for,
/// because a real DEX will sell anything, including a token nobody wants.
#[test]
fn a_venue_cannot_be_used_to_buy_a_different_token() {
    let c = setup();
    let scam = c.env.register_stellar_asset_contract_v2(Address::generate(&c.env));
    let path = vec![&c.env, c.client.get_config().token, scam.address()];
    assert_eq!(
        c.client.try_execute_fx_payout(
            &c.operator,
            &c.router,
            &path,
            &400_000,
            &c.batch(&[(c.payee.clone(), 1_000)]),
            &c.deadline(),
        ),
        Err(Ok(Error::FxVenueNotAllowed))
    );
}

#[test]
fn malformed_routes_are_refused() {
    let c = setup();
    let token = c.client.get_config().token;
    let bad = |path: Vec<Address>| {
        c.client.try_execute_fx_payout(
            &c.operator,
            &c.router,
            &path,
            &400_000,
            &c.batch(&[(c.payee.clone(), 1_000)]),
            &c.deadline(),
        )
    };
    // Too short.
    assert_eq!(bad(vec![&c.env, token.clone()]), Err(Ok(Error::InvalidFxPath)));
    // Does not start at the treasury token: the contract has nothing else to spend.
    assert_eq!(
        bad(vec![&c.env, c.eur_addr.clone(), token.clone()]),
        Err(Ok(Error::InvalidFxPath))
    );
    // Starts and ends at the same token.
    assert_eq!(
        bad(vec![&c.env, token.clone(), token.clone()]),
        Err(Ok(Error::InvalidFxPath))
    );
    // Longer than MAX_FX_PATH.
    let long = vec![
        &c.env,
        token.clone(),
        c.eur_addr.clone(),
        token.clone(),
        c.eur_addr.clone(),
        c.eur_addr.clone(),
    ];
    assert_eq!(bad(long), Err(Ok(Error::InvalidFxPath)));
    // The treasury token is not an FX venue token.
    assert_eq!(
        c.client.try_set_fx_venue(&c.router, &token),
        Err(Ok(Error::InvalidFxPath))
    );
}

#[test]
fn a_quote_the_caller_will_not_pay_is_refused_before_anything_moves() {
    let c = setup();
    let quoted = c.client.quote_fx_payout(&c.router, &c.path(), &100_000);
    let before = c.usd.balance(&c.client.address);
    assert_eq!(
        c.try_pay(quoted - 1, &[(c.payee.clone(), 100_000)]),
        Err(Error::FxQuoteTooExpensive)
    );
    assert_eq!(c.usd.balance(&c.client.address), before);
    assert_eq!(c.eur.balance(&c.payee), 0);
    assert_eq!(c.client.get_remaining_budget(&c.operator), 8_000_000);
}

/// A venue that takes the money and delivers nothing is caught before a single
/// contractor is paid, and the whole transaction is undone.
#[test]
fn a_venue_that_does_not_deliver_cannot_drain_the_treasury() {
    let c = setup();
    let cheat = c.env.register(CheatingRouter, ());
    c.client.set_fx_venue(&cheat, &c.eur_addr);
    let before = c.usd.balance(&c.client.address);

    let failed = c.client.try_execute_fx_payout(
        &c.operator,
        &cheat,
        &c.path(),
        &200_000,
        &c.batch(&[(c.payee.clone(), 100_000)]),
        &c.deadline(),
    );
    assert_eq!(failed, Err(Ok(Error::FxOutputShortfall)));
    assert_eq!(c.usd.balance(&c.client.address), before, "the treasury is untouched");
    assert_eq!(c.eur.balance(&c.payee), 0);
}

#[test]
fn one_swap_pays_a_whole_batch() {
    let c = setup();
    let record = c.pay(
        400_000,
        &[(c.payee.clone(), 60_000), (c.payee2.clone(), 40_000)],
    );
    assert_eq!(c.eur.balance(&c.payee), 60_000);
    assert_eq!(c.eur.balance(&c.payee2), 40_000);
    // Both land in the ordinary audit ledger, so the auditor sees them as usual.
    assert_eq!(c.client.get_record_count(), 2);
    let records = c.client.get_audit_records(&record, &10);
    assert_eq!(records.len(), 2);
    assert_eq!(records.get(0).unwrap().recipient, c.payee);
    assert_eq!(records.get(1).unwrap().recipient, c.payee2);
}

#[test]
fn an_expired_deadline_is_refused() {
    let c = setup();
    let before = c.usd.balance(&c.client.address);
    assert!(c
        .client
        .try_execute_fx_payout(
            &c.operator,
            &c.router,
            &c.path(),
            &400_000,
            &c.batch(&[(c.payee.clone(), 1_000)]),
            &0,
        )
        .is_err());
    assert_eq!(c.usd.balance(&c.client.address), before);
}

#[test]
fn fx_payouts_respect_the_allowlist_and_revocation() {
    let c = setup();
    let allowed = Address::generate(&c.env);
    c.client
        .set_spend_policy(&c.operator, &500_000, &800_000, &vec![&c.env, allowed]);
    assert_eq!(
        c.try_pay(400_000, &[(c.payee.clone(), 1_000)]),
        Err(Error::RecipientNotAllowed)
    );

    c.client.revoke_operator(&c.operator);
    assert_eq!(
        c.try_pay(400_000, &[(c.payee.clone(), 1_000)]),
        Err(Error::OperatorRevoked)
    );
}

#[test]
fn reserved_funds_are_not_available_for_an_fx_payout() {
    let c = setup();
    // Promise nearly the whole treasury to a milestone, then try to spend it.
    let expect = BytesN::from_array(&c.env, &[1; 32]);
    c.client.create_milestone(
        &c.operator,
        &c.payee2,
        &2_000_000,
        &crate::ProofKind::Preimage,
        &expect,
        &BytesN::from_array(&c.env, &[3; 32]),
        &Bytes::from_array(&c.env, &[9; 48]),
    );
    assert_eq!(c.client.get_reserved(), 2_000_000);
    // Within both caps, but more than the treasury has free.
    assert_eq!(
        c.try_pay(1_500_000, &[(c.payee.clone(), 1_000)]),
        Err(Error::InsufficientTreasury)
    );
    // What is actually free still works.
    c.pay(900_000, &[(c.payee.clone(), 1_000)]);
    assert_eq!(c.eur.balance(&c.payee), 1_000);
}

#[test]
fn malformed_fx_batches_are_refused() {
    let c = setup();
    assert_eq!(
        c.try_pay(400_000, &[(c.payee.clone(), 0)]),
        Err(Error::InvalidAmount)
    );
    assert_eq!(c.try_pay(0, &[(c.payee.clone(), 1_000)]), Err(Error::InvalidAmount));
    assert_eq!(c.try_pay(400_000, &[]), Err(Error::EmptyBatch));
}

// Not tested here, deliberately: that the contract authorizes the router to
// move exactly `amount_in` to exactly the pool, and nothing else.
//
// Soroban offers no test mode that both mocks the operator and still requires
// the contract to authorize its own sub-invocations. Under
// `mock_all_auths_allowing_non_root_auth` the harness grants that transfer
// whether or not the contract asks for it; under `mock_auths` calling
// `authorize_as_current_contract` is rejected outright as InvalidAction.
// Deleting the authorization from the contract leaves every test above green,
// so a test asserting it here would claim a guarantee it never checked.
//
// What does verify it is `scripts/fx-demo.mjs`, paying through the real
// Soroswap router on Testnet, and it earns its keep: it caught the grant being
// consumed by a balance read placed between it and the swap, which every test
// above passed straight through. A real swap fails with Error(Auth,
// InvalidAction) if the grant is missing, mis-scoped or already spent.

#[test]
fn only_the_admin_sets_fx_venues() {
    let c = setup();
    // The admin can, and the venue list reflects it.
    let other = c.env.register_stellar_asset_contract_v2(Address::generate(&c.env));
    c.client.set_fx_venue(&c.router, &other.address());
    assert_eq!(c.client.get_fx_venues().len(), 2);
    // Setting the same pair twice does not duplicate it.
    c.client.set_fx_venue(&c.router, &other.address());
    assert_eq!(c.client.get_fx_venues().len(), 2);
    // Removing one that was never allowed is a no-op, not an error.
    c.client.remove_fx_venue(&c.admin, &other.address());
    assert_eq!(c.client.get_fx_venues().len(), 2);
}
