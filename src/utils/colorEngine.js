import { guidedFilterMask, protectMicroWallDetails } from './maskRefinement'

export function isValidHex(value) {
  return /^#([0-9A-Fa-f]{6})$/.test(value)
}

export function normalizeHex(value) {
  if (!value) return ''
  let cleaned = value.trim().replace(/^#/, '')
  if (/^[0-9A-Fa-f]{3}$/.test(cleaned)) {
    cleaned = cleaned
      .split('')
      .map((ch) => ch + ch)
      .join('')
  }
  return `#${cleaned.toUpperCase()}`
}

export function hexToRgb(hex) {
  const clean = normalizeHex(hex).replace('#', '')
  if (clean.length !== 6) return { r: 157, g: 176, b: 160 }
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  }
}

export function isLightColor(hex) {
  const { r, g, b } = hexToRgb(hex)
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255
  return luminance > 0.62
}

const maskAlphaCache = new WeakMap()

/**
 * Builds an anti-aliased alpha array for a binary mask.
 * Set `useCache = false` for mutable masks (e.g. manual protection brush mask).
 */
function getFeatheredMaskAlpha(
  mask,
  maskWidth,
  maskHeight,
  targetWidth,
  targetHeight,
  { useCache = true } = {},
) {
  const key = `${targetWidth}x${targetHeight}`
  if (useCache) {
    let entry = maskAlphaCache.get(mask)
    if (!entry) {
      entry = new Map()
      maskAlphaCache.set(mask, entry)
    }
    if (entry.has(key)) {
      return entry.get(key)
    }
  }

  const srcCanvas = document.createElement('canvas')
  srcCanvas.width = maskWidth
  srcCanvas.height = maskHeight
  const srcCtx = srcCanvas.getContext('2d')
  const srcImg = srcCtx.createImageData(maskWidth, maskHeight)
  const srcData = srcImg.data

  for (let i = 0; i < mask.length; i++) {
    const val = mask[i]
    const p = i * 4
    srcData[p] = val
    srcData[p + 1] = val
    srcData[p + 2] = val
    srcData[p + 3] = val
  }
  srcCtx.putImageData(srcImg, 0, 0)

  const dstCanvas = document.createElement('canvas')
  dstCanvas.width = targetWidth
  dstCanvas.height = targetHeight
  const dstCtx = dstCanvas.getContext('2d', { willReadFrequently: true })
  dstCtx.imageSmoothingEnabled = true
  dstCtx.imageSmoothingQuality = 'high'
  // Minimal sub-pixel anti-aliasing only — preserves sharp corners & straight lines
  dstCtx.filter = 'blur(0.55px)'
  dstCtx.drawImage(srcCanvas, 0, 0, targetWidth, targetHeight)
  dstCtx.filter = 'none'

  const upscaled = dstCtx.getImageData(0, 0, targetWidth, targetHeight).data
  const alpha = new Float32Array(targetWidth * targetHeight)
  for (let i = 0; i < alpha.length; i++) {
    const raw = upscaled[i * 4 + 3] / 255
    // Tighter S-curve snaps mask transitions sharply to architectural boundaries
    alpha[i] = raw <= 0.12 ? 0 : raw >= 0.88 ? 1 : ((raw - 0.12) / 0.76) ** 1.15
  }

  if (useCache) {
    let entry = maskAlphaCache.get(mask)
    if (!entry) {
      entry = new Map()
      maskAlphaCache.set(mask, entry)
    }
    entry.set(key, alpha)
  }
  return alpha
}

/**
 * Refines mask boundary pixels in place using image color similarity so
 * straight trim/frames/logos/AC edges stay sharp and never receive paint bleed.
 */
