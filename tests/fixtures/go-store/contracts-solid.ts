import type { Accessor } from "solid-js";
import { useStatistics, type StatisticsSnapshot } from "virtual:vooya-go/Statistics";
function verify() {
  const store = useStatistics();
  const state: Accessor<StatisticsSnapshot | undefined> = store.state;
  const action: Promise<void> | undefined = store.add(2);
  // @ts-expect-error Go action arguments must stay typed.
  store.add("2");
  // @ts-expect-error state is a framework container, not a plain snapshot.
  store.state.value;
  return { state, action };
}
void verify;
