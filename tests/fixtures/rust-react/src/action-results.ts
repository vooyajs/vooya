import { createCartStore } from "./Store.rs";

export async function checkActionResults() {
  const store = await createCartStore();
  let notifications = 0;
  const unsubscribe = store.subscribe(() => notifications++);
  try {
    const unit = store.add(1);
    const scalar: number = store.add_total(2);
    const named = store.receipt(4, false);
    const typedCount: number = named.item_count;
    const typedLabels: string[] = named.labels;
    const precise: bigint = store.precise();
    const inverted: Uint8Array = store.invert(new Uint8Array([0, 1, 255]));
    const halves: Float32Array = store.halves(3);
    let rejected = "";
    try { store.invert([0, 1] as unknown as Uint8Array); } catch (error) { rejected = String(error); }
    const buffers = { inverted: [inverted instanceof Uint8Array, ...inverted], halves: [halves instanceof Float32Array, ...halves], rejected };
    const asyncStore = await createCartStore();
    const pending: Promise<number> = asyncStore.add_later(5, false);
    const before = asyncStore.getSnapshot().count;
    const later: number = await pending;
    const touched: void = await asyncStore.touch();
    let laterFailure = "";
    try { await asyncStore.add_later(1, true); } catch (error) { laterFailure = String(error); }
    let badArgument = "";
    try { await asyncStore.add_later("x" as unknown as number, false); } catch (error) { badArgument = String(error); }
    const asyncResults = { isPromise: pending instanceof Promise, before, later, after: asyncStore.getSnapshot().count, touched: touched === undefined, laterFailure, badArgument };

    const bumped = [asyncStore.bump(7), asyncStore.getSnapshot().count];
    asyncStore.dispose();
    const afterDispose: number = await asyncStore.add_later(1, false).catch(() => -1);
    let failure = "";
    try { store.receipt(1, true); } catch (error) { failure = String(error); }
    const snapshot = store.getSnapshot();
    store.receipt(0, false);
    const stable = snapshot === store.getSnapshot();
    store.dispose();
    let disposed = false;
    try { store.add_total(1); } catch { disposed = true; }
    return JSON.stringify({ unit: unit === undefined, scalar, named: {item_count: typedCount, labels: typedLabels}, precise: precise.toString(), buffers, asyncResults: { ...asyncResults, afterDispose }, bumped, failure, count: snapshot.count, notifications, stable, disposed });
  } finally {
    unsubscribe();
    store.dispose();
  }
}
