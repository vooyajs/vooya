use vooya as voo;
use wasm_bindgen::JsValue;

#[voo::props]
#[derive(voo::FromJs)]
pub struct InspectorProps {
    pub start: u32,
}

#[voo::events]
pub trait InspectorEvents {
    fn pressed(count: u32);
}

#[voo::component]
pub fn Inspector(view: &voo::View, props: InspectorProps) -> Result<voo::ViewElement, JsValue> {
    let mut count = props.start;
    let button = view.element("button")?.text(&format!("Checks {count}"));
    let label = button.clone();
    let events = view.clone();
    button.on_owned("click", move |_| {
        count += 1;
        label.set_text(&format!("Checks {count}"));
        events.emit("pressed", JsValue::from(count)).unwrap();
    })?;
    Ok(button)
}
