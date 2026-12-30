import {
  AutoImageProcessor,
  AutoModelForSemanticSegmentation,
  RawImage,
  env,
} from '@huggingface/transformers'

// Open-source client-side semantic segmentation (no API key, no backend, no paid service).
env.allowLocalModels = false
env.useBrowserCache = true

export const SEGMENTATION_MODEL_ID = 'Xenova/segformer-b0-finetuned-ade-512-512'

// Protected ADE20K classes that must NEVER receive wall or ceiling paint.
const PROTECTED_KEYWORDS = [
  'air conditioner',
  'window',
  'door',
  'floor',
  'rug',
  'carpet',
  'sofa',
  'couch',
  'bed',
  'table',
  'chair',
  'armchair',
  'stool',
  'bench',
  'cabinet',
  'wardrobe',
  'shelf',
  'bookcase',
  'chest of drawers',
  'counter',
  'desk',
  'lamp',
  'light',
  'chandelier',
  'sconce',
  'fan',
  'painting',
  'picture',
  'poster',
  'mirror',
  'curtain',
  'blind',
  'plant',
  'flower',
  'vase',
  'pillow',
  'cushion',
  'sink',
  'toilet',
  'bathtub',
  'refrigerator',
  'oven',
  'stove',
  'microwave',
  'television',
  'tv',
  'monitor',
  'person',
  'clock',
  'switch',
  'outlet',
  'basket',
  'bottle',
  'kitchen island',
]

const MIN_WALL_COVERAGE_PERCENT = 1.5
const MIN_CEILING_COVERAGE_PERCENT = 1.2

let segmenterPromise = null
const analysisCache = new Map()

/**
 * Loads AutoImageProcessor + AutoModelForSemanticSegmentation directly for
 * Xenova/segformer-b0-finetuned-ade-512-512.
 * Avoids pipeline('image-segmentation') probing tokenizer_config.json (which does
 * not exist on pure vision SegFormer repositories and causes a 404).
 * Returns a drop-in async function matching the existing segment output contract:
 *   Array<{ label, score, mask: { width, height, data: Uint8Array, channels: 1 } }>
 */
async function getSegmenter(onProgress) {
  if (!segmenterPromise) {
    segmenterPromise = (async () => {
      onProgress?.({
        stage: 'segmenting',
        progress: 10,
        message: 'Loading AI image processor…',
      })
      const processor = await AutoImageProcessor.from_pretrained(SEGMENTATION_MODEL_ID)

      onProgress?.({
        stage: 'segmenting',
        progress: 18,
        message: 'Loading AI segmentation model (first run only)…',
      })
      const model = await AutoModelForSemanticSegmentation.from_pretrained(
        SEGMENTATION_MODEL_ID,
        {
          progress_callback: (info) => {
            if (!onProgress || !info) return
            if (info.status === 'progress' && typeof info.progress === 'number') {
              onProgress({
                stage: 'segmenting',
                progress: 18 + Math.round(info.progress * 0.2),
                message: `Loading high-precision AI model… ${Math.round(info.progress)}%`,
              })
            }
          },
        },
      )

      const id2label = model.config?.id2label || {}

      return async function runSegmentation(inputUrl) {
        const rawImage = await RawImage.fromURL(inputUrl)
        const inputs = await processor(rawImage)
        const outputs = await model(inputs)
        const logits = outputs.logits // [1, numClasses, outH, outW]
        const [, numClasses, outH, outW] = logits.dims
        const logitData = logits.data
        const planeSize = outH * outW

        const classMasks = new Map()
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
          let arr = classMasks.get(bestC)
          if (!arr) {
            arr = new Uint8Array(planeSize)
            classMasks.set(bestC, arr)
          }
          arr[p] = 255
        }

        const segments = []
        for (const [classId, data] of classMasks.entries()) {
          const label = id2label[classId] || String(classId)
          segments.push({
            label,
            score: null,
            mask: {
              width: outW,
              height: outH,
              data,
              channels: 1,
            },
          })
        }
        return segments
      }
    })().catch((err) => {
      segmenterPromise = null
      throw err
    })
  }
  return segmenterPromise
}

/**
 * Calls the secure server-side Gemini endpoint (/api/analyze-room) when configured.
 * Never sends or accesses any API key in the browser.
 */
