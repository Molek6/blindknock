extern crate std;

use ml_dsa::{signature::Keypair, MlDsa65, SigningKey, B32};
use soroban_sdk::{
    bytesn,
    testutils::{EnvTestConfig, Ledger},
    BytesN, Env, IntoVal, String, Val, Vec,
};

use crate::{blindknock, Error, Receipts, ReceiptsClient, Visit, APPOINT, DISMISS, FILE};

// The same real drand round, secret and draw as BlindKnock's own tests.
const DRAND_ROUND: u64 = 28_832_419;
const DRAND_TIME: u64 = 1_779_300_621;
const REVEAL_TIME: u64 = DRAND_TIME + 3_600;
const DRAWN: [u32; 3] = [8, 14, 4];

struct Setup {
    env: Env,
    rounds: blindknock::Client<'static>,
    receipts: ReceiptsClient<'static>,
    agency_key: SigningKey<MlDsa65>,
    inspector_key: SigningKey<MlDsa65>,
    agency: BytesN<32>,
    inspector: BytesN<32>,
}

fn sign(
    key: &SigningKey<MlDsa65>,
    env: &Env,
    action: &[u8],
    payload: soroban_sdk::Bytes,
) -> BytesN<3309> {
    let payload: std::vec::Vec<u8> = payload.iter().collect();
    let signature = key
        .expanded_key()
        .sign_deterministic(&payload, action)
        .unwrap();
    BytesN::from_array(env, signature.encode().as_slice().try_into().unwrap())
}

fn public_key(env: &Env, key: &SigningKey<MlDsa65>) -> BytesN<1952> {
    let bytes = key.verifying_key().encode();
    BytesN::from_array(env, bytes.as_slice().try_into().unwrap())
}

impl Setup {
    /// An agency with one round that is drawn but not revealed, and one inspector.
    fn new() -> Self {
        let env = Env::new_with_config(EnvTestConfig {
            capture_snapshot_at_drop: false,
        });
        env.cost_estimate().budget().reset_unlimited();
        env.ledger().set_timestamp(DRAND_TIME - 120);
        let rounds_id = env.register(blindknock::WASM, ());
        let rounds = blindknock::Client::new(&env, &rounds_id);
        let receipts = ReceiptsClient::new(&env, &env.register(Receipts, (rounds_id,)));
        let agency_key = SigningKey::<MlDsa65>::from_seed(&B32::from([7u8; 32]));
        let inspector_key = SigningKey::<MlDsa65>::from_seed(&B32::from([9u8; 32]));

        let name = String::from_str(&env, "Harbour Watch");
        let payload = rounds.signing_payload(&(name.clone(),).into_val(&env));
        let signature = sign(&agency_key, &env, b"blindknock:register:v1", payload);
        let agency = rounds.register(&name, &public_key(&env, &agency_key), &signature);

        let plan = blindknock::Plan {
            list_hash: BytesN::from_array(&env, &[1u8; 32]),
            list_uri: String::from_str(&env, "sites.json"),
            site_count: 20,
            pick_count: 3,
            secret_hash: env
                .crypto()
                .sha256(&soroban_sdk::Bytes::from_array(&env, &[42u8; 32]))
                .to_bytes(),
            drand_round: DRAND_ROUND,
            reveal_deadline: DRAND_TIME + 86_400,
        };
        let payload = rounds.signing_payload(&(agency.clone(), 1u32, plan.clone()).into_val(&env));
        let signature = sign(&agency_key, &env, b"blindknock:commit:v1", payload);
        rounds.commit(&agency, &plan, &signature);
        env.ledger().set_timestamp(DRAND_TIME + 5);
        rounds.submit_randomness(&agency, &1, &bytesn!(&env, 0x0cab0748f165c5f961538d5e4b400a989db7af6f389072dcfc230af10ddddb3173213cd049bc39e2279b0bf9e15adb88161613f23e2b4b27043d537aba780f2d37446061b61d36b61a27eeda96d344bfb0aa0ab837728b531e466c9e5860895b));

        let mut t = Self {
            inspector: BytesN::from_array(&env, &[0u8; 32]),
            env,
            rounds,
            receipts,
            agency_key,
            inspector_key,
            agency,
        };
        t.inspector = t.appoint().unwrap();
        t
    }

