use std::cell::Cell;
use vooya as voo;

thread_local! {
    static DISPOSED: Cell<u32> = const { Cell::new(0) };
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
        DISPOSED.with(|count| count.set(count.get() + 1));
    }
}

#[voo::store]
impl Cart {
    #[voo::action]
    pub fn add(&mut self, amount: u32) {
        self.count += amount;
    }

    #[voo::snapshot]
    pub fn snapshot(&self) -> CartSnapshot {
        CartSnapshot { count: self.count, disposed_carts: DISPOSED.with(Cell::get) }
    }
}
