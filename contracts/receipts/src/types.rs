use soroban_sdk::{contracterror, contracttype, BytesN, String};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// BlindKnock has no agency with this ID.
    AgencyNotFound = 1,
    /// The agency has no round with this number.
    RoundNotFound = 2,
    InspectorNotFound = 3,
    /// The agency has already appointed this key, even if it was dismissed later.
    InspectorExists = 4,
    InspectorDismissed = 5,
    /// The name is empty or too long.
    InvalidText = 6,
    /// The round's sites are still secret, so a receipt would give one away.
    RoundNotRevealed = 7,
    /// The draw did not pick this site.
    SiteNotDrawn = 8,
    /// The visit was not between the draw and the reveal.
    VisitOutsideRound = 9,
    ReceiptExists = 10,
    ReceiptNotFound = 11,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Inspector {
    /// The agency's own label for this key.
    pub name: String,
    /// ML-DSA-65 public key.
    pub public_key: BytesN<1952>,
    /// Unix time of dismissal. Receipts filed before it still stand.
    pub dismissed_at: Option<u64>,
}

/// What an inspector says about one visit.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Visit {
    /// SHA-256 of the report file. The report itself stays private.
    pub report_hash: BytesN<32>,
    /// Unix time of the visit, as the inspector states it.
    pub visited_at: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Receipt {
    pub inspector: BytesN<32>,
    pub visit: Visit,
    /// Ledger time at which the receipt was filed.
    pub filed_at: u64,
}

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    /// Address of the BlindKnock contract whose rounds are being reported on.
    BlindKnock,
    /// Agency ID and inspector ID.
    Inspector(BytesN<32>, BytesN<32>),
    /// Agency ID, round number and position in the site list.
    Receipt(BytesN<32>, u32, u32),
}
