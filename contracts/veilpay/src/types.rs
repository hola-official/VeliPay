use soroban_sdk::{contracttype, Address, Bytes, BytesN, Vec};

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    pub admin: Address,
    pub token: Address,
    /// X25519 public key that receipts are encrypted to.
    pub auditor_pubkey: BytesN<32>,
    /// Incremented on rotation, so an auditor knows which key opens a record.
    pub auditor_key_version: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SpendPolicy {
    /// Ceiling on the *total* of one payout call. Applied to the whole batch so
    /// it cannot be bypassed by splitting a payment into several items.
    pub max_per_tx: i128,
    /// Ceiling on spend over any rolling 24h period.
    pub daily_cap: i128,
    /// Empty means any recipient is allowed.
    pub allowed_recipients: Vec<Address>,
    pub active: bool,
}

/// One payment. `amount` is a public transaction argument: see the privacy
/// note in `lib.rs`.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PayoutItem {
    pub recipient: Address,
    pub amount: i128,
    /// Salted hash of the receipt. The salt is inside the ciphertext.
    pub commitment: BytesN<32>,
    /// Receipt encrypted off-chain to the auditor key.
    pub ciphertext: Bytes,
}

/// Stored per payment. Deliberately has no amount field.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AuditRecord {
    pub id: u32,
    pub operator: Address,
    pub recipient: Address,
    pub commitment: BytesN<32>,
    pub ciphertext: Bytes,
    pub auditor_key_version: u32,
    pub timestamp: u64,
    pub ledger: u32,
}

/// Amount spent during one clock hour (`timestamp / 3600`).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SpendBucket {
    pub hour: u64,
    pub amount: i128,
}

/// One payee in a sealed batch. The recipient is not named: whoever holds the
/// claim key's secret (the claim link) chooses where the money goes.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SealedSlot {
    /// Pedersen commitment `amount·G + blinding·H` on BN254 G1, as big-endian
    /// X ‖ Y. Hides the amount, and lets the contract check that a batch's
    /// hidden amounts sum to its public total. See `pedersen`.
    pub commitment: BytesN<64>,
    /// One-time ed25519 public key. Its secret lives only in the claim link.
    pub claim_key: BytesN<32>,
    /// Receipt (amount, salt, role, invoice, payee label) sealed to the auditor.
    pub ciphertext: Bytes,
}

/// A batch of sealed payouts. Only the total is public.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SealedBatch {
    pub id: u32,
    pub operator: Address,
    pub total: i128,
    /// Not yet claimed. Claims can never take a batch below zero, so a batch
    /// can never pay out more than its public total.
    pub remaining: i128,
    /// `Σ blindingᵢ`, the opening of the commitment sum. Checked against the
    /// slots at creation and kept so that anyone can repeat the check:
    /// `Σ commitments == total·G + blinding_sum·H`.
    pub blinding_sum: BytesN<32>,
    pub first_slot: u32,
    pub slot_count: u32,
    pub claimed_count: u32,
    pub auditor_key_version: u32,
    pub timestamp: u64,
    pub ledger: u32,
    /// After this time unclaimed funds can be released back to the treasury.
    pub expires_at: u64,
    pub closed: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SlotRecord {
    pub id: u32,
    pub batch_id: u32,
    /// Pedersen commitment to the amount; see `SealedSlot::commitment`.
    pub commitment: BytesN<64>,
    pub claim_key: BytesN<32>,
    pub ciphertext: Bytes,
    pub claimed: bool,
}

/// How a milestone proves the work was delivered.
#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum ProofKind {
    /// `expect` is an attestor's ed25519 public key. Releasing the money needs
    /// that attestor's signature over the artifact — a named party vouches that
    /// the work landed, e.g. a CI bot signing a merged commit.
    Attestation = 0,
    /// `expect` is `sha256(artifact)`. Presenting the artifact releases the
    /// money. Simpler, but it only proves the sender knew the artifact: treat
    /// it as a shared secret, not as evidence that anything was delivered.
    Preimage = 1,
    /// `expect` is `sha256(attestor ML-DSA-65 public key)`. The same promise as
    /// `Attestation`, carried by a post-quantum signature instead of an ed25519
    /// one.
    ///
    /// The hash rather than the key, because a FIPS 204 ML-DSA-65 verifying key
    /// is 1952 bytes and `expect` holds 32. The settler carries the key and the
    /// contract checks it hashes to what the milestone committed to -- the same
    /// arrangement the ecosystem ML-DSA verifiers use, for the same reason. It
    /// costs nothing in trust: a key that hashes correctly is the key the
    /// employer named.
    MlDsaAttestation = 2,
}

/// Money committed to one deliverable, released when its proof arrives.
///
/// The recipient is fixed when the milestone is created, so a proof can never
/// redirect the payment: anyone may submit the proof, and it always pays the
/// recipient named here.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Milestone {
    pub id: u32,
    pub operator: Address,
    pub recipient: Address,
    /// Public. Reserved from the treasury when the milestone is created, so a
    /// contractor can see the money is there before starting work.
    pub amount: i128,
    pub kind: ProofKind,
    /// An attestor public key, or `sha256(artifact)`. See `ProofKind`.
    pub expect: BytesN<32>,
    /// Salted hash of the receipt, as for a named payout.
    pub commitment: BytesN<32>,
    /// Receipt (deliverable, role, invoice) encrypted to the auditor.
    pub ciphertext: Bytes,
    pub auditor_key_version: u32,
    pub timestamp: u64,
    pub ledger: u32,
    /// After this, the admin may release the reservation back to the treasury.
    pub expires_at: u64,
    pub settled: bool,
    pub closed: bool,
    /// The artifact that released it, kept as an audit trail. Zero until settled.
    pub artifact: BytesN<32>,
    /// Record id written to the audit ledger on settlement. Zero until settled.
    pub record_id: u32,
}
