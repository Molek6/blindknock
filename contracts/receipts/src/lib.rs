#![no_std]
//! Signed receipts for the visits that a BlindKnock round called for.
//!
//! Once a round is revealed, an inspector appointed by the agency can file one
//! receipt for each drawn site. It holds the fingerprint of a private report, so
//! the report can't be changed later without it showing.
//!
//! This contract only reads from BlindKnock. It proves what an inspector signed
//! and when, not that the visit happened.

mod types;

#[cfg(test)]
mod test;

pub use types::{DataKey, Error, Inspector, Receipt, Visit};

use soroban_sdk::{
    contract, contractevent, contractimpl, xdr::ToXdr, Address, Bytes, BytesN, Env, IntoVal,
    String, Val,
};

/// The deployed BlindKnock contract's interface, read from the built file.
mod blindknock {
    soroban_sdk::contractimport!(file = "../../wasm/blindknock.wasm");
}

pub const MAX_NAME_LENGTH: u32 = 64;

/// drand quicknet's timing, as in `contracts/blindknock/src/drand.rs`.
const DRAND_GENESIS_TIME: u64 = 1_692_803_367;
const DRAND_PERIOD: u64 = 3;

// ML-DSA context strings. They stop a signature for one action being used for another.
const APPOINT: &[u8] = b"blindknock:appoint:v1";
const DISMISS: &[u8] = b"blindknock:dismiss:v1";
const FILE: &[u8] = b"blindknock:file:v1";

#[contractevent]
pub struct Appointed {
    #[topic]
    pub agency: BytesN<32>,
    #[topic]
    pub inspector: BytesN<32>,
    pub name: String,
}

#[contractevent]
pub struct Dismissed {
    #[topic]
    pub agency: BytesN<32>,
    #[topic]
    pub inspector: BytesN<32>,
}

#[contractevent]
pub struct Filed {
    #[topic]
    pub agency: BytesN<32>,
    #[topic]
    pub number: u32,
    #[topic]
    pub site: u32,
    pub receipt: Receipt,
}

#[contract]
pub struct Receipts;

#[contractimpl]
impl Receipts {
    /// `blindknock` is the contract that holds the rounds. It can't be changed.
    pub fn __constructor(env: Env, blindknock: Address) {
        env.storage()
            .instance()
            .set(&DataKey::BlindKnock, &blindknock);
    }

    /// Lets a key file receipts for an agency. Returns its ID, the SHA-256 of the key.
    ///
    /// `signature` is the agency's, over `(agency, name, public_key)`.
    pub fn appoint(
        env: Env,
        agency: BytesN<32>,
        name: String,
        public_key: BytesN<1952>,
        signature: BytesN<3309>,
    ) -> Result<BytesN<32>, Error> {
        if name.is_empty() || name.len() > MAX_NAME_LENGTH {
            return Err(Error::InvalidText);
        }
        let agency_key = agency_key(&env, &agency)?;
        let id = env.crypto().sha256(public_key.as_ref()).to_bytes();
        let key = DataKey::Inspector(agency.clone(), id.clone());
        if env.storage().persistent().has(&key) {
            return Err(Error::InspectorExists);
        }
        verify_signature(
            &env,
            &agency_key,
            APPOINT,
            (agency.clone(), name.clone(), public_key.clone()),
            &signature,
        );

        let inspector = Inspector {
            name: name.clone(),
            public_key,
            dismissed_at: None,
        };
        save(&env, &key, &inspector);
        Appointed {
            agency,
            inspector: id.clone(),
            name,
        }
        .publish(&env);
        Ok(id)
    }

    /// Stops a key from filing more receipts. It can't be appointed again.
    ///
    /// `signature` is the agency's, over `(agency, inspector)`.
    pub fn dismiss(
        env: Env,
        agency: BytesN<32>,
        inspector: BytesN<32>,
        signature: BytesN<3309>,
    ) -> Result<(), Error> {
        let mut record = load_inspector(&env, &agency, &inspector)?;
        if record.dismissed_at.is_some() {
            return Err(Error::InspectorDismissed);
        }
        verify_signature(
            &env,
            &agency_key(&env, &agency)?,
            DISMISS,
            (agency.clone(), inspector.clone()),
            &signature,
        );

        record.dismissed_at = Some(env.ledger().timestamp());
        let key = DataKey::Inspector(agency.clone(), inspector.clone());
        save(&env, &key, &record);
        Dismissed { agency, inspector }.publish(&env);
        Ok(())
    }