async function requestServerGeminiAnalysis(imageSrc) {
  try {
    const imgRes = await fetch(imageSrc)
    const blob = await imgRes.blob()
    const base64 = await new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onloadend = () => {
        const result = String(reader.result || '')
        const idx = result.indexOf(',')
        resolve(idx >= 0 ? result.slice(idx + 1) : '')
      }
      reader.onerror = reject
      reader.readAsDataURL(blob)
    })

    if (!base64) return { configured: false, reason: 'Could not encode image.' }

    const res = await fetch('/api/analyze-room', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageBase64: base64,
        mimeType: blob.type || 'image/jpeg',
      }),
    })

    if (!res.ok) {
      return { configured: false, reason: `Server returned HTTP ${res.status}.` }
    }
    return await res.json()
  } catch {
    return { configured: false, reason: 'Server endpoint unavailable in static preview.' }
  }
}

function loadImageElement(imageSrc) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    if (!imageSrc.startsWith('blob:') && !imageSrc.startsWith('data:')) {
      img.crossOrigin = 'anonymous'
    }
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Could not decode room image for segmentation.'))
    img.src = imageSrc
  })
}

function extractBinaryMaskToFloat(rawMask, targetW, targetH) {
  const { width, height, data, channels = 1 } = rawMask
  const out = new Float32Array(targetW * targetH)
  if (width === targetW && height === targetH) {
    for (let i = 0; i < out.length; i++) {
      out[i] = data[i * channels] > 127 ? 1 : 0
    }
    return out
  }
  const srcCanvas = document.createElement('canvas')
  srcCanvas.width = width
  srcCanvas.height = height
  const srcCtx = srcCanvas.getContext('2d')
  const imgData = srcCtx.createImageData(width, height)
  for (let i = 0; i < width * height; i++) {
    const v = data[i * channels]
    const p = i * 4
    imgData.data[p] = v
    imgData.data[p + 1] = v
    imgData.data[p + 2] = v
    imgData.data[p + 3] = 255
  }
  srcCtx.putImageData(imgData, 0, 0)

  const dstCanvas = document.createElement('canvas')
  dstCanvas.width = targetW
  dstCanvas.height = targetH
  const dstCtx = dstCanvas.getContext('2d', { willReadFrequently: true })
  dstCtx.imageSmoothingEnabled = true
  dstCtx.drawImage(srcCanvas, 0, 0, targetW, targetH)
  const scaled = dstCtx.getImageData(0, 0, targetW, targetH).data
  for (let i = 0; i < out.length; i++) {
    out[i] = scaled[i * 4] / 255
  }
  return out
}

/**
 * Generates overlapping 2x2 high-resolution crops (with 16% overlap) so SegFormer
 * sees walls, trim, cords, logos, and small objects at ~2x higher effective pixel density
 * while merging seamlessly with global room-context probabilities.
 */
function buildOverlappingTiles(imgW, imgH) {
  const tileW = Math.round(imgW * 0.58)
  const tileH = Math.round(imgH * 0.58)
  return [
    { x: 0, y: 0, w: tileW, h: tileH },
    { x: imgW - tileW, y: 0, w: tileW, h: tileH },
    { x: 0, y: imgH - tileH, w: tileW, h: tileH },
    { x: imgW - tileW, y: imgH - tileH, w: tileW, h: tileH },
  ]
}

function tileBlendWeight(lx, ly, w, h) {
  // Smooth cosine taper near internal seams prevents tile boundary artifacts
  const marginX = w * 0.12
  const marginY = h * 0.12
  const wx =
    lx < marginX
      ? Math.sin(((lx / marginX) * Math.PI) / 2)
      : lx > w - marginX
        ? Math.sin((((w - lx) / marginX) * Math.PI) / 2)
        : 1
  const wy =
    ly < marginY
      ? Math.sin(((ly / marginY) * Math.PI) / 2)
      : ly > h - marginY
        ? Math.sin((((h - ly) / marginY) * Math.PI) / 2)
        : 1
  return Math.max(0.05, wx * wy)
}

