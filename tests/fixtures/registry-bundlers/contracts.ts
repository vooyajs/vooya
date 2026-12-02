import { createCartStore } from "./Store.rs";

export async function checkStoreTypes() {
  const store = await createCartStore();
  const count: number = store.getSnapshot().count;
  const disposed: number = store.getSnapshot().disposed_carts;
  store.add(1);
  // @ts-expect-error The generated action accepts a Rust u32.
  store.add("one");
  // @ts-expect-error Rust snapshots expose numeric counts.
  const bad: string = store.getSnapshot().count;
  store.dispose();
  return { count, disposed, bad };
}
