<script setup>
import { ref } from 'vue'
import { recentDeviceKey, recentDeviceRoute, useRecentDevices } from '../../composables/useRecentDevices'

defineProps({ placement: { type: String, required: true } })

const { devices, clear, remove } = useRecentDevices()
const heading = ref(null)

function removeDevice(device, event) {
  const row = event.currentTarget.parentElement
  const adjacent = row.nextElementSibling ?? row.previousElementSibling
  const focusTarget = adjacent?.querySelector('.recent-devices__remove') ?? heading.value
  remove(device)
  focusTarget?.focus()
}
</script>

<template>
  <aside class="recent-devices" :class="`recent-devices--${placement}`" aria-labelledby="recent-devices-title">
    <header class="recent-devices__header">
      <h2 id="recent-devices-title" ref="heading" tabindex="-1">최근 본 기기</h2>
      <button type="button" :aria-disabled="!devices.length" :tabindex="devices.length ? undefined : -1" @click="devices.length && clear()">전체 지우기</button>
    </header>
    <ul v-if="devices.length" class="recent-devices__list">
      <li v-for="device in devices" :key="recentDeviceKey(device)" class="recent-devices__row">
        <router-link class="recent-devices__link" :to="recentDeviceRoute(device)" :title="device.name">
          <span class="recent-devices__thumbnail" aria-hidden="true">
            <img v-if="device.image" :key="device.image" :src="device.image" alt="" loading="lazy" decoding="async" @error="$event.currentTarget.hidden = true">
          </span>
          <span class="recent-devices__name">{{ device.name }}</span>
        </router-link>
        <button type="button" class="recent-devices__remove" :aria-label="`${device.name} 기록 삭제`" @click="removeDevice(device, $event)">×</button>
      </li>
    </ul>
    <p v-else class="recent-devices__empty" role="status">최근 본 기기가 없습니다.</p>
  </aside>
</template>

<style scoped>
.recent-devices {
  --recent-content-width: calc(var(--container-max, 1280px) - 64px);
  --recent-gap: 24px;
  --recent-top: calc(var(--nav, 72px) + 40px);
  --recent-bottom: calc(16px + env(safe-area-inset-bottom, 0px));
  display: none;
  position: fixed;
  z-index: 15;
  inset-block-start: var(--recent-top);
  inset-inline-start: calc((100% + var(--recent-content-width)) / 2 + var(--recent-gap));
  inline-size: min(240px, calc((100% - var(--recent-content-width)) / 2 - var(--recent-gap) - 12px));
  max-block-size: calc(100dvh - var(--recent-top) - var(--recent-bottom));
  flex-direction: column;
  padding: 12px 8px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--surface-white);
  color: var(--text);
}
.recent-devices--catalog {
  --recent-content-width: calc(var(--wrap-max) - 2 * var(--gut));
}
body.has-tray .recent-devices {
  --recent-bottom: calc(16px + var(--compare-tray-height, 84px) + env(safe-area-inset-bottom, 0px));
}
@media (min-width: 1536px) and (min-height: 540px) {
  .recent-devices--detail { display: flex; }
}
@media (min-width: 1728px) and (min-height: 540px) {
  .recent-devices--catalog { display: flex; }
}
.recent-devices__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  margin: 0 4px 8px;
}
.recent-devices__header h2 {
  font-size: 15px;
  font-weight: 600;
  letter-spacing: 0;
}
.recent-devices__header button {
  min-block-size: 28px;
  padding: 0 2px;
  font-size: 12px;
  color: var(--text-sub);
  white-space: nowrap;
}
.recent-devices__header button[aria-disabled="false"] { cursor: pointer; }
.recent-devices__header button[aria-disabled="true"] { opacity: .55; }
.recent-devices__header button[aria-disabled="false"]:hover { text-decoration: underline; }
.recent-devices__list {
  margin: 0;
  padding: 3px;
  list-style: none;
  min-block-size: 0;
  overflow-y: auto;
  overscroll-behavior-y: contain;
}
.recent-devices__row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 28px;
  align-items: center;
  gap: 3px;
}
.recent-devices__link {
  display: grid;
  grid-template-columns: 30px minmax(0, 1fr);
  align-items: center;
  gap: 6px;
  min-block-size: 44px;
  padding: 6px 4px;
  border-radius: 6px;
}
.recent-devices__link:hover { background: var(--surface-subtle); }
.recent-devices__link:focus-visible,
.recent-devices__header button:focus-visible,
.recent-devices__remove:focus-visible {
  outline: 2px solid var(--text);
  outline-offset: 1px;
}
.recent-devices__remove {
  display: grid;
  place-items: center;
  inline-size: 28px;
  block-size: 30px;
  border-radius: 6px;
  color: var(--text-sub);
  font-size: 18px;
  line-height: 1;
  cursor: pointer;
}
.recent-devices__remove:hover {
  background: var(--surface-subtle);
  color: var(--text);
}
.recent-devices__thumbnail {
  block-size: 30px;
  border-radius: 4px;
  background: var(--surface-subtle);
}
.recent-devices__thumbnail img {
  inline-size: 100%;
  block-size: 100%;
  object-fit: contain;
}
.recent-devices__name {
  overflow-wrap: anywhere;
  font-family: var(--font-sans, inherit);
  font-size: 15px;
  font-weight: 700;
  letter-spacing: -0.02em;
  line-height: 1.45;
  color: var(--text);
}
.recent-devices__empty { padding: 4px; font-size: 12px; color: var(--text-sub); }
</style>
