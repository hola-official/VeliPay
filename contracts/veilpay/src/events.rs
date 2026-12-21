//! VeilPay's own events never carry a payout amount.
use soroban_sdk::{contractevent, Address, BytesN};

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PolicySet {
    #[topic]
    pub operator: Address,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct OperatorRevoked {
    #[topic]
    pub operator: Address,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AuditorKeyUpdated {
    pub version: u32,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PayoutRecorded {
    #[topic]
    pub operator: Address,
    pub record_id: u32,
    pub commitment: BytesN<32>,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SealedBatchCreated {
    #[topic]
    pub operator: Address,
    pub batch_id: u32,
    /// Public by design: the agent's caps are checked against it.
    pub total: i128,
    pub slots: u32,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SlotClaimed {
    #[topic]
    pub batch_id: u32,
    pub slot_id: u32,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct BatchClosed {
    #[topic]
    pub batch_id: u32,
    pub released: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct MilestoneCreated {
    #[topic]
    pub operator: Address,
    #[topic]
    pub recipient: Address,
    pub milestone_id: u32,
    /// Public by design: the agent's caps are checked against it, and the
    /// contractor needs to see the money is reserved.
    pub amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct MilestoneSettled {
    #[topic]
    pub milestone_id: u32,
    pub record_id: u32,
    /// What released it. Lets anyone tie a payment to the delivered work.
    pub artifact: BytesN<32>,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct MilestoneClosed {
    #[topic]
    pub milestone_id: u32,
    pub released: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct FxVenueSet {
    #[topic]
    pub router: Address,
    #[topic]
    pub token_out: Address,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct FxVenueRemoved {
    #[topic]
    pub router: Address,
    #[topic]
    pub token_out: Address,
}

/// A cross-currency payout. The split across recipients stays in the sealed
/// receipts; what is public is the rate the treasury actually got.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct FxPayout {
    #[topic]
    pub operator: Address,
    #[topic]
    pub token_out: Address,
    pub spent_in: i128,
    pub paid_out: i128,
    pub first_record: u32,
}