    fn revealed() -> Self {
        let t = Self::new();
        t.reveal();
        t
    }

    fn reveal(&self) {
        let env = &self.env;
        env.ledger().set_timestamp(REVEAL_TIME);
        let secret = BytesN::from_array(env, &[42u8; 32]);
        let picks = Vec::from_array(env, DRAWN);
        let values = (self.agency.clone(), 1u32, secret.clone(), picks.clone());
        let payload = self.rounds.signing_payload(&values.into_val(env));
        let signature = sign(&self.agency_key, env, b"blindknock:reveal:v1", payload);
        self.rounds
            .reveal(&self.agency, &1, &secret, &picks, &signature);
    }

    fn sign(&self, key: &SigningKey<MlDsa65>, action: &[u8], values: Val) -> BytesN<3309> {
        let payload = self.env.as_contract(&self.receipts.address, || {
            crate::signing_payload(&self.env, values)
        });
        sign(key, &self.env, action, payload)
    }

    fn appoint(&self) -> Result<BytesN<32>, Error> {
        let name = String::from_str(&self.env, "Inspector 1");
        let key = public_key(&self.env, &self.inspector_key);
        let values = (self.agency.clone(), name.clone(), key.clone());
        let signature = self.sign(&self.agency_key, APPOINT, values.into_val(&self.env));
        match self
            .receipts
            .try_appoint(&self.agency, &name, &key, &signature)
        {
            Ok(id) => Ok(id.unwrap()),
            Err(error) => Err(error.unwrap()),
        }
    }

    fn dismiss(&self) -> Result<(), Error> {
        let values = (self.agency.clone(), self.inspector.clone());
        let signature = self.sign(&self.agency_key, DISMISS, values.into_val(&self.env));
        match self
            .receipts
            .try_dismiss(&self.agency, &self.inspector, &signature)
        {
            Ok(_) => Ok(()),
            Err(error) => Err(error.unwrap()),
        }
    }

    fn visit(&self, visited_at: u64) -> Visit {
        Visit {
            report_hash: BytesN::from_array(&self.env, &[5u8; 32]),
            visited_at,
        }
    }

    fn file(&self, number: u32, site: u32, visit: &Visit) -> Result<(), Error> {
        let values = (self.agency.clone(), number, site, visit.clone());
        let signature = self.sign(&self.inspector_key, FILE, values.into_val(&self.env));
        match self.receipts.try_file(
            &self.agency,
            &number,
            &site,
            &self.inspector,
            visit,
            &signature,
        ) {
            Ok(_) => Ok(()),
            Err(error) => Err(error.unwrap()),
        }
    }
}

#[test]
fn a_drawn_site_gets_a_receipt() {
    let t = Setup::revealed();
    let visit = t.visit(DRAND_TIME + 60);
    assert_eq!(t.file(1, 14, &visit), Ok(()));

    let receipt = t.receipts.get_receipt(&t.agency, &1, &14);
    assert_eq!(receipt.visit, visit);
    assert_eq!(receipt.inspector, t.inspector);
    assert_eq!(receipt.filed_at, REVEAL_TIME);
    assert_eq!(
        t.receipts.try_get_receipt(&t.agency, &1, &8),
        Err(Ok(Error::ReceiptNotFound))
    );
}

#[test]
fn a_receipt_cannot_be_replaced() {
    let t = Setup::revealed();
    t.file(1, 14, &t.visit(DRAND_TIME + 60)).unwrap();
    assert_eq!(
        t.file(1, 14, &t.visit(DRAND_TIME + 90)),
        Err(Error::ReceiptExists)
    );
}

#[test]
fn a_receipt_cannot_give_away_a_secret_site() {
    let t = Setup::new();
    assert_eq!(
        t.file(1, 14, &t.visit(DRAND_TIME + 1)),
        Err(Error::RoundNotRevealed)
    );
}

#[test]
fn a_site_that_was_not_drawn_is_refused() {
    let t = Setup::revealed();
    assert_eq!(
        t.file(1, 0, &t.visit(DRAND_TIME + 60)),
        Err(Error::SiteNotDrawn)
    );
}

