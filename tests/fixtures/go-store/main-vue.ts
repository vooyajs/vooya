import { createApp, defineComponent, h, ref } from "vue";
import { useStatistics } from "virtual:vooya-go/Statistics";
import "./conformance";
const Consumer = defineComponent({ setup() {
  const store = useStatistics();
  return () => h("section", [h("output", { id: "value" }, String(store.state.value?.value ?? "loading")),
    h("span", { id: "label" }, store.state.value?.label),
    h("button", { id: "add", disabled: !store.state.value, onClick: () => store.add(2) }, "Add")]);
} });
createApp({ setup() {
  const mounted = ref(true);
  return () => h("main", [h("button", { id: "toggle", onClick: () => { mounted.value = !mounted.value; } }, "Toggle"), mounted.value ? h(Consumer) : null]);
} }).mount("#app");
