<script setup>
import { computed, onBeforeUnmount, watchEffect } from 'vue'
import { useRoute } from 'vue-router'
import { useCompareStore, COMPARE_MAX, COMPARE_MIN } from '../../composables/useCatalogStore.js'
import { useHomeTheme } from '../../composables/useHomeTheme.js'

const route = useRoute()
const store = useCompareStore()
const themeStore = useHomeTheme()

const HIDDEN_TRAY_PREFIXES = ['/compare', '/admin', '/login', '/register', '/pc', '/news', '/notices', '/community']
const showTray = computed(
  () =>
    store.count > 0 &&
    !HIDDEN_TRAY_PREFIXES.some((prefix) => route.path === prefix || route.path.startsWith(`${prefix}/`)),
)

watchEffect(() => {
  if (typeof document !== 'undefined') {
    document.body.classList.toggle('has-tray', showTray.value)
  }
})

onBeforeUnmount(() => {
  if (typeof document !== 'undefined') {
    document.body.classList.remove('has-tray')
  }
})
</script>

<template>
  <aside
    v-if="showTray"
    class="tray"
    :data-home-theme="themeStore.current"
    aria-label="비교함"
  >
    <div class="wrap tray__inner">
      <ul class="tray__items">
        <li v-for="i in store.items" :key="i.slug" class="tray__chip">
          <span>{{ i.name }}</span>
          <button
            type="button"
            class="tray__remove"
            :aria-label="`${i.name} 비교함에서 제거`"
            @click="store.remove(i.slug)"
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2.2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </li>
      </ul>
      <span class="label num">{{ store.count }} / {{ COMPARE_MAX }}</span>
      <button type="button" class="btn btn--secondary tray__btn" @click="store.clear()">
        비우기
      </button>
      <RouterLink
        :to="store.toCompareRoute()"
        class="btn btn--primary tray__btn"
        :aria-disabled="store.count < 1"
      >
        {{ store.canCompare ? '비교하기 →' : `비교하기 (${store.count}/${COMPARE_MIN}+)` }}
      </RouterLink>
    </div>
  </aside>
</template>

<style scoped>
.tray {
  position: fixed;
  inset: auto 0 0 0;
  background: var(--card);
  color: var(--ink);
  border-top: 1px solid var(--hairline-strong);
  box-shadow: 0 -12px 32px rgba(0, 0, 0, 0.35);
  z-index: 60;
  padding: 12px 0 calc(12px + env(safe-area-inset-bottom, 0px));
  backdrop-filter: blur(18px);
}

.tray__inner {
  display: flex;
  align-items: center;
  gap: 12px;
}

.tray__items {
  display: flex;
  gap: 8px;
  list-style: none;
  margin: 0;
  padding: 0;
  flex: 1;
  overflow-x: auto;
}

.tray__chip {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 36px;
  padding: 0 8px 0 12px;
  border: 1px solid var(--hairline);
  background: var(--fill);
  border-radius: 10px;
  font-size: 13px;
  font-weight: 600;
  color: var(--ink);
  white-space: nowrap;
}

.tray__remove {
  display: inline-grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border: 0;
  background: transparent;
  color: var(--muted);
  cursor: pointer;
  border-radius: 6px;
}

.tray__remove:hover {
  color: var(--ink);
  background: var(--fill2);
}

.tray__btn {
  height: 38px;
  padding: 0 18px;
  font-size: 13.5px;
  white-space: nowrap;
  flex-shrink: 0;
}

@media (max-width: 639px) {
  .tray__inner {
    flex-wrap: wrap;
    gap: 8px 10px;
  }
  .tray__items {
    flex-basis: 100%;
  }
  .tray .btn {
    width: auto;
    flex: 1 1 auto;
    white-space: nowrap;
  }
}
</style>
