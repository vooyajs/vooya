<script setup>
import { ref } from "vue";
import Inspector from "../src/optional/Inspector.rs";

const received = ref(0);
</script>
<template>
  <section id="optional">
    <Inspector :start="3" @pressed="received = $event" />
    <output>Received {{ received }}</output>
  </section>
</template>
