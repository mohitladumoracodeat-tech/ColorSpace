import { loadBirlaOpusCatalogue } from '../data/palettes'

export const OUTDOOR_STYLE_OPTIONS = ['Auto', 'Modern', 'Premium', 'Natural', 'Coastal', 'Classic']

function makeSignature(assignments) {
  return Object.keys(assignments)
    .sort()
    .map((k) => `${k}:${assignments[k]?.id || assignments[k]?.hex || ''}`)
    .join('|')
}

function getLuminance(hex) {
  const h = String(hex || '').replace('#', '')
  if (h.length !== 6) return 0.5
  const r = parseInt(h.slice(0, 2), 16) / 255
  const g = parseInt(h.slice(2, 4), 16) / 255
  const b = parseInt(h.slice(4, 6), 16) / 255
  return 0.299 * r + 0.587 * g + 0.114 * b
}

function pickRandom(list) {
  if (!list.length) return null
  return list[Math.floor(Math.random() * list.length)]
}

/**
 * Selects a balanced, diverse subset (~60 verified Birla Opus shades) to pass
 * to Gemini so the prompt stays compact while guaranteeing EVERY returned ID
 * exists in the central 2,322-shade Birla Opus dataset.
 */
function sampleBalancedPalette(colours, stylePreference) {
  const whites = colours.filter((c) => c.category === 'Whites')
  const neutrals = colours.filter((c) => c.category === 'Neutrals: Browns & Greys')
  const lightNeutrals = neutrals.filter((c) => getLuminance(c.hex) >= 0.62)
  const midNeutrals = neutrals.filter((c) => {
    const l = getLuminance(c.hex)
    return l >= 0.34 && l < 0.62
  })
  const darkNeutrals = neutrals.filter((c) => getLuminance(c.hex) < 0.34)
  const greens = colours.filter((c) => c.category === 'Greens' || c.category === 'Yellow-Greens')
  const blues = colours.filter((c) => c.category === 'Blues' || c.category === 'Blue-Greens')
  const warmAccents = colours.filter(
    (c) => c.category === 'Oranges' || c.category === 'Reds' || c.category === 'Yellows',
  )

  const takeRandom = (arr, n) => {
    const copy = [...arr]
    const out = []
    while (copy.length && out.length < n) {
      const idx = Math.floor(Math.random() * copy.length)
      out.push(copy.splice(idx, 1)[0])
    }
    return out
  }

  const subset = [
    ...takeRandom(whites, 10),
    ...takeRandom(lightNeutrals, 10),
    ...takeRandom(midNeutrals, 10),
    ...takeRandom(darkNeutrals, 8),
    ...takeRandom(greens, stylePreference === 'Natural' ? 14 : 7),
    ...takeRandom(blues, stylePreference === 'Coastal' ? 14 : 7),
    ...takeRandom(warmAccents, stylePreference === 'Classic' ? 14 : 6),
  ]

  const seen = new Set()
  return subset.filter((c) => {
    if (!c || seen.has(c.id)) return false
    seen.add(c.id)
    return true
  })
}

function buildLocalBirlaHarmonyCombinations({
  colours,
  surfaces,
  lockedColors = {},
  targetSurfaceIds = [],
  currentColors = {},
  stylePreference = 'Auto',
  previousSignatures = [],
}) {
  const whites = colours.filter((c) => c.category === 'Whites')
  const neutrals = colours.filter((c) => c.category === 'Neutrals: Browns & Greys')
  const lightNeutrals = neutrals.filter((c) => getLuminance(c.hex) >= 0.62)
  const midNeutrals = neutrals.filter((c) => {
    const l = getLuminance(c.hex)
    return l >= 0.34 && l < 0.62
  })
  const darkNeutrals = neutrals.filter((c) => getLuminance(c.hex) < 0.34)
  const greens = colours.filter((c) => c.category === 'Greens' || c.category === 'Yellow-Greens')
  const blues = colours.filter((c) => c.category === 'Blues' || c.category === 'Blue-Greens')
  const terracotta = colours.filter((c) => c.category === 'Oranges' || c.category === 'Reds')

  const templates = [
    { name: 'Modern Monochrome', style: 'Modern', primaryPool: whites, secondaryPool: midNeutrals, accentPool: darkNeutrals },
    { name: 'Premium Sandstone', style: 'Premium', primaryPool: lightNeutrals, secondaryPool: midNeutrals, accentPool: darkNeutrals },
    { name: 'Natural Sage Courtyard', style: 'Natural', primaryPool: whites, secondaryPool: greens, accentPool: darkNeutrals },
    { name: 'Coastal Horizon', style: 'Coastal', primaryPool: whites, secondaryPool: blues, accentPool: midNeutrals },
    { name: 'Classic Terracotta', style: 'Classic', primaryPool: lightNeutrals, secondaryPool: terracotta, accentPool: darkNeutrals },
  ]

  const ordered =
    stylePreference && stylePreference !== 'Auto'
      ? [
          ...templates.filter((t) => t.style === stylePreference),
          ...templates.filter((t) => t.style !== stylePreference),
        ]
      : [...templates]

  const prevSet = new Set(previousSignatures)
  const targetSet = new Set(targetSurfaceIds)
  const combos = []

  for (let attempt = 0; attempt < 24 && combos.length < 3; attempt++) {
    const tpl = ordered[attempt % ordered.length]
    const primary = pickRandom(tpl.primaryPool) || colours[0]
    const secondary = pickRandom(tpl.secondaryPool) || colours[1] || primary
    const accent = pickRandom(tpl.accentPool) || colours[2] || secondary

    const assignments = {}
    surfaces.forEach((surface, idx) => {
      const sid = surface.id
      if (lockedColors[sid]) {
        assignments[sid] = lockedColors[sid]
        return
      }
      if (!targetSet.has(sid) && currentColors[sid]) {
        assignments[sid] = currentColors[sid]
        return
      }
      if (sid.includes('pillar') || sid.includes('balcony') || idx === 1) {
        assignments[sid] = secondary
      } else if (sid.includes('roof') || sid.includes('door') || sid.includes('boundary') || idx >= 2) {
        assignments[sid] = accent
      } else {
        assignments[sid] = primary
      }
    })

    const sig = makeSignature(assignments)
    if (prevSet.has(sig) && attempt < 18) continue
    prevSet.add(sig)

    combos.push({
      id: `bo-combo-${Date.now()}-${combos.length}`,
      name: tpl.name,
      style: tpl.style,
      source: 'library-harmony',
      assignments,
      signature: sig,
    })
  }

  return combos.slice(0, 3)
}

