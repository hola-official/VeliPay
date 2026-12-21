#![no_std]
//! VeilPay: policy-controlled payouts with encrypted, auditor-readable receipts.
//!
//! # Privacy boundary
//!
//! Settlement uses a standard Stellar Asset Contract. `PayoutItem::amount` is a
//! public transaction argument and the SAC's `transfer` event publishes it too.
//! What is encrypted is the receipt (role, invoice, memo, salt). Hiding amounts
//! needs a confidential token as the settlement layer; see `CLAUDE.md`.
//!
//! # Sealed batches and claim links
//!
//! `create_sealed_batch` pays people without naming them or their amounts:
//! each slot holds a commitment to (amount, blinding) and a one-time claim key.
//! Only the batch total is public and checked against the operator's caps.
//! The total is moved into `Reserved`, and the contract never lets
//! `Reserved` exceed the treasury, so every outstanding claim is always
//! funded. `claim` needs no account authorization: the claim key's signature
//! over (slot, destination) authorizes it, so a sponsor can pay the fee. On
//! claim, the amount and destination become public (SAC transfer).
//!
//! # Solvency of a sealed batch
//!
//! Slot commitments are Pedersen commitments on BN254 G1, so they add up:
//! `create_sealed_batch` checks `Σ commitments == total·G + blinding_sum·H`
//! and rejects the batch otherwise. The hidden amounts therefore provably sum
//! to the public total, which is in turn checked against the treasury, so every
//! slot in an accepted batch is funded. Without this check an employer could
//! over-commit a batch and leave late claimants with nothing, and no recipient
//! could tell in advance. See `pedersen`, and `CLAUDE.md` for the one gap this
//! does not close (per-slot range).

mod errors;
mod events;
mod pedersen;
mod storage;
mod types;

#[cfg(test)]
mod test;
#[cfg(test)]
mod test_sealed;
#[cfg(test)]
mod test_milestones;

pub use errors::Error;
pub use types::{
    AuditRecord, Config, Milestone, PayoutItem, ProofKind, SealedBatch, SealedSlot, SlotRecord,
    SpendBucket, SpendPolicy,
};

use soroban_sdk::{
    contract, contractimpl, token::TokenClient, xdr::ToXdr, Address, Bytes, BytesN, Env, Vec,
};

pub const MAX_BATCH: u32 = 20;
pub const MAX_ALLOWED_RECIPIENTS: u32 = 100;
pub const MAX_CIPHERTEXT_LEN: u32 = 1024;
pub const MAX_PAGE: u32 = 50;
const SECS_PER_HOUR: u64 = 3600;
const WINDOW_HOURS: u64 = 24;
/// How long a claim link stays valid before the admin may release the funds.
pub const CLAIM_WINDOW_SECS: u64 = 30 * 24 * 3600;
/// How long a milestone waits for its proof before the admin may release it.
pub const MILESTONE_WINDOW_SECS: u64 = 90 * 24 * 3600;
/// Artifacts identify a deliverable — a commit id, a receipt id, a delivery
/// hash — so they are small by nature. The cap keeps `settle_with_preimage`
/// from being used to write arbitrary data into a transaction.
pub const MAX_ARTIFACT_LEN: u32 = 128;
const CLAIM_DOMAIN: &[u8] = b"veilpay-claim-v1";
const ATTEST_DOMAIN: &[u8] = b"veilpay-attest-v1";

#[contract]
pub struct VeilPay;

#[contractimpl]
impl VeilPay {
    pub fn initialize(
        env: Env,
        admin: Address,
        token: Address,
        auditor_pubkey: BytesN<32>,
    ) -> Result<(), Error> {
        if storage::has_config(&env) {
            return Err(Error::AlreadyInitialized);
        }
        admin.require_auth();
        storage::set_config(
            &env,
            &Config {
                admin,
                token,
                auditor_pubkey,
                auditor_key_version: 1,
            },
        );
        storage::extend_instance(&env);
        Ok(())
    }