    /// Files the receipt for one drawn site. It can't be replaced.
    ///
    /// `site` is the site's position in the list, counted from 0. `signature` is the
    /// inspector's, over `(agency, number, site, visit)`.
    pub fn file(
        env: Env,
        agency: BytesN<32>,
        number: u32,
        site: u32,
        inspector: BytesN<32>,
        visit: Visit,
        signature: BytesN<3309>,
    ) -> Result<(), Error> {
        let record = load_inspector(&env, &agency, &inspector)?;
        if record.dismissed_at.is_some() {
            return Err(Error::InspectorDismissed);
        }
        let Ok(Ok(round)) = blindknock(&env).try_get_round(&agency, &number) else {
            return Err(Error::RoundNotFound);
        };
        let revealed_at = round.revealed_at.ok_or(Error::RoundNotRevealed)?;
        if !round.picks.contains(site) {
            return Err(Error::SiteNotDrawn);
        }
        // BlindKnock has already checked that this drand round is in range.
        let drawn_at = DRAND_GENESIS_TIME + (round.plan.drand_round - 1) * DRAND_PERIOD;
        if !(drawn_at..=revealed_at).contains(&visit.visited_at) {
            return Err(Error::VisitOutsideRound);
        }
        let key = DataKey::Receipt(agency.clone(), number, site);
        if env.storage().persistent().has(&key) {
            return Err(Error::ReceiptExists);
        }
        verify_signature(
            &env,
            &record.public_key,
            FILE,
            (agency.clone(), number, site, visit.clone()),
            &signature,
        );

        let receipt = Receipt {
            inspector,
            visit,
            filed_at: env.ledger().timestamp(),
        };
        save(&env, &key, &receipt);
        Filed {
            agency,
            number,
            site,
            receipt,
        }
        .publish(&env);
        Ok(())
    }

    pub fn get_inspector(
        env: Env,
        agency: BytesN<32>,
        inspector: BytesN<32>,
    ) -> Result<Inspector, Error> {
        load_inspector(&env, &agency, &inspector)
    }

    pub fn get_receipt(
        env: Env,
        agency: BytesN<32>,
        number: u32,
        site: u32,
    ) -> Result<Receipt, Error> {
        env.storage()
            .persistent()
            .get(&DataKey::Receipt(agency, number, site))
            .ok_or(Error::ReceiptNotFound)
    }

    /// The BlindKnock contract whose rounds are being reported on.
    pub fn blindknock(env: Env) -> Address {
        blindknock_address(&env)
    }
}

fn blindknock_address(env: &Env) -> Address {
    env.storage()
        .instance()
        .get(&DataKey::BlindKnock)
        .expect("set by the constructor")
}

fn blindknock(env: &Env) -> blindknock::Client<'_> {
    blindknock::Client::new(env, &blindknock_address(env))
}

fn agency_key(env: &Env, agency: &BytesN<32>) -> Result<BytesN<1952>, Error> {
    match blindknock(env).try_get_agency(agency) {
        Ok(Ok(record)) => Ok(record.public_key),
        _ => Err(Error::AgencyNotFound),
    }
}

fn load_inspector(
    env: &Env,
    agency: &BytesN<32>,
    inspector: &BytesN<32>,
) -> Result<Inspector, Error> {
    env.storage()
        .persistent()
        .get(&DataKey::Inspector(agency.clone(), inspector.clone()))
        .ok_or(Error::InspectorNotFound)
}

/// The bytes that are signed: the XDR of `(network ID, contract, values)`, as in
/// BlindKnock, but with this contract's own address.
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

/// Stores a record for as long as the network allows, and keeps the contract
/// itself alive as long. Anyone can extend or restore both later.
fn save<T: IntoVal<Env, Val>>(env: &Env, key: &DataKey, value: &T) {
    let max_ttl = env.storage().max_ttl();
    let storage = env.storage().persistent();
    storage.set(key, value);
    storage.extend_ttl(key, max_ttl, max_ttl);
    env.storage().instance().extend_ttl(max_ttl, max_ttl);
}
