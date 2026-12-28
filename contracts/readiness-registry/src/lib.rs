#![no_std]

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, symbol_short, Address, BytesN, Env,
    Symbol, Vec,
};

const PERSISTENT_BUMP_THRESHOLD: u32 = 17_280; // ~1 day of ledgers
const PERSISTENT_BUMP_AMOUNT: u32 = 518_400; // ~30 days of ledgers
const INSTANCE_BUMP_THRESHOLD: u32 = 17_280;
const INSTANCE_BUMP_AMOUNT: u32 = 518_400;

/// Maximum bounded attestation history retained per endpoint_id.
pub const MAX_ATTESTATION_HISTORY: u32 = 20;
/// Maximum bounded WASM upgrade records retained per watched contract.
pub const MAX_UPGRADE_HISTORY: u32 = 20;
/// Maximum number of watched contracts tracked in the registry index.
pub const MAX_WATCHED_CONTRACTS: u32 = 64;
/// Minimum valid Stellar protocol version accepted by this registry.
pub const MIN_PROTOCOL_VERSION: u32 = 20;
/// Maximum valid Stellar protocol version accepted by this registry.
pub const MAX_PROTOCOL_VERSION: u32 = 100;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum RegistryError {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    Unauthorized = 3,
    InvalidScore = 4,
    InvalidProtocolVersion = 5,
    StaleTimestamp = 6,
    ContractNotWatched = 7,
    ContractAlreadyWatched = 8,
    WasmHashUnchanged = 9,
    WatchedCapacityReached = 10,
}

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
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct WatchedContract {
    pub contract_id: Address,
    pub label: Symbol,
    pub network: Symbol,
    pub current_wasm_hash: BytesN<32>,
    pub registered_by: Address,
    pub registered_ledger: u32,
    pub last_upgraded_ledger: u32,
    pub upgrade_count: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ContractUpgradeRecord {
    pub contract_id: Address,
    pub previous_wasm_hash: BytesN<32>,
    pub new_wasm_hash: BytesN<32>,
    pub detected_ledger: u32,
    pub detected_timestamp: u64,
    pub reporter: Address,
    pub protocol_version: u32,
}

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Admin,
    RestrictedMode,
    AuthorizedSubmitter(Address),
    Latest(Symbol),
    History(Symbol),
    Count,
    Watched(Address),
    WatchedList,
    UpgradeHistory(Address),
    TotalUpgrades,
}

#[contract]
pub struct ReadinessRegistry;

fn bump_instance(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(INSTANCE_BUMP_THRESHOLD, INSTANCE_BUMP_AMOUNT);
}

fn bump_persistent(env: &Env, key: &DataKey) {
    env.storage()
        .persistent()
        .extend_ttl(key, PERSISTENT_BUMP_THRESHOLD, PERSISTENT_BUMP_AMOUNT);
}

fn require_admin(env: &Env) -> Result<Address, RegistryError> {
    let admin: Address = env
        .storage()
        .instance()
        .get(&DataKey::Admin)
        .ok_or(RegistryError::NotInitialized)?;
    admin.require_auth();
    Ok(admin)
}

fn check_submitter_permission(env: &Env, submitter: &Address) -> Result<(), RegistryError> {
    let restricted: bool = env
        .storage()
        .instance()
        .get(&DataKey::RestrictedMode)
        .unwrap_or(false);
    if !restricted {
        return Ok(());
    }
    if let Some(admin) = env.storage().instance().get::<DataKey, Address>(&DataKey::Admin) {
        if &admin == submitter {
            return Ok(());
        }
    }
    let allowed: bool = env
        .storage()
        .persistent()
        .get(&DataKey::AuthorizedSubmitter(submitter.clone()))
        .unwrap_or(false);
    if !allowed {
        return Err(RegistryError::Unauthorized);
    }
    Ok(())
}

fn validate_protocol_version(protocol_version: u32) -> Result<(), RegistryError> {
    if !(MIN_PROTOCOL_VERSION..=MAX_PROTOCOL_VERSION).contains(&protocol_version) {
        return Err(RegistryError::InvalidProtocolVersion);
    }
    Ok(())
}

#[contractimpl]
impl ReadinessRegistry {
    /// Initialize contract admin and optionally enable restricted submitter mode.
    /// Can only be called once.
    pub fn initialize(
        env: Env,
        admin: Address,
        restricted_mode: bool,
    ) -> Result<(), RegistryError> {
        if env.storage().instance().has(&DataKey::Admin) {
            return Err(RegistryError::AlreadyInitialized);
        }
        admin.require_auth();
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage()
            .instance()
            .set(&DataKey::RestrictedMode, &restricted_mode);
        bump_instance(&env);
        Ok(())
    }

    /// Return the configured admin address, if initialized.
    pub fn get_admin(env: Env) -> Option<Address> {
        env.storage().instance().get(&DataKey::Admin)
    }

    /// Transfer admin role to a new address. Requires current admin authorization.
    pub fn set_admin(env: Env, new_admin: Address) -> Result<(), RegistryError> {
        let _admin = require_admin(&env)?;
        env.storage().instance().set(&DataKey::Admin, &new_admin);
        bump_instance(&env);
        Ok(())
    }

    /// Toggle whether only admin and authorized submitters may write attestations/upgrades.
    pub fn set_restricted_mode(env: Env, restricted: bool) -> Result<(), RegistryError> {
        let _admin = require_admin(&env)?;
        env.storage()
            .instance()
            .set(&DataKey::RestrictedMode, &restricted);
        bump_instance(&env);
        Ok(())
    }

    /// Return whether restricted submitter mode is active.
    pub fn is_restricted_mode(env: Env) -> bool {
        env.storage()
            .instance()
            .get(&DataKey::RestrictedMode)
            .unwrap_or(false)
    }

    /// Grant attestation/upgrade submission privileges to an address (admin only).
    pub fn add_authorized_submitter(env: Env, submitter: Address) -> Result<(), RegistryError> {
        let _admin = require_admin(&env)?;
        let key = DataKey::AuthorizedSubmitter(submitter);
        env.storage().persistent().set(&key, &true);
        bump_persistent(&env, &key);
        Ok(())
    }

    /// Revoke attestation/upgrade submission privileges from an address (admin only).
    pub fn remove_authorized_submitter(env: Env, submitter: Address) -> Result<(), RegistryError> {
        let _admin = require_admin(&env)?;
        let key = DataKey::AuthorizedSubmitter(submitter);
        env.storage().persistent().remove(&key);
        Ok(())
    }

    /// Check whether an address is authorized to submit in restricted mode.
    pub fn is_authorized_submitter(env: Env, submitter: Address) -> bool {
        if let Some(admin) = env.storage().instance().get::<DataKey, Address>(&DataKey::Admin) {
            if admin == submitter {
                return true;
            }
        }
        env.storage()
            .persistent()
            .get(&DataKey::AuthorizedSubmitter(submitter))
            .unwrap_or(false)
    }