    /// Create or replace an operator's policy. Also reinstates a revoked
    /// operator. Spend already made in the last 24h still counts.
    pub fn set_spend_policy(
        env: Env,
        operator: Address,
        max_per_tx: i128,
        daily_cap: i128,
        allowed_recipients: Vec<Address>,
    ) -> Result<(), Error> {
        Self::require_admin(&env)?;
        if max_per_tx <= 0 || daily_cap < max_per_tx {
            return Err(Error::InvalidPolicy);
        }
        if allowed_recipients.len() > MAX_ALLOWED_RECIPIENTS {
            return Err(Error::TooManyRecipients);
        }
        storage::set_policy(
            &env,
            &operator,
            &SpendPolicy {
                max_per_tx,
                daily_cap,
                allowed_recipients,
                active: true,
            },
        );
        events::PolicySet { operator }.publish(&env);
        Ok(())
    }

    /// Immediately blocks all further payouts by `operator`.
    pub fn revoke_operator(env: Env, operator: Address) -> Result<(), Error> {
        Self::require_admin(&env)?;
        let mut policy = storage::get_policy(&env, &operator)?;
        policy.active = false;
        storage::set_policy(&env, &operator, &policy);
        events::OperatorRevoked { operator }.publish(&env);
        Ok(())
    }

    pub fn deposit_treasury(env: Env, from: Address, amount: i128) -> Result<(), Error> {
        let config = storage::get_config(&env)?;
        from.require_auth();
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        storage::extend_instance(&env);
        TokenClient::new(&env, &config.token).transfer(
            &from,
            env.current_contract_address(),
            &amount,
        );
        Ok(())
    }

    /// Admin recovery path, so deposited funds can never be stranded.
    pub fn withdraw_treasury(env: Env, to: Address, amount: i128) -> Result<(), Error> {
        let config = Self::require_admin(&env)?;
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        let token = TokenClient::new(&env, &config.token);
        let treasury = env.current_contract_address();
        // Anything already promised cannot be withdrawn: unclaimed sealed slots
        // and unsettled milestones are both counted in `Reserved`.
        if token.balance(&treasury) - storage::reserved(&env) < amount {
            return Err(Error::InsufficientTreasury);
        }
        token.transfer(&treasury, &to, &amount);
        Ok(())
    }

    /// Pay a batch atomically: every item settles, or none does.
    /// Returns the id of the first audit record written.
    pub fn execute_confidential_payout(
        env: Env,
        operator: Address,
        batch: Vec<PayoutItem>,
    ) -> Result<u32, Error> {
        let config = storage::get_config(&env)?;
        operator.require_auth();

        let policy = storage::get_policy(&env, &operator)?;
        if !policy.active {
            return Err(Error::OperatorRevoked);
        }
        if batch.is_empty() {
            return Err(Error::EmptyBatch);
        }
        if batch.len() > MAX_BATCH {
            return Err(Error::BatchTooLarge);
        }

        let mut total: i128 = 0;
        for item in batch.iter() {
            if item.amount <= 0 {
                return Err(Error::InvalidAmount);
            }
            if item.ciphertext.is_empty() || item.ciphertext.len() > MAX_CIPHERTEXT_LEN {
                return Err(Error::InvalidCiphertext);
            }
            if !policy.allowed_recipients.is_empty()
                && !policy.allowed_recipients.contains(&item.recipient)
            {
                return Err(Error::RecipientNotAllowed);
            }
            total = total.checked_add(item.amount).ok_or(Error::InvalidAmount)?;
        }
        if total > policy.max_per_tx {
            return Err(Error::ExceedsMaxPerTx);
        }

        let (mut buckets, spent) = Self::live_spend(&env, &operator);
        if total > policy.daily_cap.saturating_sub(spent) {
            return Err(Error::ExceedsDailyCap);
        }

        let token = TokenClient::new(&env, &config.token);
        let treasury = env.current_contract_address();
        if token.balance(&treasury) - storage::reserved(&env) < total {
            return Err(Error::InsufficientTreasury);
        }

        // Effects before interactions.
        let hour = env.ledger().timestamp() / SECS_PER_HOUR;
        match buckets.last() {
            Some(last) if last.hour == hour => buckets.set(
                buckets.len() - 1,
                SpendBucket {
                    hour,
                    amount: last.amount + total,
                },
            ),
            _ => buckets.push_back(SpendBucket {
                hour,
                amount: total,
            }),
        }
        storage::set_spend(&env, &operator, &buckets);
        storage::extend_policy(&env, &operator);

        let first_id = storage::record_count(&env);
        storage::set_record_count(&env, first_id + batch.len());
        storage::extend_instance(&env);

        for (i, item) in batch.iter().enumerate() {
            let id = first_id + i as u32;
            storage::set_record(
                &env,
                &AuditRecord {
                    id,
                    operator: operator.clone(),
                    recipient: item.recipient.clone(),
                    commitment: item.commitment.clone(),
                    ciphertext: item.ciphertext,
                    auditor_key_version: config.auditor_key_version,
                    timestamp: env.ledger().timestamp(),
                    ledger: env.ledger().sequence(),
                },
            );
            events::PayoutRecorded {
                operator: operator.clone(),
                record_id: id,
                commitment: item.commitment,
            }
            .publish(&env);
            token.transfer(&treasury, &item.recipient, &item.amount);
        }
        Ok(first_id)
    }

