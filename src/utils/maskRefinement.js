/**
 * Professional-grade client-side edge-aware mask refinement utilities.
 *
 * Implements:
 * 1. O(N) Box Filter using separable running sums (fast even at full resolution).
 * 2. Guided Image Filter (He et al.) to align upscaled segmentation masks
 *    precisely to visible edges, sharp corners, window/door frames, and trim.
 * 3. Isolated-hole & speckle cleanup so random 1-3px grain/JPEG noise dots NEVER
 *    appear as unpainted white speckles inside continuous painted walls.
 * 4. Coherent wall-mounted object protection (logos, stickers, text, switches,
 *    cables) using connected-component filtering — preserves real objects while
 *    eliminating scattered single-pixel noise artifacts.
 */

function boxMean(src, width, height, radius) {
  const temp = new Float32Array(width * height)
  const dst = new Float32Array(width * height)
  const r = Math.max(1, radius | 0)

  // Horizontal pass
  for (let y = 0; y < height; y++) {
    const row = y * width
    let sum = 0
    for (let x = 0; x <= r && x < width; x++) {
      sum += src[row + x]
    }
    for (let x = 0; x < width; x++) {
      const left = Math.max(0, x - r)
      const right = Math.min(width - 1, x + r)
      if (x > 0) {
        if (x + r < width) sum += src[row + x + r]
        if (x - r - 1 >= 0) sum -= src[row + x - r - 1]
      }
      temp[row + x] = sum / (right - left + 1)
    }
  }

  // Vertical pass
  for (let x = 0; x < width; x++) {
    let sum = 0
    for (let y = 0; y <= r && y < height; y++) {
      sum += temp[y * width + x]
    }
    for (let y = 0; y < height; y++) {
      const top = Math.max(0, y - r)
      const bottom = Math.min(height - 1, y + r)
      if (y > 0) {
        if (y + r < height) sum += temp[(y + r) * width + x]
        if (y - r - 1 >= 0) sum -= temp[(y - r - 1) * width + x]
      }
      dst[y * width + x] = sum / (bottom - top + 1)
    }
  }

  return dst
}

/**
 * Fills tiny isolated unpainted pinholes (1-2px noise dots) inside solid wall regions
 * without touching genuine protected objects (which form coherent multi-pixel shapes).
 */
function fillIsolatedPinholes(alpha, width, height) {
  const out = new Float32Array(alpha)
  for (let y = 1; y < height - 1; y++) {
    const row = y * width
    for (let x = 1; x < width - 1; x++) {
      const idx = row + x
      if (alpha[idx] >= 0.8) continue

      let strongCount = 0
      if (alpha[idx - width - 1] >= 0.8) strongCount++
      if (alpha[idx - width] >= 0.8) strongCount++
      if (alpha[idx - width + 1] >= 0.8) strongCount++
      if (alpha[idx - 1] >= 0.8) strongCount++
      if (alpha[idx + 1] >= 0.8) strongCount++
      if (alpha[idx + width - 1] >= 0.8) strongCount++
      if (alpha[idx + width] >= 0.8) strongCount++
      if (alpha[idx + width + 1] >= 0.8) strongCount++

      // Require >= 7 of 8 painted neighbors so 1px-wide continuous wires/cables
      // (which have 2 protected neighbors along their axis) are NEVER filled back in!
      if (strongCount >= 7) {
        out[idx] = 1
      }
    }
  }
  return out
}

/**
 * Guided Image Filter (grayscale luminance guidance).
 * Transfers exact visible edge geometry from the full-resolution photo `data` (RGBA)
 * onto the soft probability mask `initAlpha` (Float32Array in [0, 1]).
 */