function refineBoundaryWithImage(alpha, data) {
  let sumR = 0
  let sumG = 0
  let sumB = 0
  let count = 0
  const step = alpha.length > 1_200_000 ? 6 : 2

  for (let i = 0; i < alpha.length; i += step) {
    if (alpha[i] < 0.95) continue
    const p = i * 4
    sumR += data[p]
    sumG += data[p + 1]
    sumB += data[p + 2]
    count++
  }
  if (count < 20) return alpha

  const wallR = sumR / count
  const wallG = sumG / count
  const wallB = sumB / count

  const refined = new Float32Array(alpha)
  for (let i = 0; i < alpha.length; i++) {
    const a = alpha[i]
    if (a <= 0.02 || a >= 0.98) continue
    const p = i * 4
    const dr = data[p] - wallR
    const dg = data[p + 1] - wallG
    const db = data[p + 2] - wallB
    const dist = Math.sqrt(dr * dr + dg * dg + db * db)
    // Suppress bleed onto strongly contrasting boundary pixels (trim, frames, AC, logos)
    if (dist > 45) {
      refined[i] = a * Math.max(0, 1 - (dist - 45) / 55)
    }
  }
  return refined
}

const macroLumCache = new WeakMap()

/**
 * Builds (and caches) a smooth macro-lighting map of the image so real room lighting & soft
 * shadow gradients are preserved without letting heavy dark wall speckles or
 * old paint colors bleed through like a transparent filter.
 */
function buildMacroLuminanceMap(img, width, height) {
  const key = `${width}x${height}`
  let entry = macroLumCache.get(img)
  if (!entry) {
    entry = new Map()
    macroLumCache.set(img, entry)
  }
  if (entry.has(key)) {
    return entry.get(key)
  }

  const c = document.createElement('canvas')
  c.width = width
  c.height = height
  const ctx = c.getContext('2d', { willReadFrequently: true })
  const blurRadius = Math.min(24, Math.max(10, Math.round(width / 64)))
  ctx.filter = `blur(${blurRadius}px)`
  ctx.drawImage(img, 0, 0, width, height)
  ctx.filter = 'none'

  const blurred = ctx.getImageData(0, 0, width, height).data
  const macroLum = new Float32Array(width * height)
  for (let i = 0; i < macroLum.length; i++) {
    const p = i * 4
    macroLum[i] = (0.299 * blurred[p] + 0.587 * blurred[p + 1] + 0.114 * blurred[p + 2]) / 255
  }
  entry.set(key, macroLum)
  return macroLum
}

function measureReferenceLuminance(macroLum, alpha) {
  let sum = 0
  let weight = 0
  const step = alpha.length > 1_200_000 ? 4 : 1
  for (let i = 0; i < alpha.length; i += step) {
    const a = alpha[i]
    if (a < 0.75) continue
    sum += macroLum[i] * a
    weight += a
  }
  return weight > 0 ? Math.max(0.18, Math.min(0.95, sum / weight)) : 0.72
}

/**
 * Renders the ORIGINAL image with temporary red highlights over detected
 * protected object pixel masks. Shown ONLY during AI analysis.
 */
export function renderTemporaryRedMaskOverlay(canvas, img, protectedMask, maskWidth, maskHeight) {
  if (!canvas || typeof canvas.getContext !== 'function' || !img) return

  const maxWidth = 1600
  const scale = img.naturalWidth > maxWidth ? maxWidth / img.naturalWidth : 1
  const width = Math.max(1, Math.round(img.naturalWidth * scale))
  const height = Math.max(1, Math.round(img.naturalHeight * scale))

  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width
    canvas.height = height
  }

  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  ctx.clearRect(0, 0, width, height)
  ctx.drawImage(img, 0, 0, width, height)

  if (!protectedMask || !maskWidth || !maskHeight) return

  const alpha = getFeatheredMaskAlpha(protectedMask, maskWidth, maskHeight, width, height)
  const imageData = ctx.getImageData(0, 0, width, height)
  const data = imageData.data

  for (let i = 0; i < alpha.length; i++) {
    const a = alpha[i]
    if (a <= 0.06) continue
    const isEdge = a > 0.18 && a < 0.78
    const strength = isEdge ? 0.85 : a * 0.42
    const p = i * 4
    // Crisp translucent crimson mask over protected object silhouettes
    data[p] = Math.round(data[p] + (225 - data[p]) * strength)
    data[p + 1] = Math.round(data[p + 1] + (48 - data[p + 1]) * strength)
    data[p + 2] = Math.round(data[p + 2] + (48 - data[p + 2]) * strength)
  }

  ctx.putImageData(imageData, 0, 0)
}

