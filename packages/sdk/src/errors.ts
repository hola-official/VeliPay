/**
 * Contract error codes and what to do about each one.
 *
 * Kept in their own module, with no imports, so a page that only wants to list
 * the errors -- the docs, an agent guide, a client-side form -- does not pull
 * the Stellar SDK in behind them.
 */
export const ERROR_CODES = {
  1: "AlreadyInitialized",
  2: "NotInitialized",
  3: "InvalidAmount",
  4: "InvalidPolicy",
  5: "PolicyNotFound",
  6: "OperatorRevoked",
  7: "ExceedsMaxPerTx",
  8: "ExceedsDailyCap",
  9: "RecipientNotAllowed",
  10: "EmptyBatch",
  11: "BatchTooLarge",
  12: "InvalidCiphertext",
  13: "InsufficientTreasury",
  14: "TooManyRecipients",
  15: "SlotNotFound",
  16: "AlreadyClaimed",
  17: "InvalidClaim",
  18: "ClaimExceedsBatch",
  19: "BatchNotFound",
  20: "BatchExpired",
  21: "BatchNotExpired",
  22: "BatchNotBalanced",
  23: "InvalidCommitment",
  24: "MilestoneNotFound",
  25: "AlreadySettled",
  26: "ProofRejected",
  27: "WrongProofKind",
  28: "MilestoneExpired",
  29: "MilestoneNotExpired",
  30: "InvalidArtifact",
  31: "FxVenueNotAllowed",
  32: "InvalidFxPath",
  33: "FxQuoteTooExpensive",
  34: "FxOutputShortfall",
  35: "MlDsaKeyMismatch",
} as const;

/**
 * What to do about each contract error, written for an AI agent or an operator.
 * `retryable` means the same call can succeed later without a human changing anything.
 */
export const ERROR_HINTS: Record<ErrorName, { hint: string; retryable: boolean }> = {
  AlreadyInitialized: { hint: "The contract is already set up. Nothing to do.", retryable: false },
  NotInitialized: { hint: "The contract has not been initialized. Ask the admin to run the deploy script.", retryable: false },
  InvalidAmount: { hint: "Every amount must be greater than zero.", retryable: false },
  InvalidPolicy: { hint: "Limits must be positive and the per-payout limit cannot exceed the 24-hour budget.", retryable: false },
  PolicyNotFound: { hint: "This wallet is not an authorized operator. Ask the admin to set a spending policy for it.", retryable: false },
  OperatorRevoked: { hint: "The admin revoked this operator. Stop paying and ask a human to reinstate it.", retryable: false },
  ExceedsMaxPerTx: { hint: "The batch total is over the per-payout limit. Ask the user whether to pay less, or ask the admin to raise the limit. Do not split the payment to get around it.", retryable: false },
  ExceedsDailyCap: { hint: "Not enough budget left in the rolling 24 hours. Check check_budget and retry once spend ages out (24 to 25 hours).", retryable: true },
  RecipientNotAllowed: { hint: "A recipient is not on this operator's allowlist. Ask the admin to add it.", retryable: false },
  EmptyBatch: { hint: "Send at least one payout.", retryable: false },
  BatchTooLarge: { hint: "A batch holds at most 20 payouts. Split it.", retryable: false },
  InvalidCiphertext: { hint: "A sealed receipt is empty or over 1024 bytes. Shorten the role or invoice text.", retryable: false },
  InsufficientTreasury: { hint: "The treasury cannot cover this batch. Ask the admin to deposit more XLM.", retryable: true },
  TooManyRecipients: { hint: "The allowlist holds at most 100 addresses.", retryable: false },
  SlotNotFound: { hint: "This claim link points to a payout that does not exist on this contract. Check the link.", retryable: false },
  AlreadyClaimed: { hint: "This payout was already claimed. Each claim link works once.", retryable: false },
  InvalidClaim: { hint: "The amount or blinding factor in the claim link does not match the sealed payout. The link is damaged.", retryable: false },
  ClaimExceedsBatch: { hint: "The batch was over-committed and has no funds left for this claim. Contact the employer.", retryable: false },
  BatchNotFound: { hint: "No sealed batch with this id.", retryable: false },
  BatchExpired: { hint: "The claim window closed. Ask the employer to pay again.", retryable: false },
  BatchNotExpired: { hint: "Unclaimed funds can be released only after the 30-day claim window.", retryable: true },
  BatchNotBalanced: { hint: "The sealed amounts do not add up to the batch total, so some payees could not be paid. Re-seal the batch with a total equal to the sum of the amounts; sealBatch does this for you.", retryable: false },
  InvalidCommitment: { hint: "A slot commitment is not a valid curve point. Re-seal the batch with the SDK rather than hand-building slots.", retryable: false },
  MilestoneNotFound: { hint: "No milestone with that id. Check get_milestone_count.", retryable: false },
  AlreadySettled: { hint: "This milestone has already been paid. Check get_milestone for the record id.", retryable: false },
  ProofRejected: { hint: "The artifact does not match what the milestone expects. Check you are presenting the exact bytes the milestone was created with.", retryable: false },
  WrongProofKind: { hint: "This milestone expects the other kind of proof. Read get_milestone.kind and call the matching settle method.", retryable: false },
  MilestoneExpired: { hint: "The proof window closed and the funds can be reclaimed by the admin. Ask the employer for a new milestone.", retryable: false },
  MilestoneNotExpired: { hint: "The milestone is still live, so its funds cannot be reclaimed yet. Wait for expires_at.", retryable: false },
  InvalidArtifact: { hint: "An artifact must be 1 to 128 bytes.", retryable: false },
  FxVenueNotAllowed: { hint: "The admin has not allowed this router to buy this token. Call get_fx_venues to see what is allowed.", retryable: false },
  InvalidFxPath: { hint: "A swap route must start at the treasury token, end at the venue's token, and be 2 to 4 hops.", retryable: false },
  FxQuoteTooExpensive: { hint: "The rate moved: buying the payout now costs more of the treasury than you allowed. Re-quote and raise amount_in_max, or wait.", retryable: true },
  MlDsaKeyMismatch: { hint: "The ML-DSA public key presented is not the attestor this milestone named. Right scheme, wrong signer: check which key the employer committed to.", retryable: false },
  FxOutputShortfall: { hint: "The venue took the money and delivered less than it promised. Nothing was paid out. Do not retry this venue; tell the admin.", retryable: false },
};

export type ErrorName = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];
