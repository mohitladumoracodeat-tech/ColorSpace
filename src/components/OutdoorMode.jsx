'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ColorPalette } from './ColorPalette'
import { ControlsBar } from './ControlsBar'
import {
  renderCombinedRoomCanvas,
  renderTemporaryRedMaskOverlay,
} from '../utils/colorEngine'
import {
  analyzeOutdoorBuilding,
  clearOutdoorCacheForUrl,
} from '../utils/outdoorSegmentation'
import {
  OUTDOOR_STYLE_OPTIONS,
  generateOutdoorShuffleCombinations,
} from '../utils/outdoorShuffle'
import { DEFAULT_COLOR } from '../data/palettes'

const ALLOWED_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp']
const MAX_FILE_BYTES = 15 * 1024 * 1024

function hasAnyPixel(mask) {
  if (!mask) return false
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] > 0) return true
  }
  return false
}

/**
 * Dedicated 2D Exterior Building Paint Visualizer + AI Color Combination Shuffle.
 * Completely independent from Indoor Normal Mode and 3D Mode.
 * No 3D controls, no indoor room controls.
 */
export function OutdoorMode({ modeSwitcher }) {
  const fileInputRef = useRef(null)
  const canvasRef = useRef(null)
  const loadedImageRef = useRef(null)
  const containerRef = useRef(null)
  const isDrawingRef = useRef(false)
  const lastPtRef = useRef(null)
  const analysisReqRef = useRef(0)

  // Uploaded building source image (permanent base, never regenerated)
  const [building, setBuilding] = useState(null) // { src, name, width, height }
  const [uploadError, setUploadError] = useState('')

  // Analysis state
  const [analysisStatus, setAnalysisStatus] = useState('idle') // 'idle' | 'analyzing' | 'ready' | 'error'
  const [analysisProgress, setAnalysisProgress] = useState(0)
  const [analysisMessage, setAnalysisMessage] = useState('')
  const [analysisError, setAnalysisError] = useState('')
  const [geminiInfo, setGeminiInfo] = useState(null) // { configured, model, analysis, reason }
  const [surfaces, setSurfaces] = useState([]) // [{ id, label, coveragePercent, mask }]
  const [maskWidth, setMaskWidth] = useState(0)
  const [maskHeight, setMaskHeight] = useState(0)
  const [tempProtectedMask, setTempProtectedMask] = useState(null)
  const [protectedLabels, setProtectedLabels] = useState([])

  // Exterior paint colors + Undo/Redo history
  const [appMode, setAppMode] = useState('individual') // 'individual' | 'all' | 'mixed'
  const [activeSurfaceId, setActiveSurfaceId] = useState(null)
  const [history, setHistory] = useState([{}])
  const [historyIndex, setHistoryIndex] = useState(0)
  const [paintStrength, setPaintStrength] = useState(0.96)
  const [lockedIds, setLockedIds] = useState({}) // { [surfaceId]: true }
  const [shuffleSelectedIds, setShuffleSelectedIds] = useState([])

  // Shuffle Colors state (EXACTLY 3 combinations per generation)
  const [stylePref, setStylePref] = useState('Auto')
  const [shuffleScope, setShuffleScope] = useState('all') // 'all' | 'selected'
  const [shuffleLoading, setShuffleLoading] = useState(false)
  const [shuffleSource, setShuffleSource] = useState(null) // 'gemini-ai' | 'library-harmony'
  const [combinations, setCombinations] = useState([]) // length 3
  const [previewComboId, setPreviewComboId] = useState(null) // temporary preview (never auto-commits)
  const [previousSigs, setPreviousSigs] = useState([])
  const [favorites, setFavorites] = useState([])

  // Manual Exterior Add/Protect Brush (pending -> Submit / Cancel)
  const [editorOpen, setEditorOpen] = useState(false)
  const [editMode, setEditMode] = useState('add') // 'add' (green) | 'remove' (red)
  const [brushSize, setBrushSize] = useState(24)
  const [hasPending, setHasPending] = useState(false)
  const [maskVersion, setMaskVersion] = useState(0)
  const manualAddRef = useRef(null)
  const manualRemoveRef = useRef(null)
  const pendingAddRef = useRef(null)
  const pendingRemoveRef = useRef(null)

  // View controls
  const [showComparison, setShowComparison] = useState(true)
  const [splitPercent, setSplitPercent] = useState(50)
  const [isDraggingSplit, setIsDraggingSplit] = useState(false)
  const [downloaded, setDownloaded] = useState(false)
  const [toast, setToast] = useState(null)
  const toastTimerRef = useRef(null)

  const committedColors = history[historyIndex] ?? {}
  const previewCombo = combinations.find((c) => c.id === previewComboId) || null
  const renderedColors = previewCombo ? previewCombo.assignments : committedColors

  const showToast = useCallback((msg) => {
    setToast(msg)
    clearTimeout(toastTimerRef.current)
    toastTimerRef.current = setTimeout(() => setToast(null), 2600)
  }, [])

  useEffect(() => () => clearTimeout(toastTimerRef.current), [])

  useEffect(() => {
    return () => {
      if (building?.src) {
        clearOutdoorCacheForUrl(building.src)
        URL.revokeObjectURL(building.src)
      }
    }
  }, [building?.src])

  // Load building image element when building.src changes
  useEffect(() => {
    if (!building?.src) {
      loadedImageRef.current = null
      return
    }
    const img = new Image()
    img.onload = () => {
      loadedImageRef.current = img
      setMaskVersion((v) => v + 1)
    }
    img.src = building.src
  }, [building?.src])

  const initManualBuffers = useCallback((size) => {
    manualAddRef.current = new Uint8Array(size)
    manualRemoveRef.current = new Uint8Array(size)
    pendingAddRef.current = new Uint8Array(size)
    pendingRemoveRef.current = new Uint8Array(size)
    setHasPending(false)
    setMaskVersion((v) => v + 1)
  }, [])

  const resetAllForNewImage = useCallback(() => {
    analysisReqRef.current++
    setAnalysisStatus('idle')
    setAnalysisProgress(0)
    setAnalysisMessage('')
    setAnalysisError('')
    setGeminiInfo(null)
    setSurfaces([])
    setActiveSurfaceId(null)
    setMaskWidth(0)
    setMaskHeight(0)
    setTempProtectedMask(null)
    setProtectedLabels([])
    setHistory([{}])
    setHistoryIndex(0)
    setLockedIds({})
    setShuffleSelectedIds([])
    setCombinations([])
    setPreviewComboId(null)
    setShuffleSource(null)
    setPreviousSigs([])
    setEditorOpen(false)
    setHasPending(false)
    manualAddRef.current = null
    manualRemoveRef.current = null
    pendingAddRef.current = null
    pendingRemoveRef.current = null
  }, [])

  const handleFileSelected = (file) => {
    setUploadError('')
    if (!file) return
    if (!ALLOWED_TYPES.includes(file.type)) {
      setUploadError('Please upload a JPG, JPEG, PNG, or WEBP building photo.')
      return
    }
    if (file.size > MAX_FILE_BYTES) {
      setUploadError('Image exceeds 15 MB. Please select a smaller building photo.')
      return
    }
    const src = URL.createObjectURL(file)
    const probe = new Image()
    probe.onload = () => {
      resetAllForNewImage()
      setBuilding({
        src,
        name: file.name,
        width: probe.naturalWidth,
        height: probe.naturalHeight,
      })
    }
    probe.onerror = () => {
      URL.revokeObjectURL(src)
      setUploadError('Could not read the selected image file.')
    }
    probe.src = src
  }

  const handleRemoveBuilding = () => {
    resetAllForNewImage()
    setBuilding(null)
    setUploadError('')
  }

  const handleRunAIGenerate = useCallback(async () => {
    if (!building?.src || analysisStatus === 'analyzing') return
    const reqId = ++analysisReqRef.current
    setAnalysisStatus('analyzing')
    setAnalysisError('')
    setAnalysisProgress(8)
    setAnalysisMessage('Starting exterior analysis…')
    setTempProtectedMask(null)

    try {
      const result = await analyzeOutdoorBuilding(building.src, {
        force: analysisStatus === 'ready' || analysisStatus === 'error',
        onProgress: ({ progress, message }) => {
          if (reqId !== analysisReqRef.current) return
          if (typeof progress === 'number') setAnalysisProgress(progress)
          if (message) setAnalysisMessage(message)
        },
        onPreviewProtectedMask: (mask, w, h) => {
          if (reqId !== analysisReqRef.current) return
          setTempProtectedMask(mask && w && h ? { mask, width: w, height: h } : null)
        },
      })

      if (reqId !== analysisReqRef.current) return
      setTempProtectedMask(null)
      setGeminiInfo(result.gemini || null)
      setSurfaces(result.surfaces || [])
      setProtectedLabels(result.protectedLabels || [])
      setMaskWidth(result.maskWidth)
      setMaskHeight(result.maskHeight)
      initManualBuffers(result.maskWidth * result.maskHeight)

      const firstId = result.surfaces?.[0]?.id || null
      setActiveSurfaceId(firstId)
      setShuffleSelectedIds((result.surfaces || []).map((s) => s.id))

      const seedColors = {}
      if (firstId) seedColors[firstId] = DEFAULT_COLOR
      setHistory([{}, seedColors])
      setHistoryIndex(1)
      setAnalysisStatus('ready')
      setAnalysisProgress(100)
    } catch (err) {
      if (reqId !== analysisReqRef.current) return
      setTempProtectedMask(null)
      setAnalysisStatus('error')
      setAnalysisError(err?.message || 'Exterior analysis failed. Please try again.')
    }
  }, [building?.src, analysisStatus, initManualBuffers])

  // Render painted building photo onto canvas (non-destructive, original pixels preserved)
  const wallLayers = useMemo(() => {
    if (analysisStatus !== 'ready' || surfaces.length === 0) return []
    return surfaces.map((s) => ({
      id: s.id,
      mask: s.mask,
      color: renderedColors[s.id]?.hex || null,
    }))
  }, [analysisStatus, surfaces, renderedColors])

  const hasAnyPaint = useMemo(
    () => wallLayers.some((l) => Boolean(l.color)),
    [wallLayers],
  )

  useEffect(() => {
    const canvas = canvasRef.current
    const img = loadedImageRef.current
    if (!canvas || !img) return

    const w = img.naturalWidth || img.width
    const h = img.naturalHeight || img.height
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
    const ctx = canvas.getContext('2d')
    ctx.clearRect(0, 0, w, h)

    if (tempProtectedMask?.mask) {
      renderTemporaryRedMaskOverlay(
        canvas,
        img,
        tempProtectedMask.mask,
        tempProtectedMask.width,
        tempProtectedMask.height,
      )
      return
    }

    if (analysisStatus === 'ready' && (hasAnyPaint || hasPending)) {
      renderCombinedRoomCanvas(canvas, img, {
        wallMask: surfaces[0]?.mask || null,
        wallLayers,
        ceilingMask: null,
        manualRemoveMask: manualRemoveRef.current,
        manualWallAddMask: manualAddRef.current,
        manualCeilingAddMask: null,
        pendingAddMask: pendingAddRef.current,
        pendingRemoveMask: pendingRemoveRef.current,
        maskWidth,
        maskHeight,
        wallColor: null,
        ceilingColor: null,
        paintStrength: hasPending || editorOpen ? 0.5 : paintStrength,
        useWall: true,
        useCeiling: false,
        showPendingOverlays: hasPending,
      })
      return
    }

    ctx.drawImage(img, 0, 0, w, h)
  }, [
    building?.src,
    analysisStatus,
    surfaces,
    wallLayers,
    hasAnyPaint,
    hasPending,
    editorOpen,
    paintStrength,
    maskWidth,
    maskHeight,
    maskVersion,
    tempProtectedMask,
  ])

  const pushColors = useCallback(
    (nextMap) => {
      setHistory((prev) => {
        const sliced = prev.slice(0, historyIndex + 1)
        sliced.push(nextMap)
        setHistoryIndex(sliced.length - 1)
        return sliced
      })
    },
    [historyIndex],
  )

  const handleSelectColor = (color) => {
    if (analysisStatus !== 'ready' || surfaces.length === 0) return
    setPreviewComboId(null)
    const next = { ...committedColors }
    if (appMode === 'all') {
      for (const s of surfaces) {
        if (!lockedIds[s.id]) next[s.id] = color
      }
    } else {
      const tid = activeSurfaceId || surfaces[0]?.id
      if (tid) next[tid] = color
    }
    pushColors(next)
  }

  const handleResetSurfaceColor = (sid) => {
    setPreviewComboId(null)
    const next = { ...committedColors }
    delete next[sid]
    pushColors(next)
  }

  const handleToggleLock = (sid) => {
    setLockedIds((prev) => ({ ...prev, [sid]: !prev[sid] }))
  }

  const handleToggleShuffleSurface = (sid) => {
    setShuffleSelectedIds((prev) =>
      prev.includes(sid) ? prev.filter((id) => id !== sid) : [...prev, sid],
    )
  }

  const handleGenerateShuffle = async (overrideScope) => {
    if (analysisStatus !== 'ready' || surfaces.length === 0 || shuffleLoading) return
    const scope = overrideScope || shuffleScope
    const targetIds =
      scope === 'selected' && shuffleSelectedIds.length > 0
        ? shuffleSelectedIds
        : surfaces.map((s) => s.id)

    const lockedColors = {}
    for (const s of surfaces) {
      if (lockedIds[s.id] && committedColors[s.id]) {
        lockedColors[s.id] = committedColors[s.id]
      }
    }

    setShuffleLoading(true)
    setPreviewComboId(null)
    try {
      const res = await generateOutdoorShuffleCombinations({
        surfaces,
        lockedColors,
        targetSurfaceIds: targetIds,
        currentColors: committedColors,
        stylePreference: stylePref,
        analysis: geminiInfo?.analysis || null,
        previousSignatures: previousSigs,
      })
      setShuffleSource(res.source)
      setCombinations(res.combinations.slice(0, 3))
      setPreviousSigs((prev) => [
        ...res.combinations.map((c) => c.signature),
        ...prev,
      ].slice(0, 12))
      if (res.combinations[0]) {
        setPreviewComboId(res.combinations[0].id)
      }
    } finally {
      setShuffleLoading(false)
    }
  }

  const handleApplyCombo = (combo) => {
    if (!combo) return
    pushColors({ ...committedColors, ...combo.assignments })
    setPreviewComboId(null)
    showToast(`Applied "${combo.name}" to your building.`)
  }

  const handleToggleFavorite = (combo) => {
    setFavorites((prev) => {
      const exists = prev.some((f) => f.signature === combo.signature)
      if (exists) return prev.filter((f) => f.signature !== combo.signature)
      return [combo, ...prev].slice(0, 8)
    })
  }

  // Manual brush painting helpers — accounts for object-contain letterboxing on every viewport
  const clientToMaskPt = (clientX, clientY) => {
    const canvas = canvasRef.current
    if (!canvas || !maskWidth || !maskHeight || !canvas.width || !canvas.height) return null
    const rect = canvas.getBoundingClientRect()
    if (!rect.width || !rect.height) return null

    const imgAspect = canvas.width / canvas.height
    const boxAspect = rect.width / rect.height
    let drawW = rect.width
    let drawH = rect.height
    let offsetX = 0
    let offsetY = 0
    if (imgAspect > boxAspect) {
      drawH = rect.width / imgAspect
      offsetY = (rect.height - drawH) / 2
    } else {
      drawW = rect.height * imgAspect
      offsetX = (rect.width - drawW) / 2
    }

    const normX = (clientX - rect.left - offsetX) / drawW
    const normY = (clientY - rect.top - offsetY) / drawH
    if (normX < 0 || normX > 1 || normY < 0 || normY > 1) return null

    return {
      x: Math.max(0, Math.min(maskWidth - 1, Math.round(normX * maskWidth))),
      y: Math.max(0, Math.min(maskHeight - 1, Math.round(normY * maskHeight))),
    }
  }

  const stampBrush = (cx, cy) => {
    const target = editMode === 'add' ? pendingAddRef.current : pendingRemoveRef.current
    if (!target || !maskWidth || !maskHeight) return
    const r = Math.max(2, Math.round(brushSize))
    const rSq = r * r
    const x0 = Math.max(0, cx - r)
    const x1 = Math.min(maskWidth - 1, cx + r)
    const y0 = Math.max(0, cy - r)
    const y1 = Math.min(maskHeight - 1, cy + r)
    for (let y = y0; y <= y1; y++) {
      const dy = y - cy
      const row = y * maskWidth
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx
        if (dx * dx + dy * dy <= rSq) {
          target[row + x] = 255
        }
      }
    }
  }

  const handleCanvasPointerDown = (e) => {
    if (!editorOpen || analysisStatus !== 'ready') return
    const pt = clientToMaskPt(e.clientX, e.clientY)
    if (!pt) return
    e.preventDefault()
    e.currentTarget.setPointerCapture?.(e.pointerId)
    isDrawingRef.current = true
    lastPtRef.current = pt
    stampBrush(pt.x, pt.y)
    setHasPending(true)
    setMaskVersion((v) => v + 1)
  }

  const handleCanvasPointerMove = (e) => {
    if (!isDrawingRef.current || !editorOpen) return
    const pt = clientToMaskPt(e.clientX, e.clientY)
    if (!pt) return
    const prev = lastPtRef.current || pt
    const dist = Math.hypot(pt.x - prev.x, pt.y - prev.y)
    const steps = Math.max(1, Math.ceil(dist / Math.max(1, brushSize * 0.35)))
    for (let s = 0; s <= steps; s++) {
      const t = s / steps
      stampBrush(Math.round(prev.x + (pt.x - prev.x) * t), Math.round(prev.y + (pt.y - prev.y) * t))
    }
    lastPtRef.current = pt
    setMaskVersion((v) => v + 1)
  }

  const handleCanvasPointerUp = () => {
    isDrawingRef.current = false
    lastPtRef.current = null
  }

  const handleSubmitPending = () => {
    const pAdd = pendingAddRef.current
    const pRem = pendingRemoveRef.current
    const mAdd = manualAddRef.current
    const mRem = manualRemoveRef.current
    if (!pAdd || !pRem || !mAdd || !mRem) return
    for (let i = 0; i < mAdd.length; i++) {
      if (pRem[i] > 0) {
        mRem[i] = 255
        mAdd[i] = 0
      } else if (pAdd[i] > 0) {
        mAdd[i] = 255
        mRem[i] = 0
      }
    }
    pAdd.fill(0)
    pRem.fill(0)
    setHasPending(false)
    setMaskVersion((v) => v + 1)
    showToast('Manual exterior edits applied.')
  }

  const handleCancelPending = () => {
    pendingAddRef.current?.fill(0)
    pendingRemoveRef.current?.fill(0)
    setHasPending(false)
    setMaskVersion((v) => v + 1)
  }

  const handleClearManual = () => {
    manualAddRef.current?.fill(0)
    manualRemoveRef.current?.fill(0)
    pendingAddRef.current?.fill(0)
    pendingRemoveRef.current?.fill(0)
    setHasPending(false)
    setMaskVersion((v) => v + 1)
    showToast('Manual exterior edits cleared.')
  }

  const handleResetAll = () => {
    setPreviewComboId(null)
    pushColors({})
    if (hasAnyPixel(manualAddRef.current) || hasAnyPixel(manualRemoveRef.current)) {
      if (window.confirm('Clear manual exterior brush edits as well?')) {
        handleClearManual()
      }
    }
  }

  const handleDownload = () => {
    const img = loadedImageRef.current
    if (!img || !building) return
    const exportCanvas = document.createElement('canvas')
    renderCombinedRoomCanvas(exportCanvas, img, {
      wallMask: surfaces[0]?.mask || null,
      wallLayers,
      ceilingMask: null,
      manualRemoveMask: manualRemoveRef.current,
      manualWallAddMask: manualAddRef.current,
      manualCeilingAddMask: null,
      pendingAddMask: null,
      pendingRemoveMask: null,
      maskWidth,
      maskHeight,
      wallColor: null,
      ceilingColor: null,
      paintStrength,
      useWall: true,
      useCeiling: false,
      showPendingOverlays: false,
      fullResolution: true,
    })
    const a = document.createElement('a')
    a.href = exportCanvas.toDataURL('image/png')
    a.download = `colorspace-exterior-${building.name.replace(/\.[^.]+$/, '')}.png`
    a.click()
    setDownloaded(true)
    setTimeout(() => setDownloaded(false), 2200)
  }

  // Before / After split dragging
  useEffect(() => {
    if (!isDraggingSplit) return
    const onMove = (e) => {
      const box = containerRef.current?.getBoundingClientRect()
      if (!box || !box.width) return
      const clientX = e.touches?.[0]?.clientX ?? e.clientX
      const pct = Math.max(4, Math.min(96, ((clientX - box.left) / box.width) * 100))
      setSplitPercent(pct)
    }
    const onUp = () => setIsDraggingSplit(false)
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('touchmove', onMove)
    window.addEventListener('touchend', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('touchmove', onMove)
      window.removeEventListener('touchend', onUp)
    }
  }, [isDraggingSplit])

  const activeSurfaceObj = surfaces.find((s) => s.id === activeSurfaceId) || surfaces[0] || null
  const activeColor = activeSurfaceObj ? renderedColors[activeSurfaceObj.id] || null : null

  return (
    <div className="flex flex-col gap-5">
      {/* Hidden Building Photo File Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          handleFileSelected(f)
        }}
      />

      {/* Exterior Surfaces Control Card (no indoor controls, no 3D controls) */}
      <section className="rounded-2xl border border-border-warm bg-surface px-4 py-3.5 shadow-sm sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div>
            <h2 className="font-display text-xs font-bold uppercase tracking-wider text-charcoal sm:text-sm">
              Exterior Surfaces · 2D Building Studio
            </h2>
            <p className="mt-0.5 text-xs text-charcoal-muted">
              {geminiInfo?.configured
                ? `Gemini (${geminiInfo.model}) + SegFormer exterior masking active`
                : building
                  ? 'Upload ready · click AI Generate to detect visible exterior surfaces'
                  : 'Upload a building photograph to start exterior paint visualization'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {surfaces.length > 0 && (
              <div className="inline-flex rounded-xl border border-border-warm bg-ivory p-0.5" role="tablist">
                {[
                  { id: 'individual', label: 'Individual' },
                  { id: 'all', label: 'All Exterior' },
                  { id: 'mixed', label: 'Mixed' },
                ].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    role="tab"
                    aria-selected={appMode === m.id}
                    onClick={() => setAppMode(m.id)}
                    className={`cursor-pointer rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                      appMode === m.id
                        ? 'bg-charcoal text-white'
                        : 'text-charcoal-muted hover:text-charcoal'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="cursor-pointer rounded-xl border border-border-warm bg-ivory px-3 py-1.5 text-xs font-semibold text-charcoal transition hover:border-sage"
            >
              {building ? 'Replace Building' : 'Upload Building'}
            </button>

            {building && (
              <button
                type="button"
                onClick={handleRemoveBuilding}
                className="cursor-pointer rounded-xl border border-border-warm bg-surface px-3 py-1.5 text-xs font-semibold text-charcoal-muted transition hover:text-red-600"
              >
                Remove
              </button>
            )}
          </div>
        </div>

        {/* Detected Exterior Surface Cards (dynamic, never invented) */}
        {analysisStatus === 'ready' && surfaces.length > 0 && (
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
            {surfaces.map((s) => {
              const isSelected = activeSurfaceId === s.id
              const col = renderedColors[s.id] || null
              const isLocked = Boolean(lockedIds[s.id])
              const inShuffle = shuffleSelectedIds.includes(s.id)
              return (
                <div
                  key={s.id}
                  onClick={() => setActiveSurfaceId(s.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      setActiveSurfaceId(s.id)
                    }
                  }}
                  className={`flex cursor-pointer flex-col justify-between rounded-xl border p-2.5 text-left transition ${
                    isSelected
                      ? 'border-sage bg-sage-soft/50 ring-1 ring-sage/35'
                      : 'border-border-warm bg-ivory/40 hover:border-sage/50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-1">
                    <span className="text-[11px] font-bold leading-tight text-charcoal">
                      {s.label}
                    </span>
                    <span className="shrink-0 rounded-full bg-sage-soft px-1.5 py-0.5 text-[9px] font-semibold text-sage-dark">
                      {s.coveragePercent}%
                    </span>
                  </div>

                  <div className="mt-2 flex items-center gap-1.5">
                    <span
                      className="h-5 w-5 shrink-0 rounded-md border border-black/15"
                      style={{ backgroundColor: col?.hex || '#EDEAE2' }}
                    />
                    <span className="truncate font-mono text-[10px] uppercase text-charcoal-muted">
                      {col?.hex || 'Original'}
                    </span>
                  </div>

                  <div className="mt-2 flex items-center justify-between gap-1 border-t border-border-warm/60 pt-1.5">
                    <label
                      className="flex cursor-pointer items-center gap-1 text-[9px] font-medium text-charcoal-muted"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        type="checkbox"
                        checked={inShuffle}
                        onChange={() => handleToggleShuffleSurface(s.id)}
                        className="h-3 w-3 accent-sage"
                      />
                      Shuffle
                    </label>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          handleToggleLock(s.id)
                        }}
                        title={isLocked ? 'Unlock color' : 'Lock color during shuffle'}
                        className={`cursor-pointer rounded px-1.5 py-0.5 text-[9px] font-semibold ${
                          isLocked
                            ? 'bg-charcoal text-white'
                            : 'border border-border-warm bg-surface text-charcoal-muted'
                        }`}
                      >
                        {isLocked ? 'Locked' : 'Lock'}
                      </button>
                      {col && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            handleResetSurfaceColor(s.id)
                          }}
                          title="Reset this surface color"
                          className="cursor-pointer rounded border border-border-warm bg-surface px-1 py-0.5 text-[9px] text-charcoal-muted hover:text-red-600"
                        >
                          ×
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}

        {protectedLabels.length > 0 && analysisStatus === 'ready' && (
          <p className="mt-2 text-[11px] text-charcoal-muted">
            Protected from paint: <span className="font-medium text-charcoal">{protectedLabels.slice(0, 10).join(', ')}</span>
          </p>
        )}
      </section>

      {/* Main Outdoor Workspace: Building Preview (Left) + Existing Paint Color Library (Right) */}
      <div className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_360px] xl:gap-6">
        <div className="flex min-w-0 flex-col gap-2.5">
          {/* Mode Switcher passed from App.jsx */}
          {modeSwitcher}

          {/* Building Preview Card */}
          <div className="overflow-hidden rounded-2xl border border-border-warm bg-surface shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-warm px-4 py-3 sm:px-5">
              <div className="min-w-0">
                <h3 className="truncate font-display text-sm font-semibold text-charcoal sm:text-base">
                  {building ? building.name : 'Outdoor Building Preview'}
                </h3>
                <p className="truncate text-xs text-charcoal-muted">
                  {previewCombo
                    ? `Previewing "${previewCombo.name}" — click Apply Colors to save`
                    : building
                      ? `${building.width} × ${building.height}px · 2D original preserved`
                      : 'JPG, JPEG, PNG or WEBP · up to 15 MB'}
                </p>
              </div>

              {Boolean(building?.src) && (
                <button
                  type="button"
                  disabled={analysisStatus === 'analyzing'}
                  onClick={handleRunAIGenerate}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-charcoal px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-sage-dark disabled:cursor-not-allowed disabled:opacity-55"
                >
                  {analysisStatus === 'analyzing' ? (
                    <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/35 border-t-white" />
                  ) : (
                    <svg className="h-3.5 w-3.5 text-sage-soft" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                      <path d="M12 3l1.9 5.8h6.1l-4.9 3.6 1.9 5.8-5-3.6-5 3.6 1.9-5.8L4 8.8h6.1z" />
                    </svg>
                  )}
                  {analysisStatus === 'analyzing'
                    ? 'Analyzing…'
                    : analysisStatus === 'ready'
                      ? 'Re-run AI Generate'
                      : 'AI Generate'}
                </button>
              )}
            </div>

            {/* Compact Manual Add / Protect Brush Bar */}
            {analysisStatus === 'ready' && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-warm bg-ivory/75 px-4 py-2 sm:px-5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setEditorOpen((v) => !v)}
                    className={`cursor-pointer rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                      editorOpen
                        ? 'border-charcoal bg-charcoal text-white'
                        : 'border-border-warm bg-surface text-charcoal hover:border-sage'
                    }`}
                  >
                    {editorOpen ? 'Close Brush' : 'Edit Exterior Mask'}
                  </button>
                  {editorOpen && (
                    <>
                      <button
                        type="button"
                        onClick={() => setEditMode('add')}
                        className={`cursor-pointer rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                          editMode === 'add' ? 'bg-emerald-600 text-white' : 'bg-surface text-charcoal border border-border-warm'
                        }`}
                      >
                        Add Color
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditMode('remove')}
                        className={`cursor-pointer rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                          editMode === 'remove' ? 'bg-red-600 text-white' : 'bg-surface text-charcoal border border-border-warm'
                        }`}
                      >
                        Protect / Remove
                      </button>
                      <div className="flex items-center gap-1 rounded-lg border border-border-warm bg-surface px-2 py-0.5 text-[11px]">
                        <button type="button" onClick={() => setBrushSize((b) => Math.max(6, b - 4))} className="cursor-pointer font-bold">−</button>
                        <input
                          type="range"
                          min="6"
                          max="72"
                          value={brushSize}
                          onChange={(e) => setBrushSize(Number(e.target.value))}
                          className="w-16 accent-sage"
                        />
                        <button type="button" onClick={() => setBrushSize((b) => Math.min(72, b + 4))} className="cursor-pointer font-bold">+</button>
                        <span className="font-mono text-[10px] text-charcoal-muted">{brushSize}px</span>
                      </div>
                    </>
                  )}
                </div>

                {editorOpen && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={!hasPending}
                      onClick={handleCancelPending}
                      className="cursor-pointer rounded-lg border border-border-warm bg-surface px-2.5 py-1 text-[11px] font-semibold text-charcoal-muted disabled:opacity-40"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={!hasPending}
                      onClick={handleSubmitPending}
                      className="cursor-pointer rounded-lg bg-sage px-2.5 py-1 text-[11px] font-semibold text-white disabled:opacity-40"
                    >
                      Submit
                    </button>
                    <button
                      type="button"
                      onClick={handleClearManual}
                      className="cursor-pointer rounded-lg border border-border-warm bg-surface px-2 py-1 text-[10px] text-charcoal-muted hover:text-red-600"
                    >
                      Clear Edits
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Image / Canvas Area */}
            <div
              ref={containerRef}
              className="relative flex min-h-[380px] w-full items-center justify-center bg-ivory-dark/60 lg:min-h-[480px]"
            >
              {!building ? (
                <div className="flex max-w-md flex-col items-center p-8 text-center">
                  <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-sage-soft text-sage-dark">
                    <svg className="h-7 w-7" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                      <path d="M3 10.5L12 3l9 7.5" />
                      <path d="M5 9.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.5" />
                    </svg>
                  </div>
                  <h4 className="font-display text-lg font-bold text-charcoal">
                    Upload a Building Photograph
                  </h4>
                  <p className="mt-1.5 text-xs leading-relaxed text-charcoal-muted">
                    Visualize exterior paint colors directly on your original building photo while keeping sky, glass, plants, vehicles, and people protected.
                  </p>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="mt-4 cursor-pointer rounded-xl bg-charcoal px-5 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-sage-dark"
                  >
                    Choose Building Image
                  </button>
                  {uploadError && (
                    <p className="mt-2 text-xs font-medium text-red-600">{uploadError}</p>
                  )}
                </div>
              ) : (
                <div className="relative flex w-full items-center justify-center overflow-hidden">
                  <canvas
                    ref={canvasRef}
                    onPointerDown={handleCanvasPointerDown}
                    onPointerMove={handleCanvasPointerMove}
                    onPointerUp={handleCanvasPointerUp}
                    onPointerCancel={handleCanvasPointerUp}
                    onPointerLeave={handleCanvasPointerUp}
                    className={`block max-h-[600px] w-full object-contain ${
                      editorOpen ? 'cursor-crosshair touch-none' : ''
                    }`}
                  />

                  {/* Before / After Comparison Slider */}
                  {showComparison && !editorOpen && !hasPending && hasAnyPaint && (
                    <>
                      <div
                        className="pointer-events-none absolute inset-0 overflow-hidden"
                        style={{ clipPath: `inset(0 ${100 - splitPercent}% 0 0)` }}
                      >
                        <img
                          src={building.src}
                          alt="Original building before painting"
                          className="h-full w-full object-contain"
                        />
                      </div>
                      <button
                        type="button"
                        aria-label="Drag Before and After slider"
                        onPointerDown={() => setIsDraggingSplit(true)}
                        onTouchStart={() => setIsDraggingSplit(true)}
                        className="absolute bottom-0 top-0 z-20 flex w-0.5 -translate-x-1/2 cursor-ew-resize touch-none items-center justify-center bg-white shadow"
                        style={{ left: `${splitPercent}%` }}
                      >
                        <span className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-white bg-charcoal text-xs font-bold text-white shadow-md">
                          ⇄
                        </span>
                      </button>
                    </>
                  )}

                  {/* Analyzing Overlay */}
                  {analysisStatus === 'analyzing' && (
                    <div className="absolute inset-x-4 bottom-4 z-20 rounded-xl border border-white/60 bg-white/92 p-3 shadow-lg backdrop-blur-sm">
                      <div className="flex items-center justify-between text-xs font-semibold text-charcoal">
                        <span>{analysisMessage || 'Analyzing exterior…'}</span>
                        <span className="font-mono text-sage-dark">{Math.round(analysisProgress)}%</span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-ivory-dark">
                        <div
                          className="h-full rounded-full bg-sage transition-all duration-300"
                          style={{ width: `${Math.min(100, Math.max(8, analysisProgress))}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {/* Error Overlay */}
                  {analysisStatus === 'error' && (
                    <div className="absolute inset-0 z-20 flex items-center justify-center bg-charcoal/35 p-6 backdrop-blur-[2px]">
                      <div className="max-w-sm rounded-2xl border border-amber-200 bg-white p-5 text-center shadow-xl">
                        <p className="text-sm font-semibold text-charcoal">Analysis could not complete</p>
                        <p className="mt-1 text-xs text-charcoal-muted">{analysisError}</p>
                        <button
                          type="button"
                          onClick={handleRunAIGenerate}
                          className="mt-3 cursor-pointer rounded-xl bg-charcoal px-4 py-2 text-xs font-semibold text-white"
                        >
                          Retry AI Generate
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {toast && (
              <div className="border-t border-sage/30 bg-sage-soft px-4 py-2 text-center text-xs font-semibold text-sage-dark">
                {toast}
              </div>
            )}

            <ControlsBar
              canUndo={historyIndex > 0}
              canRedo={historyIndex < history.length - 1}
              canReset={hasAnyPaint}
              showComparison={showComparison && hasAnyPaint && !editorOpen && !hasPending}
              hasColor={hasAnyPaint}
              downloaded={downloaded}
              onUndo={() => setHistoryIndex((i) => Math.max(0, i - 1))}
              onRedo={() => setHistoryIndex((i) => Math.min(history.length - 1, i + 1))}
              onReset={handleResetAll}
              onToggleComparison={() => setShowComparison((v) => !v)}
              onDownload={handleDownload}
            />
          </div>
        </div>

        {/* Reused Existing Paint Color Library (stacked swatch deck + floating pill) */}
        <ColorPalette
          activeTarget="wall"
          activeSurfaceName={activeSurfaceObj?.label || 'Exterior'}
          onChangeTarget={() => {}}
          wallColor={activeColor}
          ceilingColor={null}
          paintStrength={paintStrength}
          onChangePaintStrength={setPaintStrength}
          hasWallMask={surfaces.length > 0}
          hasCeilingMask={false}
          onSelectWallColor={handleSelectColor}
          onSelectCeilingColor={() => {}}
          disabled={analysisStatus !== 'ready' || surfaces.length === 0}
        />
      </div>

      {/* Phase 8 & 9: AI + Paint Color Library Shuffle Colors (EXACTLY 3 Combinations) */}
      <section className="rounded-2xl border border-border-warm bg-surface p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-display text-sm font-bold uppercase tracking-wider text-charcoal">
                Shuffle Colors
              </h3>
              <span className="rounded-full bg-sage-soft px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-sage-dark">
                {shuffleSource === 'gemini-ai'
                  ? 'Gemini AI + Paint Library'
                  : 'AI + Paint Library Ready'}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-charcoal-muted">
              Generates exactly 3 harmonious exterior combinations strictly from the ColorSpace Paint Library. Locked surfaces stay unchanged.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Exterior style preference"
              value={stylePref}
              onChange={(e) => setStylePref(e.target.value)}
              className="cursor-pointer rounded-xl border border-border-warm bg-ivory px-3 py-1.5 text-xs font-medium text-charcoal focus:border-sage focus:outline-none"
            >
              {OUTDOOR_STYLE_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  Style: {opt}
                </option>
              ))}
            </select>

            <div className="inline-flex rounded-xl border border-border-warm bg-ivory p-0.5">
              <button
                type="button"
                onClick={() => setShuffleScope('all')}
                className={`cursor-pointer rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                  shuffleScope === 'all' ? 'bg-charcoal text-white' : 'text-charcoal-muted'
                }`}
              >
                Shuffle All
              </button>
              <button
                type="button"
                onClick={() => setShuffleScope('selected')}
                className={`cursor-pointer rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                  shuffleScope === 'selected' ? 'bg-charcoal text-white' : 'text-charcoal-muted'
                }`}
              >
                Selected Only
              </button>
            </div>

            <button
              type="button"
              disabled={analysisStatus !== 'ready' || surfaces.length === 0 || shuffleLoading}
              onClick={() => handleGenerateShuffle()}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-charcoal px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-sage-dark disabled:cursor-not-allowed disabled:opacity-50"
            >
              {shuffleLoading ? 'Generating…' : combinations.length > 0 ? 'Shuffle Again' : 'Generate 3 Combinations'}
            </button>
          </div>
        </div>

        {/* Exactly 3 Combination Cards */}
        {combinations.length > 0 ? (
          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
            {combinations.slice(0, 3).map((combo) => {
              const isPreviewing = previewComboId === combo.id
              const isFav = favorites.some((f) => f.signature === combo.signature)
              return (
                <div
                  key={combo.id}
                  className={`flex flex-col justify-between rounded-2xl border p-3.5 transition ${
                    isPreviewing
                      ? 'border-sage bg-sage-soft/40 ring-2 ring-sage/35'
                      : 'border-border-warm bg-ivory/40 hover:border-sage/50'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h4 className="font-display text-sm font-bold text-charcoal">
                          {combo.name}
                        </h4>
                        <span className="text-[10px] font-semibold uppercase tracking-wide text-charcoal-muted">
                          {combo.style} · {combo.source === 'gemini-ai' ? 'Gemini AI' : 'Library Harmony'}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleToggleFavorite(combo)}
                        aria-label={isFav ? 'Remove favorite' : 'Save favorite'}
                        className={`cursor-pointer rounded-lg border px-2 py-0.5 text-[11px] font-semibold ${
                          isFav
                            ? 'border-amber-300 bg-amber-50 text-amber-700'
                            : 'border-border-warm bg-surface text-charcoal-muted'
                        }`}
                      >
                        {isFav ? '★ Saved' : '☆ Save'}
                      </button>
                    </div>

                    {/* Swatch strip */}
                    <div className="mt-2.5 flex h-8 w-full overflow-hidden rounded-lg border border-black/10">
                      {surfaces.map((s) => {
                        const c = combo.assignments[s.id]
                        return (
                          <span
                            key={s.id}
                            className="flex-1"
                            style={{ backgroundColor: c?.hex || '#EDEAE2' }}
                            title={`${s.label}: ${c?.name || 'Original'} (${c?.hex || '—'})`}
                          />
                        )
                      })}
                    </div>

                    {/* Per-surface assignments */}
                    <ul className="mt-2.5 space-y-1 text-[11px]">
                      {surfaces.map((s) => {
                        const c = combo.assignments[s.id]
                        return (
                          <li key={s.id} className="flex items-center justify-between gap-2">
                            <span className="truncate text-charcoal-muted">{s.label}</span>
                            <span className="inline-flex shrink-0 items-center gap-1.5 font-medium text-charcoal">
                              <span
                                className="h-3 w-3 rounded border border-black/15"
                                style={{ backgroundColor: c?.hex || '#EDEAE2' }}
                              />
                              {c?.name || 'Original'}
                              <span className="font-mono text-[10px] text-charcoal-muted">
                                {c?.hex || '—'}
                              </span>
                            </span>
                          </li>
                        )
                      })}
                    </ul>
                  </div>

                  <div className="mt-3 flex items-center gap-2 border-t border-border-warm/60 pt-2">
                    <button
                      type="button"
                      onClick={() => setPreviewComboId(isPreviewing ? null : combo.id)}
                      className={`min-h-[42px] flex-1 cursor-pointer rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                        isPreviewing
                          ? 'border-charcoal bg-charcoal text-white'
                          : 'border-border-warm bg-surface text-charcoal hover:border-sage'
                      }`}
                    >
                      {isPreviewing ? 'Previewing' : 'Preview'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleApplyCombo(combo)}
                      className="min-h-[42px] flex-1 cursor-pointer rounded-xl bg-sage px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-sage-dark"
                    >
                      Apply Colors
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        ) : (
          <div className="mt-3 rounded-xl border border-dashed border-border-warm bg-ivory/40 px-4 py-5 text-center text-xs text-charcoal-muted">
            {analysisStatus === 'ready'
              ? 'Click "Generate 3 Combinations" to create 3 harmonious exterior palettes for your building.'
              : 'Upload a building photo and run AI Generate first to enable smart exterior combinations.'}
          </div>
        )}
      </section>
    </div>
  )
}
