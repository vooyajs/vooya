<script>
  import Counter from "./Counter.rs";
  import CartPanel from "./CartPanel.svelte";
  import LifecycleProbe from "./LifecycleProbe.svelte";

  let count = 0;
  let selected;
  let showCart = true;
  let showProbe = true;
</script>

<main>
  <Counter {count} onSelected={(value) => selected = value} />
  <span class="selected">Selected {selected ?? "none"}</span>
  {#if showCart}
    <CartPanel onCount={(value) => count = value} />
  {/if}
  <button onclick={() => showCart = !showCart}>{showCart ? "Unmount cart" : "Mount cart"}</button>
  {#if showProbe}
    <LifecycleProbe />
  {/if}
  <button class="unmount-probe" onclick={() => showProbe = false}>Unmount probe</button>
</main>
