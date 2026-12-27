extern crate std;

use ml_dsa::{signature::Keypair, MlDsa65, SigningKey, B32};
use soroban_sdk::{
    bytesn,
    testutils::{EnvTestConfig, Ledger},
    vec, Address, Bytes, BytesN, Env, IntoVal, String, Val, Vec,
};

use crate::{
    drand, draw, BlindKnock, BlindKnockClient, Error, Plan, Status, COMMIT, MAX_PICKS, REGISTER,
    REVEAL,
};

/// A real quicknet round, published 2026-05-20 18:10:21 UTC.
/// https://drand.cloudflare.com/52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971/public/28832419
const DRAND_ROUND: u64 = 28_832_419;
const DRAND_TIME: u64 = 1_779_300_621;
const COMMIT_TIME: u64 = DRAND_TIME - 120;
const DEADLINE: u64 = DRAND_TIME + 86_400;

fn drand_signature(env: &Env) -> BytesN<96> {
    bytesn!(env, 0x0cab0748f165c5f961538d5e4b400a989db7af6f389072dcfc230af10ddddb3173213cd049bc39e2279b0bf9e15adb88161613f23e2b4b27043d537aba780f2d37446061b61d36b61a27eeda96d344bfb0aa0ab837728b531e466c9e5860895b)
}

struct Setup {
    env: Env,
    client: BlindKnockClient<'static>,
    key: SigningKey<MlDsa65>,
    agency: BytesN<32>,
    secret: BytesN<32>,
}

fn sign(
    key: &SigningKey<MlDsa65>,
    env: &Env,
    contract: &Address,
    action: &[u8],
    values: Val,
) -> BytesN<3309> {
    let payload = env.as_contract(contract, || crate::signing_payload(env, values));
    let payload: std::vec::Vec<u8> = payload.iter().collect();
    let signature = key
        .expanded_key()
        .sign_deterministic(&payload, action)
        .unwrap();
    BytesN::from_array(env, signature.encode().as_slice().try_into().unwrap())
}

impl Setup {
    fn new() -> Self {
        let env = Env::new_with_config(EnvTestConfig {
            capture_snapshot_at_drop: false,
        });
        env.ledger().set_timestamp(COMMIT_TIME);
        let contract = env.register(BlindKnock, ());
        let client = BlindKnockClient::new(&env, &contract);
        let key = SigningKey::<MlDsa65>::from_seed(&B32::from([7u8; 32]));

        let name = String::from_str(&env, "Harbour Watch");
        let public_key = public_key(&env, &key);
        let signature = sign(
            &key,
            &env,
            &contract,
            REGISTER,
            (name.clone(),).into_val(&env),
        );
        let agency = client.register(&name, &public_key, &signature);
        let secret = BytesN::from_array(&env, &[42u8; 32]);
        Self {
            env,
            client,
            key,
            agency,
            secret,
        }
    }

    fn plan(&self) -> Plan {
        Plan {
            list_hash: BytesN::from_array(&self.env, &[1u8; 32]),
            list_uri: String::from_str(&self.env, "sites.json"),
            site_count: 20,
            pick_count: 3,
            secret_hash: self.env.crypto().sha256(self.secret.as_ref()).to_bytes(),
            drand_round: DRAND_ROUND,
            reveal_deadline: DEADLINE,
        }
    }

    fn sign(&self, action: &[u8], values: Val) -> BytesN<3309> {
        sign(&self.key, &self.env, &self.client.address, action, values)
    }

    fn commit_signature(&self, number: u32, plan: &Plan) -> BytesN<3309> {
        let values = (self.agency.clone(), number, plan.clone());
        self.sign(COMMIT, values.into_val(&self.env))
    }

    fn try_commit(&self, number: u32, plan: &Plan) -> Result<u32, Error> {
        let signature = self.commit_signature(number, plan);
        match self.client.try_commit(&self.agency, plan, &signature) {
            Ok(number) => Ok(number.unwrap()),
            Err(error) => Err(error.unwrap()),
        }
    }

    fn try_reveal(&self, secret: &BytesN<32>, picks: &Vec<u32>) -> Result<(), Error> {
        let values = (self.agency.clone(), 1u32, secret.clone(), picks.clone());
        let signature = self.sign(REVEAL, values.into_val(&self.env));
        match self
            .client
            .try_reveal(&self.agency, &1, secret, picks, &signature)
        {
            Ok(_) => Ok(()),
            Err(error) => Err(error.unwrap()),
        }
    }

    /// Commits round 1 and submits the real random number.
    fn drawn(&self) -> Vec<u32> {
        self.try_commit(1, &self.plan()).unwrap();
        self.env.ledger().set_timestamp(DRAND_TIME + 5);
        let randomness =
            self.client
                .submit_randomness(&self.agency, &1, &drand_signature(&self.env));
        draw::pick_sites(&self.env, &self.secret, &randomness, 20, 3)
    }

