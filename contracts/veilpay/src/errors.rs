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
}
