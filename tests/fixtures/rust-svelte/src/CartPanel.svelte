<script>
  import { onDestroy } from "svelte";
  import { useCart } from "./Store.rs";

  export let onCount;

  const { state, add_with_receipt, add_then_fail } = useCart();
  let actionResult;
  const observedCounts = [];
  window.__vooyaInitialCart ??= { addWithReceipt: add_with_receipt, observedCounts };
  onDestroy(state.subscribe((snapshot) => {
    if (!snapshot) return;
    observedCounts.push(snapshot.count);
    onCount(snapshot.count);
  }));
</script>

<button class="store-add" disabled={!$state} onclick={() => {
  const result = add_with_receipt(1);
  actionResult = `${result} (${typeof result})`;
}}>Store {$state?.count ?? 0}</button>
<button disabled={!$state} onclick={() => {
  try {
    add_then_fail(2);
  } catch (cause) {
    actionResult = String(cause);
  }
}}>Add and report error</button>
<output data-testid="action-result">{actionResult ?? ""}</output>
<output data-testid="disposed-carts">{$state?.disposed_carts ?? ""}</output>
