<script setup>
defineProps({ type: { type: String, default: 'button' } });
</script>

<template><button :type="type"><slot /></button></template>
