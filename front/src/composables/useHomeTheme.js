import { computed, reactive, ref } from 'vue'

export const THEME_OPTIONS = [
  { id: 'dark', label: 'Spotlight Blue', accent: '#0096FF', mode: 'dark' },
  { id: 'white', label: 'Spotlight White', accent: '#0077FF', mode: 'light' },
]

const STORAGE_KEY = 'gikiroum:home-theme'

function loadStoredTheme() {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return 'dark'
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw === 'white' || raw === 'dark') return raw
  } catch (_) {
    // ignore storage errors
  }
  return 'dark'
}

const current = ref(loadStoredTheme())

function setTheme(theme) {
  const next = theme === 'white' ? 'white' : 'dark'
  if (typeof document !== 'undefined' && current.value !== next) {
    const root = document.documentElement
    root.classList.add('theme-switching')
    current.value = next
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => root.classList.remove('theme-switching'))
      })
    } else {
      root.classList.remove('theme-switching')
    }
  } else {
    current.value = next
  }
  if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(STORAGE_KEY, next)
    } catch (_) {
      // ignore storage errors
    }
  }
}

function toggleTheme() {
  setTheme(current.value === 'white' ? 'dark' : 'white')
}

const isWhite = computed(() => current.value === 'white')

const singletonStore = reactive({
  current,
  isWhite,
  options: THEME_OPTIONS,
  setTheme,
  toggleTheme,
})

export function useHomeTheme() {
  return singletonStore
}