const refinedAlphaCache = new WeakMap()

/**
 * Produces a razor-sharp, full-resolution edge-aligned alpha matte by running:
 * 1. High-quality mask upscaling.
 * 2. Fast Guided Image Filter (He et al.) guided by the original photo's luminance.
 * 3. Conservative micro-detail protection (logos, stickers, text, wires, switches).
 */
function getGuidedRefinedAlpha(mask, maskWidth, maskHeight, rgbaData, width, height) {
  const key = `${width}x${height}`
  let entry = refinedAlphaCache.get(mask)
  if (!entry) {
    entry = new Map()
    refinedAlphaCache.set(mask, entry)
  }
  if (entry.has(key)) {
    return entry.get(key)
  }

  const initAlpha = getFeatheredMaskAlpha(mask, maskWidth, maskHeight, width, height)
  const radius = Math.min(7, Math.max(4, Math.round(width / 220)))
  const guided = guidedFilterMask(initAlpha, rgbaData, width, height, {
    radius,
    eps: 0.0022,
  })
  const finalAlpha = protectMicroWallDetails(guided, rgbaData, width, height)
  entry.set(key, finalAlpha)
  return finalAlpha
}

/**
 * Applies a single opaque, true-to-swatch paint color strictly inside `alpha`.
 * Preserves macro room lighting gradients and subtle surface texture while
 * keeping protected object pixels completely unchanged.
 */
function applyPaintLayer(data, macroLum, alpha, hexColor) {
  if (!alpha || !hexColor || !isValidHex(hexColor)) return
  const refLum = measureReferenceLuminance(macroLum, alpha)
  const { r: targetR, g: targetG, b: targetB } = hexToRgb(hexColor)

  for (let i = 0; i < alpha.length; i++) {
    const a = alpha[i]
    if (a <= 0.015) continue

    const p = i * 4
    const r = data[p]
    const g = data[p + 1]
    const b = data[p + 2]

    const pixelLum = (0.299 * r + 0.587 * g + 0.114 * b) / 255
    const mLum = macroLum[i]
    const macroShade = Math.max(0.7, Math.min(1.18, 1 + (mLum / refLum - 1) * 0.65))
    const microDelta = Math.max(-0.1, Math.min(0.1, (pixelLum - mLum) / refLum))
    const shade = Math.max(0.62, Math.min(1.22, macroShade + microDelta * 0.18))

    const paintedR = Math.min(255, Math.max(0, targetR * shade))
    const paintedG = Math.min(255, Math.max(0, targetG * shade))
    const paintedB = Math.min(255, Math.max(0, targetB * shade))

    data[p] = Math.round(r + (paintedR - r) * a)
    data[p + 1] = Math.round(g + (paintedG - g) * a)
    data[p + 2] = Math.round(b + (paintedB - b) * a)
  }
}

function combineManualAlpha(surfaceAlpha, addAlpha, removeAlpha) {
  if (!surfaceAlpha && !addAlpha) return null
  const len = surfaceAlpha ? surfaceAlpha.length : addAlpha.length
  const out = new Float32Array(len)
  for (let i = 0; i < len; i++) {
    const base = surfaceAlpha ? surfaceAlpha[i] : 0
    const add = addAlpha ? addAlpha[i] : 0
    const remove = removeAlpha ? removeAlpha[i] : 0
    const combined = add > base ? add : base
    // Remove/Protect ALWAYS takes strict priority over Add Color
    out[i] = remove > 0.2 ? 0 : combined * (1 - remove)
  }
  return out
}

/**
 * Applies a completely uniform, solid, opaque HEX color strictly inside `alpha`.
 * Zero luminance/macro-blur bleed from underlying items (no white shades or ghosting).
 */
