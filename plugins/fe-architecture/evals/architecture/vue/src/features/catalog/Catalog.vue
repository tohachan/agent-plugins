<script setup>
import { onMounted, ref } from 'vue';
import { listEntries } from '../../shared/api/entries/index.js';

const entries = ref([]);
onMounted(async () => { entries.value = await listEntries(); });
</script>

<template><ul><li v-for="entry in entries" :key="entry.id">{{ entry.name }}</li></ul></template>
