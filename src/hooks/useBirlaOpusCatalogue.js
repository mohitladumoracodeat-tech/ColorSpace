'use client'

import { useCallback, useEffect, useState } from 'react'
import { getCachedCatalogue, loadBirlaOpusCatalogue } from '@/data/palettes'

/**
 * Shared React hook for the Birla Opus 2,322-shade central catalogue.
 * Loads ONCE per browser session via HTTP ETag + Cache-Control, and reuses the
 * exact same in-memory dataset across Indoor Normal, 3D Mode, and Outdoor Mode.
 */
export function useBirlaOpusCatalogue() {
  const existing = getCachedCatalogue()
  const [data, setData] = useState(existing)
  const [loading, setLoading] = useState(!existing)
  const [error, setError] = useState('')

  const load = useCallback(async (force = false) => {
    setLoading(true)
    setError('')
    try {
      const cat = await loadBirlaOpusCatalogue({ force })
      setData(cat)
    } catch (err) {
      setError(err?.message || 'Unable to load Birla Opus colour catalogue.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!getCachedCatalogue()) {
      load(false)
    }
  }, [load])

  return {
    colours: data?.colours || [],
    categories: data?.categories || [],
    collections: data?.collections || [],
    total: data?.total || 0,
    version: data?.version || null,
    loading,
    error,
    retry: () => load(true),
  }
}
