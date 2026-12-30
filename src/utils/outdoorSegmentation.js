import {
  AutoImageProcessor,
  AutoModelForSemanticSegmentation,
  RawImage,
  env,
} from '@huggingface/transformers'

env.allowLocalModels = false
env.useBrowserCache = true

export const OUTDOOR_SEGMENTATION_MODEL_ID = 'Xenova/segformer-b0-finetuned-ade-512-512'

// ADE20K exterior protected classes that must NEVER receive exterior paint
const OUTDOOR_PROTECTED_KEYWORDS = [
  'sky',
  'window',
  'pane',
  'glass',
  'tree',
  'plant',
  'grass',
  'flower',
  'palm',
  'bush',
  'car',
  'truck',
  'bus',
  'van',
  'bicycle',
  'motorcycle',
  'person',
  'road',
  'sidewalk',
  'path',
  'pavement',
  'earth',
  'ground',
  'water',
  'river',
  'pool',
  'streetlight',
  'lamp',
  'light',
  'signboard',
  'sign',
  'pole',
  'wire',
  'railing',
  'bannister',
  'flag',
  'trash',
  'chair',
  'table',
  'umbrella',
  'mountain',
  'hill',
  'cloud',
  'boat',
]

// Paintable ADE20K exterior surface categories
const SURFACE_RULES = [
  {
    id: 'ext_main_wall',
    label: 'Main Exterior Wall',
    keywords: ['building', 'house', 'wall', 'skyscraper', 'hovel', 'booth', 'arcade', 'tower'],
    minPercent: 1.5,
  },
  {
    id: 'ext_pillars',
    label: 'Pillars / Columns',
    keywords: ['column', 'pillar'],
    minPercent: 0.4,
  },
  {
    id: 'ext_balcony',
    label: 'Balcony Walls',
    keywords: ['balcony'],
    minPercent: 0.6,
  },
  {
    id: 'ext_boundary',
    label: 'Boundary Wall / Fence',
    keywords: ['fence', 'gate'],
    minPercent: 0.8,
  },
  {
    id: 'ext_roof',
    label: 'Roof / Parapet Exterior',
    keywords: ['roof', 'awning', 'canopy'],
    minPercent: 0.8,
  },
  {
    id: 'ext_door',
    label: 'Main Door / Frames',
    keywords: ['door'],
    minPercent: 0.4,
  },
]

let modelBundlePromise = null
const outdoorCache = new Map()

/**
 * Loads AutoImageProcessor + AutoModelForSemanticSegmentation directly.
 * Avoids pipeline('image-segmentation') probing tokenizer_config.json (which does
 * not exist on pure vision SegFormer repositories and causes a 404).
 */
async function getOutdoorModelBundle(onProgress) {
  if (!modelBundlePromise) {
    modelBundlePromise = (async () => {
      onProgress?.({
        progress: 12,
        message: 'Loading exterior image processor…',
      })
      const processor = await AutoImageProcessor.from_pretrained(OUTDOOR_SEGMENTATION_MODEL_ID)
      onProgress?.({
        progress: 26,
        message: 'Loading exterior segmentation model…',
      })
      const model = await AutoModelForSemanticSegmentation.from_pretrained(
        OUTDOOR_SEGMENTATION_MODEL_ID,
        {
          progress_callback: (info) => {
            if (!onProgress || !info) return
            if (info.status === 'progress' && typeof info.progress === 'number') {
              onProgress({
                progress: 26 + Math.round(info.progress * 0.24),
                message: `Loading exterior AI model… ${Math.round(info.progress)}%`,
              })
            }
          },
        },
      )
      return { processor, model }
    })().catch((err) => {
      modelBundlePromise = null
      throw err
    })
  }
  return modelBundlePromise
}

async function requestServerOutdoorGemini(imageSrc) {
  try {
    const resImg = await fetch(imageSrc)
    const blob = await resImg.blob()
    const base64 = await new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onloadend = () => {
        const s = String(reader.result || '')
        const idx = s.indexOf(',')
        resolve(idx >= 0 ? s.slice(idx + 1) : '')
      }
      reader.onerror = reject
      reader.readAsDataURL(blob)
    })
    if (!base64) return { configured: false, reason: 'Could not encode image.' }

    const res = await fetch('/api/analyze-outdoor', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageBase64: base64,
        mimeType: blob.type || 'image/jpeg',
      }),
    })
    if (!res.ok) return { configured: false, reason: `Server HTTP ${res.status}` }
    return await res.json()
  } catch {
    return { configured: false, reason: 'Backend Gemini endpoint unavailable.' }
  }
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    if (!src.startsWith('blob:') && !src.startsWith('data:')) {
      img.crossOrigin = 'anonymous'
    }
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Could not decode building image.'))
    img.src = src
  })
}

function resizeLabelMap(labels, srcW, srcH, targetW, targetH) {
  if (srcW === targetW && srcH === targetH) return labels
  const out = new Int16Array(targetW * targetH)
  for (let y = 0; y < targetH; y++) {
    const sy = Math.min(srcH - 1, Math.floor((y / targetH) * srcH))
    const srcRow = sy * srcW
    const dstRow = y * targetW
    for (let x = 0; x < targetW; x++) {
      const sx = Math.min(srcW - 1, Math.floor((x / targetW) * srcW))
      out[dstRow + x] = labels[srcRow + sx]
    }
  }
  return out
}

function countCoveragePercent(mask) {
  let count = 0
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] > 0) count++
  }
  return Number(((count / mask.length) * 100).toFixed(1))
}

