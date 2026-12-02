import { createApp, h, ref } from "vue";
import App from "./App.vue";

createApp({
  setup() {
    const mounted = ref(true);
    return () => [
      h("button", { onClick: () => { mounted.value = !mounted.value; } }, mounted.value ? "Unmount island" : "Mount island"),
      mounted.value ? h(App) : null,
    ];
  },
}).mount("#app");