function applyRichPaintLayer(data, _macroLum, alpha, hexColor, strength = 1.0) {
  if (!alpha || !hexColor || !isValidHex(hexColor)) return
  const { r: targetR, g: targetG, b: targetB } = hexToRgb(hexColor)

  for (let i = 0; i < alpha.length; i++) {
    const rawA = alpha[i]
    if (rawA <= 0.04) continue

    // Push interior mask pixels to full solid opacity for a completely uniform finish
    const a = rawA >= 0.45 ? 1 : rawA / 0.45
    const s = Math.min(1, a * strength)

    const p = i * 4
    const r = data[p]
    const g = data[p + 1]
    const b = data[p + 2]

    data[p] = Math.round(r + (targetR - r) * s)
    data[p + 1] = Math.round(g + (targetG - g) * s)
    data[p + 2] = Math.round(b + (targetB - b) * s)
  }
}

/**
 * Renders the ORIGINAL image with INDEPENDENT Wall & Ceiling colors and optional
 * GREEN/RED pending selection overlays (editing preview only; never exported).
 *
 * Final Mask Priority:
 *   Wall Final    = ((AI Wall − AI Protected) ∪ Manual Wall Add) − Manual Remove
 *   Ceiling Final = ((AI Ceiling − AI Protected) ∪ Manual Ceiling Add) − Manual Remove
 */
