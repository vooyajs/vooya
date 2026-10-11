<script lang="ts">
  import { useStatistics } from "virtual:vooya-go/Statistics";
  const { state, add } = useStatistics();
</script>
<section>
  <output id="value">{$state?.value ?? "loading"}</output>
  <span id="label">{$state?.label}</span>
  <button id="add" disabled={!$state} onclick={() => add(2)}>Add</button>
</section>
