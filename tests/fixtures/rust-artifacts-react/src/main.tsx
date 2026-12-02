import { useVooyaStore } from "@vooya/react";
import { lazy, Suspense, useCallback, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type { CounterStore as Light } from "./light/Counter.rs";
import type { CounterStore as Heavy } from "./heavy/Counter.rs";

type Route = "light" | "heavy";
type RouteProps = {
  disposed: number;
  onDispose: () => void;
  onError: (cause: unknown) => void;
};

function CounterRoute({ route, createStore, disposed, onDispose, onError }: RouteProps & {
  route: Route;
  createStore: () => Promise<Light | Heavy>;
}) {
  const notices = useRef(0);
  const observedFactory = useCallback(async () => {
    const store = await createStore();
    return {
      ...store,
      subscribe(listener: () => void) {
        return store.subscribe(() => {
          notices.current++;
          listener();
        });
      },
      dispose() {
        // The adapter must detach before releasing the Rust handle.
        const previousNotices = notices.current;
        try {
          store.add();
        } finally {
          store.dispose();
        }
        if (notices.current !== previousNotices) {
          onError(new Error("Store notification delivered after unmount"));
          return;
        }
        try {
          store.add();
        } catch (cause) {
          if (String(cause).includes("invalid store handle")) {
            onDispose();
            return;
          }
          onError(cause);
          return;
        }
        onError(new Error("Disposed handle remained callable"));
      },
    };
  }, [createStore, onDispose, onError]);

  const { state, store } = useVooyaStore(observedFactory, undefined, { onError });
  return <>
    <button disabled={!store} onClick={() => store?.add()}>Add</button>
    <output id="state">{state ? `${route}:${state.count}:${notices.current}:${disposed}` : "loading"}</output>
    <output id="snapshot">{JSON.stringify(state)}</output>
  </>;
}

const routes = {
  light: lazy(async () => {
    const { createCounterStore } = await import("./light/Counter.rs");
    return {
      default: (props: RouteProps) => <CounterRoute {...props} route="light" createStore={createCounterStore} />,
    };
  }),
  heavy: lazy(async () => {
    const { createCounterStore } = await import("./heavy/Counter.rs");
    return {
      default: (props: RouteProps) => <CounterRoute {...props} route="heavy" createStore={createCounterStore} />,
    };
  }),
};

function App() {
  const [route, setRoute] = useState<Route>("light");
  const [disposed, setDisposed] = useState(0);
  const [error, setError] = useState("");
  const onDispose = useCallback(() => setDisposed(count => count + 1), []);
  const onError = useCallback((cause: unknown) => setError(String(cause)), []);
  const View = routes[route];

  return <main>
    <button onClick={() => setRoute("light")}>Light route</button>
    <button onClick={() => setRoute("heavy")}>Heavy route</button>
    <Suspense fallback={<output id="state">loading</output>}>
      <View disposed={disposed} onDispose={onDispose} onError={onError} />
    </Suspense>
    <output id="error">{error}</output>
  </main>;
}

const app = document.getElementById("app");
if (!app) throw new Error("Missing React mount element");
createRoot(app).render(<App />);

function checkTypes(light: Light, heavy: Heavy) {
  const lightFlag: boolean = light.getSnapshot().light;
  const heavyLabel: string = heavy.getSnapshot().heavy;
  // @ts-expect-error the heavy shape must not leak into the light artifact
  light.getSnapshot().heavy;
  // @ts-expect-error the light shape must not leak into the heavy artifact
  heavy.getSnapshot().light;
  return [lightFlag, heavyLabel];
}
void checkTypes;
