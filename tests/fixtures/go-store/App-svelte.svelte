<script lang="ts">
  import Consumer from "./Store-svelte.svelte";
  let mounted = $state(true);
</script>
<main>
  <button id="toggle" onclick={() => mounted = !mounted}>Toggle</button>
  {#if mounted}<Consumer />{/if}
</main>
