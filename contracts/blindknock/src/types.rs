use soroban_sdk::{contracterror, contracttype, BytesN, String, Vec};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    AgencyExists = 1,
    AgencyNotFound = 2,
    RoundNotFound = 3,
    /// The name or list address is empty or too long.
    InvalidText = 4,
    /// `site_count` or `pick_count` is outside the allowed range.
    InvalidCounts = 5,
    /// The drand round may already be public, or is out of range.
    DrandRoundTooSoon = 6,
    /// The reveal deadline is not after the drand round.
    InvalidDeadline = 7,
    /// The agency has used this secret before, so it may be known.
    SecretReused = 8,
    RandomnessAlreadySet = 9,
    /// The signature is not drand's signature for this round's drand round.
    InvalidRandomness = 10,
    RandomnessMissing = 11,
    AlreadyRevealed = 12,
    /// The secret does not match the hash the agency committed to.
    WrongSecret = 13,
    /// The listed sites are not the ones the draw produced.
    WrongPicks = 14,
}

/// What an agency fixes before the random number exists.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Plan {
    /// SHA-256 of the site list file.
    pub list_hash: BytesN<32>,
    /// Where the site list is published.
    pub list_uri: String,
    pub site_count: u32,
    pub pick_count: u32,
    /// SHA-256 of a random 32-byte secret.
    pub secret_hash: BytesN<32>,
    /// The drand quicknet round that will decide the draw.
    pub drand_round: u64,
    /// Unix time by which the agency promises to reveal.
    pub reveal_deadline: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Round {
    pub plan: Plan,
    pub committed_at: u64,
    /// SHA-256 of drand's uncompressed signature, once submitted.
    pub randomness: Option<BytesN<32>>,
    /// The agency's secret, once revealed.
    pub secret: Option<BytesN<32>>,
    /// Chosen positions in the site list, counted from 0, in draw order.
    /// Empty until the reveal.
    pub picks: Vec<u32>,
    pub revealed_at: Option<u64>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Agency {
    pub name: String,
    /// ML-DSA-65 public key.
    pub public_key: BytesN<1952>,
    /// Rounds are numbered 1 to `round_count`, so none can be hidden.
    pub round_count: u32,
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Status {
    AwaitingRandomness = 0,
    AwaitingReveal = 1,
    Overdue = 2,
    Revealed = 3,
    RevealedLate = 4,
}

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    /// Agency ID.
    Agency(BytesN<32>),
    /// Agency ID and round number.
    Round(BytesN<32>, u32),
    /// Agency ID and secret hash.
    UsedSecret(BytesN<32>, BytesN<32>),
}
