import { createStatisticsStore } from "virtual:vooya-go/Statistics";
function check(condition: unknown, message: string): asserts condition { if (!condition) throw new Error(message); }
async function rejects(action: () => unknown, message: string) {
  try { await action(); } catch { return; }
  throw new Error(message);
}
async function runGoConformance() {
  const first = await createStatisticsStore();
  const second = await createStatisticsStore();
  try {
    let notifications = 0;
    const unsubscribe = first.subscribe(() => { notifications++; });
    const initial = first.getSnapshot();
    await first.reset();
    check(first.getSnapshot() === initial && notifications === 0, "unchanged snapshots must retain identity");
    await first.add(2);
    check(first.getSnapshot().value === 2 && first.getSnapshot().label === "2/3", "math/big output");
    check(Number(notifications) === 1 && second.getSnapshot().value === 0, "notification and instance isolation");
    await first.rename("你好 🌍");
    check(first.getSnapshot().label === "你好 🌍", "Unicode round trip");
    await rejects(() => first.fail(), "Go error should reject");
    // @ts-expect-error inputs must stay typed and reject at runtime too.
    await rejects(() => first.add("2"), "no implicit coercion");
    await rejects(() => first.add(2147483648), "int32 overflow");
    check(Number(notifications) === 2, "failed actions must not notify unchanged snapshots");
    unsubscribe();
  } finally { first.dispose(); second.dispose(); }
  check((await first.closed).graceful && (await second.closed).graceful, "Go runtimes should exit cooperatively");
  first.dispose();
  await rejects(() => first.add(1), "disposed actions must fail");
  const controller = new AbortController();
  const loading = createStatisticsStore({ signal: controller.signal });
  controller.abort();
  await rejects(() => loading, "loading cancellation");
  const fresh = await createStatisticsStore();
  check(fresh.getSnapshot().value === 0, "fresh runtime after disposal");
  fresh.dispose();
  check((await fresh.closed).graceful, "fresh runtime cleanup");
  const broken = await createStatisticsStore();
  await rejects(() => broken.panic(), "panic must reject pending work");
  check(!(await broken.closed).graceful, "panic must terminate the runtime");
  return { passed: true };
}
declare global { interface Window { runGoConformance: typeof runGoConformance } }
window.runGoConformance = runGoConformance;

// Compile-only assertions for the generated factory boundary.
function checkGeneratedTypes(store: Awaited<ReturnType<typeof createStatisticsStore>>) {
  // @ts-expect-error snapshots are readonly.
  store.getSnapshot().value = 1;
  // @ts-expect-error unknown actions are not exposed.
  store.missing();
  // @ts-expect-error argument count remains part of the action contract.
  store.add();
}
void checkGeneratedTypes;