    fn status(&self) -> Status {
        self.client.status(&self.agency, &1)
    }
}

fn public_key(env: &Env, key: &SigningKey<MlDsa65>) -> BytesN<1952> {
    let bytes = key.verifying_key().encode();
    BytesN::from_array(env, bytes.as_slice().try_into().unwrap())
}

// ---- Public random number ----

#[test]
fn accepts_a_real_drand_round() {
    let env = Env::default();
    assert_eq!(drand::round_time(DRAND_ROUND), Some(DRAND_TIME));
    assert!(drand::verify(&env, DRAND_ROUND, &drand_signature(&env)));
}

#[test]
fn rejects_a_real_signature_for_another_round() {
    let env = Env::default();
    let signature = drand_signature(&env);
    assert!(!drand::verify(&env, DRAND_ROUND + 1, &signature));
    assert!(!drand::verify(&env, DRAND_ROUND - 1, &signature));
}

#[test]
#[should_panic(expected = "Error(Crypto, InvalidInput)")]
fn rejects_bytes_that_are_not_a_signature() {
    let env = Env::default();
    drand::verify(&env, DRAND_ROUND, &BytesN::from_array(&env, &[9u8; 96]));
}

/// (0, 2) is on the curve but outside the subgroup. If such points were allowed,
/// one round could have several valid signatures and so several results.
#[test]
#[should_panic(expected = "Error(Crypto, InvalidInput)")]
fn rejects_a_point_outside_the_subgroup() {
    let env = Env::default();
    let mut point = [0u8; 96];
    point[95] = 2;
    drand::verify(&env, DRAND_ROUND, &BytesN::from_array(&env, &point));
}

#[test]
fn round_time_handles_out_of_range_rounds() {
    assert_eq!(drand::round_time(0), None);
    assert_eq!(drand::round_time(1), Some(drand::GENESIS_TIME));
    assert_eq!(drand::round_time(u64::MAX), None);
}

#[test]
fn random_number_check_fits_in_a_transaction() {
    let t = Setup::new();
    t.drawn();
    let used = t.env.cost_estimate().resources().instructions;
    std::println!("submit_randomness instructions (native): {used}");
    assert!(used < 60_000_000);
}

// ---- Draw ----

#[test]
fn picks_are_different_and_in_range() {
    let env = Env::default();
    for seed in 0..40u8 {
        let secret = BytesN::from_array(&env, &[seed; 32]);
        let randomness = BytesN::from_array(&env, &[seed ^ 0xff; 32]);
        let picks = draw::pick_sites(&env, &secret, &randomness, 12, 11);
        let unique: std::collections::BTreeSet<u32> = picks.iter().collect();
        assert_eq!(unique.len(), 11);
        assert!(unique.iter().all(|site| *site < 12));
    }
}

#[test]
fn every_site_is_picked_about_equally_often() {
    let env = Env::default();
    env.cost_estimate().budget().reset_unlimited();
    let mut counts = [0u32; 10];
    for trial in 0..2_000u32 {
        let mut secret = [0u8; 32];
        secret[..4].copy_from_slice(&trial.to_be_bytes());
        let secret = BytesN::from_array(&env, &secret);
        let randomness = BytesN::from_array(&env, &[5u8; 32]);
        for site in draw::pick_sites(&env, &secret, &randomness, 10, 3).iter() {
            counts[site as usize] += 1;
        }
    }
    // Expected 600 each, with a standard deviation near 20.
    assert!(counts.iter().all(|c| (500..700).contains(c)), "{counts:?}");
}

/// `test/protocol.test.js` checks the same values against the JavaScript version.
#[test]
fn draw_matches_the_javascript_version() {
    let env = Env::default();
    let secret = BytesN::from_array(&env, &[42u8; 32]);
    let randomness = env
        .crypto()
        .sha256(drand_signature(&env).as_ref())
        .to_bytes();
    let picks = draw::pick_sites(&env, &secret, &randomness, 20, 3);
    assert_eq!(picks, vec![&env, 8, 14, 4]);
}

// ---- Full round ----

#[test]
fn honest_round_is_accepted() {
    let t = Setup::new();
    assert_eq!(t.try_commit(1, &t.plan()), Ok(1));
    assert_eq!(t.status(), Status::AwaitingRandomness);

    t.env.ledger().set_timestamp(DRAND_TIME + 5);
    let randomness = t
        .client
        .submit_randomness(&t.agency, &1, &drand_signature(&t.env));
    assert_eq!(t.status(), Status::AwaitingReveal);

    let picks = draw::pick_sites(&t.env, &t.secret, &randomness, 20, 3);
    assert_eq!(t.try_reveal(&t.secret, &picks), Ok(()));
    assert_eq!(t.status(), Status::Revealed);

    let round = t.client.get_round(&t.agency, &1);
    assert_eq!(round.picks, picks);
    assert_eq!(t.client.get_agency(&t.agency).round_count, 1);
}

