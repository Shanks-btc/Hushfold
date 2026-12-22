#![cfg(test)]
extern crate std;

use crate::{Error, HushfoldInbox, HushfoldInboxClient, MAX_FEE_BPS};
use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, panic_with_error,
    testutils::{Address as _, Events as _, MockAuth, MockAuthInvoke},
    token::{StellarAssetClient, TokenClient},
    Address, BytesN, Env, IntoVal,
};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum CtError {
    AccountNotRegistered = 3501,
}

#[contracttype]
enum CKey {
    Usdc,
    Registered(Address),
    Bal(Address),
}

/// Stand-in for the OpenZeppelin confidential token's `deposit`, with the same
/// auth and transfer behaviour: `from.require_auth()`, then
/// `usdc.transfer(from, self, amount)`; unregistered recipients fail with 3501.
/// It records plain balances so tests can check who was credited.
#[contract]
pub struct MockCToken;

#[contractimpl]
impl MockCToken {
    pub fn init(e: Env, usdc: Address) {
        e.storage().instance().set(&CKey::Usdc, &usdc);
    }
    pub fn register(e: Env, who: Address) {
        e.storage().persistent().set(&CKey::Registered(who), &true);
    }
    pub fn deposit(e: Env, from: Address, to: Address, amount: i128) {
        from.require_auth();
        if !e.storage().persistent().has(&CKey::Registered(to.clone())) {
            panic_with_error!(&e, CtError::AccountNotRegistered);
        }
        let usdc: Address = e.storage().instance().get(&CKey::Usdc).unwrap();
        TokenClient::new(&e, &usdc).transfer(&from, e.current_contract_address(), &amount);
        let k = CKey::Bal(to);
        let cur: i128 = e.storage().persistent().get(&k).unwrap_or(0);
        e.storage().persistent().set(&k, &(cur + amount));
    }
    pub fn credited(e: Env, who: Address) -> i128 {
        e.storage().persistent().get(&CKey::Bal(who)).unwrap_or(0)
    }
}

struct Setup<'a> {
    e: Env,
    inbox: HushfoldInboxClient<'a>,
    usdc: TokenClient<'a>,
    ct: MockCTokenClient<'a>,
    admin: Address,
    treasury: Address,
    pool: Address,
    payer: Address,
}

const USDC: i128 = 10_000_000; // 7 decimals

fn setup<'a>() -> Setup<'a> {
    let e = Env::default();
    e.mock_all_auths_allowing_non_root_auth();
    let issuer = Address::generate(&e);
    let sac = e.register_stellar_asset_contract_v2(issuer);
    let usdc = sac.address();
    let ct_id = e.register(MockCToken, ());
    let ct = MockCTokenClient::new(&e, &ct_id);
    ct.init(&usdc);
    let admin = Address::generate(&e);
    let treasury = Address::generate(&e);
    let pool = Address::generate(&e);
    ct.register(&pool);
    let payer = Address::generate(&e);
    StellarAssetClient::new(&e, &usdc).mint(&payer, &(100 * USDC));
    let (fwd, tr) = (Address::generate(&e), Address::generate(&e));
    let id = e.register(HushfoldInbox, (&admin, &usdc, &ct_id, &fwd, &tr, Some(pool.clone()), 25u32, &treasury));
    Setup {
        inbox: HushfoldInboxClient::new(&e, &id),
        usdc: TokenClient::new(&e, &usdc),
        ct,
        admin,
        treasury,
        pool,
        payer,
        e,
    }
}

#[test]
fn payment_to_registered_account_lands_in_confidential_balance() {
    let s = setup();
    let r = Address::generate(&s.e);
    s.ct.register(&r);
    let net = s.inbox.pay(&s.payer, &r, &USDC);
    assert_eq!(s.e.events().all().filter_by_contract(&s.inbox.address).events().len(), 1);
    assert_eq!(net, 9_975_000);
    assert_eq!(s.ct.credited(&r), 9_975_000);
    assert_eq!(s.usdc.balance(&s.treasury), 25_000);
    assert_eq!(s.usdc.balance(&s.inbox.address), 0);
    assert_eq!(s.usdc.balance(&r), 0, "recipient never holds public USDC");
    assert_eq!(s.usdc.balance(&s.payer), 99 * USDC);
}

#[test]
fn payment_needs_the_payers_signature() {
    let s = setup();
    let r = Address::generate(&s.e);
    s.ct.register(&r);
    s.inbox.pay(&s.payer, &r, &USDC);
    let (who, _) = s.e.auths()[0].clone();
    assert_eq!(who, s.payer);
}

#[test]
#[should_panic]
fn nobody_can_pay_from_someone_elses_account() {
    let s = setup();
    let r = Address::generate(&s.e);
    let thief = Address::generate(&s.e);
    // Only the thief signs; the payer does not.
    s.e.mock_auths(&[MockAuth {
        address: &thief,
        invoke: &MockAuthInvoke {
            contract: &s.inbox.address,
            fn_name: "pay",
            args: (&s.payer, &r, USDC).into_val(&s.e),
            sub_invokes: &[],
        },
    }]);
    s.inbox.pay(&s.payer, &r, &USDC);
}