    /// Rotate the auditor key. Existing records stay readable by the old key only.
    /// Pay up to 20 people without naming them on-chain. Returns the batch id.
    /// Only `total` is public; each slot's amount is hidden in its commitment.
    /// Create a sealed batch. `blinding_sum` is `Σ blindingᵢ` over the slots and
    /// opens the commitment sum: the call is rejected unless the slot
    /// commitments add up to `total·G + blinding_sum·H`, which proves the hidden
    /// amounts sum to `total` without revealing any of them.
    pub fn create_sealed_batch(
        env: Env,
        operator: Address,
        total: i128,
        slots: Vec<SealedSlot>,
        blinding_sum: BytesN<32>,
    ) -> Result<u32, Error> {
        let config = storage::get_config(&env)?;
        operator.require_auth();

        let policy = storage::get_policy(&env, &operator)?;
        if !policy.active {
            return Err(Error::OperatorRevoked);
        }
        if slots.is_empty() {
            return Err(Error::EmptyBatch);
        }
        if slots.len() > MAX_BATCH {
            return Err(Error::BatchTooLarge);
        }
        if total <= 0 {
            return Err(Error::InvalidAmount);
        }
        for slot in slots.iter() {
            if slot.ciphertext.is_empty() || slot.ciphertext.len() > MAX_CIPHERTEXT_LEN {
                return Err(Error::InvalidCiphertext);
            }
        }
        if total > policy.max_per_tx {
            return Err(Error::ExceedsMaxPerTx);
        }
        let (buckets, spent) = Self::live_spend(&env, &operator);
        if total > policy.daily_cap.saturating_sub(spent) {
            return Err(Error::ExceedsDailyCap);
        }
        let reserved = storage::reserved(&env);
        let balance =
            TokenClient::new(&env, &config.token).balance(&env.current_contract_address());
        if balance - reserved < total {
            return Err(Error::InsufficientTreasury);
        }

        // The hidden amounts must sum to the public total. Checked after the
        // cheap validations above so a malformed batch does not pay for curve
        // arithmetic first.
        let mut commitments: Vec<BytesN<64>> = Vec::new(&env);
        for slot in slots.iter() {
            commitments.push_back(slot.commitment);
        }
        if !pedersen::verify_sum(&env, &commitments, total, &blinding_sum) {
            return Err(Error::BatchNotBalanced);
        }

        Self::add_spend(&env, &operator, buckets, total);
        storage::set_reserved(&env, reserved + total);

        let id = storage::batch_count(&env);
        let first_slot = storage::slot_count(&env);
        for (i, slot) in slots.iter().enumerate() {
            storage::set_slot(
                &env,
                &SlotRecord {
                    id: first_slot + i as u32,
                    batch_id: id,
                    commitment: slot.commitment,
                    claim_key: slot.claim_key,
                    ciphertext: slot.ciphertext,
                    claimed: false,
                },
            );
        }
        let now = env.ledger().timestamp();
        storage::set_batch(
            &env,
            &SealedBatch {
                id,
                operator: operator.clone(),
                total,
                remaining: total,
                blinding_sum,
                first_slot,
                slot_count: slots.len(),
                claimed_count: 0,
                auditor_key_version: config.auditor_key_version,
                timestamp: now,
                ledger: env.ledger().sequence(),
                expires_at: now + CLAIM_WINDOW_SECS,
                closed: false,
            },
        );
        storage::set_batch_count(&env, id + 1);
        storage::set_slot_count(&env, first_slot + slots.len());
        storage::extend_policy(&env, &operator);
        storage::extend_instance(&env);

        events::SealedBatchCreated {
            operator,
            batch_id: id,
            total,
            slots: slots.len(),
        }
        .publish(&env);
        Ok(id)
    }