    /// Record an on-chain protocol-upgrade readiness attestation for a Stellar RPC or Horizon endpoint.
    /// Enforces submitter auth, strict validation (score <= 100, valid protocol version, monotonic ledger & timestamp),
    /// updates latest state, appends to bounded per-endpoint history (max 20), increments global count, and emits an event.
    pub fn record_attestation(
        env: Env,
        submitter: Address,
        endpoint_id: Symbol,
        protocol_version: u32,
        score: u32,
        retention_healthy: bool,
        report_sha256: BytesN<32>,
    ) -> Result<u64, RegistryError> {
        submitter.require_auth();
        check_submitter_permission(&env, &submitter)?;

        if score > 100 {
            return Err(RegistryError::InvalidScore);
        }
        validate_protocol_version(protocol_version)?;

        let current_ledger = env.ledger().sequence();
        let current_timestamp = env.ledger().timestamp();

        let latest_key = DataKey::Latest(endpoint_id.clone());
        if let Some(prev) = env
            .storage()
            .persistent()
            .get::<DataKey, Attestation>(&latest_key)
        {
            if current_ledger < prev.ledger || current_timestamp < prev.timestamp {
                return Err(RegistryError::StaleTimestamp);
            }
        }

        let attestation = Attestation {
            submitter,
            endpoint_id: endpoint_id.clone(),
            protocol_version,
            score,
            retention_healthy,
            report_sha256,
            ledger: current_ledger,
            timestamp: current_timestamp,
        };

        env.storage().persistent().set(&latest_key, &attestation);
        bump_persistent(&env, &latest_key);

        let history_key = DataKey::History(endpoint_id.clone());
        let mut history: Vec<Attestation> = env
            .storage()
            .persistent()
            .get(&history_key)
            .unwrap_or_else(|| Vec::new(&env));
        if history.len() >= MAX_ATTESTATION_HISTORY {
            history.remove(0);
        }
        history.push_back(attestation);
        env.storage().persistent().set(&history_key, &history);
        bump_persistent(&env, &history_key);

        let count: u64 = env
            .storage()
            .instance()
            .get(&DataKey::Count)
            .unwrap_or(0)
            + 1;
        env.storage().instance().set(&DataKey::Count, &count);
        bump_instance(&env);

        #[allow(deprecated)]
        env.events().publish(
            (symbol_short!("attest"), endpoint_id),
            (protocol_version, score, retention_healthy, count),
        );

        Ok(count)
    }

    /// Return the most recent anchored readiness attestation for the given endpoint_id.
    pub fn get_latest(env: Env, endpoint_id: Symbol) -> Option<Attestation> {
        env.storage().persistent().get(&DataKey::Latest(endpoint_id))
    }

    /// Return bounded attestation history for an endpoint (newest last), optionally capped by limit.
    /// Passing limit == 0 returns all retained history entries (up to MAX_ATTESTATION_HISTORY).
    pub fn get_history(env: Env, endpoint_id: Symbol, limit: u32) -> Vec<Attestation> {
        let history: Vec<Attestation> = env
            .storage()
            .persistent()
            .get(&DataKey::History(endpoint_id))
            .unwrap_or_else(|| Vec::new(&env));
        if limit == 0 || limit >= history.len() {
            return history;
        }
        let start = history.len() - limit;
        let mut slice = Vec::new(&env);
        for i in start..history.len() {
            if let Some(item) = history.get(i) {
                slice.push_back(item);
            }
        }
        slice
    }

    /// Return the total number of readiness attestations recorded by this registry.
    pub fn get_count(env: Env) -> u64 {
        env.storage()
            .instance()
            .get(&DataKey::Count)
            .unwrap_or(0)
    }

    /// Register a Soroban contract in the Watched-Contract Upgrade Ledger with its baseline WASM hash.
    pub fn register_watched_contract(
        env: Env,
        caller: Address,
        contract_id: Address,
        label: Symbol,
        network: Symbol,
        initial_wasm_hash: BytesN<32>,
    ) -> Result<u32, RegistryError> {
        caller.require_auth();
        check_submitter_permission(&env, &caller)?;

        let watched_key = DataKey::Watched(contract_id.clone());
        if env.storage().persistent().has(&watched_key) {
            return Err(RegistryError::ContractAlreadyWatched);
        }

        let mut list: Vec<Address> = env
            .storage()
            .persistent()
            .get(&DataKey::WatchedList)
            .unwrap_or_else(|| Vec::new(&env));
        if list.len() >= MAX_WATCHED_CONTRACTS {
            return Err(RegistryError::WatchedCapacityReached);
        }

        let current_ledger = env.ledger().sequence();
        let entry = WatchedContract {
            contract_id: contract_id.clone(),
            label: label.clone(),
            network: network.clone(),
            current_wasm_hash: initial_wasm_hash.clone(),
            registered_by: caller,
            registered_ledger: current_ledger,
            last_upgraded_ledger: current_ledger,
            upgrade_count: 0,
        };

        env.storage().persistent().set(&watched_key, &entry);
        bump_persistent(&env, &watched_key);

        list.push_back(contract_id.clone());
        let new_len = list.len();
        env.storage().persistent().set(&DataKey::WatchedList, &list);
        bump_persistent(&env, &DataKey::WatchedList);
        bump_instance(&env);

        #[allow(deprecated)]
        env.events().publish(
            (symbol_short!("watch_reg"), contract_id),
            (label, network, initial_wasm_hash, current_ledger),
        );

        Ok(new_len)
    }

    /// Record a detected Soroban contract WASM hash upgrade on-chain.
    /// Rejects unregistered contracts, unchanged WASM hashes, stale detected ledgers, and invalid protocol versions.
    /// Appends to bounded upgrade history and emits a structured upgrade-alert event.
    pub fn record_contract_upgrade(
        env: Env,
        reporter: Address,
        contract_id: Address,
        new_wasm_hash: BytesN<32>,
        detected_ledger: u32,
        protocol_version: u32,
    ) -> Result<u32, RegistryError> {
        reporter.require_auth();
        check_submitter_permission(&env, &reporter)?;
        validate_protocol_version(protocol_version)?;

        let watched_key = DataKey::Watched(contract_id.clone());
        let mut watched: WatchedContract = env
            .storage()
            .persistent()
            .get(&watched_key)
            .ok_or(RegistryError::ContractNotWatched)?;

        if watched.current_wasm_hash == new_wasm_hash {
            return Err(RegistryError::WasmHashUnchanged);
        }
        if detected_ledger < watched.last_upgraded_ledger {
            return Err(RegistryError::StaleTimestamp);
        }

        let previous_wasm_hash = watched.current_wasm_hash.clone();
        let record = ContractUpgradeRecord {
            contract_id: contract_id.clone(),
            previous_wasm_hash: previous_wasm_hash.clone(),
            new_wasm_hash: new_wasm_hash.clone(),
            detected_ledger,
            detected_timestamp: env.ledger().timestamp(),
            reporter,
            protocol_version,
        };

        watched.current_wasm_hash = new_wasm_hash.clone();
        watched.last_upgraded_ledger = detected_ledger;
        watched.upgrade_count += 1;
        let upgrade_count = watched.upgrade_count;

        env.storage().persistent().set(&watched_key, &watched);
        bump_persistent(&env, &watched_key);

        let upg_hist_key = DataKey::UpgradeHistory(contract_id.clone());
        let mut history: Vec<ContractUpgradeRecord> = env
            .storage()
            .persistent()
            .get(&upg_hist_key)
            .unwrap_or_else(|| Vec::new(&env));
        if history.len() >= MAX_UPGRADE_HISTORY {
            history.remove(0);
        }
        history.push_back(record);
        env.storage().persistent().set(&upg_hist_key, &history);
        bump_persistent(&env, &upg_hist_key);

        let total_upgrades: u64 = env
            .storage()
            .instance()
            .get(&DataKey::TotalUpgrades)
            .unwrap_or(0)
            + 1;
        env.storage()
            .instance()
            .set(&DataKey::TotalUpgrades, &total_upgrades);
        bump_instance(&env);

        #[allow(deprecated)]
        env.events().publish(
            (symbol_short!("wasm_upg"), contract_id),
            (
                previous_wasm_hash,
                new_wasm_hash,
                detected_ledger,
                protocol_version,
                upgrade_count,
            ),
        );

        Ok(upgrade_count)
    }

