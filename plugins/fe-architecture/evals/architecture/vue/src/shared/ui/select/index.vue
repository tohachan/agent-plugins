<script setup>
defineProps({ label: String, modelValue: String, options: Array });
defineEmits(['update:modelValue']);
</script>

<template><label>{{ label }}<select :value="modelValue" @change="$emit('update:modelValue', $event.target.value)">
  <option v-for="option in options" :key="option">{{ option }}</option>
</select></label></template>
