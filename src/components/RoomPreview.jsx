import { useCallback, useEffect, useRef, useState } from 'react'
import {
  renderCombinedRoomCanvas,
  renderTemporaryRedMaskOverlay,
} from '../utils/colorEngine'
import { ControlsBar } from './ControlsBar'
import { SurfaceUploadCard } from './SurfaceUploadCard'

const GRID_SIZES = [5, 7, 10, 12, 15, 20]

const TOOL_OPTIONS = [
  { id: 'brush', label: 'Free Brush' },
  { id: 'ellipse', label: 'Circle / Ellipse' },
  { id: 'rect', label: 'Rectangle' },
  { id: 'polygon', label: 'Polygon' },
]

function ToolIcon({ id, className = 'h-3.5 w-3.5' }) {
  if (id === 'ellipse') {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <ellipse cx="12" cy="12" rx="9" ry="7" />
      </svg>
    )
  }
  if (id === 'rect') {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <rect x="4" y="6" width="16" height="12" rx="1.5" />
      </svg>
    )
  }
  if (id === 'polygon') {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <polygon points="12 3 21 9 17.5 20 6.5 20 3 9 12 3" />
      </svg>
    )
  }
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M18 3a3 3 0 0 1 3 3L10 17l-4 1 1-4L18 3z" />
    </svg>
  )
}

