<script setup>
defineProps({
  title: {
    type: String,
    required: true,
  },
  description: {
    type: String,
    default: '',
  },
  phase: {
    type: String,
    default: '',
  },
})
</script>

<template>
  <div class="empty card">
    <p v-if="phase" class="label">{{ phase }}</p>
    <h3 class="empty__title">{{ title }}</h3>
    <p v-if="description" class="empty__desc">{{ description }}</p>
    <slot />
  </div>
</template>

<style scoped>
.empty {
  display: flex;
  flex-direction: column;
  gap: var(--s-3);
  padding: var(--s-6);
}

.empty__title {
  font-size: var(--t-h3);
  color: var(--ink);
}

.empty__desc {
  color: var(--mute);
  max-width: 62ch;
}
</style>