    /// Claim one sealed slot. Needs no account signature, so anyone (a fee
    /// sponsor) can submit it. Authorization is the claim key's ed25519
    /// signature over `get_claim_digest(slot_id, to)`, which binds the
    /// destination: a copied claim cannot be redirected.
    pub fn claim(
        env: Env,
        slot_id: u32,
        to: Address,
        amount: i128,
        blinding: BytesN<32>,
        signature: BytesN<64>,
    ) -> Result<(), Error> {
        let config = storage::get_config(&env)?;
        let mut slot = storage::get_slot(&env, slot_id).ok_or(Error::SlotNotFound)?;
        if slot.claimed {
            return Err(Error::AlreadyClaimed);
        }
        let mut batch = storage::get_batch(&env, slot.batch_id).ok_or(Error::BatchNotFound)?;
        if batch.closed || env.ledger().timestamp() > batch.expires_at {
            return Err(Error::BatchExpired);
        }
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        // Opens the very commitment that was counted in the batch's sum check,
        // so the amount claimed here is one of the amounts proven to add up to
        // the total.
        if !pedersen::verify_opening(&env, &slot.commitment, amount, &blinding) {
            return Err(Error::InvalidClaim);
        }
        let digest: Bytes = Self::get_claim_digest(env.clone(), slot_id, to.clone()).into();
        // Traps on a bad signature.
        env.crypto()
            .ed25519_verify(&slot.claim_key, &digest, &signature);
        if amount > batch.remaining {
            return Err(Error::ClaimExceedsBatch);
        }

        // Effects before interactions.
        slot.claimed = true;
        storage::set_slot(&env, &slot);
        batch.remaining -= amount;
        batch.claimed_count += 1;
        storage::set_batch(&env, &batch);
        storage::set_reserved(&env, storage::reserved(&env) - amount);
        storage::extend_instance(&env);

        TokenClient::new(&env, &config.token).transfer(
            &env.current_contract_address(),
            &to,
            &amount,
        );
        events::SlotClaimed {
            batch_id: batch.id,
            slot_id,
        }
        .publish(&env);
        Ok(())
    }

    /// The 32 bytes a claim key signs: sha256(domain || contract || slot || to).
    pub fn get_claim_digest(env: Env, slot_id: u32, to: Address) -> BytesN<32> {
        let mut msg = Bytes::from_slice(&env, CLAIM_DOMAIN);
        msg.append(&env.current_contract_address().to_xdr(&env));
        msg.extend_from_array(&slot_id.to_be_bytes());
        msg.append(&to.to_xdr(&env));
        env.crypto().sha256(&msg).to_bytes()
    }

