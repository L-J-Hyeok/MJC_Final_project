import { ref } from 'vue'
import { deviceInfoRoute } from '../utils/communityPresentation'
import { deviceCategories, safeDeviceLink, validDeviceId } from '../utils/deviceDetail'

const storageKey = 'kikirowum:recent-devices:v1'
const historyLimit = 5
const devices = ref(null)
const pendingVisits = new Set()

function normalizeEntry(entry) {
  if (!entry || typeof entry.category !== 'string' || !Object.hasOwn(deviceCategories, entry.category) ||
      !validDeviceId(entry.modelId) || !validDeviceId(entry.optionId) ||
      typeof entry.name !== 'string' || !entry.name.trim()) return null

  const { category, modelId, optionId, name } = entry
  return { category, modelId, optionId, name, image: safeDeviceLink(entry.image, true) }
}

export function recentDeviceKey({ category, modelId, optionId }) {
  return `${category}:${modelId}:${optionId}`
}

function readHistory() {
  try {
    const stored = JSON.parse(window.localStorage.getItem(storageKey))
    if (!Array.isArray(stored)) return []

    const unique = new Map()
    for (const value of stored) {
      const entry = normalizeEntry(value)
      if (entry && !unique.has(recentDeviceKey(entry))) unique.set(recentDeviceKey(entry), entry)
      if (unique.size === historyLimit) break
    }
    return [...unique.values()]
  } catch {
    return []
  }
}

function saveHistory() {
  try {
    if (devices.value.length) window.localStorage.setItem(storageKey, JSON.stringify(devices.value))
    else window.localStorage.removeItem(storageKey)
  } catch {
    // Both routes can still use the in-memory history when storage is unavailable.
  }
}

export function recentDeviceRoute({ category, modelId, optionId }) {
  const option = category === 'smartphone' ? { variant_id: optionId } : { sku_id: optionId }
  return deviceInfoRoute({ category, model_id: modelId, ...option })
}

function beginVisit() {
  const removedEntries = new Set()
  pendingVisits.add(removedEntries)
  return removedEntries
}

function finishVisit(visit) {
  pendingVisits.delete(visit)
}

function record(model, sku, image, visit) {
  if (!pendingVisits.delete(visit) || !sku) return
  const entry = normalizeEntry({
    category: model.category,
    modelId: String(model.model_id),
    optionId: String(sku.sku_id),
    name: model.model_name,
    image,
  })
  if (!entry) return

  const key = recentDeviceKey(entry)
  if (visit.has(key)) return
  devices.value = [entry, ...devices.value.filter(device => recentDeviceKey(device) !== key)].slice(0, historyLimit)
  saveHistory()
}

function remove(device) {
  const key = recentDeviceKey(device)
  for (const visit of pendingVisits) visit.add(key)
  devices.value = devices.value.filter(entry => recentDeviceKey(entry) !== key)
  saveHistory()
}

function clear() {
  pendingVisits.clear()
  devices.value = []
  saveHistory()
}

export function useRecentDevices() {
  devices.value ??= readHistory()
  return { devices, beginVisit, finishVisit, record, remove, clear }
}
