import { createSignal, Show } from "solid-js";
import { useStatistics } from "virtual:vooya-go/Statistics";
function Consumer() {
  const store = useStatistics();
  return <section>
    <output id="value">{store.state()?.value ?? "loading"}</output>
    <span id="label">{store.state()?.label}</span>
    <button id="add" disabled={!store.state()} onClick={() => store.add(2)}>Add</button>
  </section>;
}
export default function App() {
  const [mounted, setMounted] = createSignal(true);
  return <main><button id="toggle" onClick={() => setMounted(!mounted())}>Toggle</button>
    <Show when={mounted()}><Consumer /></Show></main>;
}
