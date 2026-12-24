use std::collections::BTreeMap;
use vooya as voo;

#[derive(voo::FromJs, voo::ToJs, PartialEq, Clone)]
struct AbiV1Values {
    small: u32,
    precise: u128,
    optional: Option<String>,
    pair: (u32, Option<String>),
    values: Vec<u32>,
    bytes: voo::Buffer<u8>,
    samples: voo::Buffer<f32>,
    labels: BTreeMap<String, u64>,
}

#[derive(voo::FromJs, voo::ToJs)]
pub struct CartLine {
    pub sku: String,
    pub quantity: u32,
}

#[derive(voo::FromJs, voo::ToJs)]
pub enum CartStatus {
    Open,
    CheckedOut,
}

#[voo::props(id = "schema_usage::CartProps")]
#[derive(voo::FromJs, voo::ToJs, PartialEq, Clone)]
pub struct CartProps {
    pub initial_items: u32,
    pub coupon: Option<String>,
}

#[voo::events(id = "schema_usage::CartEvents")]
pub trait CartEvents {
    fn checked_out(order_id: u64);
}

#[derive(Default)]
pub struct Cart;

#[voo::store(id = "schema_usage::Cart")]
impl Cart {
    #[voo::action]
    pub fn add(&mut self, quantity: u32) {
        let _ = quantity;
    }

    #[voo::action]
    pub fn checked_add(
        &mut self,
        quantity: u32,
    ) -> Result<(), voo::__private::wasm_bindgen::JsValue> {
        let _ = quantity;
        Ok(())
    }

    // Names the generated export also uses must stay the author's.
    #[voo::action]
    pub fn named_like_internals(&mut self, handle: u32, state: u32, mut store: u32) -> u32 {
        store += handle + state;
        store
    }

    #[voo::action]
    pub async fn add_later(store: voo::Store<Self>, quantity: u32) -> u32 {
        store.dispatch(|cart| cart.add(quantity));
        quantity
    }

    #[voo::action]
    pub async fn checked_later(
        store: voo::Store<Self>,
    ) -> Result<(), voo::__private::wasm_bindgen::JsValue> {
        store.dispatch(|cart| cart.checked_add(1))
    }

    #[voo::snapshot]
    pub fn snapshot(&self) -> CartProps {
        CartProps {
            initial_items: 0,
            coupon: None,
        }
    }
}

#[allow(non_snake_case)]
#[voo::component(id = "schema_usage::CartPanel")]
#[voo::style("./Cart.css", scoped)]
pub fn CartPanel(
    view: &voo::View,
    props: CartProps,
) -> Result<voo::ViewElement, voo::__private::wasm_bindgen::JsValue> {
    let _ = props;
    view.element("div")
}

fn update_cart_panel(
    root: &voo::ViewElement,
    props: CartProps,
) -> Result<(), voo::__private::wasm_bindgen::JsValue> {
    root.set_text(&props.initial_items.to_string());
    Ok(())
}

#[voo::component(id = "schema_usage::LiveCartPanel", update = "update_cart_panel")]
pub fn LiveCartPanel(
    view: &voo::View,
    props: CartProps,
) -> Result<voo::ViewElement, voo::__private::wasm_bindgen::JsValue> {
    Ok(view.element("div")?.text(&props.initial_items.to_string()))
}

#[test]
fn role_macros_compile_for_public_roots() {
    let _ = core::any::TypeId::of::<AbiV1Values>();
    let mut cart = Cart;
    cart.add(1);
    cart.checked_add(1).unwrap();
    assert_eq!(cart.snapshot().initial_items, 0);
}

#[allow(dead_code)]
fn rsx_tree_compiles(
    view: &voo::View,
    count: u32,
) -> Result<voo::ViewElement, voo::__private::wasm_bindgen::JsValue> {
    voo::rsx!(view,
        <section class="cart">
            <h1>"Cart"</h1>
            <span>{count}</span>
        </section>
    )
}

#[allow(dead_code)]
fn rsx_signal_tree_compiles(
    view: &voo::View,
    count: &voo::Signal<u32>,
) -> Result<voo::ViewElement, voo::__private::wasm_bindgen::JsValue> {
    voo::rsx!(view,
        <span data-count={count.get()}>{count.get()}</span>
    )
}

#[allow(dead_code)]
fn rsx_event_tree_compiles(
    view: &voo::View,
) -> Result<voo::ViewElement, voo::__private::wasm_bindgen::JsValue> {
    voo::rsx!(view,
        <button on-click={move |_| {}} >"Click"</button>
    )
}

#[derive(Clone)]
struct RsxRow {
    id: u32,
}

#[allow(dead_code)]
fn rsx_keyed_tree_compiles(
    view: &voo::View,
    rows: voo::Signal<Vec<RsxRow>>,
) -> Result<voo::ViewElement, voo::__private::wasm_bindgen::JsValue> {
    voo::rsx!(view,
        <ul>
            for item in rows.get() {
                <li key={item.id}>{item.id}</li>
            }
        </ul>
    )
}

#[allow(dead_code)]
fn rsx_conditional_tree_compiles(
    view: &voo::View,
    visible: voo::Signal<bool>,
) -> Result<voo::ViewElement, voo::__private::wasm_bindgen::JsValue> {
    voo::rsx!(view,
        <section>
            if visible.get() {
                <span>"shown"</span>
            } else {
                <span>"hidden"</span>
            }
        </section>
    )
}
