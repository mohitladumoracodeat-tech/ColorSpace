/**
 * Central Birla Opus Colour Catalogue loader & defaults.
 * Shared across BOTH Indoor Mode and Outdoor Mode — single source of truth.
 * Fetches `/api/birla-opus-catalogue` ONCE per session with HTTP ETag + Cache-Control,
 * never duplicating the 2,322-shade dataset inside LocalStorage or React components.
 */

export const CATALOGUE_API_URL = '/api/birla-opus-catalogue'
export const CATALOGUE_STATIC_URL = '/data/birla-opus/colours-v1.json'

// Verified default official Birla Opus shade (from official catalogue)
export const DEFAULT_COLOR = {
  id: 'bo-ww-0001',
  shadeCode: 'WW 0001',
  name: 'River rapids',
  category: 'Whites',
  collection: null,
  hex: '#F3F4F2',
  rgb: 'rgb(243, 244, 242)',
  isOfficialHex: true,
}

let cachedPromise = null
let cachedData = null

export function getCachedCatalogue() {
  return cachedData
}

export async function loadBirlaOpusCatalogue({ force = false } = {}) {
  if (!force && cachedData) return cachedData
  if (!force && cachedPromise) return cachedPromise

  cachedPromise = (async () => {
    // Primary: ETag-cached Next.js endpoint returning colours + categories + collections
    const res = await fetch(CATALOGUE_API_URL, { cache: 'default' })
    if (!res.ok) {
      throw new Error(`Failed to load Birla Opus catalogue (HTTP ${res.status})`)
    }
    const data = await res.json()
    if (!Array.isArray(data?.colours) || data.colours.length === 0) {
      throw new Error('Birla Opus catalogue payload is empty or invalid.')
    }
    cachedData = {
      version: data.version || 'birla-opus-v1',
      total: data.colours.length,
      categories: Array.isArray(data.categories) ? data.categories : [],
      collections: Array.isArray(data.collections) ? data.collections : [],
      colours: data.colours,
    }
    return cachedData
  })().catch((err) => {
    cachedPromise = null
    throw err
  })

  return cachedPromise
}