    /// After the claim window, return a batch's unclaimed funds to the free treasury.
    pub fn close_expired_batch(env: Env, batch_id: u32) -> Result<i128, Error> {
        Self::require_admin(&env)?;
        let mut batch = storage::get_batch(&env, batch_id).ok_or(Error::BatchNotFound)?;
        if batch.closed {
            return Ok(0);
        }
        if env.ledger().timestamp() <= batch.expires_at {
            return Err(Error::BatchNotExpired);
        }
        let released = batch.remaining;
        batch.remaining = 0;
        batch.closed = true;
        storage::set_batch(&env, &batch);
        storage::set_reserved(&env, storage::reserved(&env) - released);
        events::BatchClosed { batch_id, released }.publish(&env);
        Ok(released)
    }

    /// Commit money to one deliverable, payable only against a proof.
    ///
    /// The amount is reserved immediately and checked against the operator's
    /// caps, so a contractor or agent can see the money is there before doing
    /// the work. `kind` decides what `expect` means: an attestor's ed25519
    /// public key, or `sha256(artifact)`. See `ProofKind`.
    ///
    /// The recipient is fixed here, which is what makes `settle_*` safe to
    /// leave unauthenticated: a proof releases the money, but can never
    /// redirect it.
    pub fn create_milestone(
        env: Env,
        operator: Address,
        recipient: Address,
        amount: i128,
        kind: ProofKind,
        expect: BytesN<32>,
        commitment: BytesN<32>,
        ciphertext: Bytes,
    ) -> Result<u32, Error> {
        let config = storage::get_config(&env)?;
        operator.require_auth();

        let policy = storage::get_policy(&env, &operator)?;
        if !policy.active {
            return Err(Error::OperatorRevoked);
        }
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        if ciphertext.is_empty() || ciphertext.len() > MAX_CIPHERTEXT_LEN {
            return Err(Error::InvalidCiphertext);
        }
        // Milestones name their recipient, so the allowlist applies just as it
        // does to a named payout.
        if !policy.allowed_recipients.is_empty() && !policy.allowed_recipients.contains(&recipient) {
            return Err(Error::RecipientNotAllowed);
        }
        if amount > policy.max_per_tx {
            return Err(Error::ExceedsMaxPerTx);
        }
        let (buckets, spent) = Self::live_spend(&env, &operator);
        if amount > policy.daily_cap.saturating_sub(spent) {
            return Err(Error::ExceedsDailyCap);
        }
        let reserved = storage::reserved(&env);
        let balance =
            TokenClient::new(&env, &config.token).balance(&env.current_contract_address());
        if balance - reserved < amount {
            return Err(Error::InsufficientTreasury);
        }

        // Budget is spent when the money is committed, not when it is released:
        // reserving it already denies it to every other payout.
        Self::add_spend(&env, &operator, buckets, amount);
        storage::set_reserved(&env, reserved + amount);

        let id = storage::milestone_count(&env);
        let now = env.ledger().timestamp();
        storage::set_milestone(
            &env,
            &Milestone {
                id,
                operator: operator.clone(),
                recipient: recipient.clone(),
                amount,
                kind,
                expect,
                commitment,
                ciphertext,
                auditor_key_version: config.auditor_key_version,
                timestamp: now,
                ledger: env.ledger().sequence(),
                expires_at: now + MILESTONE_WINDOW_SECS,
                settled: false,
                closed: false,
                artifact: BytesN::from_array(&env, &[0; 32]),
                record_id: 0,
            },
        );
        storage::set_milestone_count(&env, id + 1);
        storage::extend_policy(&env, &operator);
        storage::extend_instance(&env);

        events::MilestoneCreated {
            operator,
            recipient,
            milestone_id: id,
            amount,
        }
        .publish(&env);
        Ok(id)
    }

