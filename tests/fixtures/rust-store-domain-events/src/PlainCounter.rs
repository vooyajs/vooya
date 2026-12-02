use vooya as voo;

#[derive(Default)]
pub struct PlainCounter(u32);

#[voo::store]
impl PlainCounter {
    #[voo::action]
    pub fn increment(&mut self) {
        self.0 += 1;
    }

    #[voo::snapshot]
    pub fn snapshot(&self) -> u32 {
        self.0
    }
}
