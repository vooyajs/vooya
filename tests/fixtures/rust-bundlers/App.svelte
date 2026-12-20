<script>
  import Counter from "../Counter.rs";
  import { useCart } from "../Store.rs";

  const { state: cart, add } = useCart();
  let selected = $state(-1);
</script>

<section>
  <Counter count={$cart?.count ?? 0} onSelected={(value) => selected = value} />
  <span>Selected {selected}</span>
  <button id="add" disabled={!$cart} onclick={() => add(1)}>Add</button>
</section>