function extractClassMasks(outputs, targetW, targetH) {
  const total = targetW * targetH
  const wall = new Float32Array(total)
  const ceiling = new Float32Array(total)
  const protectedProb = new Float32Array(total)
  const labels = []

  for (const item of outputs) {
    if (!item?.mask) continue
    const label = (item.label || '').toLowerCase()
    const prob = extractBinaryMaskToFloat(item.mask, targetW, targetH)

    if (label.includes('wall')) {
      for (let i = 0; i < total; i++) {
        if (prob[i] > wall[i]) wall[i] = prob[i]
      }
    } else if (label === 'ceiling') {
      for (let i = 0; i < total; i++) {
        if (prob[i] > ceiling[i]) ceiling[i] = prob[i]
      }
    } else if (PROTECTED_KEYWORDS.some((kw) => label.includes(kw))) {
      labels.push(item.label)
      for (let i = 0; i < total; i++) {
        if (prob[i] > protectedProb[i]) protectedProb[i] = prob[i]
      }
    }
  }

  return { wall, ceiling, protectedProb, labels }
}

/**
 * Removes isolated 1px speckles and fills isolated 1px pinholes.
 */
function cleanSmallNoise(mask, width, height) {
  const out = new Uint8Array(mask)
  for (let y = 1; y < height - 1; y++) {
    const row = y * width
    for (let x = 1; x < width - 1; x++) {
      const idx = row + x
      const neighbors =
        (mask[idx - 1] > 127 ? 1 : 0) +
        (mask[idx + 1] > 127 ? 1 : 0) +
        (mask[idx - width] > 127 ? 1 : 0) +
        (mask[idx + width] > 127 ? 1 : 0)

      if (mask[idx] > 127 && neighbors <= 1) out[idx] = 0
      else if (mask[idx] <= 127 && neighbors >= 3) out[idx] = 255
    }
  }
  return out
}

function dilate1px(mask, width, height) {
  const out = new Uint8Array(mask)
  for (let y = 1; y < height - 1; y++) {
    const row = y * width
    for (let x = 1; x < width - 1; x++) {
      const idx = row + x
      if (mask[idx] > 127) continue
      if (
        mask[idx - 1] > 127 ||
        mask[idx + 1] > 127 ||
        mask[idx - width] > 127 ||
        mask[idx + width] > 127
      ) {
        out[idx] = 255
      }
    }
  }
  return out
}

function measureCoveragePercent(mask, width, height) {
  let area = 0
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] > 127) area++
  }
  return (area / (width * height)) * 100
}

/**
 * Splits a binary wall mask into distinct 4-connected wall regions (separated by
 * doors, windows, cabinets, columns, etc.), enforces strict non-overlap, and assigns
 * unique IDs (`wall_1` .. `wall_4`) with semantic names (`Front Wall`, `Left Wall`,
 * `Right Wall`, `Back Wall`).
 *
 * Each returned record keeps independent masks:
 *   - `rawAiMask`: original AI wall pixels for this region
 *   - `protectedMask`: protected-object pixels overlapping this wall's bbox
 *   - `mask`: final paintable mask (`rawAiMask - protectedMask`)
 *
 * Never invents invisible walls that aren't present in the photo.
 */