/**
 * Runs genuine semantic segmentation (SegFormer ADE20K) directly via
 * AutoImageProcessor + AutoModelForSemanticSegmentation (zero tokenizer 404).
 */
export async function analyzeOutdoorBuilding(
  imageSrc,
  { force = false, onProgress, onPreviewProtectedMask } = {},
) {
  if (!force && outdoorCache.has(imageSrc)) {
    return outdoorCache.get(imageSrc)
  }

  onProgress?.({ progress: 8, message: 'Preparing building image…' })
  const [img, geminiRes] = await Promise.all([
    loadImage(imageSrc),
    requestServerOutdoorGemini(imageSrc),
  ])

  const natW = img.naturalWidth || img.width
  const natH = img.naturalHeight || img.height
  const maxDim = 1280
  const scale = Math.min(1, maxDim / Math.max(natW, natH))
  const maskW = Math.max(128, Math.round(natW * scale))
  const maskH = Math.max(128, Math.round(natH * scale))
  const totalPixels = maskW * maskH

  const { processor, model } = await getOutdoorModelBundle(onProgress)
  onProgress?.({ progress: 55, message: 'Segmenting exterior walls & protected objects…' })

  const rawImage = await RawImage.fromURL(imageSrc)
  const inputs = await processor(rawImage)
  const outputs = await model(inputs)
  const logits = outputs.logits // [1, numClasses, outH, outW]
  const [, numClasses, outH, outW] = logits.dims
  const logitData = logits.data
  const planeSize = outH * outW

  // Per-pixel argmax over ADE20K class logits
  const coarseLabels = new Int16Array(planeSize)
  for (let p = 0; p < planeSize; p++) {
    let bestC = 0
    let bestVal = -Infinity
    for (let c = 0; c < numClasses; c++) {
      const val = logitData[c * planeSize + p]
      if (val > bestVal) {
        bestVal = val
        bestC = c
      }
    }
    coarseLabels[p] = bestC
  }

  const labelMap = resizeLabelMap(coarseLabels, outW, outH, maskW, maskH)
  const id2label = model.config?.id2label || {}

  // Pre-classify each ADE20K class ID once
  const protectedClassIds = new Set()
  const classToSurfaceId = new Map()
  for (const [idStr, rawName] of Object.entries(id2label)) {
    const cid = Number(idStr)
    const lower = String(rawName || '').toLowerCase()
    const matchedRule = SURFACE_RULES.find((r) => r.keywords.some((kw) => lower.includes(kw)))
    const isProtected = OUTDOOR_PROTECTED_KEYWORDS.some((kw) => lower.includes(kw))

    if (matchedRule) {
      classToSurfaceId.set(cid, matchedRule.id)
    } else if (isProtected) {
      protectedClassIds.add(cid)
    }
  }

  const protectedMask = new Uint8Array(totalPixels)
  const rawSurfaceMasks = new Map()
  const detectedProtectedLabels = new Set()

  for (let i = 0; i < totalPixels; i++) {
    const cid = labelMap[i]
    if (protectedClassIds.has(cid)) {
      protectedMask[i] = 255
      const name = id2label[cid]
      if (name) detectedProtectedLabels.add(name)
      continue
    }
    const sid = classToSurfaceId.get(cid)
    if (sid) {
      let arr = rawSurfaceMasks.get(sid)
      if (!arr) {
        arr = new Uint8Array(totalPixels)
        rawSurfaceMasks.set(sid, arr)
      }
      arr[i] = 255
    }
  }

  // Temporary red protected-object highlight during analysis
  onPreviewProtectedMask?.(protectedMask, maskW, maskH)
  onProgress?.({ progress: 82, message: 'Protecting windows, sky, plants & vehicles…' })

  // Subtract protected objects strictly & build non-overlapping dynamic surface list
  const claimedMask = new Uint8Array(totalPixels)
  const detectedSurfaces = []
  const combinedWallMask = new Uint8Array(totalPixels)

  for (const rule of SURFACE_RULES) {
    const raw = rawSurfaceMasks.get(rule.id)
    if (!raw) continue
    const clean = new Uint8Array(totalPixels)
    let count = 0
    for (let i = 0; i < totalPixels; i++) {
      if (raw[i] > 0 && protectedMask[i] === 0 && claimedMask[i] === 0) {
        clean[i] = 255
        claimedMask[i] = 255
        combinedWallMask[i] = 255
        count++
      }
    }
    const coveragePercent = Number(((count / totalPixels) * 100).toFixed(1))
    if (coveragePercent >= rule.minPercent) {
      detectedSurfaces.push({
        id: rule.id,
        label: rule.label,
        coveragePercent,
        mask: clean,
        rawAiMask: new Uint8Array(clean),
      })
    }
  }

  // Show temporary red protected-object mask briefly before clearing
  await new Promise((resolve) => setTimeout(resolve, 650))
  onPreviewProtectedMask?.(null, 0, 0)

  const result = {
    modelId: OUTDOOR_SEGMENTATION_MODEL_ID,
    gemini: geminiRes,
    maskWidth: maskW,
    maskHeight: maskH,
    combinedWallMask,
    protectedMask,
    protectedLabels: Array.from(detectedProtectedLabels),
    protectedCoveragePercent: countCoveragePercent(protectedMask),
    surfaces: detectedSurfaces,
  }

  outdoorCache.set(imageSrc, result)
  return result
}

export function clearOutdoorCacheForUrl(url) {
  if (url) outdoorCache.delete(url)
}
