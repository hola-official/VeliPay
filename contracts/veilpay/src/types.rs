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