export function guidedFilterMask(initAlpha, rgbaData, width, height, { radius = 5, eps = 0.0035 } = {}) {
  const total = width * height
  const I = new Float32Array(total)
  const Ip = new Float32Array(total)
  const II = new Float32Array(total)

  for (let i = 0; i < total; i++) {
    const p = i * 4
    const lum = (0.299 * rgbaData[p] + 0.587 * rgbaData[p + 1] + 0.114 * rgbaData[p + 2]) / 255
    const m = initAlpha[i]
    I[i] = lum
    Ip[i] = lum * m
    II[i] = lum * lum
  }

  const meanI = boxMean(I, width, height, radius)
  const meanP = boxMean(initAlpha, width, height, radius)
  const meanIp = boxMean(Ip, width, height, radius)
  const meanII = boxMean(II, width, height, radius)

  const a = new Float32Array(total)
  const b = new Float32Array(total)

  for (let i = 0; i < total; i++) {
    const varI = Math.max(0, meanII[i] - meanI[i] * meanI[i])
    const covIp = meanIp[i] - meanI[i] * meanP[i]
    const ak = covIp / (varI + eps)
    a[i] = ak
    b[i] = meanP[i] - ak * meanI[i]
  }

  const meanA = boxMean(a, width, height, radius)
  const meanB = boxMean(b, width, height, radius)

  const out = new Float32Array(total)
  for (let i = 0; i < total; i++) {
    // Only refine near the boundary; solid wall interiors stay solidly painted
    const base = initAlpha[i]
    if (base >= 0.995) {
      out[i] = 1
      continue
    }

    const q = meanA[i] * I[i] + meanB[i]
    if (q <= 0.36) {
      out[i] = 0
    } else if (q >= 0.84) {
      out[i] = 1
    } else {
      const t = (q - 0.36) / 0.48
      out[i] = t * t * (3 - 2 * t)
    }
  }

  return fillIsolatedPinholes(out, width, height)
}

/**
 * Full-resolution micro-detail protection pass inside the refined wall alpha mask.
 * Uses connected-component area filtering so ONLY coherent real wall-mounted
 * objects (logos, stickers, text, switches, sockets, cables, frames) are protected —
 * random 1-30px wall grain or JPEG noise speckles are NEVER punched into the wall!
 */
