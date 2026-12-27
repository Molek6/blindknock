//! Picks sites from the agency's secret and the public random number.
//!
//! The web page and scripts repeat this calculation in JavaScript, so any change
//! here must be made in `src/protocol.js` too.

use soroban_sdk::{Bytes, BytesN, Env, Map, Vec};

const DOMAIN: &[u8] = b"blindknock:draw:v1";

/// Draws `pick_count` different indexes from `0..site_count`, in draw order.
///
/// This is a Fisher-Yates shuffle that stops after `pick_count` steps. `swaps`
/// holds only the positions that have moved, so cost depends on the number of
/// picks and not on the number of sites. Reducing a 64-bit number modulo at most
/// `u32::MAX` leaves a bias below 1 in 2^32.
pub fn pick_sites(
    env: &Env,
    secret: &BytesN<32>,
    randomness: &BytesN<32>,
    site_count: u32,
    pick_count: u32,
) -> Vec<u32> {
    let mut seed_input = Bytes::from_slice(env, DOMAIN);
    seed_input.append(secret.as_ref());
    seed_input.append(randomness.as_ref());
    let seed: Bytes = env.crypto().sha256(&seed_input).into();

    let mut swaps: Map<u32, u32> = Map::new(env);
    let mut picks = Vec::new(env);
    for step in 0..pick_count {
        let remaining = u64::from(site_count - step);
        let chosen = step + (random_u64(env, &seed, step) % remaining) as u32;

        picks.push_back(swaps.get(chosen).unwrap_or(chosen));
        let moved = swaps.get(step).unwrap_or(step);
        swaps.set(chosen, moved);
    }
    picks
}

fn random_u64(env: &Env, seed: &Bytes, step: u32) -> u64 {
    let mut input = seed.clone();
    input.append(&Bytes::from_array(env, &step.to_be_bytes()));
    let hash = env.crypto().sha256(&input).to_array();
    let mut first = [0u8; 8];
    first.copy_from_slice(&hash[..8]);
    u64::from_be_bytes(first)
}
