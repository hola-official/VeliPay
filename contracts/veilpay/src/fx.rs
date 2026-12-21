//! Paying in a currency the treasury does not hold.
//!
//! The treasury holds one asset. A contractor who wants another is owed an
//! *exact* amount of it, so the swap is quoted backwards: name the output, and
//! bound what the treasury may spend to get it. That bound is what the spend
//! policy is checked against, because it is the only figure denominated in the
//! money the employer actually holds.
//!
//! Venues are allowlisted by the admin as (router, token_out) pairs. The pair
//! matters, not just the router: a real DEX will happily sell a worthless
//! token, so "which venue" and "what may be bought there" have to be one
//! decision. Given that pair, the route in between cannot hurt us — the router
//! guarantees the output is exact and the input is at most the bound, whatever
//! path it takes.
use soroban_sdk::{contractclient, contracttype, Address, Env, Vec};

use crate::storage;

/// A DEX router the admin trusts, and the token it may be used to buy.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct FxVenue {
    pub router: Address,
    pub token_out: Address,
}

/// The part of Soroswap's router interface VeilPay uses.
///
/// Declared here rather than imported so the contract has no dependency on a
/// particular DEX: anything exposing these three functions can be allowlisted
/// as a venue. Soroswap's own functions return `Result<_, CombinedRouterError>`;
/// a failure arrives as a host error either way.
// Only `RouterClient`, generated from this trait, is ever called.
#[allow(dead_code)]
#[contractclient(name = "RouterClient")]
pub trait DexRouter {
    /// Buys exactly `amount_out`, spending at most `amount_in_max` of
    /// `path[0]`. Pulls the input from `to` and sends the output there.
    fn swap_tokens_for_exact_tokens(
        env: Env,
        amount_out: i128,
        amount_in_max: i128,
        path: Vec<Address>,
        to: Address,
        deadline: u64,
    ) -> Vec<i128>;

    /// What each hop costs to buy exactly `amount_out`. `[0]` is the input.
    fn router_get_amounts_in(env: Env, amount_out: i128, path: Vec<Address>) -> Vec<i128>;

    /// The pool the first hop trades against, which is where the input goes.
    fn router_pair_for(env: Env, token_a: Address, token_b: Address) -> Address;
}

pub fn venues(env: &Env) -> Vec<FxVenue> {
    storage::fx_venues(env)
}

pub fn is_allowed(env: &Env, router: &Address, token_out: &Address) -> bool {
    venues(env)
        .iter()
        .any(|v| &v.router == router && &v.token_out == token_out)
}

/// Adds a venue, or does nothing if it is already allowed.
pub fn allow(env: &Env, router: &Address, token_out: &Address) {
    if is_allowed(env, router, token_out) {
        return;
    }
    let mut list = venues(env);
    list.push_back(FxVenue {
        router: router.clone(),
        token_out: token_out.clone(),
    });
    storage::set_fx_venues(env, &list);
}

/// Removes a venue. Returns false if it was not allowed in the first place.
pub fn revoke(env: &Env, router: &Address, token_out: &Address) -> bool {
    let list = venues(env);
    let mut kept: Vec<FxVenue> = Vec::new(env);
    let mut found = false;
    for v in list.iter() {
        if &v.router == router && &v.token_out == token_out {
            found = true;
        } else {
            kept.push_back(v);
        }
    }
    if found {
        storage::set_fx_venues(env, &kept);
    }
    found
}
