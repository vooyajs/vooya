import type { Readable } from "svelte/store";
import { useStatistics, type StatisticsSnapshot } from "virtual:vooya-go/Statistics";
function verify() {
  const store = useStatistics();
  const state: Readable<StatisticsSnapshot | undefined> = store.state;
  const action: Promise<void> = store.add(2);
  // @ts-expect-error Go action arguments must stay typed.
  store.add("2");
  // @ts-expect-error state is a framework container, not a plain snapshot.
  store.state.value;
  return { state, action };
}
void verify;
