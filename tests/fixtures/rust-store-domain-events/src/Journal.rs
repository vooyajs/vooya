use voo::StoreEvents;
use vooya as voo;
use wasm_bindgen::JsValue;

#[derive(voo::ToJs, Clone, PartialEq)]
pub struct Revision {
    pub revision: u32,
}

#[derive(voo::ToJs)]
pub struct Saved {
    pub title: String,
    pub revision: u32,
}

#[derive(voo::ToJs)]
pub struct Discarded {
    pub draft_id: u32,
}

#[derive(Default)]
pub struct Journal {
    revision: u32,
}

#[voo::store]
impl Journal {
    #[voo::action(event = "saved")]
    pub fn save(
        &mut self,
        events: &mut StoreEvents<Saved>,
        title: String,
        advance: bool,
        fail: bool,
    ) -> Result<u32, JsValue> {
        if advance {
            self.revision += 1;
        }
        events.emit(Saved {
            title,
            revision: self.revision,
        })?;
        if fail {
            return Err(JsValue::from_str("save failed"));
        }
        Ok(self.revision)
    }

    #[voo::action(event = "discarded")]
    pub fn discard(
        &mut self,
        events: &mut StoreEvents<Discarded>,
        draft_id: u32,
    ) -> Result<(), JsValue> {
        events.emit(Discarded { draft_id })
    }

    #[voo::snapshot]
    pub fn snapshot(&self) -> Revision {
        Revision {
            revision: self.revision,
        }
    }
}