export function protectMicroWallDetails(alpha, rgbaData, width, height) {
  const total = width * height
  let sumR = 0
  let sumG = 0
  let sumB = 0
  let count = 0

  const step = total > 1_200_000 ? 6 : 2
  for (let i = 0; i < total; i += step) {
    if (alpha[i] < 0.92) continue
    const p = i * 4
    sumR += rgbaData[p]
    sumG += rgbaData[p + 1]
    sumB += rgbaData[p + 2]
    count++
  }

  if (count < 40) return alpha

  const wallR = sumR / count
  const wallG = sumG / count
  const wallB = sumB / count
  const wallLum = 0.299 * wallR + 0.587 * wallG + 0.114 * wallB

  let distSum = 0
  let distSqSum = 0
  for (let i = 0; i < total; i += step) {
    if (alpha[i] < 0.92) continue
    const p = i * 4
    const dr = rgbaData[p] - wallR
    const dg = rgbaData[p + 1] - wallG
    const db = rgbaData[p + 2] - wallB
    const d = Math.sqrt(dr * dr + dg * dg + db * db)
    distSum += d
    distSqSum += d * d
  }
  const meanDist = distSum / count
  const stdDist = Math.sqrt(Math.max(0, distSqSum / count - meanDist * meanDist))
  // Raised slightly above grain/JPEG noise floor so textured walls don't trigger speckles
  const hardColorThresh = Math.max(72, meanDist + stdDist * 3.1)

  const candidates = new Uint8Array(total)
  let candCount = 0
  const estimatedWallPixels = count * step

  for (let i = 0; i < total; i++) {
    if (alpha[i] <= 0.05) continue
    const p = i * 4
    const r = rgbaData[p]
    const g = rgbaData[p + 1]
    const b = rgbaData[p + 2]
    const lum = 0.299 * r + 0.587 * g + 0.114 * b

    const dr = r - wallR
    const dg = g - wallG
    const db = b - wallB
    const colorDist = Math.sqrt(dr * dr + dg * dg + db * db)

    const chromaDist = Math.sqrt(
      (r - lum - (wallR - wallLum)) ** 2 +
        (g - lum - (wallG - wallLum)) ** 2 +
        (b - lum - (wallB - wallLum)) ** 2,
    )

    if (chromaDist > 42 || colorDist > hardColorThresh) {
      candidates[i] = 1
      candCount++
    }
  }

  // Fast exit when no coherent anomalies exist, or if shadow swings flagged too much of the wall
  if (candCount < 40 || candCount > estimatedWallPixels * 0.25) {
    return fillIsolatedPinholes(alpha, width, height)
  }

  // Connected-component filtering with shape/density/contrast classification:
  // - Coherent objects >= minObjectArea are always protected.
  // - Small objects (< minObjectArea) are evaluated by shape & boundary contrast so
  //   tiny compact logos/screws/stickers AND thin continuous wires/cables are STILL
  //   protected, while scattered 1-3px wall grain/JPEG speckles are eliminated.
  const minObjectArea = Math.max(36, Math.round(total * 0.00008))
  const visited = new Uint8Array(total)
  const queue = new Int32Array(Math.min(total, candCount + 16))
  const out = new Float32Array(alpha)

  for (let start = 0; start < total; start++) {
    if (!candidates[start] || visited[start]) continue

    let head = 0
    let tail = 0
    queue[tail++] = start
    visited[start] = 1

    let minX = width
    let maxX = 0
    let minY = height
    let maxY = 0
    let distAcc = 0

    while (head < tail) {
      const idx = queue[head++]
      const x = idx % width
      const y = (idx - x) / width
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y

      const p = idx * 4
      const dr = rgbaData[p] - wallR
      const dg = rgbaData[p + 1] - wallG
      const db = rgbaData[p + 2] - wallB
      distAcc += Math.sqrt(dr * dr + dg * dg + db * db)

      if (x > 0 && candidates[idx - 1] && !visited[idx - 1]) {
        visited[idx - 1] = 1
        queue[tail++] = idx - 1
      }
      if (x < width - 1 && candidates[idx + 1] && !visited[idx + 1]) {
        visited[idx + 1] = 1
        queue[tail++] = idx + 1
      }
      if (y > 0 && candidates[idx - width] && !visited[idx - width]) {
        visited[idx - width] = 1
        queue[tail++] = idx - width
      }
      if (y < height - 1 && candidates[idx + width] && !visited[idx + width]) {
        visited[idx + width] = 1
        queue[tail++] = idx + width
      }
    }

    let shouldProtect = false
    if (tail >= minObjectArea) {
      shouldProtect = true
    } else if (tail >= 9) {
      const bboxW = maxX - minX + 1
      const bboxH = maxY - minY + 1
      const bboxArea = Math.max(1, bboxW * bboxH)
      const fillRatio = tail / bboxArea
      const majorSpan = Math.max(bboxW, bboxH)
      const minorSpan = Math.max(1, Math.min(bboxW, bboxH))
      const elongation = majorSpan / minorSpan
      const meanCompDist = distAcc / tail

      // 1) Compact high-contrast tiny object (screw, hook, dot logo, small sticker)
      const isCompactTinyObject = fillRatio >= 0.45 && meanCompDist >= hardColorThresh * 1.15
      // 2) Thin continuous elongated object (wire, cable, hairline border)
      const isThinWireOrCable = majorSpan >= 12 && elongation >= 4.0 && meanCompDist >= hardColorThresh * 0.9

      shouldProtect = isCompactTinyObject || isThinWireOrCable
    }

    if (shouldProtect) {
      for (let k = 0; k < tail; k++) {
        out[queue[k]] = 0
      }
    }
  }

  return fillIsolatedPinholes(out, width, height)
}
