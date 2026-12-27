#![no_std]
//! BlindKnock: surprise inspections nobody can rig.
//!
//! An agency commits to a site list and a hidden secret before a public random
//! number exists. The two together decide which sites are inspected. After the
//! visits the agency reveals the secret, and the contract repeats the draw and
//! accepts only the sites it produced.

mod drand;
mod draw;
mod types;

#[cfg(test)]
mod test;

pub use types::{Agency, DataKey, Error, Plan, Round, Status};

use soroban_sdk::{
    contract, contractevent, contractimpl, xdr::ToXdr, Bytes, BytesN, Env, IntoVal, String, Val,
    Vec,
};

/// How far ahead the drand round must be when an agency commits. Covers the gap
/// between a ledger's timestamp and real time.
pub const MIN_LEAD_SECONDS: u64 = 60;
pub const MAX_SITES: u32 = 100_000;
pub const MAX_PICKS: u32 = 50;
pub const MAX_NAME_LENGTH: u32 = 64;
pub const MAX_URI_LENGTH: u32 = 256;

// ML-DSA context strings. They stop a signature for one action being used for another.
const REGISTER: &[u8] = b"blindknock:register:v1";
const COMMIT: &[u8] = b"blindknock:commit:v1";
const REVEAL: &[u8] = b"blindknock:reveal:v1";

#[contractevent]
pub struct Registered {
    #[topic]
    pub agency: BytesN<32>,
    pub name: String,
}

#[contractevent]
pub struct Committed {
    #[topic]
    pub agency: BytesN<32>,
    #[topic]
    pub number: u32,
    pub plan: Plan,
}

#[contractevent]
pub struct Drawn {
    #[topic]
    pub agency: BytesN<32>,
    #[topic]
    pub number: u32,
    pub randomness: BytesN<32>,
}

#[contractevent]
pub struct Revealed {
    #[topic]
    pub agency: BytesN<32>,
    #[topic]
    pub number: u32,
    pub picks: Vec<u32>,
}

#[contract]
pub struct BlindKnock;

#[contractimpl]
impl BlindKnock {
    /// Registers an agency and returns its ID, the SHA-256 of its public key.
    ///
    /// The name is the agency's own claim. Nothing here proves who holds the key.
    /// `signature` covers `(name)`; see [`Self::signing_payload`].
    pub fn register(
        env: Env,
        name: String,
        public_key: BytesN<1952>,
        signature: BytesN<3309>,
    ) -> Result<BytesN<32>, Error> {
        if name.is_empty() || name.len() > MAX_NAME_LENGTH {
            return Err(Error::InvalidText);
        }
        let id = env.crypto().sha256(public_key.as_ref()).to_bytes();
        let key = DataKey::Agency(id.clone());
        if env.storage().persistent().has(&key) {
            return Err(Error::AgencyExists);
        }
        verify_signature(&env, &public_key, REGISTER, (name.clone(),), &signature);

        let agency = Agency {
            name: name.clone(),
            public_key,
            round_count: 0,
        };
        save(&env, &key, &agency);
        Registered {
            agency: id.clone(),
            name,
        }
        .publish(&env);
        Ok(id)
    }

    /// Starts a round and returns its number.
    ///
    /// `signature` covers `(agency, number, plan)`, where `number` is the agency's
    /// `round_count` plus one. That makes each signature usable only once.
    pub fn commit(
        env: Env,
        agency: BytesN<32>,
        plan: Plan,
        signature: BytesN<3309>,
    ) -> Result<u32, Error> {
        let mut record = load_agency(&env, &agency)?;
        check_plan(&env, &plan)?;

        let secret_key = DataKey::UsedSecret(agency.clone(), plan.secret_hash.clone());
        if env.storage().persistent().has(&secret_key) {
            return Err(Error::SecretReused);
        }

        let number = record.round_count + 1;
        verify_signature(
            &env,
            &record.public_key,
            COMMIT,
            (agency.clone(), number, plan.clone()),
            &signature,
        );

        record.round_count = number;
        save(&env, &DataKey::Agency(agency.clone()), &record);
        save(&env, &secret_key, &());
        let round = Round {
            plan: plan.clone(),
            committed_at: env.ledger().timestamp(),
            randomness: None,
            secret: None,
            picks: Vec::new(&env),
            revealed_at: None,
        };
        save(&env, &DataKey::Round(agency.clone(), number), &round);
        Committed {
            agency,
            number,
            plan,
        }
        .publish(&env);
        Ok(number)
    }

    /// Records the public random number for a round. Anyone can call this.
    ///
    /// `drand_signature` is drand's signature as an uncompressed G1 point.
    pub fn submit_randomness(
        env: Env,
        agency: BytesN<32>,
        number: u32,
        drand_signature: BytesN<96>,
    ) -> Result<BytesN<32>, Error> {
        let mut round = load_round(&env, &agency, number)?;
        if round.randomness.is_some() {
            return Err(Error::RandomnessAlreadySet);
        }
        if !drand::verify(&env, round.plan.drand_round, &drand_signature) {
            return Err(Error::InvalidRandomness);
        }

        let randomness = env.crypto().sha256(drand_signature.as_ref()).to_bytes();
        round.randomness = Some(randomness.clone());
        save(&env, &DataKey::Round(agency.clone(), number), &round);
        Drawn {
            agency,
            number,
            randomness: randomness.clone(),
        }
        .publish(&env);
        Ok(randomness)
    }

