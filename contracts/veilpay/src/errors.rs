use soroban_sdk::contracterror;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    InvalidAmount = 3,
    InvalidPolicy = 4,
    PolicyNotFound = 5,
    OperatorRevoked = 6,
    /// The batch total is above the operator's `max_per_tx`.
    ExceedsMaxPerTx = 7,
    /// The batch would push rolling 24h spend above `daily_cap`.
    ExceedsDailyCap = 8,
    RecipientNotAllowed = 9,
    EmptyBatch = 10,
    BatchTooLarge = 11,
    InvalidCiphertext = 12,
    InsufficientTreasury = 13,
    TooManyRecipients = 14,
    SlotNotFound = 15,
    AlreadyClaimed = 16,
    /// The revealed amount and salt do not match the slot's commitment.
    InvalidClaim = 17,
    /// A claim would take the batch below zero (the batch was over-committed).
    ClaimExceedsBatch = 18,
    BatchNotFound = 19,
    /// The claim window closed; the admin can release the funds.
    BatchExpired = 20,
    BatchNotExpired = 21,
}