    /// Return metadata for a registered watched contract.
    pub fn get_watched_contract(env: Env, contract_id: Address) -> Option<WatchedContract> {
        env.storage()
            .persistent()
            .get(&DataKey::Watched(contract_id))
    }

    /// Return the list of all registered watched contract IDs.
    pub fn list_watched_contracts(env: Env) -> Vec<Address> {
        env.storage()
            .persistent()
            .get(&DataKey::WatchedList)
            .unwrap_or_else(|| Vec::new(&env))
    }

    /// Return bounded WASM upgrade history for a watched contract (newest last).
    /// Passing limit == 0 returns all retained upgrade records (up to MAX_UPGRADE_HISTORY).
    pub fn get_upgrade_history(
        env: Env,
        contract_id: Address,
        limit: u32,
    ) -> Vec<ContractUpgradeRecord> {
        let history: Vec<ContractUpgradeRecord> = env
            .storage()
            .persistent()
            .get(&DataKey::UpgradeHistory(contract_id))
            .unwrap_or_else(|| Vec::new(&env));
        if limit == 0 || limit >= history.len() {
            return history;
        }
        let start = history.len() - limit;
        let mut slice = Vec::new(&env);
        for i in start..history.len() {
            if let Some(item) = history.get(i) {
                slice.push_back(item);
            }
        }
        slice
    }

