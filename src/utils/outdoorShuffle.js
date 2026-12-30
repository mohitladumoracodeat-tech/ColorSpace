import { PAINT_COLORS } from '../data/palettes'

export const OUTDOOR_STYLE_OPTIONS = ['Auto', 'Modern', 'Premium', 'Natural', 'Coastal', 'Classic']

const COLOR_BY_ID = new Map(PAINT_COLORS.map((c) => [c.id, c]))

/**
 * Curated harmonious exterior palettes using STRICTLY real Paint Color Library IDs.
 * Every combination has balanced main, secondary/pillar, and accent/trim tones.
 */
const HARMONY_TEMPLATES = [
  { name: 'Modern Minimal', style: 'Modern', primary: 'w1', secondary: 'gr2', accent: 'gr6' },
  { name: 'Urban Slate', style: 'Modern', primary: 'gr1', secondary: 'gr4', accent: 'gr6' },
  { name: 'Crisp Architectural', style: 'Modern', primary: 'w5', secondary: 'gr3', accent: 'bl6' },
  { name: 'Warm Ivory Villa', style: 'Premium', primary: 'w4', secondary: 'be2', accent: 'br5' },
  { name: 'Travertine Elegance', style: 'Premium', primary: 'be1', secondary: 'be6', accent: 'br6' },
  { name: 'Cashmere Stone', style: 'Premium', primary: 'be4', secondary: 'br1', accent: 'br4' },
  { name: 'Botanical Sage', style: 'Natural', primary: 'w3', secondary: 'gn1', accent: 'gn6' },
  { name: 'Olive Courtyard', style: 'Natural', primary: 'be2', secondary: 'gn5', accent: 'br5' },
  { name: 'Eucalyptus Estate', style: 'Natural', primary: 'w2', secondary: 'gn2', accent: 'br4' },
  { name: 'Coastal Breeze', style: 'Coastal', primary: 'w6', secondary: 'bl2', accent: 'bl6' },
  { name: 'Harbor Mist', style: 'Coastal', primary: 'bl1', secondary: 'w5', accent: 'bl4' },
  { name: 'Seaside Linen', style: 'Coastal', primary: 'w3', secondary: 'bl3', accent: 'be6' },
  { name: 'Terracotta Heritage', style: 'Classic', primary: 'w1', secondary: 'be3', accent: 'br3' },
  { name: 'Almond Classic', style: 'Classic', primary: 'be5', secondary: 'br2', accent: 'br6' },
  { name: 'Timeless Sandstone', style: 'Classic', primary: 'w2', secondary: 'be1', accent: 'br4' },
]

function makeSignature(assignments) {
  return Object.keys(assignments)
    .sort()
    .map((k) => `${k}:${assignments[k]?.id || assignments[k]?.hex || ''}`)
    .join('|')
}

function assignTemplateToSurfaces(template, surfaces, lockedColors, targetSurfaceIds, currentColors) {
  const assignments = {}
  const targetSet = new Set(targetSurfaceIds)

  surfaces.forEach((surface, idx) => {
    const id = surface.id
    if (lockedColors[id]) {
      assignments[id] = lockedColors[id]
      return
    }
    if (!targetSet.has(id) && currentColors[id]) {
      assignments[id] = currentColors[id]
      return
    }

    let pickedId = template.primary
    if (id.includes('pillar') || id.includes('balcony') || idx === 1) {
      pickedId = template.secondary
    } else if (id.includes('roof') || id.includes('door') || id.includes('boundary') || idx >= 2) {
      pickedId = template.accent
    }
    assignments[id] = COLOR_BY_ID.get(pickedId) || PAINT_COLORS[0]
  })

  return assignments
}

function buildLocalHarmonyCombinations({
  surfaces,
  lockedColors = {},
  targetSurfaceIds = [],
  currentColors = {},
  stylePreference = 'Auto',
  previousSignatures = [],
}) {
  const prevSet = new Set(previousSignatures)
  const pool =
    stylePreference && stylePreference !== 'Auto'
      ? [
          ...HARMONY_TEMPLATES.filter((t) => t.style === stylePreference),
          ...HARMONY_TEMPLATES.filter((t) => t.style !== stylePreference),
        ]
      : [...HARMONY_TEMPLATES]

  // Rotate starting offset deterministically-randomly so Shuffle Again yields fresh sets
  const startOffset = Math.floor(Math.random() * pool.length)
  const rotated = [...pool.slice(startOffset), ...pool.slice(0, startOffset)]

  const combos = []
  const usedSigs = new Set(prevSet)

  for (const tpl of rotated) {
    if (combos.length >= 3) break
    const assignments = assignTemplateToSurfaces(
      tpl,
      surfaces,
      lockedColors,
      targetSurfaceIds,
      currentColors,
    )
    const sig = makeSignature(assignments)
    if (usedSigs.has(sig)) continue
    usedSigs.add(sig)
    combos.push({
      id: `combo-${Date.now()}-${combos.length}`,
      name: tpl.name,
      style: tpl.style,
      source: 'library-harmony',
      assignments,
      signature: sig,
    })
  }

  // Guarantee EXACTLY 3 combinations even if almost all surfaces are locked
  let fallbackIdx = 0
  while (combos.length < 3) {
    const tpl = rotated[fallbackIdx % rotated.length]
    const assignments = assignTemplateToSurfaces(
      tpl,
      surfaces,
      lockedColors,
      targetSurfaceIds,
      currentColors,
    )
    combos.push({
      id: `combo-fill-${Date.now()}-${combos.length}`,
      name: `${tpl.name} ${combos.length + 1}`,
      style: tpl.style,
      source: 'library-harmony',
      assignments,
      signature: `${makeSignature(assignments)}-${combos.length}`,
    })
    fallbackIdx++
  }

  return combos.slice(0, 3)
}

/**
 * Generates EXACTLY 3 exterior color combinations by combining:
 * 1) Server-side Gemini AI building analysis (when GEMINI_API_KEY is configured)
 * 2) Existing ColorSpace Paint Color Library (strictly valid library colors)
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

  const lockedIdMap = {}
  for (const [sid, col] of Object.entries(lockedColors)) {
    if (col?.id) lockedIdMap[sid] = col.id
  }

  const eligibleForApi = surfaces
    .filter((s) => targetSurfaceIds.includes(s.id) || lockedColors[s.id])
    .map((s) => ({ id: s.id, label: s.label, coveragePercent: s.coveragePercent }))

  try {
    const res = await fetch('/api/shuffle-outdoor-colors', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        surfaces: eligibleForApi,
        lockedColors: lockedIdMap,
        stylePreference,
        analysis,
        palette: PAINT_COLORS.map((c) => ({
          id: c.id,
          name: c.name,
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
              assignments[sid] = COLOR_BY_ID.get(colorId) || currentColors[sid] || PAINT_COLORS[0]
            }
          }
          return {
            id: `ai-combo-${Date.now()}-${idx}`,
            name: combo.name || `AI Exterior ${idx + 1}`,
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
    // Cleanly fall through to Paint Library harmony rules
  }

  return {
    source: 'library-harmony',
    combinations: buildLocalHarmonyCombinations({
      surfaces,
      lockedColors,
      targetSurfaceIds,
      currentColors,
      stylePreference,
      previousSignatures,
    }),
  }
}