export function renderCombinedRoomCanvas(
  canvas,
  img,
  {
    wallMask,
    wallLayers = null, // optional [{ id, mask, color }] for simultaneous multi-wall colors
    ceilingMask,
    manualRemoveMask,
    manualWallAddMask,
    manualCeilingAddMask,
    pendingAddMask,
    pendingRemoveMask,
    maskWidth,
    maskHeight,
    wallColor,
    ceilingColor,
    useWall = true,
    useCeiling = true,
    paintStrength = 1.0,
    showPendingOverlays = false,
    fullResolution = false,
  } = {},
) {
  if (!canvas || !img) return

  const maxWidth = fullResolution ? img.naturalWidth : 1600
  const scale = img.naturalWidth > maxWidth ? maxWidth / img.naturalWidth : 1
  const width = Math.max(1, Math.round(img.naturalWidth * scale))
  const height = Math.max(1, Math.round(img.naturalHeight * scale))

  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width
    canvas.height = height
  }

  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  ctx.clearRect(0, 0, width, height)
  ctx.drawImage(img, 0, 0, width, height)

  const hasValidLayers =
    Array.isArray(wallLayers) && wallLayers.some((l) => l?.mask && isValidHex(l?.color))
  const paintWall =
    useWall &&
    maskWidth &&
    maskHeight &&
    (hasValidLayers || (isValidHex(wallColor) && (wallMask || manualWallAddMask)))
  const paintCeiling =
    useCeiling &&
    maskWidth &&
    maskHeight &&
    isValidHex(ceilingColor) &&
    (ceilingMask || manualCeilingAddMask)
  const drawPendingAdd = showPendingOverlays && pendingAddMask && maskWidth && maskHeight
  const drawPendingRemove = showPendingOverlays && pendingRemoveMask && maskWidth && maskHeight

  if (!paintWall && !paintCeiling && !drawPendingAdd && !drawPendingRemove) {
    return
  }

  const macroLum = buildMacroLuminanceMap(img, width, height)
  const imageData = ctx.getImageData(0, 0, width, height)
  const data = imageData.data
  const origPixels = paintWall || paintCeiling ? new Uint8ClampedArray(data) : null

  // Compute mutable manual alphas fresh every render (never cached in WeakMap)
  const removeAlpha =
    manualRemoveMask && maskWidth && maskHeight
      ? getFeatheredMaskAlpha(manualRemoveMask, maskWidth, maskHeight, width, height, {
          useCache: false,
        })
      : null
  // Manual Add uses full crisp opacity so manually filled holes never leave speckles
  const wallAddAlpha =
    manualWallAddMask && maskWidth && maskHeight
      ? getFeatheredMaskAlpha(manualWallAddMask, maskWidth, maskHeight, width, height, {
          useCache: false,
        }).map((v) => (v >= 0.35 ? 1 : v))
      : null
  const ceilingAddAlpha =
    manualCeilingAddMask && maskWidth && maskHeight
      ? getFeatheredMaskAlpha(manualCeilingAddMask, maskWidth, maskHeight, width, height, {
          useCache: false,
        }).map((v) => (v >= 0.35 ? 1 : v))
      : null

  if (paintWall) {
    if (hasValidLayers) {
      // Render each detected wall independently with its own mask & color (zero leakage)
      for (const layer of wallLayers) {
        if (!layer?.mask || !isValidHex(layer.color)) continue
        const aiLayerAlpha = getGuidedRefinedAlpha(
          layer.mask,
          maskWidth,
          maskHeight,
          origPixels,
          width,
          height,
        )
        const finalLayerAlpha = combineManualAlpha(aiLayerAlpha, null, removeAlpha)
        applyRichPaintLayer(data, macroLum, finalLayerAlpha, layer.color, paintStrength)
      }
      // Apply manual Wall Add on top (unless erased by manual Remove)
      if (wallAddAlpha && isValidHex(wallColor)) {
        const finalManualAdd = combineManualAlpha(null, wallAddAlpha, removeAlpha)
        applyRichPaintLayer(data, macroLum, finalManualAdd, wallColor, paintStrength)
      }
    } else {
      const aiWallAlpha = wallMask
        ? getGuidedRefinedAlpha(wallMask, maskWidth, maskHeight, origPixels, width, height)
        : null
      const finalWallAlpha = combineManualAlpha(aiWallAlpha, wallAddAlpha, removeAlpha)
      applyRichPaintLayer(data, macroLum, finalWallAlpha, wallColor, paintStrength)
    }
  }

  if (paintCeiling) {
    const aiCeilingAlpha = ceilingMask
      ? getGuidedRefinedAlpha(ceilingMask, maskWidth, maskHeight, origPixels, width, height)
      : null
    const finalCeilingAlpha = combineManualAlpha(aiCeilingAlpha, ceilingAddAlpha, removeAlpha)
    applyRichPaintLayer(data, macroLum, finalCeilingAlpha, ceilingColor, paintStrength)
  }

  // Temporary editing overlays ONLY (never appear in exported PNG)
  if (drawPendingAdd) {
    const addAlpha = getFeatheredMaskAlpha(pendingAddMask, maskWidth, maskHeight, width, height, {
      useCache: false,
    })
    for (let i = 0; i < addAlpha.length; i++) {
      const a = addAlpha[i]
      if (a <= 0.08) continue
      const p = i * 4
      const isEdge = a > 0.16 && a < 0.78
      const s = isEdge ? 0.85 : a * 0.45
      // GREEN selection preview for Add Color mode
      data[p] = Math.round(data[p] + (22 - data[p]) * s)
      data[p + 1] = Math.round(data[p + 1] + (163 - data[p + 1]) * s)
      data[p + 2] = Math.round(data[p + 2] + (74 - data[p + 2]) * s)
    }
  }

  if (drawPendingRemove) {
    const remAlpha = getFeatheredMaskAlpha(pendingRemoveMask, maskWidth, maskHeight, width, height, {
      useCache: false,
    })
    for (let i = 0; i < remAlpha.length; i++) {
      const a = remAlpha[i]
      if (a <= 0.08) continue
      const p = i * 4
      const isEdge = a > 0.16 && a < 0.78
      const s = isEdge ? 0.88 : a * 0.5
      // RED selection preview for Remove/Protect mode (drawn on top: priority over Add)
      data[p] = Math.round(data[p] + (220 - data[p]) * s)
      data[p + 1] = Math.round(data[p + 1] + (38 - data[p + 1]) * s)
      data[p + 2] = Math.round(data[p + 2] + (38 - data[p + 2]) * s)
    }
  }

  ctx.putImageData(imageData, 0, 0)
}

/**
 * Legacy single-mask wrapper kept for backwards compatibility.
 */
export function renderPaintedWallCanvas(
  canvas,
  img,
  wallMask,
  maskWidth,
  maskHeight,
  hexColor,
  { fullResolution = false } = {},
) {
  return renderCombinedRoomCanvas(canvas, img, {
    wallMask,
    maskWidth,
    maskHeight,
    wallColor: hexColor,
    useWall: true,
    useCeiling: false,
    fullResolution,
  })
}