    /// Return the global count of recorded contract WASM upgrades across all watched contracts.
    pub fn get_total_upgrades(env: Env) -> u64 {
        env.storage()
            .instance()
            .get(&DataKey::TotalUpgrades)
            .unwrap_or(0)
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::testutils::{Address as _, Events, Ledger};
    use soroban_sdk::{symbol_short, BytesN, Env};

    fn setup() -> (Env, ReadinessRegistryClient<'static>) {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().with_mut(|li| {
            li.sequence_number = 1000;
            li.timestamp = 1_766_000_000;
        });
        let contract_id = env.register(ReadinessRegistry, ());
        let client = ReadinessRegistryClient::new(&env, &contract_id);
        (env, client)
    }

    fn advance_ledger(env: &Env, seq_delta: u32, ts_delta: u64) {
        env.ledger().with_mut(|li| {
            li.sequence_number += seq_delta;
            li.timestamp += ts_delta;
        });
    }

    #[test]
    fn test_empty_state() {
        let (_env, client) = setup();
        assert_eq!(client.get_count(), 0);
        assert_eq!(client.get_total_upgrades(), 0);
        assert_eq!(client.get_admin(), None);
        assert!(!client.is_restricted_mode());
        assert_eq!(client.get_latest(&symbol_short!("hz_main")), None);
        assert_eq!(client.get_history(&symbol_short!("hz_main"), &0).len(), 0);
        assert_eq!(client.list_watched_contracts().len(), 0);
    }

    #[test]
    fn test_initialize_and_double_init_rejected() {
        let (env, client) = setup();
        let admin = Address::generate(&env);

        client.initialize(&admin, &true);
        assert_eq!(client.get_admin(), Some(admin.clone()));
        assert!(client.is_restricted_mode());
        assert!(client.is_authorized_submitter(&admin));

        let err = client.try_initialize(&admin, &false);
        assert_eq!(err, Err(Ok(RegistryError::AlreadyInitialized)));
    }

    #[test]
    fn test_admin_transfer_and_uninitialized_error() {
        let (env, client) = setup();
        let admin1 = Address::generate(&env);
        let admin2 = Address::generate(&env);

        assert_eq!(
            client.try_set_admin(&admin2),
            Err(Ok(RegistryError::NotInitialized))
        );

        client.initialize(&admin1, &true);
        client.set_admin(&admin2);
        assert_eq!(client.get_admin(), Some(admin2.clone()));
        assert!(client.is_authorized_submitter(&admin2));
    }

    #[test]
    fn test_restricted_mode_submitter_permissions() {
        let (env, client) = setup();
        let admin = Address::generate(&env);
        let bot = Address::generate(&env);
        let outsider = Address::generate(&env);
        let digest = BytesN::from_array(&env, &[5u8; 32]);

        client.initialize(&admin, &true);

        // Outsider rejected in restricted mode
        assert_eq!(
            client.try_record_attestation(&outsider, &symbol_short!("hz_main"), &30, &99, &true, &digest),
            Err(Ok(RegistryError::Unauthorized))
        );

        // Admin can submit
        assert_eq!(
            client.record_attestation(&admin, &symbol_short!("hz_main"), &30, &99, &true, &digest),
            1
        );

        // Grant bot permission
        client.add_authorized_submitter(&bot);
        assert!(client.is_authorized_submitter(&bot));
        advance_ledger(&env, 1, 5);
        assert_eq!(
            client.record_attestation(&bot, &symbol_short!("hz_main"), &30, &100, &true, &digest),
            2
        );

        // Revoke bot permission
        client.remove_authorized_submitter(&bot);
        assert!(!client.is_authorized_submitter(&bot));
        advance_ledger(&env, 1, 5);
        assert_eq!(
            client.try_record_attestation(&bot, &symbol_short!("hz_main"), &30, &100, &true, &digest),
            Err(Ok(RegistryError::Unauthorized))
        );

        // Turning off restricted mode allows outsider
        client.set_restricted_mode(&false);
        assert!(!client.is_restricted_mode());
        assert_eq!(
            client.record_attestation(&outsider, &symbol_short!("hz_main"), &30, &95, &true, &digest),
            3
        );
    }

    #[test]
    fn test_record_and_read_attestation() {
        let (env, client) = setup();
        let submitter = Address::generate(&env);
        let endpoint = symbol_short!("hz_main");
        let digest = BytesN::from_array(&env, &[7u8; 32]);

        let count = client.record_attestation(&submitter, &endpoint, &30, &100, &true, &digest);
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
        assert_eq!(latest.ledger, 1000);
        assert_eq!(latest.timestamp, 1_766_000_000);
    }

    #[test]
    fn test_bounded_history_and_limit_slicing() {
        let (env, client) = setup();
        let submitter = Address::generate(&env);
        let endpoint = symbol_short!("rpc_main");

        // Record 25 attestations — bounded history should keep the newest 20 (scores 6..=25)
        for i in 1u32..=25u32 {
            advance_ledger(&env, 1, 5);
            let digest = BytesN::from_array(&env, &[i as u8; 32]);
            client.record_attestation(&submitter, &endpoint, &30, &i, &true, &digest);
        }

        assert_eq!(client.get_count(), 25);
        let full = client.get_history(&endpoint, &0);
        assert_eq!(full.len(), MAX_ATTESTATION_HISTORY);
        assert_eq!(full.get(0).unwrap().score, 6);
        assert_eq!(full.get(MAX_ATTESTATION_HISTORY - 1).unwrap().score, 25);

        let last_3 = client.get_history(&endpoint, &3);
        assert_eq!(last_3.len(), 3);
        assert_eq!(last_3.get(0).unwrap().score, 23);
        assert_eq!(last_3.get(2).unwrap().score, 25);
    }

    #[test]
    fn test_multiple_endpoints_isolated_history() {
        let (env, client) = setup();
        let submitter = Address::generate(&env);
        let ep1 = symbol_short!("rpc_main");
        let ep2 = symbol_short!("rpc_test");

        let d1 = BytesN::from_array(&env, &[1u8; 32]);
        let d2 = BytesN::from_array(&env, &[2u8; 32]);
        let d3 = BytesN::from_array(&env, &[3u8; 32]);

        assert_eq!(client.record_attestation(&submitter, &ep1, &29, &75, &false, &d1), 1);
        advance_ledger(&env, 1, 5);
        assert_eq!(client.record_attestation(&submitter, &ep2, &30, &100, &true, &d2), 2);
        advance_ledger(&env, 1, 5);
        assert_eq!(client.record_attestation(&submitter, &ep1, &30, &95, &true, &d3), 3);

        assert_eq!(client.get_count(), 3);
        assert_eq!(client.get_history(&ep1, &0).len(), 2);
        assert_eq!(client.get_history(&ep2, &0).len(), 1);
        assert_eq!(client.get_latest(&ep1).unwrap().score, 95);
        assert_eq!(client.get_latest(&ep2).unwrap().score, 100);
    }

    #[test]
    fn test_rejects_score_over_100() {
        let (env, client) = setup();
        let submitter = Address::generate(&env);
        let digest = BytesN::from_array(&env, &[9u8; 32]);

        assert_eq!(
            client.try_record_attestation(&submitter, &symbol_short!("bad_ep"), &30, &101, &true, &digest),
            Err(Ok(RegistryError::InvalidScore))
        );
        // Boundary scores 0 and 100 are valid
        assert_eq!(
            client.record_attestation(&submitter, &symbol_short!("ok_zero"), &30, &0, &false, &digest),
            1
        );
        assert_eq!(
            client.record_attestation(&submitter, &symbol_short!("ok_full"), &30, &100, &true, &digest),
            2
        );
    }

    #[test]
    fn test_rejects_invalid_protocol_versions() {
        let (env, client) = setup();
        let submitter = Address::generate(&env);
        let digest = BytesN::from_array(&env, &[4u8; 32]);

        assert_eq!(
            client.try_record_attestation(&submitter, &symbol_short!("p_low"), &19, &90, &true, &digest),
            Err(Ok(RegistryError::InvalidProtocolVersion))
        );
        assert_eq!(
            client.try_record_attestation(&submitter, &symbol_short!("p_zero"), &0, &90, &true, &digest),
            Err(Ok(RegistryError::InvalidProtocolVersion))
        );
        assert_eq!(
            client.try_record_attestation(&submitter, &symbol_short!("p_high"), &101, &90, &true, &digest),
            Err(Ok(RegistryError::InvalidProtocolVersion))
        );
        // Boundary protocols 20 and 100 succeed
        assert_eq!(
            client.record_attestation(&submitter, &symbol_short!("p_min"), &20, &80, &true, &digest),
            1
        );
        assert_eq!(
            client.record_attestation(&submitter, &symbol_short!("p_max"), &100, &80, &true, &digest),
            2
        );
    }

    #[test]
    fn test_rejects_non_monotonic_ledger_and_timestamp() {
        let (env, client) = setup();
        let submitter = Address::generate(&env);
        let ep = symbol_short!("hz_main");
        let d1 = BytesN::from_array(&env, &[1u8; 32]);
        let d2 = BytesN::from_array(&env, &[2u8; 32]);

        client.record_attestation(&submitter, &ep, &30, &90, &true, &d1);

        // Regress ledger sequence
        env.ledger().with_mut(|li| {
            li.sequence_number = 999;
        });
        assert_eq!(
            client.try_record_attestation(&submitter, &ep, &30, &95, &true, &d2),
            Err(Ok(RegistryError::StaleTimestamp))
        );

        // Restore ledger sequence, regress timestamp
        env.ledger().with_mut(|li| {
            li.sequence_number = 1005;
            li.timestamp = 1_765_999_999;
        });
        assert_eq!(
            client.try_record_attestation(&submitter, &ep, &30, &95, &true, &d2),
            Err(Ok(RegistryError::StaleTimestamp))
        );

        // Advance both monotonically -> succeeds
        env.ledger().with_mut(|li| {
            li.sequence_number = 1005;
            li.timestamp = 1_766_000_050;
        });
        assert_eq!(client.record_attestation(&submitter, &ep, &30, &95, &true, &d2), 2);
    }

    #[test]
    fn test_register_watched_contract_and_duplicate_rejection() {
        let (env, client) = setup();
        let caller = Address::generate(&env);
        let target = Address::generate(&env);
        let wasm_v1 = BytesN::from_array(&env, &[0xAA; 32]);

        let count = client.register_watched_contract(
            &caller,
            &target,
            &symbol_short!("soroswap"),
            &symbol_short!("mainnet"),
            &wasm_v1,
        );
        assert_eq!(count, 1);
        assert_eq!(env.events().all().events().len(), 1);

        let watched = client.get_watched_contract(&target).expect("watched");
        assert_eq!(watched.contract_id, target);
        assert_eq!(watched.label, symbol_short!("soroswap"));
        assert_eq!(watched.network, symbol_short!("mainnet"));
        assert_eq!(watched.current_wasm_hash, wasm_v1);
        assert_eq!(watched.upgrade_count, 0);
        assert_eq!(client.list_watched_contracts().len(), 1);

        // Duplicate registration rejected
        assert_eq!(
            client.try_register_watched_contract(
                &caller,
                &target,
                &symbol_short!("soroswap"),
                &symbol_short!("mainnet"),
                &wasm_v1,
            ),
            Err(Ok(RegistryError::ContractAlreadyWatched))
        );
    }

    #[test]
    fn test_watched_contract_upgrade_lifecycle_and_events() {
        let (env, client) = setup();
        let reporter = Address::generate(&env);
        let target = Address::generate(&env);
        let wasm_v1 = BytesN::from_array(&env, &[0x11; 32]);
        let wasm_v2 = BytesN::from_array(&env, &[0x22; 32]);
        let wasm_v3 = BytesN::from_array(&env, &[0x33; 32]);

        client.register_watched_contract(
            &reporter,
            &target,
            &symbol_short!("registry"),
            &symbol_short!("testnet"),
            &wasm_v1,
        );

        advance_ledger(&env, 10, 50);
        let u1 = client.record_contract_upgrade(&reporter, &target, &wasm_v2, &1010, &30);
        assert_eq!(u1, 1);
        assert_eq!(env.events().all().events().len(), 1);
        assert_eq!(client.get_total_upgrades(), 1);

        advance_ledger(&env, 15, 75);
        let u2 = client.record_contract_upgrade(&reporter, &target, &wasm_v3, &1025, &30);
        assert_eq!(u2, 2);
        assert_eq!(client.get_total_upgrades(), 2);

        let watched = client.get_watched_contract(&target).unwrap();
        assert_eq!(watched.current_wasm_hash, wasm_v3);
        assert_eq!(watched.last_upgraded_ledger, 1025);
        assert_eq!(watched.upgrade_count, 2);

        let history = client.get_upgrade_history(&target, &0);
        assert_eq!(history.len(), 2);
        assert_eq!(history.get(0).unwrap().previous_wasm_hash, wasm_v1);
        assert_eq!(history.get(0).unwrap().new_wasm_hash, wasm_v2);
        assert_eq!(history.get(1).unwrap().previous_wasm_hash, wasm_v2);
        assert_eq!(history.get(1).unwrap().new_wasm_hash, wasm_v3);

        let latest_only = client.get_upgrade_history(&target, &1);
        assert_eq!(latest_only.len(), 1);
        assert_eq!(latest_only.get(0).unwrap().new_wasm_hash, wasm_v3);
    }

    #[test]
    fn test_contract_upgrade_negative_validations() {
        let (env, client) = setup();
        let reporter = Address::generate(&env);
        let unwatched = Address::generate(&env);
        let target = Address::generate(&env);
        let wasm_v1 = BytesN::from_array(&env, &[0x10; 32]);
        let wasm_v2 = BytesN::from_array(&env, &[0x20; 32]);

        // Unwatched contract rejected
        assert_eq!(
            client.try_record_contract_upgrade(&reporter, &unwatched, &wasm_v2, &1005, &30),
            Err(Ok(RegistryError::ContractNotWatched))
        );

        client.register_watched_contract(
            &reporter,
            &target,
            &symbol_short!("blend"),
            &symbol_short!("mainnet"),
            &wasm_v1,
        );

        // Unchanged WASM hash rejected
        assert_eq!(
            client.try_record_contract_upgrade(&reporter, &target, &wasm_v1, &1005, &30),
            Err(Ok(RegistryError::WasmHashUnchanged))
        );

        // Invalid protocol version rejected
        assert_eq!(
            client.try_record_contract_upgrade(&reporter, &target, &wasm_v2, &1005, &15),
            Err(Ok(RegistryError::InvalidProtocolVersion))
        );

        // Stale detected ledger (< registered_ledger 1000) rejected
        assert_eq!(
            client.try_record_contract_upgrade(&reporter, &target, &wasm_v2, &999, &30),
            Err(Ok(RegistryError::StaleTimestamp))
        );
    }

    #[test]
    fn test_upgrade_history_bounded_at_max() {
        let (env, client) = setup();
        let reporter = Address::generate(&env);
        let target = Address::generate(&env);
        let wasm_init = BytesN::from_array(&env, &[0u8; 32]);

        client.register_watched_contract(
            &reporter,
            &target,
            &symbol_short!("dex_pool"),
            &symbol_short!("testnet"),
            &wasm_init,
        );

        for i in 1u32..=24u32 {
            let next_hash = BytesN::from_array(&env, &[i as u8; 32]);
            client.record_contract_upgrade(&reporter, &target, &next_hash, &(1000 + i), &30);
        }

        let watched = client.get_watched_contract(&target).unwrap();
        assert_eq!(watched.upgrade_count, 24);
        assert_eq!(client.get_total_upgrades(), 24);

        let history = client.get_upgrade_history(&target, &0);
        assert_eq!(history.len(), MAX_UPGRADE_HISTORY);
        // Oldest retained should be upgrade #5 (hash byte 5)
        assert_eq!(history.get(0).unwrap().new_wasm_hash, BytesN::from_array(&env, &[5u8; 32]));
        assert_eq!(
            history.get(MAX_UPGRADE_HISTORY - 1).unwrap().new_wasm_hash,
            BytesN::from_array(&env, &[24u8; 32])
        );
    }

    #[test]
    fn test_watched_contract_restricted_mode_auth() {
        let (env, client) = setup();
        let admin = Address::generate(&env);
        let outsider = Address::generate(&env);
        let target = Address::generate(&env);
        let wasm_v1 = BytesN::from_array(&env, &[0xA1; 32]);
        let wasm_v2 = BytesN::from_array(&env, &[0xB2; 32]);

        client.initialize(&admin, &true);

        // Outsider cannot register watched contract
        assert_eq!(
            client.try_register_watched_contract(
                &outsider,
                &target,
                &symbol_short!("vault"),
                &symbol_short!("mainnet"),
                &wasm_v1,
            ),
            Err(Ok(RegistryError::Unauthorized))
        );

        // Admin registers it
        client.register_watched_contract(
            &admin,
            &target,
            &symbol_short!("vault"),
            &symbol_short!("mainnet"),
            &wasm_v1,
        );

        // Outsider cannot record upgrade
        assert_eq!(
            client.try_record_contract_upgrade(&outsider, &target, &wasm_v2, &1010, &30),
            Err(Ok(RegistryError::Unauthorized))
        );

        // Admin records upgrade
        assert_eq!(
            client.record_contract_upgrade(&admin, &target, &wasm_v2, &1010, &30),
            1
        );
    }

    #[test]
    #[should_panic]
    fn test_unmocked_auth_enforced_on_attestation() {
        let env = Env::default();
        // Deliberately do NOT call env.mock_all_auths()
        let contract_id = env.register(ReadinessRegistry, ());
        let client = ReadinessRegistryClient::new(&env, &contract_id);
        let submitter = Address::generate(&env);
        let digest = BytesN::from_array(&env, &[7u8; 32]);
        client.record_attestation(&submitter, &symbol_short!("hz_main"), &30, &100, &true, &digest);
    }

    #[test]
    #[should_panic]
    fn test_unmocked_auth_enforced_on_watched_upgrade() {
        let env = Env::default();
        let contract_id = env.register(ReadinessRegistry, ());
        let client = ReadinessRegistryClient::new(&env, &contract_id);
        let caller = Address::generate(&env);
        let target = Address::generate(&env);
        let wasm = BytesN::from_array(&env, &[1u8; 32]);
        client.register_watched_contract(
            &caller,
            &target,
            &symbol_short!("vault"),
            &symbol_short!("testnet"),
            &wasm,
        );
    }

    #[test]
    fn test_history_limit_exceeds_length_returns_all() {
        let (env, client) = setup();
        let submitter = Address::generate(&env);
        let ep = symbol_short!("hz_test");
        let d1 = BytesN::from_array(&env, &[1u8; 32]);
        let d2 = BytesN::from_array(&env, &[2u8; 32]);

        client.record_attestation(&submitter, &ep, &30, &88, &true, &d1);
        advance_ledger(&env, 1, 5);
        client.record_attestation(&submitter, &ep, &30, &99, &true, &d2);

        let all = client.get_history(&ep, &100);
        assert_eq!(all.len(), 2);
        assert_eq!(all.get(0).unwrap().score, 88);
        assert_eq!(all.get(1).unwrap().score, 99);
    }

    #[test]
    fn test_same_ledger_attestation_allowed_when_monotonic() {
        let (env, client) = setup();
        let submitter = Address::generate(&env);
        let ep = symbol_short!("rpc_ankr");
        let d1 = BytesN::from_array(&env, &[11u8; 32]);
        let d2 = BytesN::from_array(&env, &[12u8; 32]);

        assert_eq!(client.record_attestation(&submitter, &ep, &30, &90, &true, &d1), 1);
        assert_eq!(client.record_attestation(&submitter, &ep, &30, &92, &true, &d2), 2);
        assert_eq!(client.get_history(&ep, &0).len(), 2);
    }

    #[test]
    fn test_set_restricted_mode_uninitialized_rejected() {
        let (_env, client) = setup();
        assert_eq!(
            client.try_set_restricted_mode(&true),
            Err(Ok(RegistryError::NotInitialized))
        );
    }

    #[test]
    fn test_add_remove_submitter_uninitialized_rejected() {
        let (env, client) = setup();
        let bot = Address::generate(&env);
        assert_eq!(
            client.try_add_authorized_submitter(&bot),
            Err(Ok(RegistryError::NotInitialized))
        );
        assert_eq!(
            client.try_remove_authorized_submitter(&bot),
            Err(Ok(RegistryError::NotInitialized))
        );
    }

    #[test]
    fn test_watched_capacity_limit_enforced() {
        let (env, client) = setup();
        let caller = Address::generate(&env);

        for i in 0u32..MAX_WATCHED_CONTRACTS {
            let target = Address::generate(&env);
            let hash = BytesN::from_array(&env, &[i as u8; 32]);
            let len = client.register_watched_contract(
                &caller,
                &target,
                &symbol_short!("contract"),
                &symbol_short!("testnet"),
                &hash,
            );
            assert_eq!(len, i + 1);
        }

        let overflow = Address::generate(&env);
        let hash = BytesN::from_array(&env, &[0xFF; 32]);
        assert_eq!(
            client.try_register_watched_contract(
                &caller,
                &overflow,
                &symbol_short!("overflow"),
                &symbol_short!("testnet"),
                &hash,
            ),
            Err(Ok(RegistryError::WatchedCapacityReached))
        );
    }

    #[test]
    fn test_upgrade_history_empty_for_unwatched_contract() {
        let (env, client) = setup();
        let unknown = Address::generate(&env);
        assert_eq!(client.get_watched_contract(&unknown), None);
        assert_eq!(client.get_upgrade_history(&unknown, &0).len(), 0);
        assert_eq!(client.get_upgrade_history(&unknown, &5).len(), 0);
    }

    #[test]
    fn test_multiple_watched_contracts_isolated_upgrades() {
        let (env, client) = setup();
        let reporter = Address::generate(&env);
        let c1 = Address::generate(&env);
        let c2 = Address::generate(&env);
        let h1 = BytesN::from_array(&env, &[1u8; 32]);
        let h2 = BytesN::from_array(&env, &[2u8; 32]);
        let h3 = BytesN::from_array(&env, &[3u8; 32]);

        client.register_watched_contract(&reporter, &c1, &symbol_short!("pool_a"), &symbol_short!("mainnet"), &h1);
        client.register_watched_contract(&reporter, &c2, &symbol_short!("pool_b"), &symbol_short!("testnet"), &h1);

        client.record_contract_upgrade(&reporter, &c1, &h2, &1010, &30);
        client.record_contract_upgrade(&reporter, &c2, &h3, &1020, &31);

        assert_eq!(client.list_watched_contracts().len(), 2);
        assert_eq!(client.get_total_upgrades(), 2);
        assert_eq!(client.get_watched_contract(&c1).unwrap().current_wasm_hash, h2);
        assert_eq!(client.get_watched_contract(&c2).unwrap().current_wasm_hash, h3);
        assert_eq!(client.get_upgrade_history(&c1, &0).len(), 1);
        assert_eq!(client.get_upgrade_history(&c2, &0).len(), 1);
    }

    #[test]
    fn test_upgrade_rejects_protocol_over_max() {
        let (env, client) = setup();
        let reporter = Address::generate(&env);
        let target = Address::generate(&env);
        let h1 = BytesN::from_array(&env, &[0x01; 32]);
        let h2 = BytesN::from_array(&env, &[0x02; 32]);

        client.register_watched_contract(&reporter, &target, &symbol_short!("oracle"), &symbol_short!("mainnet"), &h1);
        assert_eq!(
            client.try_record_contract_upgrade(&reporter, &target, &h2, &1005, &101),
            Err(Ok(RegistryError::InvalidProtocolVersion))
        );
    }

    #[test]
    fn test_authorized_submitter_can_register_and_record_upgrade_in_restricted_mode() {
        let (env, client) = setup();
        let admin = Address::generate(&env);
        let watcher_bot = Address::generate(&env);
        let target = Address::generate(&env);
        let h1 = BytesN::from_array(&env, &[0xAA; 32]);
        let h2 = BytesN::from_array(&env, &[0xBB; 32]);

        client.initialize(&admin, &true);
        client.add_authorized_submitter(&watcher_bot);

        assert_eq!(
            client.register_watched_contract(&watcher_bot, &target, &symbol_short!("router"), &symbol_short!("testnet"), &h1),
            1
        );
        assert_eq!(
            client.record_contract_upgrade(&watcher_bot, &target, &h2, &1050, &30),
            1
        );
        assert_eq!(client.get_watched_contract(&target).unwrap().upgrade_count, 1);
    }

    #[test]
    fn test_score_boundary_zero_and_hundred_accepted() {
        let (env, client) = setup();
        let sub = Address::generate(&env);
        let d = BytesN::from_array(&env, &[1u8; 32]);
        assert_eq!(client.record_attestation(&sub, &symbol_short!("ep_zero"), &30, &0, &false, &d), 1);
        assert_eq!(client.get_latest(&symbol_short!("ep_zero")).unwrap().score, 0);
        assert!(!client.get_latest(&symbol_short!("ep_zero")).unwrap().retention_healthy);
        advance_ledger(&env, 1, 5);
        assert_eq!(client.record_attestation(&sub, &symbol_short!("ep_max"), &30, &100, &true, &d), 2);
        assert_eq!(client.get_latest(&symbol_short!("ep_max")).unwrap().score, 100);
    }

    #[test]
    fn test_protocol_version_min_and_max_boundaries_accepted() {
        let (env, client) = setup();
        let sub = Address::generate(&env);
        let d = BytesN::from_array(&env, &[2u8; 32]);
        assert_eq!(client.record_attestation(&sub, &symbol_short!("p_min"), &MIN_PROTOCOL_VERSION, &80, &true, &d), 1);
        advance_ledger(&env, 1, 5);
        assert_eq!(client.record_attestation(&sub, &symbol_short!("p_max"), &MAX_PROTOCOL_VERSION, &80, &true, &d), 2);
    }

    #[test]
    fn test_protocol_version_zero_rejected_on_upgrade() {
        let (env, client) = setup();
        let r = Address::generate(&env);
        let c = Address::generate(&env);
        let h1 = BytesN::from_array(&env, &[1u8; 32]);
        let h2 = BytesN::from_array(&env, &[2u8; 32]);
        client.register_watched_contract(&r, &c, &symbol_short!("dex"), &symbol_short!("mainnet"), &h1);
        assert_eq!(
            client.try_record_contract_upgrade(&r, &c, &h2, &1001, &0),
            Err(Ok(RegistryError::InvalidProtocolVersion))
        );
    }

    #[test]
    fn test_stale_timestamp_only_rejected() {
        let (env, client) = setup();
        let sub = Address::generate(&env);
        let ep = symbol_short!("hz_ts");
        let d = BytesN::from_array(&env, &[3u8; 32]);
        client.record_attestation(&sub, &ep, &30, &90, &true, &d);
        env.ledger().with_mut(|li| {
            li.sequence_number += 5;
            li.timestamp -= 1;
        });
        assert_eq!(
            client.try_record_attestation(&sub, &ep, &30, &95, &true, &d),
            Err(Ok(RegistryError::StaleTimestamp))
        );
    }

    #[test]
    fn test_stale_ledger_only_rejected() {
        let (env, client) = setup();
        let sub = Address::generate(&env);
        let ep = symbol_short!("hz_seq");
        let d = BytesN::from_array(&env, &[4u8; 32]);
        client.record_attestation(&sub, &ep, &30, &90, &true, &d);
        env.ledger().with_mut(|li| {
            li.sequence_number -= 1;
            li.timestamp += 10;
        });
        assert_eq!(
            client.try_record_attestation(&sub, &ep, &30, &95, &true, &d),
            Err(Ok(RegistryError::StaleTimestamp))
        );
    }

    #[test]
    fn test_old_admin_loses_restricted_permission_after_transfer() {
        let (env, client) = setup();
        let admin1 = Address::generate(&env);
        let admin2 = Address::generate(&env);
        let d = BytesN::from_array(&env, &[5u8; 32]);
        client.initialize(&admin1, &true);
        client.set_admin(&admin2);
        assert!(!client.is_authorized_submitter(&admin1));
        assert!(client.is_authorized_submitter(&admin2));
        assert_eq!(
            client.try_record_attestation(&admin1, &symbol_short!("hz_main"), &30, &100, &true, &d),
            Err(Ok(RegistryError::Unauthorized))
        );
    }

    #[test]
    fn test_unrestricted_mode_allows_any_submitter() {
        let (env, client) = setup();
        let admin = Address::generate(&env);
        let anon = Address::generate(&env);
        let d = BytesN::from_array(&env, &[6u8; 32]);
        client.initialize(&admin, &false);
        assert!(!client.is_authorized_submitter(&anon));
        assert_eq!(client.record_attestation(&anon, &symbol_short!("rpc_pub"), &30, &99, &true, &d), 1);
    }

    #[test]
    fn test_add_and_remove_submitter_idempotency() {
        let (env, client) = setup();
        let admin = Address::generate(&env);
        let bot = Address::generate(&env);
        client.initialize(&admin, &true);
        client.add_authorized_submitter(&bot);
        client.add_authorized_submitter(&bot);
        assert!(client.is_authorized_submitter(&bot));
        client.remove_authorized_submitter(&bot);
        client.remove_authorized_submitter(&bot);
        assert!(!client.is_authorized_submitter(&bot));
    }

    #[test]
    fn test_get_watched_contract_none_for_unknown() {
        let (env, client) = setup();
        let unknown = Address::generate(&env);
        assert_eq!(client.get_watched_contract(&unknown), None);
    }

    #[test]
    fn test_record_upgrade_same_ledger_monotonic_allowed() {
        let (env, client) = setup();
        let r = Address::generate(&env);
        let c = Address::generate(&env);
        let h1 = BytesN::from_array(&env, &[1u8; 32]);
        let h2 = BytesN::from_array(&env, &[2u8; 32]);
        let h3 = BytesN::from_array(&env, &[3u8; 32]);
        client.register_watched_contract(&r, &c, &symbol_short!("demo"), &symbol_short!("testnet"), &h1);
        assert_eq!(client.record_contract_upgrade(&r, &c, &h2, &1050, &30), 1);
        assert_eq!(client.record_contract_upgrade(&r, &c, &h3, &1050, &30), 2);
        assert_eq!(client.get_watched_contract(&c).unwrap().current_wasm_hash, h3);
    }

    #[test]
    fn test_upgrade_history_limit_slicing_exact() {
        let (env, client) = setup();
        let r = Address::generate(&env);
        let c = Address::generate(&env);
        let h0 = BytesN::from_array(&env, &[0u8; 32]);
        client.register_watched_contract(&r, &c, &symbol_short!("slice"), &symbol_short!("mainnet"), &h0);
        for i in 1u8..=5u8 {
            let h = BytesN::from_array(&env, &[i; 32]);
            client.record_contract_upgrade(&r, &c, &h, &(1000 + u32::from(i)), &30);
        }
        let last2 = client.get_upgrade_history(&c, &2);
        assert_eq!(last2.len(), 2);
        assert_eq!(last2.get(0).unwrap().new_wasm_hash, BytesN::from_array(&env, &[4u8; 32]));
        assert_eq!(last2.get(1).unwrap().new_wasm_hash, BytesN::from_array(&env, &[5u8; 32]));
        let all = client.get_upgrade_history(&c, &0);
        assert_eq!(all.len(), 5);
        let over = client.get_upgrade_history(&c, &99);
        assert_eq!(over.len(), 5);
    }

    #[test]
    fn test_attestation_history_limit_one_returns_latest() {
        let (env, client) = setup();
        let sub = Address::generate(&env);
        let ep = symbol_short!("hz_lim");
        let d1 = BytesN::from_array(&env, &[1u8; 32]);
        let d2 = BytesN::from_array(&env, &[2u8; 32]);
        client.record_attestation(&sub, &ep, &29, &80, &true, &d1);
        advance_ledger(&env, 2, 10);
        client.record_attestation(&sub, &ep, &30, &100, &true, &d2);
        let one = client.get_history(&ep, &1);
        assert_eq!(one.len(), 1);
        assert_eq!(one.get(0).unwrap().score, 100);
        assert_eq!(one.get(0).unwrap().report_sha256, d2);
    }

    #[test]
    fn test_attestation_emits_structured_event() {
        let (env, client) = setup();
        let sub = Address::generate(&env);
        let d = BytesN::from_array(&env, &[9u8; 32]);
        client.record_attestation(&sub, &symbol_short!("hz_evt"), &30, &98, &true, &d);
        assert!(!env.events().all().events().is_empty());
    }

    #[test]
    fn test_register_watched_emits_structured_event() {
        let (env, client) = setup();
        let r = Address::generate(&env);
        let c = Address::generate(&env);
        let h = BytesN::from_array(&env, &[8u8; 32]);
        client.register_watched_contract(&r, &c, &symbol_short!("evt_c"), &symbol_short!("mainnet"), &h);
        assert!(!env.events().all().events().is_empty());
    }

    #[test]
    fn test_upgrade_record_preserves_previous_wasm_chain() {
        let (env, client) = setup();
        let r = Address::generate(&env);
        let c = Address::generate(&env);
        let h1 = BytesN::from_array(&env, &[0x11; 32]);
        let h2 = BytesN::from_array(&env, &[0x22; 32]);
        let h3 = BytesN::from_array(&env, &[0x33; 32]);
        client.register_watched_contract(&r, &c, &symbol_short!("chain"), &symbol_short!("testnet"), &h1);
        client.record_contract_upgrade(&r, &c, &h2, &1100, &30);
        client.record_contract_upgrade(&r, &c, &h3, &1200, &30);
        let hist = client.get_upgrade_history(&c, &0);
        assert_eq!(hist.get(0).unwrap().previous_wasm_hash, h1);
        assert_eq!(hist.get(0).unwrap().new_wasm_hash, h2);
        assert_eq!(hist.get(1).unwrap().previous_wasm_hash, h2);
        assert_eq!(hist.get(1).unwrap().new_wasm_hash, h3);
    }

    #[test]
    fn test_initial_wasm_hash_preserved_across_upgrades() {
        let (env, client) = setup();
        let r = Address::generate(&env);
        let c = Address::generate(&env);
        let h1 = BytesN::from_array(&env, &[0x0A; 32]);
        let h2 = BytesN::from_array(&env, &[0x0B; 32]);
        client.register_watched_contract(&r, &c, &symbol_short!("init_h"), &symbol_short!("mainnet"), &h1);
        client.record_contract_upgrade(&r, &c, &h2, &1100, &30);
        let meta = client.get_watched_contract(&c).unwrap();
        assert_eq!(meta.registered_by, r);
        assert_eq!(meta.current_wasm_hash, h2);
        assert_eq!(meta.upgrade_count, 1);
    }

    #[test]
    fn test_rollback_to_earlier_wasm_hash_is_recorded() {
        let (env, client) = setup();
        let r = Address::generate(&env);
        let c = Address::generate(&env);
        let h1 = BytesN::from_array(&env, &[0xA1; 32]);
        let h2 = BytesN::from_array(&env, &[0xB2; 32]);
        client.register_watched_contract(&r, &c, &symbol_short!("rollbk"), &symbol_short!("testnet"), &h1);
        client.record_contract_upgrade(&r, &c, &h2, &1100, &30);
        // Rolling back from h2 -> h1 is a distinct hash transition and must be recorded!
        assert_eq!(client.record_contract_upgrade(&r, &c, &h1, &1105, &30), 2);
        assert_eq!(client.get_watched_contract(&c).unwrap().current_wasm_hash, h1);
    }

    #[test]
    fn test_multiple_authorized_submitters_independent_revocation() {
        let (env, client) = setup();
        let admin = Address::generate(&env);
        let bot1 = Address::generate(&env);
        let bot2 = Address::generate(&env);
        let d = BytesN::from_array(&env, &[0x55; 32]);
        client.initialize(&admin, &true);
        client.add_authorized_submitter(&bot1);
        client.add_authorized_submitter(&bot2);
        client.remove_authorized_submitter(&bot1);
        assert!(!client.is_authorized_submitter(&bot1));
        assert!(client.is_authorized_submitter(&bot2));
        assert_eq!(client.record_attestation(&bot2, &symbol_short!("rpc_b2"), &30, &100, &true, &d), 1);
    }

    #[test]
    fn test_toggle_restricted_mode_roundtrip() {
        let (env, client) = setup();
        let admin = Address::generate(&env);
        let outsider = Address::generate(&env);
        let d = BytesN::from_array(&env, &[0x66; 32]);
        client.initialize(&admin, &false);
        assert_eq!(client.record_attestation(&outsider, &symbol_short!("ep_t"), &30, &90, &true, &d), 1);
        client.set_restricted_mode(&true);
        advance_ledger(&env, 1, 5);
        assert_eq!(
            client.try_record_attestation(&outsider, &symbol_short!("ep_t"), &30, &95, &true, &d),
            Err(Ok(RegistryError::Unauthorized))
        );
    }

    #[test]
    fn test_global_attestation_count_increments_across_endpoints() {
        let (env, client) = setup();
        let sub = Address::generate(&env);
        let d = BytesN::from_array(&env, &[0x77; 32]);
        assert_eq!(client.record_attestation(&sub, &symbol_short!("ep1"), &30, &100, &true, &d), 1);
        assert_eq!(client.record_attestation(&sub, &symbol_short!("ep2"), &30, &99, &true, &d), 2);
        assert_eq!(client.record_attestation(&sub, &symbol_short!("ep3"), &30, &98, &false, &d), 3);
        assert_eq!(client.get_count(), 3);
    }

    #[test]
    fn test_total_upgrades_independent_of_attestation_count() {
        let (env, client) = setup();
        let sub = Address::generate(&env);
        let c = Address::generate(&env);
        let h1 = BytesN::from_array(&env, &[0x10; 32]);
        let h2 = BytesN::from_array(&env, &[0x20; 32]);
        client.record_attestation(&sub, &symbol_short!("ep_a"), &30, &100, &true, &h1);
        client.register_watched_contract(&sub, &c, &symbol_short!("c_a"), &symbol_short!("testnet"), &h1);
        client.record_contract_upgrade(&sub, &c, &h2, &1010, &30);
        assert_eq!(client.get_count(), 1);
        assert_eq!(client.get_total_upgrades(), 1);
    }

    #[test]
    fn test_watched_contract_stores_label_and_network() {
        let (env, client) = setup();
        let r = Address::generate(&env);
        let c = Address::generate(&env);
        let h = BytesN::from_array(&env, &[0x42; 32]);
        client.register_watched_contract(&r, &c, &symbol_short!("soroswap"), &symbol_short!("mainnet"), &h);
        let w = client.get_watched_contract(&c).unwrap();
        assert_eq!(w.label, symbol_short!("soroswap"));
        assert_eq!(w.network, symbol_short!("mainnet"));
        assert_eq!(w.registered_ledger, 1000);
        assert_eq!(w.upgrade_count, 0);
    }

    #[test]
    fn test_record_upgrade_updates_reporter_and_protocol_version() {
        let (env, client) = setup();
        let r1 = Address::generate(&env);
        let r2 = Address::generate(&env);
        let c = Address::generate(&env);
        let h1 = BytesN::from_array(&env, &[0x12; 32]);
        let h2 = BytesN::from_array(&env, &[0x34; 32]);
        client.register_watched_contract(&r1, &c, &symbol_short!("blend"), &symbol_short!("mainnet"), &h1);
        client.record_contract_upgrade(&r2, &c, &h2, &2000, &31);
        let hist = client.get_upgrade_history(&c, &1);
        assert_eq!(hist.get(0).unwrap().reporter, r2);
        assert_eq!(hist.get(0).unwrap().protocol_version, 31);
        assert_eq!(hist.get(0).unwrap().detected_ledger, 2000);
    }

    #[test]
    fn test_score_101_and_u32_max_rejected() {
        let (env, client) = setup();
        let sub = Address::generate(&env);
        let d = BytesN::from_array(&env, &[0x88; 32]);
        assert_eq!(
            client.try_record_attestation(&sub, &symbol_short!("bad_sc"), &30, &101, &true, &d),
            Err(Ok(RegistryError::InvalidScore))
        );
        assert_eq!(
            client.try_record_attestation(&sub, &symbol_short!("bad_sc"), &30, &u32::MAX, &true, &d),
            Err(Ok(RegistryError::InvalidScore))
        );
    }

    #[test]
    fn test_unwatched_contract_upgrade_rejected_with_specific_error() {
        let (env, client) = setup();
        let r = Address::generate(&env);
        let c = Address::generate(&env);
        let h = BytesN::from_array(&env, &[0x99; 32]);
        assert_eq!(
            client.try_record_contract_upgrade(&r, &c, &h, &1050, &30),
            Err(Ok(RegistryError::ContractNotWatched))
        );
    }
}
