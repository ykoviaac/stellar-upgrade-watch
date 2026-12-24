#![no_std]

use soroban_sdk::{
    contract, contractimpl, contracttype, symbol_short, Address, BytesN, Env, Symbol,
};

const PERSISTENT_BUMP_THRESHOLD: u32 = 17_280; // ~1 day of ledgers
const PERSISTENT_BUMP_AMOUNT: u32 = 518_400; // ~30 days of ledgers
const INSTANCE_BUMP_THRESHOLD: u32 = 17_280;
const INSTANCE_BUMP_AMOUNT: u32 = 518_400;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Attestation {
    pub submitter: Address,
    pub endpoint_id: Symbol,
    pub protocol_version: u32,
    pub score: u32,
    pub retention_healthy: bool,
    pub report_sha256: BytesN<32>,
    pub ledger: u32,
    pub timestamp: u64,
}

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Latest(Symbol),
    Count,
}

#[contract]
pub struct ReadinessRegistry;

#[contractimpl]
impl ReadinessRegistry {
    /// Record an on-chain protocol-upgrade readiness attestation for a Stellar RPC or Horizon endpoint.
    /// Requires submitter authorization, stores the latest attestation per endpoint_id,
    /// increments the global attestation counter, and emits a Soroban event.
    pub fn record_attestation(
        env: Env,
        submitter: Address,
        endpoint_id: Symbol,
        protocol_version: u32,
        score: u32,
        retention_healthy: bool,
        report_sha256: BytesN<32>,
    ) -> u64 {
        submitter.require_auth();
        if score > 100 {
            panic!("score must be <= 100");
        }

        let attestation = Attestation {
            submitter,
            endpoint_id: endpoint_id.clone(),
            protocol_version,
            score,
            retention_healthy,
            report_sha256,
            ledger: env.ledger().sequence(),
            timestamp: env.ledger().timestamp(),
        };

        let key = DataKey::Latest(endpoint_id.clone());
        env.storage().persistent().set(&key, &attestation);
        env.storage()
            .persistent()
            .extend_ttl(&key, PERSISTENT_BUMP_THRESHOLD, PERSISTENT_BUMP_AMOUNT);

        let count: u64 = env
            .storage()
            .instance()
            .get(&DataKey::Count)
            .unwrap_or(0)
            + 1;
        env.storage().instance().set(&DataKey::Count, &count);
        env.storage()
            .instance()
            .extend_ttl(INSTANCE_BUMP_THRESHOLD, INSTANCE_BUMP_AMOUNT);

        #[allow(deprecated)]
        env.events().publish(
            (symbol_short!("attest"), endpoint_id),
            (protocol_version, score, retention_healthy, count),
        );

        count
    }

    /// Return the most recent anchored readiness attestation for the given endpoint_id.
    pub fn get_latest(env: Env, endpoint_id: Symbol) -> Option<Attestation> {
        env.storage().persistent().get(&DataKey::Latest(endpoint_id))
    }

    /// Return the total number of readiness attestations recorded by this registry.
    pub fn get_count(env: Env) -> u64 {
        env.storage()
            .instance()
            .get(&DataKey::Count)
            .unwrap_or(0)
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::testutils::{Address as _, Events};
    use soroban_sdk::{symbol_short, BytesN, Env};

    #[test]
    fn test_empty_state() {
        let env = Env::default();
        let contract_id = env.register(ReadinessRegistry, ());
        let client = ReadinessRegistryClient::new(&env, &contract_id);

        assert_eq!(client.get_count(), 0);
        assert_eq!(client.get_latest(&symbol_short!("hz_main")), None);
    }

    #[test]
    fn test_record_and_read_attestation() {
        let env = Env::default();
        env.mock_all_auths();

        let contract_id = env.register(ReadinessRegistry, ());
        let client = ReadinessRegistryClient::new(&env, &contract_id);

        let submitter = Address::generate(&env);
        let endpoint = symbol_short!("hz_main");
        let digest = BytesN::from_array(&env, &[7u8; 32]);

        let count = client.record_attestation(
            &submitter,
            &endpoint,
            &30,
            &100,
            &true,
            &digest,
        );
        assert_eq!(count, 1);
        assert_eq!(env.events().all().events().len(), 1);
        assert_eq!(client.get_count(), 1);

        let latest = client.get_latest(&endpoint).expect("attestation exists");
        assert_eq!(latest.submitter, submitter);
        assert_eq!(latest.endpoint_id, endpoint);
        assert_eq!(latest.protocol_version, 30);
        assert_eq!(latest.score, 100);
        assert!(latest.retention_healthy);
        assert_eq!(latest.report_sha256, digest);
    }

    #[test]
    fn test_overwrite_latest_and_multiple_endpoints() {
        let env = Env::default();
        env.mock_all_auths();

        let contract_id = env.register(ReadinessRegistry, ());
        let client = ReadinessRegistryClient::new(&env, &contract_id);

        let submitter = Address::generate(&env);
        let ep1 = symbol_short!("rpc_main");
        let ep2 = symbol_short!("rpc_test");

        let d1 = BytesN::from_array(&env, &[1u8; 32]);
        let d2 = BytesN::from_array(&env, &[2u8; 32]);
        let d3 = BytesN::from_array(&env, &[3u8; 32]);

        assert_eq!(client.record_attestation(&submitter, &ep1, &29, &75, &false, &d1), 1);
        assert_eq!(client.record_attestation(&submitter, &ep2, &30, &100, &true, &d2), 2);
        assert_eq!(client.record_attestation(&submitter, &ep1, &30, &95, &true, &d3), 3);

        assert_eq!(client.get_count(), 3);

        let latest1 = client.get_latest(&ep1).unwrap();
        assert_eq!(latest1.protocol_version, 30);
        assert_eq!(latest1.score, 95);
        assert!(latest1.retention_healthy);
        assert_eq!(latest1.report_sha256, d3);

        let latest2 = client.get_latest(&ep2).unwrap();
        assert_eq!(latest2.protocol_version, 30);
        assert_eq!(latest2.score, 100);
        assert_eq!(latest2.report_sha256, d2);
    }

    #[test]
    #[should_panic(expected = "score must be <= 100")]
    fn test_rejects_score_over_100() {
        let env = Env::default();
        env.mock_all_auths();

        let contract_id = env.register(ReadinessRegistry, ());
        let client = ReadinessRegistryClient::new(&env, &contract_id);

        let submitter = Address::generate(&env);
        let digest = BytesN::from_array(&env, &[9u8; 32]);
        client.record_attestation(&submitter, &symbol_short!("bad_ep"), &30, &101, &true, &digest);
    }
}