    /// Release a `Preimage` milestone by presenting the artifact itself.
    ///
    /// Needs no authorization: anyone holding the artifact can trigger the
    /// payment, and it always pays the milestone's named recipient. Note what
    /// this does and does not show — it proves the sender knew the artifact,
    /// not that any work happened. Use `ProofKind::Attestation` when that
    /// distinction matters.
    pub fn settle_with_preimage(env: Env, milestone_id: u32, artifact: Bytes) -> Result<u32, Error> {
        let mut milestone = Self::open_milestone(&env, milestone_id)?;
        if milestone.kind != ProofKind::Preimage {
            return Err(Error::WrongProofKind);
        }
        if artifact.is_empty() || artifact.len() > MAX_ARTIFACT_LEN {
            return Err(Error::InvalidArtifact);
        }
        let digest = env.crypto().sha256(&artifact).to_bytes();
        if digest != milestone.expect {
            return Err(Error::ProofRejected);
        }
        Self::pay_milestone(&env, &mut milestone, digest)
    }

    /// Release an `Attestation` milestone with the attestor's signature over
    /// `get_attestation_digest(milestone_id, artifact)`.
    ///
    /// The digest covers this contract and this milestone, so an attestation
    /// cannot be replayed onto another milestone or another deployment. Needs
    /// no authorization, so a relayer can submit it and pay the fee.
    pub fn settle_with_attestation(
        env: Env,
        milestone_id: u32,
        artifact: BytesN<32>,
        signature: BytesN<64>,
    ) -> Result<u32, Error> {
        let mut milestone = Self::open_milestone(&env, milestone_id)?;
        if milestone.kind != ProofKind::Attestation {
            return Err(Error::WrongProofKind);
        }
        let digest: Bytes =
            Self::get_attestation_digest(env.clone(), milestone_id, artifact.clone()).into();
        // Traps on a bad signature.
        env.crypto()
            .ed25519_verify(&milestone.expect, &digest, &signature);
        Self::pay_milestone(&env, &mut milestone, artifact)
    }

    /// The 32 bytes an attestor signs to release a milestone:
    /// `sha256(domain ‖ contract ‖ milestone_id ‖ artifact)`.
    pub fn get_attestation_digest(env: Env, milestone_id: u32, artifact: BytesN<32>) -> BytesN<32> {
        let mut msg = Bytes::from_slice(&env, ATTEST_DOMAIN);
        msg.append(&env.current_contract_address().to_xdr(&env));
        msg.extend_from_array(&milestone_id.to_be_bytes());
        msg.append(&artifact.into());
        env.crypto().sha256(&msg).to_bytes()
    }

    /// After the window, return an unsettled milestone's funds to the free
    /// treasury. The operator's spent budget is not refunded: the money was
    /// withheld from other payouts for the whole window.
    pub fn close_expired_milestone(env: Env, milestone_id: u32) -> Result<i128, Error> {
        Self::require_admin(&env)?;
        let mut milestone =
            storage::get_milestone(&env, milestone_id).ok_or(Error::MilestoneNotFound)?;
        if milestone.closed || milestone.settled {
            return Ok(0);
        }
        if env.ledger().timestamp() <= milestone.expires_at {
            return Err(Error::MilestoneNotExpired);
        }
        let released = milestone.amount;
        milestone.closed = true;
        storage::set_milestone(&env, &milestone);
        storage::set_reserved(&env, storage::reserved(&env) - released);
        events::MilestoneClosed {
            milestone_id,
            released,
        }
        .publish(&env);
        Ok(released)
    }

    pub fn get_milestone(env: Env, milestone_id: u32) -> Result<Milestone, Error> {
        storage::get_milestone(&env, milestone_id).ok_or(Error::MilestoneNotFound)
    }

    pub fn get_milestone_count(env: Env) -> u32 {
        storage::milestone_count(&env)
    }

    pub fn get_milestones(env: Env, offset: u32, limit: u32) -> Vec<Milestone> {
        let total = storage::milestone_count(&env);
        let end = offset.saturating_add(limit.min(MAX_PAGE)).min(total);
        let mut out = Vec::new(&env);
        for id in offset..end {
            if let Some(m) = storage::get_milestone(&env, id) {
                out.push_back(m);
            }
        }
        out
    }

