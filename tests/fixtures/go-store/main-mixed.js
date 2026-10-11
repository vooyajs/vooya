import { createCounterStore } from "./rust/Counter.rs";
import { createStatisticsStore } from "virtual:vooya-go/Statistics";

window.runMixedStores = async () => {
  const rust = await createCounterStore();
  let go;
  try {
    go = await createStatisticsStore();
    rust.add(3);
    await go.add(2);
    return { rust: rust.getSnapshot().count, go: go.getSnapshot().value, label: go.getSnapshot().label };
  } finally {
    rust.dispose();
    go?.dispose();
    if (go) await go.closed;
  }
};
