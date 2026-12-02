<script>
  import { useVooyaStore } from "@vooya/svelte";

  let { route, disposed, createStore, onDispose, onError } = $props();
  let notices = $state(0);
  const binding = useVooyaStore(async () => {
    const store = await createStore();
    return {
      ...store,
      subscribe(listener) {
        return store.subscribe(() => {
          notices++;
          listener();
        });
      },
      dispose() {
        const before = notices;
        try {
          store.add();
        } finally {
          store.dispose();
        }
        if (notices !== before) {
          onError(new Error("Store notification delivered after unmount"));
          return;
        }
        try {
          store.add();
        } catch (cause) {
          if (String(cause).includes("invalid store handle")) onDispose();
          else onError(cause);
          return;
        }
        onError(new Error("Disposed handle remained callable"));
      },
    };
  }, undefined, { onError: (cause) => onError(cause) });
  const snapshot = binding.state;
</script>

<button disabled={!$snapshot} onclick={() => binding.store?.add()}>Add</button>
<output id="state">{$snapshot ? `${route}:${$snapshot.count}:${notices}:${disposed}` : "loading"}</output>
<output id="snapshot">{JSON.stringify($snapshot)}</output>