    pub fn update_auditor_key(env: Env, new_auditor_pubkey: BytesN<32>) -> Result<(), Error> {
        let mut config = Self::require_admin(&env)?;
        config.auditor_pubkey = new_auditor_pubkey;
        config.auditor_key_version += 1;
        storage::set_config(&env, &config);
        events::AuditorKeyUpdated {
            version: config.auditor_key_version,
        }
        .publish(&env);
        Ok(())
    }

    /// Records in id order, at most `MAX_PAGE` per call.
    pub fn get_audit_records(env: Env, offset: u32, limit: u32) -> Vec<AuditRecord> {
        let end = offset
            .saturating_add(limit.min(MAX_PAGE))
            .min(storage::record_count(&env));
        let mut out = Vec::new(&env);
        for id in offset..end {
            if let Some(record) = storage::get_record(&env, id) {
                out.push_back(record);
            }
        }
        out
    }

    pub fn get_record_count(env: Env) -> u32 {
        storage::record_count(&env)
    }

    pub fn get_policy(env: Env, operator: Address) -> Result<SpendPolicy, Error> {
        storage::get_policy(&env, &operator)
    }

    pub fn get_config(env: Env) -> Result<Config, Error> {
        storage::get_config(&env)
    }

    /// What `operator` can still spend right now under its daily cap.
    pub fn get_remaining_budget(env: Env, operator: Address) -> Result<i128, Error> {
        let policy = storage::get_policy(&env, &operator)?;
        if !policy.active {
            return Ok(0);
        }
        let (_, spent) = Self::live_spend(&env, &operator);
        Ok(policy.daily_cap.saturating_sub(spent).max(0))
    }

    /// Total owed to unclaimed sealed slots. The treasury always covers it.
    pub fn get_reserved(env: Env) -> i128 {
        storage::reserved(&env)
    }

    pub fn get_batch_count(env: Env) -> u32 {
        storage::batch_count(&env)
    }

    pub fn get_sealed_batch(env: Env, batch_id: u32) -> Result<SealedBatch, Error> {
        storage::get_batch(&env, batch_id).ok_or(Error::BatchNotFound)
    }

    pub fn get_sealed_batches(env: Env, offset: u32, limit: u32) -> Vec<SealedBatch> {
        let mut out = Vec::new(&env);
        let end = storage::batch_count(&env).min(offset.saturating_add(limit.min(MAX_PAGE)));
        for id in offset..end {
            if let Some(b) = storage::get_batch(&env, id) {
                out.push_back(b);
            }
        }
        out
    }

    /// The commitment a slot must carry for this (amount, blinding) pair:
    /// `amount·G + blinding·H`, as big-endian X ‖ Y. Lets a client check its own
    /// commitment arithmetic against the contract's before sealing a batch.
    pub fn commit_amount(env: Env, amount: i128, blinding: BytesN<32>) -> Result<BytesN<64>, Error> {
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        Ok(pedersen::commit(&env, amount, &blinding).to_bytes())
    }

    /// Whether a batch's stored slots still open to its public total. Always
    /// true for an accepted batch; exposed so an explorer or a recipient can
    /// repeat the solvency check rather than trust that it happened.
    pub fn verify_batch_sum(env: Env, batch_id: u32) -> Result<bool, Error> {
        let batch = storage::get_batch(&env, batch_id).ok_or(Error::BatchNotFound)?;
        let mut commitments: Vec<BytesN<64>> = Vec::new(&env);
        for id in batch.first_slot..batch.first_slot + batch.slot_count {
            let slot = storage::get_slot(&env, id).ok_or(Error::SlotNotFound)?;
            commitments.push_back(slot.commitment);
        }
        Ok(pedersen::verify_sum(
            &env,
            &commitments,
            batch.total,
            &batch.blinding_sum,
        ))
    }

    pub fn get_slot(env: Env, slot_id: u32) -> Result<SlotRecord, Error> {
        storage::get_slot(&env, slot_id).ok_or(Error::SlotNotFound)
    }