function extractIndividualWalls(rawWallMask, paintableWallMask, fullProtectedMask, width, height) {
  if (!paintableWallMask) return []
  const total = width * height
  const visited = new Uint8Array(total)
  const queue = new Int32Array(total)
  const minArea = Math.max(40, Math.floor((total * MIN_WALL_COVERAGE_PERCENT) / 100))
  const comps = []

  for (let start = 0; start < total; start++) {
    if (paintableWallMask[start] <= 127 || visited[start]) continue
    let head = 0
    let tail = 0
    queue[tail++] = start
    visited[start] = 1
    let sumX = 0
    let minX = width
    let maxX = 0
    let minY = height
    let maxY = 0

    while (head < tail) {
      const idx = queue[head++]
      const x = idx % width
      const y = (idx - x) / width
      sumX += x
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y

      if (x > 0 && paintableWallMask[idx - 1] > 127 && !visited[idx - 1]) {
        visited[idx - 1] = 1
        queue[tail++] = idx - 1
      }
      if (x < width - 1 && paintableWallMask[idx + 1] > 127 && !visited[idx + 1]) {
        visited[idx + 1] = 1
        queue[tail++] = idx + 1
      }
      if (y > 0 && paintableWallMask[idx - width] > 127 && !visited[idx - width]) {
        visited[idx - width] = 1
        queue[tail++] = idx - width
      }
      if (y < height - 1 && paintableWallMask[idx + width] > 127 && !visited[idx + width]) {
        visited[idx + width] = 1
        queue[tail++] = idx + width
      }
    }

    if (tail < minArea) continue
    const compMask = new Uint8Array(total)
    for (let k = 0; k < tail; k++) compMask[queue[k]] = 255
    comps.push({
      mask: compMask,
      area: tail,
      normX: sumX / tail / width,
      bbox: { minX, minY, maxX, maxY },
      coveragePercent: Number(((tail / total) * 100).toFixed(1)),
    })
  }

  // Build scoped raw AI mask & protected mask for each component
  const buildScopedRecord = (comp, wallId, slotId, name) => {
    const scopedRaw = new Uint8Array(total)
    const scopedProt = new Uint8Array(total)
    const { minX, minY, maxX, maxY } = comp.bbox
    for (let y = minY; y <= maxY; y++) {
      const row = y * width
      for (let x = minX; x <= maxX; x++) {
        const idx = row + x
        if (rawWallMask && rawWallMask[idx] > 127) {
          scopedRaw[idx] = 255
        }
        if (fullProtectedMask && fullProtectedMask[idx] > 127) {
          scopedProt[idx] = 255
        }
      }
    }
    return {
      id: wallId,
      slotId,
      name,
      label: `${wallId} · ${name}`,
      type: 'wall',
      width,
      height,
      coveragePercent: comp.coveragePercent,
      bbox: comp.bbox,
      rawAiMask: scopedRaw,
      protectedMask: scopedProt,
      mask: comp.mask,
    }
  }

  if (comps.length <= 1) {
    const only = comps[0] || {
      mask: paintableWallMask,
      coveragePercent: Number(measureCoveragePercent(paintableWallMask, width, height).toFixed(1)),
      bbox: { minX: 0, minY: 0, maxX: width - 1, maxY: height - 1 },
    }
    return [buildScopedRecord(only, 'wall_1', 'front', 'Front Wall')]
  }

  const kept = comps
    .slice()
    .sort((a, b) => b.area - a.area)
    .slice(0, 4)
    .sort((a, b) => a.normX - b.normX)

  const slotsForCount = {
    2: kept[1].normX > 0.62 ? ['left', 'right'] : ['left', 'front'],
    3: ['left', 'front', 'right'],
    4: ['left', 'front', 'right', 'back'],
  }
  const slotNames = {
    front: 'Front Wall',
    left: 'Left Wall',
    right: 'Right Wall',
    back: 'Back Wall',
  }
  const chosenSlots = slotsForCount[kept.length] || ['left', 'front', 'right', 'back']

  return kept.map((comp, idx) => {
    const slotId = chosenSlots[idx] || 'front'
    const wallId = `wall_${idx + 1}`
    return buildScopedRecord(comp, wallId, slotId, slotNames[slotId])
  })
}

/**
 * Validates that NO pixel belongs to more than one surface mask
 * (ceiling takes priority over walls; lower-index wall takes priority over higher-index).
 */
function enforceNonOverlappingMasks(walls, ceilingMask, width, height) {
  const total = width * height
  const claimed = new Uint8Array(total)
  if (ceilingMask) {
    for (let i = 0; i < total; i++) {
      if (ceilingMask[i] > 127) claimed[i] = 1
    }
  }
  for (const wall of walls) {
    const m = wall.mask
    for (let i = 0; i < total; i++) {
      if (m[i] > 127) {
        if (claimed[i]) {
          m[i] = 0
        } else {
          claimed[i] = 1
        }
      }
    }
  }
}

/**
 * Multi-scale, overlapping-tile high-resolution AI segmentation pipeline:
 * 1. Global full-image pass (room-level semantic context: wall vs ceiling vs cabinet vs floor).
 * 2. Overlapping 2x2 high-resolution tile passes (preserves sharp corners, frames, cords & small objects).
 * 3. Weighted cosine-tapered fusion combining global semantics + tiled micro-detail.
 * 4. Conservative protected-object subtraction & 1px boundary dilation.
 * 5. Full-resolution Fast Guided Image Filtering happens in `colorEngine.js` during rendering & PNG export.
 */
