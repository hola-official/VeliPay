use soroban_sdk::{contracttype, Address, Env, Vec};

use crate::{
    fx::FxVenue,
    errors::Error,
    types::{AuditRecord, Config, Milestone, SealedBatch, SlotRecord, SpendBucket, SpendPolicy},
};

const DAY_IN_LEDGERS: u32 = 17_280; // 5s ledgers
const TTL_EXTEND_TO: u32 = 90 * DAY_IN_LEDGERS;
const TTL_THRESHOLD: u32 = 60 * DAY_IN_LEDGERS;

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Config,
    RecordCount,
    Policy(Address),
    Spend(Address),
    Record(u32),
    /// Everything already promised and not yet paid: unclaimed sealed-batch
    /// slots and unsettled milestones. Always <= treasury balance.
    Reserved,
    BatchCount,
    Batch(u32),
    SlotCount,
    Slot(u32),
    MilestoneCount,
    /// Funds committed to a deliverable; counted in `Reserved` until settled.
    Milestone(u32),
    /// DEX routers the admin trusts, each paired with the token it may buy.
    FxVenues,
}

pub fn has_config(env: &Env) -> bool {
    env.storage().instance().has(&DataKey::Config)
}

pub fn get_config(env: &Env) -> Result<Config, Error> {
    env.storage()
        .instance()
        .get(&DataKey::Config)
        .ok_or(Error::NotInitialized)
}

pub fn set_config(env: &Env, config: &Config) {
    env.storage().instance().set(&DataKey::Config, config);
}

pub fn extend_instance(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
}

pub fn record_count(env: &Env) -> u32 {
    env.storage()
        .instance()
        .get(&DataKey::RecordCount)
        .unwrap_or(0)
}

pub fn set_record_count(env: &Env, count: u32) {
    env.storage().instance().set(&DataKey::RecordCount, &count);
}

fn extend(env: &Env, key: &DataKey) {
    env.storage()
        .persistent()
        .extend_ttl(key, TTL_THRESHOLD, TTL_EXTEND_TO);
}

pub fn get_policy(env: &Env, operator: &Address) -> Result<SpendPolicy, Error> {
    env.storage()
        .persistent()
        .get(&DataKey::Policy(operator.clone()))
        .ok_or(Error::PolicyNotFound)
}

pub fn set_policy(env: &Env, operator: &Address, policy: &SpendPolicy) {
    let key = DataKey::Policy(operator.clone());
    env.storage().persistent().set(&key, policy);
    extend(env, &key);
}

pub fn extend_policy(env: &Env, operator: &Address) {
    extend(env, &DataKey::Policy(operator.clone()));
}

pub fn get_spend(env: &Env, operator: &Address) -> Vec<SpendBucket> {
    env.storage()
        .persistent()
        .get(&DataKey::Spend(operator.clone()))
        .unwrap_or_else(|| Vec::new(env))
}

pub fn set_spend(env: &Env, operator: &Address, buckets: &Vec<SpendBucket>) {
    let key = DataKey::Spend(operator.clone());
    env.storage().persistent().set(&key, buckets);
    extend(env, &key);
}

pub fn get_record(env: &Env, id: u32) -> Option<AuditRecord> {
    env.storage().persistent().get(&DataKey::Record(id))
}

pub fn set_record(env: &Env, record: &AuditRecord) {
    let key = DataKey::Record(record.id);
    env.storage().persistent().set(&key, record);
    extend(env, &key);
}

fn instance_u32(env: &Env, key: &DataKey) -> u32 {
    env.storage().instance().get(key).unwrap_or(0)
}

pub fn reserved(env: &Env) -> i128 {
    env.storage()
        .instance()
        .get(&DataKey::Reserved)
        .unwrap_or(0)
}

pub fn set_reserved(env: &Env, amount: i128) {
    env.storage().instance().set(&DataKey::Reserved, &amount);
}

pub fn batch_count(env: &Env) -> u32 {
    instance_u32(env, &DataKey::BatchCount)
}

pub fn set_batch_count(env: &Env, n: u32) {
    env.storage().instance().set(&DataKey::BatchCount, &n);
}

pub fn slot_count(env: &Env) -> u32 {
    instance_u32(env, &DataKey::SlotCount)
}

pub fn set_slot_count(env: &Env, n: u32) {
    env.storage().instance().set(&DataKey::SlotCount, &n);
}

pub fn get_batch(env: &Env, id: u32) -> Option<SealedBatch> {
    env.storage().persistent().get(&DataKey::Batch(id))
}

pub fn set_batch(env: &Env, batch: &SealedBatch) {
    let key = DataKey::Batch(batch.id);
    env.storage().persistent().set(&key, batch);
    extend(env, &key);
}

pub fn get_slot(env: &Env, id: u32) -> Option<SlotRecord> {
    env.storage().persistent().get(&DataKey::Slot(id))
}

pub fn set_slot(env: &Env, slot: &SlotRecord) {
    let key = DataKey::Slot(slot.id);
    env.storage().persistent().set(&key, slot);
    extend(env, &key);
}

pub fn milestone_count(env: &Env) -> u32 {
    instance_u32(env, &DataKey::MilestoneCount)
}

pub fn set_milestone_count(env: &Env, n: u32) {
    env.storage().instance().set(&DataKey::MilestoneCount, &n);
}

pub fn get_milestone(env: &Env, id: u32) -> Option<Milestone> {
    env.storage().persistent().get(&DataKey::Milestone(id))
}

pub fn set_milestone(env: &Env, milestone: &Milestone) {
    let key = DataKey::Milestone(milestone.id);
    env.storage().persistent().set(&key, milestone);
    extend(env, &key);
}

pub fn fx_venues(env: &Env) -> Vec<FxVenue> {
    env.storage()
        .instance()
        .get(&DataKey::FxVenues)
        .unwrap_or_else(|| Vec::new(env))
}

pub fn set_fx_venues(env: &Env, venues: &Vec<FxVenue>) {
    env.storage().instance().set(&DataKey::FxVenues, venues);
}
