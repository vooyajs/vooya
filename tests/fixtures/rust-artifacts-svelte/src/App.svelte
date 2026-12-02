<script>
  import CounterRoute from "./CounterRoute.svelte";

  const factories = {
    light: async () => (await import("./light/Counter.rs")).createCounterStore(),
    heavy: async () => (await import("./heavy/Counter.rs")).createCounterStore(),
  };
  let route = $state("light");
  let disposed = $state(0);
  let error = $state("");
</script>

<main>
  <button onclick={() => route = "light"}>Light route</button>
  <button onclick={() => route = "heavy"}>Heavy route</button>
  {#key route}
    <CounterRoute {route} {disposed} createStore={factories[route]}
      onDispose={() => disposed++} onError={(cause) => error = String(cause)} />
  {/key}
  <output id="error">{error}</output>
</main>