    pub fn get_batch_slots(env: Env, batch_id: u32) -> Result<Vec<SlotRecord>, Error> {
        let batch = storage::get_batch(&env, batch_id).ok_or(Error::BatchNotFound)?;
        let mut out = Vec::new(&env);
        for id in batch.first_slot..batch.first_slot + batch.slot_count {
            if let Some(s) = storage::get_slot(&env, id) {
                out.push_back(s);
            }
        }
        Ok(out)
    }
}

impl VeilPay {
    /// A milestone that is still waiting for its proof.
    fn open_milestone(env: &Env, milestone_id: u32) -> Result<Milestone, Error> {
        let milestone =
            storage::get_milestone(env, milestone_id).ok_or(Error::MilestoneNotFound)?;
        if milestone.settled {
            return Err(Error::AlreadySettled);
        }
        if milestone.closed || env.ledger().timestamp() > milestone.expires_at {
            return Err(Error::MilestoneExpired);
        }
        Ok(milestone)
    }

    /// Settle a milestone whose proof has been accepted: write it to the audit
    /// ledger, release the reservation and pay the recipient. Returns the new
    /// audit record's id.
    fn pay_milestone(
        env: &Env,
        milestone: &mut Milestone,
        artifact: BytesN<32>,
    ) -> Result<u32, Error> {
        let config = storage::get_config(env)?;
        let record_id = storage::record_count(env);

        // Effects before interactions.
        milestone.settled = true;
        milestone.artifact = artifact.clone();
        milestone.record_id = record_id;
        storage::set_milestone(env, milestone);
        storage::set_reserved(env, storage::reserved(env) - milestone.amount);

        // A settled milestone is an ordinary payout as far as the auditor is
        // concerned, so it joins the same ledger and needs no separate export.
        storage::set_record(
            env,
            &AuditRecord {
                id: record_id,
                operator: milestone.operator.clone(),
                recipient: milestone.recipient.clone(),
                commitment: milestone.commitment.clone(),
                ciphertext: milestone.ciphertext.clone(),
                auditor_key_version: milestone.auditor_key_version,
                timestamp: env.ledger().timestamp(),
                ledger: env.ledger().sequence(),
            },
        );
        storage::set_record_count(env, record_id + 1);
        storage::extend_instance(env);

        TokenClient::new(env, &config.token).transfer(
            &env.current_contract_address(),
            &milestone.recipient,
            &milestone.amount,
        );
        events::MilestoneSettled {
            milestone_id: milestone.id,
            record_id,
            artifact,
        }
        .publish(env);
        Ok(record_id)
    }

    fn add_spend(env: &Env, operator: &Address, mut buckets: Vec<SpendBucket>, total: i128) {
        let hour = env.ledger().timestamp() / SECS_PER_HOUR;
        match buckets.last() {
            Some(last) if last.hour == hour => buckets.set(
                buckets.len() - 1,
                SpendBucket {
                    hour,
                    amount: last.amount + total,
                },
            ),
            _ => buckets.push_back(SpendBucket {
                hour,
                amount: total,
            }),
        }
        storage::set_spend(env, operator, &buckets);
    }

    fn require_admin(env: &Env) -> Result<Config, Error> {
        let config = storage::get_config(env)?;
        config.admin.require_auth();
        storage::extend_instance(env);
        Ok(config)
    }

    /// Hourly buckets that can overlap the last 24h, and their sum. The oldest
    /// partial hour is counted in full, so the cap is never exceeded over any
    /// 24h period; budget frees up 24 to 25 hours after it was spent.
    fn live_spend(env: &Env, operator: &Address) -> (Vec<SpendBucket>, i128) {
        let now_hour = env.ledger().timestamp() / SECS_PER_HOUR;
        let mut live = Vec::new(env);
        let mut sum: i128 = 0;
        for bucket in storage::get_spend(env, operator).iter() {
            if bucket.hour + WINDOW_HOURS >= now_hour {
                sum += bucket.amount;
                live.push_back(bucket);
            }
        }
        (live, sum)
    }
}
