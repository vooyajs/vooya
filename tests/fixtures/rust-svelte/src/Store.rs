use std::cell::Cell;
use vooya as voo;

thread_local! {
    static DISPOSED_CARTS: Cell<u32> = const { Cell::new(0) };
}

#[derive(voo::ToJs, PartialEq, Clone)]
pub struct CartSnapshot {
    pub count: u32,
    pub disposed_carts: u32,
}

#[derive(Default)]
pub struct Cart {
    count: u32,
}

impl Drop for Cart {
    fn drop(&mut self) {
        DISPOSED_CARTS.with(|count| count.set(count.get() + 1));
    }
}

#[voo::store]
impl Cart {
    #[voo::action]
    pub fn add(&mut self, amount: u32) {
        self.count += amount;
    }

    #[voo::action]
    pub fn add_with_receipt(&mut self, amount: u32) -> u64 {
        self.add(amount);
        9_007_199_254_740_992 + u64::from(self.count)
    }

    #[voo::action]
    pub fn add_then_fail(&mut self, amount: u32) -> Result<(), wasm_bindgen::JsValue> {
        self.add(amount);
        Err(wasm_bindgen::JsValue::from_str("cart update failed"))
    }

    #[voo::snapshot]
    pub fn snapshot(&self) -> CartSnapshot {
        CartSnapshot {
            count: self.count,
            disposed_carts: DISPOSED_CARTS.with(Cell::get),
        }
    }
}
