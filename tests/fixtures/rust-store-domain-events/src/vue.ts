import { createApp, h, ref } from "vue";
import { exercise } from "./exercise";

createApp({
  setup() {
    const result = ref("");
    void exercise().then(value => { result.value = JSON.stringify(value); });
    return () => h("output", { id: "result" }, result.value);
  },
}).mount("#app");
