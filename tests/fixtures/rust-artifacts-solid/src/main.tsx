import { useVooyaStore } from "@vooya/solid";
import { createSignal, Show } from "solid-js";
import { render } from "solid-js/web";
import type { CounterStore as Light } from "./light/Counter.rs";
import type { CounterStore as Heavy } from "./heavy/Counter.rs";

const routes = {
  light: () => import("./light/Counter.rs"),
  heavy: () => import("./heavy/Counter.rs"),
};
type Route = keyof typeof routes;

function CounterRoute(props: {
  route: Route;
  disposed: number;
  onDispose: () => void;
  onError: (error: unknown) => void;
}) {
  const [notices, setNotices] = createSignal(0);
  const counter = useVooyaStore(async () => {
    const { createCounterStore } = await routes[props.route]();
    const instance = await createCounterStore();
    return {
      ...instance,
      subscribe(notify: () => void) {
        return instance.subscribe(() => {
          setNotices(value => value + 1);
          notify();
        });
      },
      dispose() {
        // A signal notification here would reach an owner that has unmounted.
        const before = notices();
        try {
          instance.add();
        } finally {
          instance.dispose();
        }
        if (notices() !== before) {
          props.onError(new Error("Store notification delivered after Solid owner cleanup"));
          return;
        }
        try {
          instance.add();
        } catch (cause) {
          if (String(cause).includes("invalid store handle")) props.onDispose();
          else props.onError(cause);
          return;
        }
        props.onError(new Error("Disposed Rust handle remained callable"));
      },
    };
  }, undefined, { onError: props.onError });
  const state = () => {
    const snapshot = counter.state();
    return snapshot ? `${props.route}:${snapshot.count}:${notices()}:${props.disposed}` : "loading";
  };
  return <>
    <button disabled={!counter.state()} onClick={() => counter.store?.add()}>Add</button>
    <output id="state">{state()}</output>
    <output id="snapshot">{JSON.stringify(counter.state())}</output>
  </>;
}

function App() {
  const [route, setRoute] = createSignal<Route>("light");
  const [disposed, setDisposed] = createSignal(0);
  const [error, setError] = createSignal("");
  return <main>
    <button onClick={() => setRoute("light")}>Light route</button>
    <button onClick={() => setRoute("heavy")}>Heavy route</button>
    <Show when={route()} keyed>{active =>
      <CounterRoute route={active} disposed={disposed()} onDispose={() => setDisposed(value => value + 1)}
        onError={cause => setError(String(cause))} />
    }</Show>
    <output id="error">{error()}</output>
  </main>;
}

const app = document.getElementById("app");
if (!app) throw new Error("Missing Solid mount element");
render(App, app);

function checkArtifactTypes(light: Light, heavy: Heavy) {
  const lightFlag: boolean = light.getSnapshot().light;
  const heavyLabel: string = heavy.getSnapshot().heavy;
  // @ts-expect-error heavy's snapshot belongs to the other artifact
  light.getSnapshot().heavy;
  // @ts-expect-error light's snapshot belongs to the other artifact
  heavy.getSnapshot().light;
  return [lightFlag, heavyLabel];
}
void checkArtifactTypes;
