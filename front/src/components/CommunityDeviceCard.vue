<template>
  <aside class="device-card" aria-label="관련 기기">
    <small>{{ device.category_label }}</small
    ><img
      v-if="device.image_url && !imageFailed"
      :src="device.image_url"
      :alt="device.name"
      @error="imageFailed = true"
    />
    <h2>{{ device.name }}</h2>
    <p v-if="device.storage_gb || device.color">
      {{ device.storage_gb ? device.storage_gb + "GB" : "" }} {{ device.color }}
    </p>
    <router-link v-if="deviceInfoRoute(device)" :to="deviceInfoRoute(device)">기기 정보 보기</router-link>
  </aside>
</template>
<script setup>
import { ref } from "vue";
import { deviceInfoRoute } from '../utils/communityPresentation';
defineProps({ device: { type: Object, required: true } });
const imageFailed = ref(false);
</script>
<style scoped>
.device-card {
  align-self: start;
  position: sticky;
  top: 100px;
  border: 1px solid var(--line);
  border-radius: 18px;
  background: var(--card);
  padding: 24px;
  overflow-wrap: anywhere;
}
.device-card img {
  display: block;
  width: 100%;
  max-height: 220px;
  object-fit: contain;
  margin: 16px 0;
}
.device-card h2 {
  font-size: 22px;
  margin: 12px 0;
}
.device-card a {
  display: block;
  text-align: center;
  background: var(--acc);
  color: white;
  border-radius: 9999px;
  padding: 12px;
  margin-top: 20px;
}
@media (max-width: 850px) {
  .device-card {
    position: static;
  }
}
.device-card{padding:20px}.device-card h2{font-size:18px;line-height:1.4}.device-card small{font-size:12px;color:var(--muted)}.device-card a{font-size:14px;padding:10px}
</style>
