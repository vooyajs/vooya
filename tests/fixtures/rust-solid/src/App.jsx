import { createEffect, createSignal, Show } from "solid-js";
import Counter from "./Counter.rs";
import { useCart } from "./Store.rs";

export function App() {
  const [showCart, setShowCart] = createSignal(true);
  return (
    <main>
      <Show when={showCart()}><CartPanel /></Show>
      <button onClick={() => setShowCart((visible) => !visible)}>
        {showCart() ? "Unmount cart" : "Mount cart"}
      </button>
    </main>
  );
}

function CartPanel() {
  const { state, add_with_receipt, add_then_fail } = useCart();
  const [selected, setSelected] = createSignal();
  const [actionResult, setActionResult] = createSignal();
  const observedCounts = [];
  window.__vooyaInitialCart ??= { addWithReceipt: add_with_receipt, observedCounts };
  createEffect(() => {
    const snapshot = state();
    if (snapshot) observedCounts.push(snapshot.count);
  });

  return (
    <section>
      <Counter count={state()?.count ?? 0} onSelected={setSelected} />
      <span class="selected">Selected {selected() ?? "none"}</span>
      <button class="store-add" disabled={!state()} onClick={() => {
        const result = add_with_receipt(1);
        setActionResult(`${result} (${typeof result})`);
      }}>Store {state()?.count ?? 0}</button>
      <button disabled={!state()} onClick={() => {
        try {
          add_then_fail(2);
        } catch (cause) {
          setActionResult(String(cause));
        }
      }}>Add and report error</button>
      <output data-testid="action-result">{actionResult()}</output>
      <output data-testid="disposed-carts">{state()?.disposed_carts}</output>
    </section>
  );
}