export async function analyzeRoomImage(imageSrc, { onProgress, onPreviewProtectedMask, force = false } = {}) {
  if (!imageSrc) {
    throw new Error('No image source provided for analysis.')
  }

  if (!force && analysisCache.has(imageSrc)) {
    const cached = analysisCache.get(imageSrc)
    if (onPreviewProtectedMask && cached.protectedMask) {
      onProgress?.({
        stage: 'protecting',
        progress: 92,
        message: 'Protecting detected objects…',
      })
      onPreviewProtectedMask(cached.protectedMask, cached.maskWidth, cached.maskHeight)
      await new Promise((resolve) => setTimeout(resolve, 900))
      onPreviewProtectedMask(null, 0, 0)
    }
    return cached
  }

  onProgress?.({
    stage: 'segmenting',
    progress: 10,
    message: 'Loading AI segmentation model…',
  })

  const geminiPromise = requestServerGeminiAnalysis(imageSrc)
  const [segmenter, img] = await Promise.all([
    getSegmenter(onProgress),
    loadImageElement(imageSrc),
  ])

  // Work at up to 1024px wide for fused high-res mask grid (refined again to full resolution by Guided Filter)
  const maxMaskW = 1024
  const scale = img.naturalWidth > maxMaskW ? maxMaskW / img.naturalWidth : 1
  const maskW = Math.max(1, Math.round(img.naturalWidth * scale))
  const maskH = Math.max(1, Math.round(img.naturalHeight * scale))
  const total = maskW * maskH

  // Pass 1: Global room context
  onProgress?.({
    stage: 'segmenting',
    progress: 35,
    message: 'Pass 1/2 · Analyzing full room geometry…',
  })
  const globalOutputs = await segmenter(imageSrc)
  const globalMasks = extractClassMasks(globalOutputs, maskW, maskH)

  // Pass 2: Overlapping 2x2 high-resolution tiles (only when image is large enough to benefit)
  const tiledWallSum = new Float32Array(total)
  const tiledCeilSum = new Float32Array(total)
  const tiledProtSum = new Float32Array(total)
  const tiledWeightSum = new Float32Array(total)
  const protectedLabelSet = new Set(globalMasks.labels)

  const useTiling = img.naturalWidth >= 680 && img.naturalHeight >= 500
  if (useTiling) {
    const tiles = buildOverlappingTiles(maskW, maskH)
    const cropCanvas = document.createElement('canvas')
    const cropCtx = cropCanvas.getContext('2d')

    for (let t = 0; t < tiles.length; t++) {
      const tile = tiles[t]
      onProgress?.({
        stage: 'segmenting',
        progress: 45 + Math.round(((t + 1) / tiles.length) * 32),
        message: `Pass 2/2 · Refining tile ${t + 1}/${tiles.length} for sharp edges…`,
      })

      // Crop from the FULL original image resolution for maximum detail
      const srcX = Math.round(tile.x / scale)
      const srcY = Math.round(tile.y / scale)
      const srcW = Math.min(img.naturalWidth - srcX, Math.round(tile.w / scale))
      const srcH = Math.min(img.naturalHeight - srcY, Math.round(tile.h / scale))

      cropCanvas.width = srcW
      cropCanvas.height = srcH
      cropCtx.clearRect(0, 0, srcW, srcH)
      cropCtx.drawImage(img, srcX, srcY, srcW, srcH, 0, 0, srcW, srcH)

      const tileDataUrl = cropCanvas.toDataURL('image/jpeg', 0.92)
      const tileOutputs = await segmenter(tileDataUrl)
      const tileMasks = extractClassMasks(tileOutputs, tile.w, tile.h)
      for (const lbl of tileMasks.labels) protectedLabelSet.add(lbl)

      for (let ly = 0; ly < tile.h; ly++) {
        const gy = tile.y + ly
        if (gy >= maskH) continue
        const gRow = gy * maskW
        const lRow = ly * tile.w
        for (let lx = 0; lx < tile.w; lx++) {
          const gx = tile.x + lx
          if (gx >= maskW) continue
          const w = tileBlendWeight(lx, ly, tile.w, tile.h)
          const gIdx = gRow + gx
          const lIdx = lRow + lx
          tiledWallSum[gIdx] += tileMasks.wall[lIdx] * w
          tiledCeilSum[gIdx] += tileMasks.ceiling[lIdx] * w
          tiledProtSum[gIdx] += tileMasks.protectedProb[lIdx] * w
          tiledWeightSum[gIdx] += w
        }
      }
    }
  }

  const geminiResult = await geminiPromise

  // Fuse global context (0.62) + overlapping high-res tiles (0.38)
  const rawProtected = new Uint8Array(total)
  const rawWall = new Uint8Array(total)
  const rawCeiling = new Uint8Array(total)

  for (let i = 0; i < total; i++) {
    const hasTile = tiledWeightSum[i] > 0.01
    const tWall = hasTile ? tiledWallSum[i] / tiledWeightSum[i] : globalMasks.wall[i]
    const tCeil = hasTile ? tiledCeilSum[i] / tiledWeightSum[i] : globalMasks.ceiling[i]
    const tProt = hasTile ? tiledProtSum[i] / tiledWeightSum[i] : globalMasks.protectedProb[i]

    const fusedWall = globalMasks.wall[i] * 0.62 + tWall * 0.38
    const fusedCeil = globalMasks.ceiling[i] * 0.62 + tCeil * 0.38
    const fusedProt = Math.max(globalMasks.protectedProb[i], tProt * 0.85)

    // Conservative policy: if a pixel is likely a protected object, protect it
    rawProtected[i] = fusedProt >= 0.45 ? 255 : 0
    rawWall[i] = fusedWall >= 0.56 ? 255 : 0
    rawCeiling[i] = fusedCeil >= 0.56 ? 255 : 0
  }

  // Clean noise & dilate protected mask by 1px to prevent edge bleed
  const protectedMask = dilate1px(cleanSmallNoise(rawProtected, maskW, maskH), maskW, maskH)

  // Show temporary red protected-object highlight during analysis ONLY
  if (onPreviewProtectedMask) {
    onProgress?.({
      stage: 'protecting',
      progress: 88,
      message: 'Protecting detected objects & refining boundaries…',
    })
    onPreviewProtectedMask(protectedMask, maskW, maskH)
    await new Promise((resolve) => setTimeout(resolve, 1300))
  }

  // Final paintable masks: Surface MINUS Protected (no wall/ceiling overlap)
  for (let i = 0; i < total; i++) {
    if (protectedMask[i] > 127) {
      rawWall[i] = 0
      rawCeiling[i] = 0
    } else if (rawCeiling[i] > 127 && rawWall[i] > 127) {
      rawWall[i] = 0
    }
  }

  const cleanedWall = cleanSmallNoise(rawWall, maskW, maskH)
  const cleanedCeiling = cleanSmallNoise(rawCeiling, maskW, maskH)

  const paintableWallMask =
    measureCoveragePercent(cleanedWall, maskW, maskH) >= MIN_WALL_COVERAGE_PERCENT
      ? cleanedWall
      : null
  const paintableCeilingMask =
    measureCoveragePercent(cleanedCeiling, maskW, maskH) >= MIN_CEILING_COVERAGE_PERCENT
      ? cleanedCeiling
      : null

  // Always remove temporary red mask overlay once analysis finishes
  if (onPreviewProtectedMask) {
    onPreviewProtectedMask(null, 0, 0)
  }

  if (!paintableWallMask && !paintableCeilingMask) {
    throw new Error('Could not isolate reliable wall or ceiling masks. Please try a clearer room photo.')
  }

  const detectedWalls = paintableWallMask
    ? extractIndividualWalls(rawWall, paintableWallMask, protectedMask, maskW, maskH)
    : []

  // Mathematically guarantee zero overlap between any two wall masks or ceiling mask
  enforceNonOverlappingMasks(detectedWalls, paintableCeilingMask, maskW, maskH)

  const surfaces = []
  if (paintableWallMask) {
    surfaces.push({
      id: 'wall',
      label: detectedWalls.length > 1 ? `All Walls (${detectedWalls.length})` : 'Wall',
      type: 'wall',
      coveragePercent: Number(measureCoveragePercent(paintableWallMask, maskW, maskH).toFixed(1)),
      mask: paintableWallMask,
    })
  }
  if (paintableCeilingMask) {
    surfaces.push({
      id: 'ceiling',
      label: 'Ceiling',
      type: 'ceiling',
      coveragePercent: Number(measureCoveragePercent(paintableCeilingMask, maskW, maskH).toFixed(1)),
      mask: paintableCeilingMask,
    })
  }

  const result = {
    modelId: SEGMENTATION_MODEL_ID,
    tiled: useTiling,
    geminiStatus: geminiResult,
    maskWidth: maskW,
    maskHeight: maskH,
    wallMask: paintableWallMask,
    detectedWalls,
    ceilingMask: paintableCeilingMask,
    surfaces,
    protectedMask,
    protectedLabels: [...protectedLabelSet],
    analyzedAt: Date.now(),
  }

  analysisCache.set(imageSrc, result)
  return result
}

export function clearAnalysisCacheForUrl(imageSrc) {
  if (imageSrc) {
    analysisCache.delete(imageSrc)
  }
}
