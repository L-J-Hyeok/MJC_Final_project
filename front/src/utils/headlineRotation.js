// Controls must not leave autoplay permanently paused after being clicked.
export function isHeadlineReadingTarget(target) {
  return Boolean(target?.closest?.('.headline-card, .headline-cta'))
}
// Keep the cover visually varied without inventing popularity or ranking data.
export function selectHeadlineStories(rows, limit = 5) {
  const available = rows.filter(row => Number.isFinite(Date.parse(row.source_published_on)))
  const selected = [], categories = new Set()
  for (const row of available) {
    const category = row.product_category || 'industry'
    if (!categories.has(category)) { selected.push(row); categories.add(category) }
    if (selected.length === limit) return selected
  }
  for (const row of available) {
    if (!selected.some(item => item.id === row.id)) selected.push(row)
    if (selected.length === limit) break
  }
  return selected
}
// The visible article and every navigation target derive from one active ID.
export function createHeadlineRotation({ onChange = () => {}, schedule = setTimeout, cancel = clearTimeout, delay = 6500 } = {}) {
  let items = [], index = 0, timer = null
  const flags = { running: false, paused: false, hovered: false, focused: false, pressed: false, hidden: false, reduced: false }
  const snapshot = () => ({ ...flags, index, count: items.length, active: items[index] || null })
  function sync() {
    if (timer !== null) cancel(timer)
    timer = null
    if (items.length > 1 && flags.running && !flags.paused && !flags.hovered && !flags.focused && !flags.pressed && !flags.hidden && !flags.reduced) {
      timer = schedule(() => { timer = null; move(1) }, delay)
    }
    onChange(snapshot())
  }
  function move(delta) { if (items.length) index = (index + delta % items.length + items.length) % items.length; sync() }
  return {
    snapshot,
    move,
    select(next) { if (Number.isInteger(next) && next >= 0 && next < items.length) { index = next; sync() } },
    setItems(next) { const id = items[index]?.id; items = [...next]; const found = items.findIndex(item => item.id === id); index = found < 0 ? 0 : found; sync() },
    setFlag(name, value) {
      const next = Boolean(value)
      if (Object.hasOwn(flags, name) && flags[name] !== next) { flags[name] = next; sync() }
    },
    dispose() { flags.running = false; if (timer !== null) cancel(timer); timer = null }
  }
}
