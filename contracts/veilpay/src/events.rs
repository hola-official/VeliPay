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
