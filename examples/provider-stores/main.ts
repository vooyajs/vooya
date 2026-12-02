import { createApp, defineComponent, h, ref } from "vue";
import { createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { useVooyaStore as useVueStore } from "@vooya/vue";
import { useVooyaStore as useReactStore } from "@vooya/react";
import { counterFactory, languages, type Language } from "./languages";

function element<T extends Element>(selector: string): T {
  const node = document.querySelector<T>(selector);
  if (!node) throw new Error(`Missing element ${selector}`);
  return node;
}

const select = element<HTMLSelectElement>("#language");
const query = new URLSearchParams(location.search).get("language");
const selected = (Object.keys(languages) as Language[]).find(value => value === query) ?? "go";
select.value = selected;
select.onchange = () => {
  const next = new URL(location.href);
  next.searchParams.set("language", select.value);
  location.assign(next);
};
const create = counterFactory(selected);

function mountVue() {
  const app = createApp(defineComponent({
    setup() {
      const error = ref("");
      const { snapshot, dispatch } = useVueStore(create, {
        disposeOnUnmount: true, onError: cause => { error.value = String(cause); },
      });
      return () => h("div", [
        h("output", error.value || (snapshot.value ? `${snapshot.value.label}: ${snapshot.value.count}` : "Loading")),
        h("button", { disabled: !snapshot.value, onClick: () => dispatch("add", 1) }, "Add"),
        h("button", { disabled: !snapshot.value, onClick: () => dispatch("reset") }, "Reset"),
      ]);
    },
  }));
  app.mount(element("#vue"));
  return () => app.unmount();
}

function ReactCounter() {
  const [error, setError] = useState("");
  const { store, state } = useReactStore(create, undefined, { onError: cause => setError(String(cause)) });
  return createElement("div", null,
    createElement("output", null, error || (state ? `${state.label}: ${state.count}` : "Loading")),
    createElement("button", { disabled: !store, onClick: () => store?.add(1) }, "Add"),
    createElement("button", { disabled: !store, onClick: () => store?.reset() }, "Reset"),
  );
}

function mountReact() {
  const root = createRoot(element("#react"));
  root.render(createElement(ReactCounter));
  return () => root.unmount();
}

function attachHost(name: string, mount: () => () => void) {
  const toggle = element<HTMLButtonElement>("#toggle-" + name);
  let unmount: (() => void) | undefined = mount();
  toggle.onclick = () => {
    if (unmount) {
      unmount();
      unmount = undefined;
      toggle.textContent = "Mount";
    } else {
      unmount = mount();
      toggle.textContent = "Unmount";
    }
  };
}
attachHost("vue", mountVue);
attachHost("react", mountReact);
