#![no_std]
use soroban_sdk::{contract, contracterror, contractimpl, contracttype, symbol_short, Address, BytesN, Env, Symbol};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum DemoError {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    Unauthorized = 3,
}

#[contracttype]
#[derive(Clone)]
pub enum DemoKey {
    Admin,
    UpgradeCount,
}

#[contract]
pub struct UpgradeDemo;

#[contractimpl]
impl UpgradeDemo {
    /// Initialize contract admin once.
    pub fn init(env: Env, admin: Address) -> Result<(), DemoError> {
        if env.storage().instance().has(&DemoKey::Admin) {
            return Err(DemoError::AlreadyInitialized);
        }
        admin.require_auth();
        env.storage().instance().set(&DemoKey::Admin, &admin);
        env.storage().instance().set(&DemoKey::UpgradeCount, &0u32);
        Ok(())
    }

    /// Return semantic contract version (1 in v1 WASM, 2 in v2 WASM).
    pub fn version(_env: Env) -> u32 {
        #[cfg(feature = "v2")]
        {
            2
        }
        #[cfg(not(feature = "v2"))]
        {
            1
        }
    }

    /// Return short release tag for UI/event inspection.
    pub fn release_tag(_env: Env) -> Symbol {
        #[cfg(feature = "v2")]
        {
            symbol_short!("v2_p30")
        }
        #[cfg(not(feature = "v2"))]
        {
            symbol_short!("v1_p30")
        }
    }

    /// Return configured admin address.
    pub fn get_admin(env: Env) -> Option<Address> {
        env.storage().instance().get(&DemoKey::Admin)
    }

    /// Return how many in-place WASM upgrades have been executed.
    pub fn get_upgrade_count(env: Env) -> u32 {
        env.storage()
            .instance()
            .get(&DemoKey::UpgradeCount)
            .unwrap_or(0)
    }

    /// Upgrade contract executable WASM in-place (admin-only).
    pub fn upgrade(env: Env, new_wasm_hash: BytesN<32>) -> Result<u32, DemoError> {
        let admin: Address = env
            .storage()
            .instance()
            .get(&DemoKey::Admin)
            .ok_or(DemoError::NotInitialized)?;
        admin.require_auth();

        let next_count = env
            .storage()
            .instance()
            .get::<DemoKey, u32>(&DemoKey::UpgradeCount)
            .unwrap_or(0)
            + 1;
        env.storage()
            .instance()
            .set(&DemoKey::UpgradeCount, &next_count);

        #[allow(deprecated)]
        env.events().publish(
            (symbol_short!("upgraded"), Self::release_tag(env.clone())),
            (new_wasm_hash.clone(), next_count),
        );

        env.deployer().update_current_contract_wasm(new_wasm_hash);
        Ok(next_count)
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::testutils::Address as _;
    use soroban_sdk::Env;

    #[test]
    fn test_init_version_and_double_init_rejected() {
        let env = Env::default();
        env.mock_all_auths();
        let id = env.register(UpgradeDemo, ());
        let client = UpgradeDemoClient::new(&env, &id);
        let admin = Address::generate(&env);

        assert_eq!(client.get_admin(), None);
        assert_eq!(client.get_upgrade_count(), 0);
        assert_eq!(client.version(), 1);
        assert_eq!(client.release_tag(), symbol_short!("v1_p30"));

        client.init(&admin);
        assert_eq!(client.get_admin(), Some(admin.clone()));
        assert_eq!(client.try_init(&admin), Err(Ok(DemoError::AlreadyInitialized)));
    }

    #[test]
    fn test_upgrade_uninitialized_rejected() {
        let env = Env::default();
        env.mock_all_auths();
        let id = env.register(UpgradeDemo, ());
        let client = UpgradeDemoClient::new(&env, &id);
        let fake_hash = BytesN::from_array(&env, &[9u8; 32]);

        assert_eq!(
            client.try_upgrade(&fake_hash),
            Err(Ok(DemoError::NotInitialized))
        );
    }

    #[test]
    #[should_panic]
    fn test_upgrade_requires_admin_auth() {
        let env = Env::default();
        let id = env.register(UpgradeDemo, ());
        let client = UpgradeDemoClient::new(&env, &id);
        let admin = Address::generate(&env);
        env.mock_all_auths();
        client.init(&admin);

        // Clear mocked auths: unauthenticated upgrade must fail
        env.set_auths(&[]);
        let fake_hash = BytesN::from_array(&env, &[7u8; 32]);
        client.upgrade(&fake_hash);
    }
}