/**
 * Generates EXACTLY 3 exterior combinations strictly from the central
 * verified Birla Opus colour catalogue (2,322 official shades).
 */
export async function generateOutdoorShuffleCombinations({
  surfaces = [],
  lockedColors = {},
  targetSurfaceIds = [],
  currentColors = {},
  stylePreference = 'Auto',
  analysis = null,
  previousSignatures = [],
}) {
  if (!surfaces || surfaces.length === 0) {
    return { source: 'none', combinations: [] }
  }

  const catalogue = await loadBirlaOpusCatalogue()
  const colours = catalogue.colours
  const byId = new Map(colours.map((c) => [c.id, c]))

  const lockedIdMap = {}
  for (const [sid, col] of Object.entries(lockedColors)) {
    if (col?.id && byId.has(col.id)) lockedIdMap[sid] = col.id
  }

  const eligibleForApi = surfaces
    .filter((s) => targetSurfaceIds.includes(s.id) || lockedColors[s.id])
    .map((s) => ({ id: s.id, label: s.label, coveragePercent: s.coveragePercent }))

  const sampledPalette = sampleBalancedPalette(colours, stylePreference)
  // Always ensure locked colors are present in the palette sent to Gemini
  for (const lid of Object.values(lockedIdMap)) {
    if (!sampledPalette.some((c) => c.id === lid) && byId.has(lid)) {
      sampledPalette.push(byId.get(lid))
    }
  }

  try {
    const res = await fetch('/api/shuffle-outdoor-colors', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        surfaces: eligibleForApi,
        lockedColors: lockedIdMap,
        stylePreference,
        analysis,
        palette: sampledPalette.map((c) => ({
          id: c.id,
          name: c.name,
          shadeCode: c.shadeCode,
          hex: c.hex,
          category: c.category,
        })),
        previousSignatures,
      }),
    })

    if (res.ok) {
      const data = await res.json()
      const apiCombos = data?.result?.combinations
      if (data?.configured && Array.isArray(apiCombos) && apiCombos.length >= 3) {
        const mapped = apiCombos.slice(0, 3).map((combo, idx) => {
          const assignments = {}
          for (const surface of surfaces) {
            const sid = surface.id
            if (lockedColors[sid]) {
              assignments[sid] = lockedColors[sid]
            } else if (!targetSurfaceIds.includes(sid) && currentColors[sid]) {
              assignments[sid] = currentColors[sid]
            } else {
              const colorId = combo.assignments?.[sid]
              assignments[sid] = byId.get(colorId) || currentColors[sid] || sampledPalette[idx] || colours[0]
            }
          }
          return {
            id: `bo-ai-combo-${Date.now()}-${idx}`,
            name: combo.name || `Birla Opus Exterior ${idx + 1}`,
            style: combo.style || stylePreference,
            source: 'gemini-ai',
            assignments,
            signature: makeSignature(assignments),
          }
        })

        return { source: 'gemini-ai', model: data.model, combinations: mapped }
      }
    }
  } catch {
    // Cleanly fall through to Birla Opus local harmony rules
  }

  return {
    source: 'library-harmony',
    combinations: buildLocalBirlaHarmonyCombinations({
      colours,
      surfaces,
      lockedColors,
      targetSurfaceIds,
      currentColors,
      stylePreference,
      previousSignatures,
    }),
  }
}