#[test]
fn rigged_picks_are_refused() {
    let t = Setup::new();
    let honest = t.drawn();

    let mut swapped = honest.clone();
    let replacement = (0..20).find(|site| !honest.contains(site)).unwrap();
    swapped.set(0, replacement);
    assert_eq!(t.try_reveal(&t.secret, &swapped), Err(Error::WrongPicks));

    let mut missing = honest.clone();
    missing.pop_back();
    assert_eq!(t.try_reveal(&t.secret, &missing), Err(Error::WrongPicks));

    // The round is still open for the honest answer.
    assert_eq!(t.try_reveal(&t.secret, &honest), Ok(()));
}

#[test]
fn a_different_secret_is_refused() {
    let t = Setup::new();
    let picks = t.drawn();
    let other = BytesN::from_array(&t.env, &[43u8; 32]);
    assert_eq!(t.try_reveal(&other, &picks), Err(Error::WrongSecret));
}

#[test]
fn a_round_is_revealed_once() {
    let t = Setup::new();
    let picks = t.drawn();
    t.try_reveal(&t.secret, &picks).unwrap();
    assert_eq!(t.try_reveal(&t.secret, &picks), Err(Error::AlreadyRevealed));
}

#[test]
fn reveal_needs_the_random_number() {
    let t = Setup::new();
    t.try_commit(1, &t.plan()).unwrap();
    let picks = vec![&t.env, 1, 2, 3];
    assert_eq!(
        t.try_reveal(&t.secret, &picks),
        Err(Error::RandomnessMissing)
    );
}

#[test]
fn missed_deadline_is_visible_for_good() {
    let t = Setup::new();
    let picks = t.drawn();
    t.env.ledger().set_timestamp(DEADLINE);
    assert_eq!(t.status(), Status::AwaitingReveal);
    t.env.ledger().set_timestamp(DEADLINE + 1);
    assert_eq!(t.status(), Status::Overdue);
    t.try_reveal(&t.secret, &picks).unwrap();
    assert_eq!(t.status(), Status::RevealedLate);
}

#[test]
fn random_number_from_another_round_is_refused() {
    let t = Setup::new();
    let mut plan = t.plan();
    plan.drand_round += 1;
    t.try_commit(1, &plan).unwrap();
    let result = t
        .client
        .try_submit_randomness(&t.agency, &1, &drand_signature(&t.env));
    assert_eq!(result, Err(Ok(Error::InvalidRandomness)));
}

#[test]
fn random_number_is_set_once() {
    let t = Setup::new();
    t.drawn();
    let result = t
        .client
        .try_submit_randomness(&t.agency, &1, &drand_signature(&t.env));
    assert_eq!(result, Err(Ok(Error::RandomnessAlreadySet)));
}

// ---- Commit rules ----

#[test]
fn drand_round_must_be_a_minute_away() {
    let t = Setup::new();
    t.env.ledger().set_timestamp(DRAND_TIME - 59);
    assert_eq!(t.try_commit(1, &t.plan()), Err(Error::DrandRoundTooSoon));
    t.env.ledger().set_timestamp(DRAND_TIME + 1_000);
    assert_eq!(t.try_commit(1, &t.plan()), Err(Error::DrandRoundTooSoon));
    t.env.ledger().set_timestamp(DRAND_TIME - 60);
    assert_eq!(t.try_commit(1, &t.plan()), Ok(1));
}

#[test]
fn bad_plans_are_refused() {
    let t = Setup::new();
    let refuse = |change: &dyn Fn(&mut Plan), expected: Error| {
        let mut plan = t.plan();
        change(&mut plan);
        assert_eq!(t.try_commit(1, &plan), Err(expected));
    };
    refuse(&|p| p.pick_count = 0, Error::InvalidCounts);
    refuse(&|p| p.pick_count = 20, Error::InvalidCounts);
    refuse(&|p| p.site_count = 100_001, Error::InvalidCounts);
    refuse(
        &|p| {
            p.site_count = 1_000;
            p.pick_count = MAX_PICKS + 1;
        },
        Error::InvalidCounts,
    );
    refuse(&|p| p.reveal_deadline = DRAND_TIME, Error::InvalidDeadline);
    refuse(&|p| p.drand_round = 0, Error::DrandRoundTooSoon);
    refuse(
        &|p| p.list_uri = String::from_str(&t.env, ""),
        Error::InvalidText,
    );
}

