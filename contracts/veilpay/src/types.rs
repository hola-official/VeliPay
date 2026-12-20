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