    /// Publishes the secret and the chosen sites, after the visits.
    ///
    /// The contract repeats the draw and refuses any other list of sites. A reveal
    /// after the deadline is accepted but stays marked as late.
    /// `signature` covers `(agency, number, secret, picks)`.
    pub fn reveal(
        env: Env,
        agency: BytesN<32>,
        number: u32,
        secret: BytesN<32>,
        picks: Vec<u32>,
        signature: BytesN<3309>,
    ) -> Result<(), Error> {
        let record = load_agency(&env, &agency)?;
        let mut round = load_round(&env, &agency, number)?;
        if round.revealed_at.is_some() {
            return Err(Error::AlreadyRevealed);
        }
        let randomness = round.randomness.clone().ok_or(Error::RandomnessMissing)?;
        if env.crypto().sha256(secret.as_ref()).to_bytes() != round.plan.secret_hash {
            return Err(Error::WrongSecret);
        }
        let drawn = draw::pick_sites(
            &env,
            &secret,
            &randomness,
            round.plan.site_count,
            round.plan.pick_count,
        );
        if picks != drawn {
            return Err(Error::WrongPicks);
        }
        verify_signature(
            &env,
            &record.public_key,
            REVEAL,
            (agency.clone(), number, secret.clone(), picks.clone()),
            &signature,
        );

        round.secret = Some(secret);
        round.picks = picks.clone();
        round.revealed_at = Some(env.ledger().timestamp());
        save(&env, &DataKey::Round(agency.clone(), number), &round);
        Revealed {
            agency,
            number,
            picks,
        }
        .publish(&env);
        Ok(())
    }

    pub fn get_agency(env: Env, agency: BytesN<32>) -> Result<Agency, Error> {
        load_agency(&env, &agency)
    }

    pub fn get_round(env: Env, agency: BytesN<32>, number: u32) -> Result<Round, Error> {
        load_round(&env, &agency, number)
    }

    pub fn status(env: Env, agency: BytesN<32>, number: u32) -> Result<Status, Error> {
        let round = load_round(&env, &agency, number)?;
        let deadline = round.plan.reveal_deadline;
        Ok(match (round.revealed_at, &round.randomness) {
            (Some(revealed_at), _) if revealed_at > deadline => Status::RevealedLate,
            (Some(_), _) => Status::Revealed,
            _ if env.ledger().timestamp() > deadline => Status::Overdue,
            (None, Some(_)) => Status::AwaitingReveal,
            (None, None) => Status::AwaitingRandomness,
        })
    }

    /// The bytes an agency signs: the XDR of `(network ID, contract, values)`.
    ///
    /// Signers should build this themselves instead of trusting a server's answer.
    /// It is public so that they can test their version against the contract.
    pub fn signing_payload(env: Env, values: Val) -> Bytes {
        signing_payload(&env, values)
    }
}

fn check_plan(env: &Env, plan: &Plan) -> Result<(), Error> {
    if plan.list_uri.is_empty() || plan.list_uri.len() > MAX_URI_LENGTH {
        return Err(Error::InvalidText);
    }
    let counts_ok = plan.site_count <= MAX_SITES
        && (1..=MAX_PICKS).contains(&plan.pick_count)
        && plan.pick_count < plan.site_count;
    if !counts_ok {
        return Err(Error::InvalidCounts);
    }
    let draw_time = drand::round_time(plan.drand_round).ok_or(Error::DrandRoundTooSoon)?;
    if draw_time < env.ledger().timestamp() + MIN_LEAD_SECONDS {
        return Err(Error::DrandRoundTooSoon);
    }
    if plan.reveal_deadline <= draw_time {
        return Err(Error::InvalidDeadline);
    }
    Ok(())
}

fn signing_payload(env: &Env, values: Val) -> Bytes {
    (
        env.ledger().network_id(),
        env.current_contract_address(),
        values,
    )
        .to_xdr(env)
}

/// Traps if the signature is not valid.
fn verify_signature(
    env: &Env,
    public_key: &BytesN<1952>,
    action: &[u8],
    values: impl IntoVal<Env, Val>,
    signature: &BytesN<3309>,
) {
    let payload = signing_payload(env, values.into_val(env));
    env.crypto().ml_dsa_65_verify(
        public_key,
        &payload,
        signature,
        &Bytes::from_slice(env, action),
    );
}

/// Stores a record for as long as the network allows. Anyone can extend or
/// restore it later, so an old round is never lost.
fn save<T: IntoVal<Env, Val>>(env: &Env, key: &DataKey, value: &T) {
    let storage = env.storage().persistent();
    storage.set(key, value);
    let max_ttl = env.storage().max_ttl();
    storage.extend_ttl(key, max_ttl, max_ttl);
}

fn load_agency(env: &Env, id: &BytesN<32>) -> Result<Agency, Error> {
    env.storage()
        .persistent()
        .get(&DataKey::Agency(id.clone()))
        .ok_or(Error::AgencyNotFound)
}

fn load_round(env: &Env, agency: &BytesN<32>, number: u32) -> Result<Round, Error> {
    env.storage()
        .persistent()
        .get(&DataKey::Round(agency.clone(), number))
        .ok_or(Error::RoundNotFound)
}