export function RoomPreview({
  room,
  wallMask,
  wallLayers = null,
  detectedWalls = [],
  onSelectDetectedWall,
  ceilingMask,
  manualRemoveMask,
  manualWallAddMask,
  manualCeilingAddMask,
  pendingAddMask,
  pendingRemoveMask,
  maskVersion,
  hasPending,
  canUndoManual,
  canRedoManual,
  editorToast,
  maskWidth,
  maskHeight,
  tempProtectedMask,
  activeColorTarget = 'wall',
  onChangeColorTarget,
  focusedWallLabel = null,
  onExitSingleWall,
  wallColor,
  ceilingColor,
  paintStrength = 1.0,
  useWall = true,
  useCeiling = true,
  analysisStatus, // 'idle' | 'analyzing' | 'ready' | 'error'
  analysisMessage,
  analysisProgress,
  analysisError,
  canUndo,
  canRedo,
  onRunAIGenerate,
  onBeginPendingStroke,
  onPaintPendingPoint,
  onPaintPendingLine,
  onApplyPendingShape,
  onSubmitPending,
  onCancelPending,
  onUndoManual,
  onRedoManual,
  onClearManual,
  onUndo,
  onRedo,
  onReset,
  // Single upload slot integrated inside Normal Mode Main Image Card
  selectedSurfaceId = 'front',
  selectedSurfaceLabel = 'Front Wall',
  selectedSurfaceImage = null,
  selectedSurfaceMaterialMode = 'color',
  selectedSurfaceUnavailableNote = null,
  onUploadSurfaceImage,
  onRemoveSurfaceImage,
  onChangeMaterialMode,
}) {
  const containerRef = useRef(null)
  const canvasRef = useRef(null)
  const dropdownRef = useRef(null)
  const loadedImageRef = useRef(null)
  const isDrawingRef = useRef(false)
  const lastBrushPtRef = useRef(null)
  const shapeDragStartRef = useRef(null)

  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [showComparison, setShowComparison] = useState(true)
  const [splitPercent, setSplitPercent] = useState(50)
  const [isDraggingSplit, setIsDraggingSplit] = useState(false)
  const [downloaded, setDownloaded] = useState(false)
  const downloadTimerRef = useRef(null)

  // Manual Editor state
  const [editorOpen, setEditorOpen] = useState(false)
  const [activeTool, setActiveTool] = useState('brush') // 'brush' | 'ellipse' | 'rect' | 'polygon'
  const [toolMenuOpen, setToolMenuOpen] = useState(false)
  const [editMode, setEditMode] = useState('add') // 'add' (GREEN) | 'remove' (RED)
  const [brushSize, setBrushSize] = useState(22)
  const [zoom, setZoom] = useState(1)
  const [brushCursor, setBrushCursor] = useState(null)

  // Grid overlay state (default 7x7, never exported or included in Before/After)
  const [showGrid, setShowGrid] = useState(false)
  const [gridSize, setGridSize] = useState(7)

  // Unfinished shape / polygon preview state (cleared immediately upon closure!)
  const [polygonPts, setPolygonPts] = useState([])
  const [hoverMaskPt, setHoverMaskPt] = useState(null)
  const [dragShape, setDragShape] = useState(null) // { type: 'rect'|'ellipse', x0, y0, x1, y1 }
  const [imageBox, setImageBox] = useState(null) // { offsetX, offsetY, width, height } for exact grid alignment

  const hasWallPaint = Boolean(
    analysisStatus === 'ready' && useWall && (wallMask || manualWallAddMask) && wallColor?.hex,
  )
  const hasCeilingPaint = Boolean(
    analysisStatus === 'ready' &&
      useCeiling &&
      (ceilingMask || manualCeilingAddMask) &&
      ceilingColor?.hex,
  )
  const hasAnyPaint = hasWallPaint || hasCeilingPaint

  const latestRef = useRef({})
  latestRef.current = {
    wallMask,
    wallLayers,
    ceilingMask,
    manualRemoveMask,
    manualWallAddMask,
    manualCeilingAddMask,
    pendingAddMask,
    pendingRemoveMask,
    maskWidth,
    maskHeight,
    tempProtectedMask,
    wallColor,
    ceilingColor,
    paintStrength,
    editorOpen,
    useWall,
    useCeiling,
    showPendingOverlays: hasPending,
  }

  const paintCanvas = useCallback(() => {
    const img = loadedImageRef.current
    const canvas = canvasRef.current
    if (!img || !canvas) return

    const st = latestRef.current
    if (st.tempProtectedMask?.mask && st.tempProtectedMask.width && st.tempProtectedMask.height) {
      renderTemporaryRedMaskOverlay(
        canvas,
        img,
        st.tempProtectedMask.mask,
        st.tempProtectedMask.width,
        st.tempProtectedMask.height,
      )
      return
    }

    // While editing mask (or pending selections exist), show paint at 50% transparency (0.5 opacity)
    // so objects underneath are clearly visible. After Submit, restore full solid proper color.
    const effectiveStrength = st.editorOpen || st.showPendingOverlays ? 0.5 : st.paintStrength

    renderCombinedRoomCanvas(canvas, img, {
      wallMask: st.wallMask,
      wallLayers: st.wallLayers,
      ceilingMask: st.ceilingMask,
      manualRemoveMask: st.manualRemoveMask,
      manualWallAddMask: st.manualWallAddMask,
      manualCeilingAddMask: st.manualCeilingAddMask,
      pendingAddMask: st.pendingAddMask,
      pendingRemoveMask: st.pendingRemoveMask,
      maskWidth: st.maskWidth,
      maskHeight: st.maskHeight,
      wallColor: st.wallColor?.hex || null,
      ceilingColor: st.ceilingColor?.hex || null,
      paintStrength: effectiveStrength,
      useWall: st.useWall,
      useCeiling: st.useCeiling,
      showPendingOverlays: st.showPendingOverlays,
    })
  }, [])

  // Close tool dropdown when clicking outside
  useEffect(() => {
    if (!toolMenuOpen) return
    const onOutside = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setToolMenuOpen(false)
      }
    }
    window.addEventListener('mousedown', onOutside)
    return () => window.removeEventListener('mousedown', onOutside)
  }, [toolMenuOpen])

  // Compute exact rendered image rect inside canvas (object-fit: contain)
  const measureImageBox = useCallback(() => {
    const canvas = canvasRef.current
    const img = loadedImageRef.current
    if (!canvas || !img || !img.naturalWidth || !img.naturalHeight) return null
    const rect = canvas.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return null
    const imgAspect = img.naturalWidth / img.naturalHeight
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
    return {
      left: rect.left + offsetX,
      top: rect.top + offsetY,
      width: drawW,
      height: drawH,
      rectLeft: rect.left,
      rectTop: rect.top,
      offsetX,
      offsetY,
    }
  }, [])

  // Keep grid overlay synced with responsive resize and zoom changes
  useEffect(() => {
    const sync = () => {
      const box = measureImageBox()
      if (box) {
        setImageBox({
          offsetX: box.offsetX,
          offsetY: box.offsetY,
          width: box.width,
          height: box.height,
        })
      }
    }
    sync()
    window.addEventListener('resize', sync)
    return () => window.removeEventListener('resize', sync)
  }, [measureImageBox, zoom, isLoading, showGrid, editorOpen, room?.src])

  // Reset editor transient state when switching rooms
  useEffect(() => {
    setEditorOpen(false)
    setToolMenuOpen(false)
    setPolygonPts([])
    setHoverMaskPt(null)
    setDragShape(null)
    setZoom(1)
  }, [room?.src])

  // Clear unfinished shapes when switching tool or closing editor (preserves pending masks!)
  useEffect(() => {
    setPolygonPts([])
    setHoverMaskPt(null)
    setDragShape(null)
    shapeDragStartRef.current = null
    setBrushCursor(null)
  }, [activeTool, editorOpen])

  // Load original room image and keep it untouched
  useEffect(() => {
    if (!room?.src) return
    setIsLoading(true)
    setLoadError('')

    const img = new Image()
    if (!room.src.startsWith('blob:') && !room.src.startsWith('data:')) {
      img.crossOrigin = 'anonymous'
    }
    img.onload = () => {
      loadedImageRef.current = img
      paintCanvas()
      setIsLoading(false)
    }
    img.onerror = () => {
      loadedImageRef.current = null
      setLoadError('Unable to load room image. Please select another room or upload a photo.')
      setIsLoading(false)
    }
    img.src = room.src

    return () => {
      img.onload = null
      img.onerror = null
    }
  }, [room?.src, paintCanvas])

  useEffect(() => {
    paintCanvas()
  }, [
    tempProtectedMask,
    wallMask,
    wallLayers,
    ceilingMask,
    maskVersion,
    hasPending,
    editorOpen,
    maskWidth,
    maskHeight,
    wallColor?.hex,
    ceilingColor?.hex,
    paintStrength,
    useWall,
    useCeiling,
    paintCanvas,
  ])

  const updateSplitFromClientX = useCallback((clientX) => {
    const rect = containerRef.current?.getBoundingClientRect()
    if (!rect || rect.width === 0) return
    const next = ((clientX - rect.left) / rect.width) * 100
    setSplitPercent(Math.min(96, Math.max(4, next)))
  }, [])

  useEffect(() => {
    if (!isDraggingSplit) return
    const handleMove = (e) => {
      const clientX = e.touches ? e.touches[0].clientX : e.clientX
      updateSplitFromClientX(clientX)
    }
    const handleUp = () => setIsDraggingSplit(false)
    window.addEventListener('mousemove', handleMove)
    window.addEventListener('mouseup', handleUp)
    window.addEventListener('touchmove', handleMove, { passive: true })
    window.addEventListener('touchend', handleUp)
    return () => {
      window.removeEventListener('mousemove', handleMove)
      window.removeEventListener('mouseup', handleUp)
      window.removeEventListener('touchmove', handleMove)
      window.removeEventListener('touchend', handleUp)
    }
  }, [isDraggingSplit, updateSplitFromClientX])

  // Map pointer coordinates 1:1 to mask pixel coordinates at ANY zoom or aspect ratio
  const clientPointToMask = useCallback(
    (clientX, clientY) => {
      if (!maskWidth || !maskHeight) return null
      const box = measureImageBox()
      if (!box) return null
      const nx = (clientX - box.left) / box.width
      const ny = (clientY - box.top) / box.height
      if (nx < 0 || nx > 1 || ny < 0 || ny > 1) return null
      return {
        x: Math.round(nx * (maskWidth - 1)),
        y: Math.round(ny * (maskHeight - 1)),
        localX: clientX - box.rectLeft,
        localY: clientY - box.rectTop,
        diameterPx: Math.max(8, ((brushSize * 2) / maskWidth) * box.width),
      }
    },
    [maskWidth, maskHeight, brushSize, measureImageBox],
  )

  const maskPtToOverlayPx = useCallback(
    (pt) => {
      const box = measureImageBox()
      if (!box || !maskWidth || !maskHeight) return { x: 0, y: 0 }
      return {
        x: box.offsetX + (pt.x / (maskWidth - 1)) * box.width,
        y: box.offsetY + (pt.y / (maskHeight - 1)) * box.height,
      }
    },
    [measureImageBox, maskWidth, maskHeight],
  )

  // Close & convert unfinished polygon into a pending mask, immediately clearing all lines/markers
  const finishPolygon = useCallback(() => {
    if (polygonPts.length < 3) return
    onApplyPendingShape?.({ type: 'polygon', points: polygonPts }, editMode, activeColorTarget)
    setPolygonPts([])
    setHoverMaskPt(null)
  }, [polygonPts, editMode, activeColorTarget, onApplyPendingShape])

  // Also allow Enter to finish an active polygon (3+ pts) and Escape to cancel it
  useEffect(() => {
    if (!editorOpen || activeTool !== 'polygon') return
    const onKeyDown = (e) => {
      if (e.key === 'Enter' && polygonPts.length >= 3) {
        e.preventDefault()
        finishPolygon()
      } else if (e.key === 'Escape' && polygonPts.length > 0) {
        e.preventDefault()
        setPolygonPts([])
        setHoverMaskPt(null)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [editorOpen, activeTool, polygonPts.length, finishPolygon])

  const handleCancelAllPending = useCallback(() => {
    setPolygonPts([])
    setHoverMaskPt(null)
    setDragShape(null)
    shapeDragStartRef.current = null
    onCancelPending?.()
  }, [onCancelPending])

  const handleSubmitAllPending = useCallback(() => {
    // If user still has an unfinished 3+ vertex polygon, commit it cleanly first
    if (polygonPts.length >= 3) {
      onApplyPendingShape?.({ type: 'polygon', points: polygonPts }, editMode, activeColorTarget)
      setPolygonPts([])
      setHoverMaskPt(null)
    }
    onSubmitPending?.()
    // Exit edit mode on Submit so preview snaps right back to 100% solid proper color
    setEditorOpen(false)
  }, [polygonPts, editMode, activeColorTarget, onApplyPendingShape, onSubmitPending])

  const handlePointerDownCanvas = (e) => {
    if (!editorOpen || analysisStatus !== 'ready' || !maskWidth) {
      // Phase 3: Click directly on any detected wall in Normal Mode to select it
      if (!editorOpen && analysisStatus === 'ready' && maskWidth && detectedWalls.length > 0 && onSelectDetectedWall) {
        const pt = clientPointToMask(e.clientX, e.clientY)
        if (pt) {
          const idx = pt.y * maskWidth + pt.x
          const hitWall = detectedWalls.find((w) => w.mask && w.mask[idx] > 127)
          if (hitWall) {
            onSelectDetectedWall(hitWall.slotId || hitWall.id)
          }
        }
      }
      return
    }
    const pt = clientPointToMask(e.clientX, e.clientY)
    if (!pt) return

    if (activeTool === 'brush') {
      e.preventDefault()
      e.currentTarget.setPointerCapture?.(e.pointerId)
      isDrawingRef.current = true
      lastBrushPtRef.current = { x: pt.x, y: pt.y }
      setBrushCursor({ x: pt.localX, y: pt.localY, size: pt.diameterPx })
      onBeginPendingStroke?.()
      onPaintPendingPoint?.(pt.x, pt.y, brushSize, editMode, activeColorTarget)
      return
    }

    if (activeTool === 'rect' || activeTool === 'ellipse') {
      e.preventDefault()
      e.currentTarget.setPointerCapture?.(e.pointerId)
      shapeDragStartRef.current = { x: pt.x, y: pt.y }
      setDragShape({ type: activeTool, x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y })
      return
    }

    if (activeTool === 'polygon') {
      if (e.button !== 0 && e.pointerType === 'mouse') return
      e.preventDefault()
      // Only close polygon when the user actually clicks right on the starting point dot (<= 12px screen distance)
      if (polygonPts.length >= 3) {
        const box = measureImageBox()
        const first = polygonPts[0]
        if (box && maskWidth && maskHeight) {
          const firstScreenX = box.left + (first.x / (maskWidth - 1)) * box.width
          const firstScreenY = box.top + (first.y / (maskHeight - 1)) * box.height
          const screenDist = Math.hypot(e.clientX - firstScreenX, e.clientY - firstScreenY)
          if (screenDist <= 12) {
            finishPolygon()
            return
          }
        }
      }
      setPolygonPts((prev) => [...prev, { x: pt.x, y: pt.y }])
    }
  }

  const handlePointerMoveCanvas = (e) => {
    if (!editorOpen || analysisStatus !== 'ready' || !maskWidth) return
    const pt = clientPointToMask(e.clientX, e.clientY)
    if (!pt) {
      setBrushCursor(null)
      setHoverMaskPt(null)
      return
    }

    if (activeTool === 'brush') {
      setBrushCursor({ x: pt.localX, y: pt.localY, size: pt.diameterPx })
      if (!isDrawingRef.current) return
      const prev = lastBrushPtRef.current
      if (prev && onPaintPendingLine) {
        onPaintPendingLine(prev.x, prev.y, pt.x, pt.y, brushSize, editMode, activeColorTarget)
      } else {
        onPaintPendingPoint?.(pt.x, pt.y, brushSize, editMode, activeColorTarget)
      }
      lastBrushPtRef.current = { x: pt.x, y: pt.y }
      return
    }

    if ((activeTool === 'rect' || activeTool === 'ellipse') && shapeDragStartRef.current) {
      const start = shapeDragStartRef.current
      setDragShape({ type: activeTool, x0: start.x, y0: start.y, x1: pt.x, y1: pt.y })
      return
    }

    if (activeTool === 'polygon') {
      setHoverMaskPt({ x: pt.x, y: pt.y })
    }
  }

  const handlePointerUpCanvas = (e) => {
    if (e?.pointerId != null) {
      e.currentTarget?.releasePointerCapture?.(e.pointerId)
    }

    if (isDrawingRef.current) {
      isDrawingRef.current = false
      lastBrushPtRef.current = null
    }

    if (shapeDragStartRef.current && dragShape) {
      onApplyPendingShape?.(dragShape, editMode, activeColorTarget)
      shapeDragStartRef.current = null
      setDragShape(null)
    }
  }

  // Full original resolution PNG export (NEVER includes grid, red/green pending overlays, or polygon lines)
  const handleDownload = () => {
    const img = loadedImageRef.current
    if (!img) return
    try {
      const exportCanvas = document.createElement('canvas')
      renderCombinedRoomCanvas(exportCanvas, img, {
        wallMask,
        wallLayers,
        ceilingMask,
        manualRemoveMask,
        manualWallAddMask,
        manualCeilingAddMask,
        maskWidth,
        maskHeight,
        wallColor: wallColor?.hex || null,
        ceilingColor: ceilingColor?.hex || null,
        paintStrength,
        useWall,
        useCeiling,
        showPendingOverlays: false,
        fullResolution: true,
      })
      const safeRoom = (room?.name || 'room').toLowerCase().replace(/[^a-z0-9]+/g, '-')
      const dataUrl = exportCanvas.toDataURL('image/png')
      const link = document.createElement('a')
      link.download = `colorspace-${safeRoom}-${hasAnyPaint ? 'painted' : 'original'}.png`
      link.href = dataUrl
      link.click()
      setDownloaded(true)
      clearTimeout(downloadTimerRef.current)
      downloadTimerRef.current = setTimeout(() => setDownloaded(false), 2000)
    } catch {
      setLoadError('Could not export this image as PNG. Try uploading a local JPG, PNG, or WEBP file.')
    }
  }

  useEffect(() => () => clearTimeout(downloadTimerRef.current), [])

  const summaryParts = []
  if (hasWallPaint) summaryParts.push(`Wall: ${wallColor.name}`)
  if (hasCeilingPaint) summaryParts.push(`Ceiling: ${ceilingColor.name}`)

  const isAddMode = editMode === 'add'
  const overlayStroke = isAddMode ? '#16a34a' : '#dc2626'
  const overlayFill = isAddMode ? 'rgba(22, 163, 74, 0.28)' : 'rgba(220, 38, 38, 0.28)'
  const activeToolMeta = TOOL_OPTIONS.find((t) => t.id === activeTool) || TOOL_OPTIONS[0]

  const renderedPolyPts = polygonPts.map(maskPtToOverlayPx)
  const renderedHoverPt = hoverMaskPt ? maskPtToOverlayPx(hoverMaskPt) : null

  let renderedDragShape = null
  if (dragShape) {
    const p0 = maskPtToOverlayPx({ x: dragShape.x0, y: dragShape.y0 })
    const p1 = maskPtToOverlayPx({ x: dragShape.x1, y: dragShape.y1 })
    renderedDragShape = {
      type: dragShape.type,
      x: Math.min(p0.x, p1.x),
      y: Math.min(p0.y, p1.y),
      w: Math.abs(p1.x - p0.x),
      h: Math.abs(p1.y - p0.y),
    }
  }

  return (
    <div
      id="visualizer"
      className="scroll-mt-20 overflow-hidden rounded-2xl border border-border-warm bg-surface shadow-sm"
    >
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-warm px-4 py-3 sm:px-5">
        <div className="flex items-center gap-3 min-w-0">
          {focusedWallLabel && onExitSingleWall && (
            <button
              type="button"
              onClick={onExitSingleWall}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-xl border border-border-warm bg-ivory px-2.5 py-1.5 text-xs font-semibold text-charcoal transition hover:border-sage hover:bg-sage-soft/50"
            >
              <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <path d="M19 12H5M12 19l-7-7 7-7" />
              </svg>
              Back to Room
            </button>
          )}
          <div className="flex -space-x-1.5 shrink-0" aria-hidden="true">
            {hasWallPaint && (
              <span
                className="h-7 w-7 rounded-lg border-2 border-white shadow-sm"
                style={{ backgroundColor: wallColor.hex }}
              />
            )}
            {hasCeilingPaint && (
              <span
                className="h-7 w-7 rounded-lg border-2 border-white shadow-sm"
                style={{ backgroundColor: ceilingColor.hex }}
              />
            )}
            {!hasAnyPaint && (
              <span className="h-7 w-7 rounded-lg border border-black/10 bg-[#F4F1EA] shadow-inner" />
            )}
          </div>
          <div className="min-w-0">
            <h2 className="truncate font-display text-sm font-semibold text-charcoal sm:text-base">
              {focusedWallLabel ? `Editing: ${focusedWallLabel}` : room?.name || 'Room Preview'}
            </h2>
            <p className="truncate text-xs text-charcoal-muted">
              {summaryParts.length > 0
                ? summaryParts.join(' · ')
                : analysisStatus === 'analyzing'
                  ? analysisMessage || 'Analyzing room…'
                  : 'Original photograph'}
            </p>
          </div>
        </div>

        {Boolean(room?.src) && (
          <button
            type="button"
            disabled={analysisStatus === 'analyzing' || isLoading}
            onClick={onRunAIGenerate}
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

      {/* Compact Manual Mask Editor Toolbar */}
      {analysisStatus === 'ready' && (
        <div className="flex flex-col gap-2 border-b border-border-warm bg-ivory/75 px-4 py-2.5 sm:px-5">
          {/* Row 1: Toggle Editor, Add/Remove Modes, Tool Dropdown, Grid & Zoom */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {/* Activate / Close Manual Mask Editor */}
              <button
                type="button"
                onClick={() => setEditorOpen((o) => !o)}
                aria-pressed={editorOpen}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition ${
                  editorOpen
                    ? 'border-charcoal bg-charcoal text-white'
                    : 'border-border-warm bg-surface text-charcoal hover:border-sage/50'
                }`}
              >
                <ToolIcon id={activeTool} />
                {editorOpen ? 'Editing Mask' : 'Edit Mask'}
              </button>

              {/* Mode: Add Color (GREEN) / Remove Color (RED) */}
              {editorOpen && (
                <div className="inline-flex rounded-lg border border-border-warm bg-surface p-0.5">
                  <button
                    type="button"
                    onClick={() => setEditMode('add')}
                    aria-pressed={editMode === 'add'}
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                      editMode === 'add'
                        ? 'bg-emerald-600 text-white'
                        : 'text-charcoal-muted hover:text-charcoal'
                    }`}
                  >
                    <span
                      className={`h-2 w-2 rounded-full ${
                        editMode === 'add' ? 'bg-white' : 'bg-emerald-500'
                      }`}
                    />
                    Add Color ({activeColorTarget === 'ceiling' ? 'Ceiling' : 'Wall'})
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditMode('remove')}
                    aria-pressed={editMode === 'remove'}
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                      editMode === 'remove'
                        ? 'bg-red-600 text-white'
                        : 'text-charcoal-muted hover:text-charcoal'
                    }`}
                  >
                    <span
                      className={`h-2 w-2 rounded-full ${
                        editMode === 'remove' ? 'bg-white' : 'bg-red-500'
                      }`}
                    />
                    Remove
                  </button>
                </div>
              )}

              {/* Quick Wall / Ceiling target switch right inside editor so Add Color always hits the right surface */}
              {editorOpen && editMode === 'add' && onChangeColorTarget && (
                <div className="inline-flex rounded-lg border border-border-warm bg-surface p-0.5">
                  <button
                    type="button"
                    onClick={() => onChangeColorTarget('wall')}
                    className={`cursor-pointer rounded-md px-2 py-1 text-[10px] font-semibold transition ${
                      activeColorTarget === 'wall'
                        ? 'bg-charcoal text-white'
                        : 'text-charcoal-muted hover:text-charcoal'
                    }`}
                  >
                    Wall
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeColorTarget('ceiling')}
                    className={`cursor-pointer rounded-md px-2 py-1 text-[10px] font-semibold transition ${
                      activeColorTarget === 'ceiling'
                        ? 'bg-charcoal text-white'
                        : 'text-charcoal-muted hover:text-charcoal'
                    }`}
                  >
                    Ceiling
                  </button>
                </div>
              )}

              {/* Tool Dropdown (Free Brush / Circle-Ellipse / Rectangle / Polygon) */}
              {editorOpen && (
                <div ref={dropdownRef} className="relative">
                  <button
                    type="button"
                    onClick={() => setToolMenuOpen((o) => !o)}
                    aria-expanded={toolMenuOpen}
                    aria-haspopup="menu"
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border-warm bg-surface px-2.5 py-1.5 text-[11px] font-semibold text-charcoal shadow-2xs transition hover:border-sage/50"
                  >
                    <ToolIcon id={activeTool} />
                    <span>{activeToolMeta.label}</span>
                    <svg className="h-3 w-3 text-charcoal-muted" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                      <polyline points="6 9 12 15 18 9" />
                    </svg>
                  </button>

                  {toolMenuOpen && (
                    <div
                      role="menu"
                      className="absolute left-0 top-full z-40 mt-1 w-44 rounded-xl border border-border-warm bg-surface p-1 shadow-lg"
                    >
                      {TOOL_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setActiveTool(opt.id)
                            setToolMenuOpen(false)
                          }}
                          className={`flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition ${
                            activeTool === opt.id
                              ? 'bg-sage-soft text-sage-dark font-semibold'
                              : 'text-charcoal hover:bg-ivory'
                          }`}
                        >
                          <ToolIcon id={opt.id} className="h-4 w-4 shrink-0" />
                          <span>{opt.label}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Grid Overlay Toggle + Size Selector (5x5 .. 20x20, default 7x7) */}
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setShowGrid((g) => !g)}
                  aria-pressed={showGrid}
                  className={`inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition ${
                    showGrid
                      ? 'border-sage bg-sage-soft text-sage-dark'
                      : 'border-border-warm bg-surface text-charcoal-muted hover:text-charcoal'
                  }`}
                >
                  <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <rect x="3" y="3" width="18" height="18" rx="1" />
                    <path d="M3 9h18M3 15h18M9 3v18M15 3v18" />
                  </svg>
                  Grid
                </button>
                <select
                  aria-label="Grid size"
                  value={gridSize}
                  onChange={(e) => setGridSize(Number(e.target.value))}
                  className="cursor-pointer rounded-lg border border-border-warm bg-surface px-1.5 py-1.5 font-mono text-[10px] font-semibold text-charcoal focus:border-sage focus:outline-none"
                >
                  {GRID_SIZES.map((sz) => (
                    <option key={sz} value={sz}>
                      {sz}×{sz}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Zoom Controls (100%–800%) */}
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(1, z === 8 ? 4 : z === 4 ? 2 : 1))}
                disabled={zoom <= 1}
                aria-label="Zoom out"
                className="cursor-pointer rounded-lg border border-border-warm bg-surface px-2 py-1 text-[11px] font-semibold text-charcoal hover:border-sage/50 disabled:opacity-40"
              >
                −
              </button>
              {[1, 2, 4, 8].map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setZoom(lvl)}
                  aria-pressed={zoom === lvl}
                  className={`cursor-pointer rounded-lg border px-1.5 py-1 font-mono text-[10px] font-semibold transition ${
                    zoom === lvl
                      ? 'border-charcoal bg-charcoal text-white'
                      : 'border-border-warm bg-surface text-charcoal-muted hover:text-charcoal'
                  }`}
                >
                  {lvl * 100}%
                </button>
              ))}
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(8, z === 1 ? 2 : z === 2 ? 4 : 8))}
                disabled={zoom >= 8}
                aria-label="Zoom in"
                className="cursor-pointer rounded-lg border border-border-warm bg-surface px-2 py-1 text-[11px] font-semibold text-charcoal hover:border-sage/50 disabled:opacity-40"
              >
                +
              </button>
            </div>
          </div>

          {/* Row 2 (when editing or pending selections exist): Brush Size / Polygon Actions / Undo / Redo / Cancel / Submit */}
          {(editorOpen || hasPending || canUndoManual || canRedoManual) && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-warm/70 pt-2">
              <div className="flex flex-wrap items-center gap-2">
                {/* Free Brush Size: - / Slider / + */}
                {editorOpen && activeTool === 'brush' && (
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-medium text-charcoal-muted">Brush</span>
                    <button
                      type="button"
                      onClick={() => setBrushSize((s) => Math.max(4, s - 4))}
                      aria-label="Decrease brush size"
                      className="h-6 w-6 cursor-pointer rounded-md border border-border-warm bg-surface text-xs font-bold text-charcoal hover:border-sage/50"
                    >
                      −
                    </button>
                    <input
                      type="range"
                      min="4"
                      max="80"
                      value={brushSize}
                      onChange={(e) => setBrushSize(Number(e.target.value))}
                      className="w-20 accent-sage"
                    />
                    <button
                      type="button"
                      onClick={() => setBrushSize((s) => Math.min(80, s + 4))}
                      aria-label="Increase brush size"
                      className="h-6 w-6 cursor-pointer rounded-md border border-border-warm bg-surface text-xs font-bold text-charcoal hover:border-sage/50"
                    >
                      +
                    </button>
                    <span className="w-8 font-mono text-[10px] font-semibold text-charcoal">
                      {brushSize}px
                    </span>
                  </div>
                )}

                {/* Polygon Controls */}
                {editorOpen && activeTool === 'polygon' && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-charcoal-muted">
                      {polygonPts.length === 0
                        ? 'Click to start polygon'
                        : `${polygonPts.length} pt${polygonPts.length === 1 ? '' : 's'} (click 1st pt to close)`}
                    </span>
                    {polygonPts.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setPolygonPts((p) => p.slice(0, -1))}
                        className="cursor-pointer rounded-md border border-border-warm bg-surface px-2 py-1 text-[10px] font-semibold text-charcoal hover:border-sage/50"
                      >
                        Undo Pt
                      </button>
                    )}
                    {polygonPts.length >= 3 && (
                      <button
                        type="button"
                        onClick={finishPolygon}
                        className={`cursor-pointer rounded-md px-2.5 py-1 text-[10px] font-semibold text-white ${
                          isAddMode ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-red-600 hover:bg-red-700'
                        }`}
                      >
                        Finish Polygon
                      </button>
                    )}
                    {polygonPts.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setPolygonPts([])
                          setHoverMaskPt(null)
                        }}
                        className="cursor-pointer rounded-md border border-border-warm bg-surface px-2 py-1 text-[10px] font-medium text-charcoal-muted hover:text-charcoal"
                      >
                        Cancel Polygon
                      </button>
                    )}
                  </div>
                )}

                {editorOpen && (activeTool === 'rect' || activeTool === 'ellipse') && (
                  <span className="text-[11px] text-charcoal-muted">
                    Click &amp; drag to add a {activeTool === 'rect' ? 'rectangle' : 'circle / ellipse'} selection.
                  </span>
                )}
              </div>

              {/* Right: Undo / Redo / Clear / Cancel / Submit */}
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={!canUndoManual}
                  onClick={onUndoManual}
                  className="cursor-pointer rounded-lg border border-border-warm bg-surface px-2.5 py-1 text-[11px] font-semibold text-charcoal hover:border-sage/50 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Undo Edit
                </button>
                <button
                  type="button"
                  disabled={!canRedoManual}
                  onClick={onRedoManual}
                  className="cursor-pointer rounded-lg border border-border-warm bg-surface px-2.5 py-1 text-[11px] font-semibold text-charcoal hover:border-sage/50 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Redo Edit
                </button>
                <button
                  type="button"
                  disabled={!hasPending && polygonPts.length === 0}
                  onClick={handleCancelAllPending}
                  className="cursor-pointer rounded-lg border border-border-warm bg-surface px-2.5 py-1 text-[11px] font-semibold text-charcoal-muted hover:text-charcoal disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!hasPending && polygonPts.length < 3}
                  onClick={handleSubmitAllPending}
                  className="cursor-pointer rounded-lg bg-sage px-3 py-1 text-[11px] font-semibold text-white shadow-2xs transition hover:bg-sage-dark disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Submit
                </button>
                {canUndoManual && !hasPending && (
                  <button
                    type="button"
                    onClick={onClearManual}
                    className="cursor-pointer rounded-lg border border-border-warm bg-surface px-2 py-1 text-[10px] font-medium text-charcoal-muted hover:text-red-600"
                  >
                    Clear All
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Toast feedback banner */}
          {editorToast && (
            <div
              role="status"
              className={`rounded-lg px-3 py-1.5 text-[11px] font-semibold ${
                editorToast.type === 'success'
                  ? 'border border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border border-border-warm bg-white text-charcoal-muted'
              }`}
            >
              {editorToast.message}
            </div>
          )}
        </div>
      )}

      {/* Main Preview Stage */}
      <div
        ref={containerRef}
        className={`relative aspect-[4/3] w-full select-none bg-ivory-dark sm:aspect-[16/11] ${
          zoom > 1 ? 'overflow-auto' : 'overflow-hidden'
        }`}
      >
        <div
          className="relative h-full w-full origin-top-left"
          style={{
            width: `${zoom * 100}%`,
            height: `${zoom * 100}%`,
          }}
        >
          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDownCanvas}
            onPointerMove={handlePointerMoveCanvas}
            onPointerUp={handlePointerUpCanvas}
            onDoubleClick={() => {
              if (editorOpen && activeTool === 'polygon' && polygonPts.length >= 3) {
                finishPolygon()
              }
            }}
            onPointerLeave={(e) => {
              setBrushCursor(null)
              setHoverMaskPt(null)
              if (activeTool !== 'polygon') {
                handlePointerUpCanvas(e)
              }
            }}
            className={`h-full w-full transition-opacity duration-200 ${
              isLoading ? 'opacity-0' : 'opacity-100'
            } ${
              editorOpen && activeTool === 'brush'
                ? 'cursor-none touch-none'
                : editorOpen
                  ? 'cursor-crosshair touch-none'
                  : ''
            }`}
            style={{ width: '100%', height: '100%', objectFit: 'contain' }}
            aria-label={hasAnyPaint ? `${room?.name} painted preview` : `${room?.name} original preview`}
          />

          {/* Main Image Grid Overlay (never affects Before/After or exported PNG) */}
          {showGrid && imageBox && !isLoading && !loadError && (
            <svg
              aria-hidden="true"
              className="pointer-events-none absolute z-20"
              style={{
                left: imageBox.offsetX,
                top: imageBox.offsetY,
                width: imageBox.width,
                height: imageBox.height,
              }}
            >
              {Array.from({ length: gridSize - 1 }).map((_, idx) => {
                const pos = `${((idx + 1) / gridSize) * 100}%`
                return (
                  <g key={idx}>
                    <line x1={pos} y1="0" x2={pos} y2="100%" stroke="rgba(255,255,255,0.45)" strokeWidth="1" />
                    <line x1="0" y1={pos} x2="100%" y2={pos} stroke="rgba(255,255,255,0.45)" strokeWidth="1" />
                    <line x1={pos} y1="0" x2={pos} y2="100%" stroke="rgba(0,0,0,0.16)" strokeWidth="1" strokeDasharray="3 3" />
                    <line x1="0" y1={pos} x2="100%" y2={pos} stroke="rgba(0,0,0,0.16)" strokeWidth="1" strokeDasharray="3 3" />
                  </g>
                )
              })}
            </svg>
          )}

          {/* Live Brush Cursor Preview */}
          {editorOpen && activeTool === 'brush' && brushCursor && (
            <div
              aria-hidden="true"
              className={`pointer-events-none absolute z-30 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 shadow-sm ${
                isAddMode ? 'border-emerald-600 bg-emerald-500/20' : 'border-red-600 bg-red-500/20'
              }`}
              style={{
                left: brushCursor.x,
                top: brushCursor.y,
                width: brushCursor.size,
                height: brushCursor.size,
              }}
            />
          )}

          {/* Live Rectangle / Ellipse Drag Preview */}
          {editorOpen && renderedDragShape && (
            <svg aria-hidden="true" className="pointer-events-none absolute inset-0 z-30 h-full w-full">
              {renderedDragShape.type === 'rect' ? (
                <rect
                  x={renderedDragShape.x}
                  y={renderedDragShape.y}
                  width={renderedDragShape.w}
                  height={renderedDragShape.h}
                  fill={overlayFill}
                  stroke={overlayStroke}
                  strokeWidth="2"
                  strokeDasharray="6 4"
                />
              ) : (
                <ellipse
                  cx={renderedDragShape.x + renderedDragShape.w / 2}
                  cy={renderedDragShape.y + renderedDragShape.h / 2}
                  rx={renderedDragShape.w / 2}
                  ry={renderedDragShape.h / 2}
                  fill={overlayFill}
                  stroke={overlayStroke}
                  strokeWidth="2"
                  strokeDasharray="6 4"
                />
              )}
            </svg>
          )}

          {/* Live Multi-Point Polygon Drawing Overlay (disappears immediately when closed!) */}
          {editorOpen && activeTool === 'polygon' && renderedPolyPts.length > 0 && (
            <svg aria-hidden="true" className="pointer-events-none absolute inset-0 z-30 h-full w-full">
              {renderedPolyPts.length >= 3 && (
                <polygon
                  points={renderedPolyPts.map((p) => `${p.x},${p.y}`).join(' ')}
                  fill={overlayFill}
                  stroke={overlayStroke}
                  strokeWidth="2"
                  strokeLinejoin="round"
                />
              )}
              <polyline
                points={[...renderedPolyPts, ...(renderedHoverPt ? [renderedHoverPt] : [])]
                  .map((p) => `${p.x},${p.y}`)
                  .join(' ')}
                fill="none"
                stroke={overlayStroke}
                strokeWidth="2"
                strokeDasharray="6 4"
              />
              {renderedPolyPts.map((p, idx) => (
                <circle
                  key={idx}
                  cx={p.x}
                  cy={p.y}
                  r={idx === 0 ? 6.5 : 4.5}
                  fill={idx === 0 ? overlayStroke : '#ffffff'}
                  stroke={overlayStroke}
                  strokeWidth="2"
                />
              ))}
            </svg>
          )}

          {/* Before / After Slider (active when NOT editing or previewing pending overlays) */}
          {showComparison && !editorOpen && !hasPending && hasAnyPaint && !isLoading && !loadError && analysisStatus === 'ready' && (
            <>
              <div
                className="pointer-events-none absolute inset-0 overflow-hidden"
                style={{ clipPath: `inset(0 ${100 - splitPercent}% 0 0)` }}
              >
                <img
                  src={room.src}
                  alt={`Original ${room.name}`}
                  className="h-full w-full object-contain"
                  draggable={false}
                />
              </div>

              <div
                className="absolute inset-y-0 z-10 w-0.5 bg-white shadow-[0_0_8px_rgba(0,0,0,0.45)]"
                style={{ left: `${splitPercent}%` }}
              >
                <button
                  type="button"
                  role="slider"
                  aria-label="Drag to compare before and after"
                  aria-valuemin={4}
                  aria-valuemax={96}
                  aria-valuenow={Math.round(splitPercent)}
                  onMouseDown={() => setIsDraggingSplit(true)}
                  onTouchStart={() => setIsDraggingSplit(true)}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowLeft') setSplitPercent((p) => Math.max(4, p - 5))
                    if (e.key === 'ArrowRight') setSplitPercent((p) => Math.min(96, p + 5))
                  }}
                  className="flex h-10 w-10 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize items-center justify-center rounded-full border-2 border-white bg-charcoal/85 text-white shadow-lg transition hover:scale-105 hover:bg-sage focus:outline-none focus:ring-2 focus:ring-sage"
                  style={{ position: 'absolute', top: '50%', left: '50%' }}
                >
                  <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                    <path d="m9 18-6-6 6-6" />
                    <path d="m15 6 6 6-6 6" />
                  </svg>
                </button>
              </div>

              <div
                className="absolute inset-0 cursor-ew-resize"
                onMouseDown={(e) => {
                  updateSplitFromClientX(e.clientX)
                  setIsDraggingSplit(true)
                }}
                onTouchStart={(e) => {
                  if (e.touches?.[0]) {
                    updateSplitFromClientX(e.touches[0].clientX)
                  }
                  setIsDraggingSplit(true)
                }}
              />

              <span className="pointer-events-none absolute left-3 top-3 rounded-full bg-charcoal/70 px-2.5 py-1 text-[11px] font-semibold tracking-wide text-white backdrop-blur-xs">
                Before
              </span>
              <span className="pointer-events-none absolute right-3 top-3 rounded-full bg-sage-dark/85 px-2.5 py-1 text-[11px] font-semibold tracking-wide text-white backdrop-blur-xs">
                After
              </span>
            </>
          )}
        </div>

        {/* Temporary Processing Indicator DURING analysis only */}
        {analysisStatus === 'analyzing' && !isLoading && !loadError && (
          <div className="pointer-events-none absolute inset-x-4 bottom-4 z-20 mx-auto max-w-sm rounded-2xl border border-white/60 bg-white/92 p-3.5 shadow-lg backdrop-blur-md">
            <div className="flex items-center gap-2.5">
              <div className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-sage/30 border-t-sage" />
              <span className="truncate text-xs font-semibold text-charcoal">
                {analysisMessage || 'Analyzing room & protecting objects…'}
              </span>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-ivory-dark">
              <div
                className="h-full rounded-full bg-sage transition-all duration-300"
                style={{ width: `${Math.min(100, Math.max(10, analysisProgress ?? 35))}%` }}
              />
            </div>
          </div>
        )}

        {/* Error Overlay */}
        {analysisStatus === 'error' && !isLoading && !loadError && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-charcoal/35 p-6 backdrop-blur-[2px]">
            <div className="max-w-sm rounded-2xl border border-amber-200 bg-white p-5 text-center shadow-xl">
              <p className="text-sm font-semibold text-charcoal">Analysis could not complete</p>
              <p className="mt-1.5 text-xs leading-relaxed text-charcoal-muted">
                {analysisError || 'Please try again with a clearer interior photograph.'}
              </p>
              <button
                type="button"
                onClick={onRunAIGenerate}
                className="mt-3.5 inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-charcoal px-4 py-2 text-xs font-semibold text-white transition hover:bg-sage-dark"
              >
                Retry AI Generate
              </button>
            </div>
          </div>
        )}

        {/* Loading State */}
        {isLoading && !loadError && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-ivory-dark">
            <div className="h-7 w-7 animate-spin rounded-full border-2 border-sage/30 border-t-sage" />
            <span className="text-xs font-medium text-charcoal-muted">Loading room photo…</span>
          </div>
        )}

        {/* Load Error State */}
        {loadError && (
          <div className="absolute inset-0 flex items-center justify-center bg-ivory-dark p-6 text-center">
            <div className="max-w-sm rounded-xl border border-red-200 bg-white p-4 shadow-sm">
              <p className="text-sm font-medium text-red-700">{loadError}</p>
            </div>
          </div>
        )}
      </div>

      {/* Controls Bar */}
      <ControlsBar
        canUndo={canUndo}
        canRedo={canRedo}
        canReset={hasAnyPaint}
        showComparison={showComparison && !editorOpen && !hasPending}
        hasColor={hasAnyPaint && !editorOpen && !hasPending}
        downloaded={downloaded}
        onUndo={onUndo}
        onRedo={onRedo}
        onReset={onReset}
        onToggleComparison={() => setShowComparison((prev) => !prev)}
        onDownload={handleDownload}
      />

      {/* Normal Mode: EXACTLY ONE upload card inside Main Image Card for the selected surface */}
      <div className="border-t border-border-warm bg-surface px-4 py-3 sm:px-5">
        <SurfaceUploadCard
          surfaceId={selectedSurfaceId}
          label={selectedSurfaceLabel}
          imageInfo={selectedSurfaceImage}
          materialMode={selectedSurfaceMaterialMode}
          unavailableNote={selectedSurfaceUnavailableNote}
          onChangeMode={onChangeMaterialMode}
          onUpload={onUploadSurfaceImage}
          onRemove={onRemoveSurfaceImage}
        />
      </div>
    </div>
  )
}