#[test]
fn unregistered_recipient_is_held_then_claimed() {
    let s = setup();
    let r = Address::generate(&s.e);
    let net = s.inbox.pay(&s.payer, &r, &(2 * USDC));
    assert_eq!(s.inbox.pending(&r), net);
    assert_eq!(s.inbox.held_total(), net);
    assert_eq!(s.usdc.balance(&s.inbox.address), net);
    // A second payment adds to the same credit.
    let net2 = s.inbox.pay(&s.payer, &r, &USDC);
    assert_eq!(s.inbox.pending(&r), net + net2);
    assert_eq!(s.inbox.try_claim(&r), Err(Ok(Error::NotRegistered)));
    s.ct.register(&r);
    assert_eq!(s.inbox.claim(&r), net + net2);
    assert_eq!(s.ct.credited(&r), net + net2);
    assert_eq!(s.inbox.pending(&r), 0);
    assert_eq!(s.inbox.held_total(), 0);
    assert_eq!(s.usdc.balance(&s.inbox.address), 0);
    assert_eq!(s.inbox.try_claim(&r), Err(Ok(Error::NothingPending)));
}

#[test]
fn recipient_can_take_pending_as_plain_usdc() {
    let s = setup();
    let r = Address::generate(&s.e);
    let to = Address::generate(&s.e);
    let net = s.inbox.pay(&s.payer, &r, &USDC);
    assert_eq!(s.inbox.withdraw_pending(&r, &to), net);
    assert_eq!(s.e.auths()[0].0, r, "recipient must sign");
    assert_eq!(s.usdc.balance(&to), net);
    assert_eq!(s.inbox.held_total(), 0);
}

#[test]
#[should_panic]
fn only_the_recipient_can_withdraw_their_pending_credit() {
    let s = setup();
    let r = Address::generate(&s.e);
    let thief = Address::generate(&s.e);
    s.inbox.pay(&s.payer, &r, &USDC);
    s.e.mock_auths(&[MockAuth {
        address: &thief,
        invoke: &MockAuthInvoke {
            contract: &s.inbox.address,
            fn_name: "withdraw_pending",
            args: (&r, &thief).into_val(&s.e),
            sub_invokes: &[],
        },
    }]);
    s.inbox.withdraw_pending(&r, &thief);
}

#[test]
fn claim_cannot_redirect_a_pending_credit() {
    let s = setup();
    let r = Address::generate(&s.e);
    let other = Address::generate(&s.e);
    s.ct.register(&other);
    let net = s.inbox.pay(&s.payer, &r, &USDC);
    // Claiming for someone else finds nothing; the credit stays with r.
    assert_eq!(s.inbox.try_claim(&other), Err(Ok(Error::NothingPending)));
    assert_eq!(s.inbox.pending(&r), net);
    assert_eq!(s.ct.credited(&other), 0);
}

#[test]
fn invoice_payment_goes_to_pool_without_naming_the_business() {
    let s = setup();
    let invoice = BytesN::from_array(&s.e, &[0xab; 32]);
    let net = s.inbox.pay_invoice(&s.payer, &invoice, &(3 * USDC));
    assert_eq!(net, 29_925_000);
    assert_eq!(s.ct.credited(&s.pool), net);
}

#[test]
fn invoice_without_pool_moves_nothing() {
    let s = setup();
    s.inbox.set_pool(&None);
    let invoice = BytesN::from_array(&s.e, &[1; 32]);
    assert_eq!(s.inbox.try_pay_invoice(&s.payer, &invoice, &USDC), Err(Ok(Error::PoolNotConfigured)));
    assert_eq!(s.usdc.balance(&s.payer), 100 * USDC);
}

#[test]
fn bad_amounts_and_self_payments_are_refused() {
    let s = setup();
    let r = Address::generate(&s.e);
    assert_eq!(s.inbox.try_pay(&s.payer, &r, &0), Err(Ok(Error::BadAmount)));
    assert_eq!(s.inbox.try_pay(&s.payer, &r, &-5), Err(Ok(Error::BadAmount)));
    assert_eq!(s.inbox.try_pay(&s.payer, &s.payer, &USDC), Err(Ok(Error::SelfPayment)));
    s.inbox.set_fee(&MAX_FEE_BPS);
    // 1 stroop at 1%: fee rounds to 0, net 1, accepted.
    assert_eq!(s.inbox.pay(&s.payer, &r, &1), 1);
}

#[test]
fn held_credits_are_never_used_for_other_payments() {
    let s = setup();
    let waiting = Address::generate(&s.e);
    let held = s.inbox.pay(&s.payer, &waiting, &(5 * USDC));
    let r = Address::generate(&s.e);
    s.ct.register(&r);
    s.inbox.pay(&s.payer, &r, &USDC);
    s.inbox.pay_invoice(&s.payer, &BytesN::from_array(&s.e, &[2; 32]), &USDC);
    assert_eq!(s.usdc.balance(&s.inbox.address), held);
    assert_eq!(s.inbox.held_total(), held);
}

#[test]
fn admin_controls_are_bounded_and_authorised() {
    let s = setup();
    assert_eq!(s.inbox.try_set_fee(&(MAX_FEE_BPS + 1)), Err(Ok(Error::FeeTooHigh)));
    s.inbox.set_fee(&50);
    assert_eq!(s.e.auths()[0].0, s.admin);
    assert_eq!(s.inbox.config().fee_bps, 50);
    let next = Address::generate(&s.e);
    s.inbox.set_admin(&next);
    let signers: std::vec::Vec<Address> = s.e.auths().iter().map(|a| a.0.clone()).collect();
    assert!(signers.contains(&s.admin) && signers.contains(&next));
    assert_eq!(s.inbox.get_admin(), next);
}

#[test]
#[should_panic]
fn non_admin_cannot_change_fee() {
    let s = setup();
    s.e.set_auths(&[]);
    s.inbox.set_fee(&10);
}

#[test]
fn constructor_refuses_excessive_fee() {
    let e = Env::default();
    let a = Address::generate(&e);
    let res = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        e.register(HushfoldInbox, (&a, &a, &a, &a, &a, None::<Address>, MAX_FEE_BPS + 1, &a));
    }));
    assert!(res.is_err());
}