#[test]
fn the_visit_must_be_between_the_draw_and_the_reveal() {
    let t = Setup::revealed();
    for time in [DRAND_TIME - 1, REVEAL_TIME + 1] {
        assert_eq!(t.file(1, 8, &t.visit(time)), Err(Error::VisitOutsideRound));
    }
    assert_eq!(t.file(1, 8, &t.visit(DRAND_TIME)), Ok(()));
    assert_eq!(t.file(1, 4, &t.visit(REVEAL_TIME)), Ok(()));
}

#[test]
fn unknown_records_are_refused() {
    let mut t = Setup::revealed();
    let visit = t.visit(DRAND_TIME + 60);
    assert_eq!(t.file(2, 14, &visit), Err(Error::RoundNotFound));

    let inspector = t.inspector.clone();
    t.inspector = BytesN::from_array(&t.env, &[0u8; 32]);
    assert_eq!(t.file(1, 14, &visit), Err(Error::InspectorNotFound));
    t.inspector = inspector;

    t.agency = BytesN::from_array(&t.env, &[0u8; 32]);
    assert_eq!(t.appoint(), Err(Error::AgencyNotFound));
}

#[test]
fn a_dismissed_inspector_cannot_file_or_return() {
    let t = Setup::revealed();
    t.file(1, 14, &t.visit(DRAND_TIME + 60)).unwrap();
    assert_eq!(t.dismiss(), Ok(()));

    assert_eq!(
        t.file(1, 8, &t.visit(DRAND_TIME + 60)),
        Err(Error::InspectorDismissed)
    );
    assert_eq!(t.dismiss(), Err(Error::InspectorDismissed));
    assert_eq!(t.appoint(), Err(Error::InspectorExists));
    assert!(t.receipts.try_get_receipt(&t.agency, &1, &14).is_ok());
}

#[test]
#[should_panic(expected = "Abort")]
fn only_the_agency_can_appoint() {
    let mut t = Setup::new();
    t.agency_key = SigningKey::<MlDsa65>::from_seed(&B32::from([8u8; 32]));
    t.inspector_key = t.agency_key.clone();
    t.appoint().unwrap();
}

#[test]
#[should_panic(expected = "Abort")]
fn only_the_inspector_can_file() {
    let mut t = Setup::revealed();
    t.inspector_key = t.agency_key.clone();
    t.file(1, 14, &t.visit(DRAND_TIME + 60)).unwrap();
}

#[test]
#[should_panic(expected = "Error(Crypto, InvalidInput)")]
fn a_signed_receipt_cannot_be_altered() {
    let t = Setup::revealed();
    let signed = t.visit(DRAND_TIME + 60);
    let values = (t.agency.clone(), 1u32, 14u32, signed.clone());
    let signature = t.sign(&t.inspector_key, FILE, values.into_val(&t.env));
    let altered = Visit {
        report_hash: BytesN::from_array(&t.env, &[6u8; 32]),
        ..signed
    };
    t.receipts
        .file(&t.agency, &1, &14, &t.inspector, &altered, &signature);
}

#[test]
fn it_reads_from_the_contract_it_was_created_with() {
    let t = Setup::new();
    assert_eq!(t.receipts.blindknock(), t.rounds.address);
}

/// `test/protocol.test.js` builds the same signature in JavaScript.
#[test]
fn signature_matches_the_javascript_version() {
    let t = Setup::new();
    let contract = soroban_sdk::Address::from_str(
        &t.env,
        "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    );
    t.env
        .register_at(&contract, Receipts, (t.rounds.address.clone(),));
    t.env.ledger().set_network_id([0u8; 32]);
    let values = (t.agency.clone(), 1u32, 14u32, t.visit(DRAND_TIME + 60));
    let payload = t.env.as_contract(&contract, || {
        crate::signing_payload(&t.env, values.into_val(&t.env))
    });
    let signature = sign(&t.inspector_key, &t.env, FILE, payload);
    let hash = t.env.crypto().sha256(signature.as_ref()).to_array();
    let hex: std::string::String = hash.iter().map(|b| std::format!("{b:02x}")).collect();
    assert_eq!(
        hex,
        "fa2eb3cac5ca53f6ceae694231abb7e93728b32efff40d85d498b6c033deab9a"
    );
}
