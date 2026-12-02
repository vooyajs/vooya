<script setup>
import { defineAsyncComponent, ref } from "vue";

const OptionalPanel = defineAsyncComponent(() => import("../components/OptionalPanel.vue"));
const visible = ref(false);
</script>

<template>
  <main>
    <h1>SSR counters</h1>
    <CounterPanel id="first" /><CounterPanel id="second" />
    <button @click="visible = !visible">Toggle inspection</button>
    <OptionalPanel v-if="visible" />
  </main>
</template>
