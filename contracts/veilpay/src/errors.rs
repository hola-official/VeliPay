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
    /// The slot commitments do not sum to `total·G + blinding_sum·H`, so the
    /// hidden amounts do not add up to the batch's public total. A batch that
    /// cannot pay every slot in full is rejected outright rather than letting
    /// late claimants discover it is empty.
    BatchNotBalanced = 22,
    /// A slot commitment is not a point on BN254 G1.
    InvalidCommitment = 23,
    MilestoneNotFound = 24,
    /// The milestone's proof already arrived and the money has been paid.
    AlreadySettled = 25,
    /// The artifact does not match what the milestone expects.
    ProofRejected = 26,
    /// An attestation proof was offered for a preimage milestone, or the
    /// reverse.
    WrongProofKind = 27,
    /// The milestone's window closed; the admin can release the funds.
    MilestoneExpired = 28,
    MilestoneNotExpired = 29,
    /// The artifact is empty or longer than `MAX_ARTIFACT_LEN`.
    InvalidArtifact = 30,
    /// This (router, token_out) pair is not an allowlisted FX venue.
    FxVenueNotAllowed = 31,
    /// The swap route does not start at the treasury token, does not end at the
    /// venue token, or is too long.
    InvalidFxPath = 32,
    /// Buying the payout would cost more of the treasury than the caller allowed.
    FxQuoteTooExpensive = 33,
    /// The swap delivered less than it promised. Should be unreachable.
    FxOutputShortfall = 34,
    /// The ML-DSA public key presented does not hash to the one the milestone
    /// committed to. Right scheme, wrong attestor.
    MlDsaKeyMismatch = 35,
}
