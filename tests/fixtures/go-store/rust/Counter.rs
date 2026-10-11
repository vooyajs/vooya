use vooya as voo;

#[derive(Default)]
pub struct Counter {
    count: u32,
}

#[derive(voo::ToJs, PartialEq, Clone)]
pub struct CounterSnapshot {
    pub count: u32,
}

#[voo::store]
impl Counter {
    #[voo::action]
    pub fn add(&mut self, amount: u32) {
        self.count += amount;
    }

    #[voo::snapshot]
    pub fn snapshot(&self) -> CounterSnapshot {
        CounterSnapshot { count: self.count }
    }
}
