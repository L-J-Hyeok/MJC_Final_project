export async function listDeviceCatalog(api, category, signal) {
  const data = []
  const seen = new Set()
  let cursor = null
  do {
    const query = new URLSearchParams({ category })
    if (cursor) query.set('cursor', cursor)
    const page = await api(`/api/device-catalog?${query}`, { signal })
    if (!Array.isArray(page?.data)) throw new Error('INVALID_CATALOG_RESPONSE')
    data.push(...page.data)
    cursor = page.next_cursor
    if (cursor && (!page.data.length || seen.has(cursor))) throw new Error('INVALID_CATALOG_CURSOR')
    seen.add(cursor)
  } while (cursor)
  return data
}