#[test]
fn a_secret_cannot_be_used_twice() {
    let t = Setup::new();
    t.try_commit(1, &t.plan()).unwrap();
    assert_eq!(t.try_commit(2, &t.plan()), Err(Error::SecretReused));
}

#[test]
fn largest_round_can_be_revealed() {
    let t = Setup::new();
    let mut plan = t.plan();
    plan.site_count = crate::MAX_SITES;
    plan.pick_count = MAX_PICKS;
    t.try_commit(1, &plan).unwrap();
    let randomness = t
        .client
        .submit_randomness(&t.agency, &1, &drand_signature(&t.env));
    let picks = draw::pick_sites(&t.env, &t.secret, &randomness, crate::MAX_SITES, MAX_PICKS);
    assert_eq!(t.try_reveal(&t.secret, &picks), Ok(()));
}

// ---- Signatures ----

#[test]
#[should_panic(expected = "Error(Crypto, InvalidInput)")]
fn another_key_cannot_commit() {
    let mut t = Setup::new();
    t.key = SigningKey::<MlDsa65>::from_seed(&B32::from([8u8; 32]));
    let plan = t.plan();
    let signature = t.commit_signature(1, &plan);
    t.client.commit(&t.agency, &plan, &signature);
}

#[test]
#[should_panic(expected = "Error(Crypto, InvalidInput)")]
fn a_signature_cannot_be_used_for_the_next_round() {
    let t = Setup::new();
    t.try_commit(1, &t.plan()).unwrap();
    let mut plan = t.plan();
    plan.secret_hash = BytesN::from_array(&t.env, &[3u8; 32]);
    let signature = t.commit_signature(1, &plan);
    t.client.commit(&t.agency, &plan, &signature);
}

#[test]
#[should_panic(expected = "Error(Crypto, InvalidInput)")]
fn a_signature_for_another_action_is_refused() {
    let t = Setup::new();
    let plan = t.plan();
    let values = (t.agency.clone(), 1u32, plan.clone());
    let signature = t.sign(REVEAL, values.into_val(&t.env));
    t.client.commit(&t.agency, &plan, &signature);
}

#[test]
#[should_panic(expected = "Error(Crypto, InvalidInput)")]
fn a_signature_for_another_contract_is_refused() {
    let t = Setup::new();
    let other = t.env.register(BlindKnock, ());
    let plan = t.plan();
    let values = (t.agency.clone(), 1u32, plan.clone());
    let signature = sign(&t.key, &t.env, &other, COMMIT, values.into_val(&t.env));
    t.client.commit(&t.agency, &plan, &signature);
}

#[test]
fn an_agency_registers_once() {
    let t = Setup::new();
    let name = String::from_str(&t.env, "Harbour Watch");
    let signature = t.sign(REGISTER, (name.clone(),).into_val(&t.env));
    let result = t
        .client
        .try_register(&name, &public_key(&t.env, &t.key), &signature);
    assert_eq!(result, Err(Ok(Error::AgencyExists)));
}

#[test]
fn unknown_records_are_reported() {
    let t = Setup::new();
    let nobody = BytesN::from_array(&t.env, &[0u8; 32]);
    assert_eq!(
        t.client.try_get_agency(&nobody),
        Err(Ok(Error::AgencyNotFound))
    );
    assert_eq!(
        t.client.try_get_round(&t.agency, &1),
        Err(Ok(Error::RoundNotFound))
    );
}

/// `test/protocol.test.js` builds the same signature in JavaScript.
#[test]
fn signature_matches_the_javascript_version() {
    let t = Setup::new();
    let contract = Address::from_str(
        &t.env,
        "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    );
    t.env.register_at(&contract, BlindKnock, ());
    t.env.ledger().set_network_id([0u8; 32]);
    let values = (t.agency.clone(), 1u32, t.plan());
    let signature = sign(&t.key, &t.env, &contract, COMMIT, values.into_val(&t.env));
    let hash = t.env.crypto().sha256(signature.as_ref()).to_array();
    let hex: std::string::String = hash.iter().map(|b| std::format!("{b:02x}")).collect();
    assert_eq!(
        hex,
        "67ec1de0c7b59535634e45d46096cf77746673d562e576ebeed87c6153df59cc"
    );
}

#[test]
fn signing_payload_is_exposed_unchanged() {
    let t = Setup::new();
    let values: Val = (t.agency.clone(), 1u32).into_val(&t.env);
    let expected: Bytes = t
        .env
        .as_contract(&t.client.address, || crate::signing_payload(&t.env, values));
    assert_eq!(t.client.signing_payload(&values), expected);
}
