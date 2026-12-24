use vooya as voo;
use wasm_bindgen::JsValue;

#[derive(voo::ToJs, PartialEq, Clone)]
pub struct CartTotals {
    pub item_count: u32,
    pub labels: Vec<String>,
}

#[derive(voo::ToJs, PartialEq, Clone)]
pub struct CartSnapshot {
    pub count: u32,
    pub totals: CartTotals,
    pub last_label: Option<String>,
    pub range: (u32, String),
}

#[derive(Default)]
pub struct Cart {
    count: u32,
}

#[voo::store]
impl Cart {
    #[voo::action]
    pub fn add(&mut self, amount: u32) {
        self.count += amount;
    }

    #[voo::action]
    pub fn checked_add(&mut self, amount: u32, fail: bool) -> std::result::Result<(), JsValue> {
        self.count += amount;
        if fail { Err(JsValue::from_str("std action failed")) } else { Ok(()) }
    }

    #[voo::action]
    pub fn checked_core(&mut self, amount: u32) -> ::core::result::Result<(), JsValue> {
        self.count += amount;
        Err(JsValue::from_str("core action failed"))
    }

    #[voo::action]
    pub fn checked_plain(&mut self, amount: u32) -> Result<(), JsValue> {
        self.count += amount;
        Err(JsValue::from_str("plain action failed"))
    }

    #[voo::action]
    pub fn add_total(&mut self, amount: u32) -> u32 {
        self.count += amount;
        self.count
    }

    #[voo::action]
    pub fn receipt(&mut self, amount: u32, fail: bool) -> Result<CartTotals, wasm_bindgen::JsValue> {
        self.count += amount;
        if fail { return Err(wasm_bindgen::JsValue::from_str("receipt failed")); }
        Ok(CartTotals { item_count: self.count, labels: vec!["receipt".into()] })
    }

    #[voo::action]
    pub fn precise(&mut self) -> u64 { 9007199254740993 }

    #[voo::action]
    pub async fn add_later(store: voo::Store<Self>, amount: u32, fail: bool) -> Result<u32, JsValue> {
        let tick = voo::__private::js_sys::Promise::resolve(&JsValue::NULL);
        voo::__private::wasm_bindgen_futures::JsFuture::from(tick).await?;
        if fail { return Err(JsValue::from_str("later failed")); }
        Ok(store.dispatch(|cart| cart.add_total(amount)))
    }

    #[voo::action]
    pub async fn touch(_store: voo::Store<Self>) {}

    #[voo::action]
    pub fn bump(&mut self, handle: u32) -> u32 {
        self.count += handle;
        self.count
    }

    #[voo::action]
    pub fn invert(&mut self, bytes: voo::Buffer<u8>) -> voo::Buffer<u8> {
        bytes.iter().map(|byte| 255 - byte).collect::<Vec<u8>>().into()
    }

    #[voo::action]
    pub fn halves(&mut self, count: u32) -> voo::Buffer<f32> {
        (0..count).map(|index| index as f32 / 2.0).collect::<Vec<f32>>().into()
    }

    #[voo::snapshot]
    pub fn snapshot(&self) -> CartSnapshot {
        CartSnapshot {
            count: self.count,
            totals: CartTotals { item_count: self.count, labels: vec!["cart".to_owned()] },
            last_label: Some("cart".to_owned()),
            range: (0, "cart".to_owned()),
        }
    }
}
