import { createComponent, createSignal } from "solid-js";
import h from "solid-js/h";
import { render } from "solid-js/web";
import Counter from "../Counter.rs";
import { useCart } from "../Store.rs";

function Island() {
  const { state, add } = useCart();
  const [selected, setSelected] = createSignal(-1);
  return h("section",
    createComponent(Counter, {
      get count() { return state()?.count ?? 0; },
      onSelected: setSelected,
    }),
    h("span", () => `Selected ${selected()}`),
    h("button", { id: "add", disabled: () => !state(), onClick: () => add(1) }, "Add"),
  );
}

function App() {
  const [visible, setVisible] = createSignal(true);
  return h("main",
    h("button", { id: "toggle", onClick: () => setVisible((value) => !value) }, "Toggle"),
    () => visible() ? createComponent(Island, {}) : null,
  );
}

render(App, document.getElementById("app"));
