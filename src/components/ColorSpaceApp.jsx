'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Header } from './Header'
import { RoomSelector } from './RoomSelector'
import { RoomPreview } from './RoomPreview'
import { Room3DViewer } from './Room3DViewer'
import { WallColorStudio } from './WallColorStudio'
import { ColorPalette } from './ColorPalette'
import { OutdoorMode } from './OutdoorMode'
import { ROOMS } from '../data/rooms'
import { WALL_SLOTS } from '../data/walls'
import { DEFAULT_COLOR } from '../data/palettes'
import { analyzeRoomImage, clearAnalysisCacheForUrl } from '../utils/segmentationService'

const EMPTY_WALL_COLORS = { front: null, left: null, right: null, back: null }
const EMPTY_COLORS = { wallColor: null, ceilingColor: null, wallColors: EMPTY_WALL_COLORS }

function hasAnyMaskPixel(mask) {
  if (!mask) return false
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] > 0) return true
  }
  return false
}

export default function App() {
  const [activeRoom, setActiveRoom] = useState(ROOMS[0])
  const [uploadedRoom, setUploadedRoom] = useState(null)
  const fileInputRef = useRef(null)
  const analysisRequestRef = useRef(0)

  // Original AI masks (never mutated or destroyed by manual edits)
  const [analysisStatus, setAnalysisStatus] = useState('idle') // 'idle' | 'analyzing' | 'ready' | 'error'
  const [analysisMessage, setAnalysisMessage] = useState('')
  const [analysisProgress, setAnalysisProgress] = useState(0)
  const [analysisError, setAnalysisError] = useState('')
  const [wallMask, setWallMask] = useState(null)
  const [detectedWalls, setDetectedWalls] = useState([])
  const [ceilingMask, setCeilingMask] = useState(null)
  const [surfaces, setSurfaces] = useState([])
  const [selectedSurfaceIds, setSelectedSurfaceIds] = useState([])
  const [maskWidth, setMaskWidth] = useState(0)
  const [maskHeight, setMaskHeight] = useState(0)
  const [tempProtectedMask, setTempProtectedMask] = useState(null)

  // Multi-Wall Studio Navigation & Application Modes
  const [viewMode, setViewMode] = useState('normal') // 'normal' | '3d' | 'outdoor'
  const [applicationMode, setApplicationMode] = useState('individual') // 'individual' | 'all' | 'mixed'
  const [selectedStudioSurfaceId, setSelectedStudioSurfaceId] = useState('front') // 'front' | 'left' | 'right' | 'back' | 'ceiling'
  const [focusedWallId, setFocusedWallId] = useState(null) // null = full room, or wall slot id for Single Wall Editing

  // Independent per-surface reference/texture images (stored by stable surface ID)
  const [surfaceImages, setSurfaceImages] = useState({})
  // Per-surface material mode: 'color' (default, paint takes priority) | 'image' (uploaded texture)
  const [surfaceMaterialMode, setSurfaceMaterialMode] = useState({})
  const surfaceImagesRef = useRef({})
  surfaceImagesRef.current = surfaceImages

  useEffect(() => {
    return () => {
      for (const info of Object.values(surfaceImagesRef.current)) {
        if (info?.url) URL.revokeObjectURL(info.url)
      }
    }
  }, [])

  const handleUploadSurfaceImage = useCallback(
    (surfaceId, file) => {
      const objectUrl = URL.createObjectURL(file)
      setSurfaceImages((prev) => {
        const oldUrl = prev[surfaceId]?.url
        if (oldUrl) URL.revokeObjectURL(oldUrl)
        return {
          ...prev,
          [surfaceId]: { url: objectUrl, name: file.name },
        }
      })
      // Explicitly switch this surface to Image Texture Mode while preserving its paint color
      setSurfaceMaterialMode((prev) => ({ ...prev, [surfaceId]: 'image' }))

      // In Normal Mode, uploading on the active "Wall" card also displays the image
      // directly in the Main Image Card (RoomPreview) using its own object URL.
      if (viewMode === 'normal') {
        const roomUrl = URL.createObjectURL(file)
        const cleanName = file.name.replace(/\.[^.]+$/, '').slice(0, 28) || 'Uploaded Room'
        const newRoom = {
          id: `uploaded-${Date.now()}`,
          name: cleanName,
          subtitle: 'Custom photo',
          src: roomUrl,
        }
        setUploadedRoom(newRoom)
        setActiveRoom(newRoom)
      }
    },
    [viewMode],
  )

  const handleRemoveSurfaceImage = useCallback((surfaceId) => {
    setSurfaceImages((prev) => {
      const oldUrl = prev[surfaceId]?.url
      if (oldUrl) URL.revokeObjectURL(oldUrl)
      const next = { ...prev }
      delete next[surfaceId]
      return next
    })
    // Restore Paint Color Mode automatically when the image is removed
    setSurfaceMaterialMode((prev) => ({ ...prev, [surfaceId]: 'color' }))
  }, [])

  const handleSetSurfaceMaterialMode = useCallback((surfaceId, mode) => {
    setSurfaceMaterialMode((prev) => ({ ...prev, [surfaceId]: mode }))
  }, [])

  // Committed Manual Mask Layers (survive color changes; Undo/Redo supported)
  const manualRemoveRef = useRef(null)
  const manualWallAddRef = useRef(null)
  const manualCeilingAddRef = useRef(null)
  const manualUndoStackRef = useRef([])
  const manualRedoStackRef = useRef([])

  // Pending Selection Session Masks (GREEN Add / RED Remove — only applied on Submit!)
  const pendingWallAddRef = useRef(null)
  const pendingCeilingAddRef = useRef(null)
  const pendingRemoveRef = useRef(null)
  const pendingUndoStackRef = useRef([])
  const pendingRedoStackRef = useRef([])

  const [maskVersion, setMaskVersion] = useState(0)
  const [hasPending, setHasPending] = useState(false)
  const [canUndoManual, setCanUndoManual] = useState(false)
  const [canRedoManual, setCanRedoManual] = useState(false)
  const [editorToast, setEditorToast] = useState(null)
  const toastTimerRef = useRef(null)

  // Independent Wall & Ceiling color controls + Color Undo/Redo history
  const [activeColorTarget, setActiveColorTarget] = useState('wall') // 'wall' | 'ceiling'
  const [paintStrength, setPaintStrength] = useState(1.0)
  const [history, setHistory] = useState([EMPTY_COLORS])
  const [historyIndex, setHistoryIndex] = useState(0)

  const currentColors = history[historyIndex] ?? EMPTY_COLORS
  const wallColors = currentColors.wallColors ?? EMPTY_WALL_COLORS
  const activeWallSlot =
    selectedStudioSurfaceId !== 'ceiling' ? selectedStudioSurfaceId : 'front'
  const wallColor = wallColors[activeWallSlot] ?? currentColors.wallColor ?? null
  const ceilingColor = currentColors.ceilingColor ?? null
  const detectedWallIds = useMemo(
    () => detectedWalls.map((w) => w.slotId || w.id),
    [detectedWalls],
  )
  const canUndoColor = analysisStatus === 'ready' && historyIndex > 0
  const canRedoColor = analysisStatus === 'ready' && historyIndex < history.length - 1

  const showToast = useCallback((type, message) => {
    setEditorToast({ type, message })
    clearTimeout(toastTimerRef.current)
    toastTimerRef.current = setTimeout(() => setEditorToast(null), 2800)
  }, [])

  useEffect(() => () => clearTimeout(toastTimerRef.current), [])

  const syncPendingFlags = useCallback(() => {
    const anyPending =
      hasAnyMaskPixel(pendingWallAddRef.current) ||
      hasAnyMaskPixel(pendingCeilingAddRef.current) ||
      hasAnyMaskPixel(pendingRemoveRef.current)
    setHasPending(anyPending)
    if (anyPending) {
      setCanUndoManual(pendingUndoStackRef.current.length > 0)
      setCanRedoManual(pendingRedoStackRef.current.length > 0)
    } else {
      setCanUndoManual(manualUndoStackRef.current.length > 0)
      setCanRedoManual(manualRedoStackRef.current.length > 0)
    }
    setMaskVersion((v) => v + 1)
  }, [])

  const initManualBuffers = useCallback((size) => {
    manualRemoveRef.current = new Uint8Array(size)
    manualWallAddRef.current = new Uint8Array(size)
    manualCeilingAddRef.current = new Uint8Array(size)
    pendingWallAddRef.current = new Uint8Array(size)
    pendingCeilingAddRef.current = new Uint8Array(size)
    pendingRemoveRef.current = new Uint8Array(size)
    manualUndoStackRef.current = []
    manualRedoStackRef.current = []
    pendingUndoStackRef.current = []
    pendingRedoStackRef.current = []
    setHasPending(false)
    setCanUndoManual(false)
    setCanRedoManual(false)
    setMaskVersion((v) => v + 1)
  }, [])

  // Clean up object URL when replaced or unmounted
  useEffect(() => {
    return () => {
      if (uploadedRoom?.src) {
        clearAnalysisCacheForUrl(uploadedRoom.src)
        URL.revokeObjectURL(uploadedRoom.src)
      }
    }
  }, [uploadedRoom?.src])

  // Reset editor cleanly when changing room
  useEffect(() => {
    analysisRequestRef.current++
    setAnalysisStatus('idle')
    setAnalysisMessage('')
    setAnalysisProgress(0)
    setAnalysisError('')
    setWallMask(null)
    setDetectedWalls([])
    setCeilingMask(null)
    setSurfaces([])
    setSelectedSurfaceIds([])
    setFocusedWallId(null)
    setSelectedStudioSurfaceId('front')
    setMaskWidth(0)
    setMaskHeight(0)
    setTempProtectedMask(null)
    manualRemoveRef.current = null
    manualWallAddRef.current = null
    manualCeilingAddRef.current = null
    pendingWallAddRef.current = null
    pendingCeilingAddRef.current = null
    pendingRemoveRef.current = null
    manualUndoStackRef.current = []
    manualRedoStackRef.current = []
    pendingUndoStackRef.current = []
    pendingRedoStackRef.current = []
    setHasPending(false)
    setCanUndoManual(false)
    setCanRedoManual(false)
    setEditorToast(null)
    setActiveColorTarget('wall')
    setHistory([EMPTY_COLORS])
    setHistoryIndex(0)
  }, [activeRoom?.src])

  const handleRunAIGenerate = useCallback(async () => {
    if (!activeRoom?.src) return
    const reqId = ++analysisRequestRef.current
    setAnalysisStatus('analyzing')
    setAnalysisError('')
    setAnalysisMessage('Starting AI room analysis…')
    setAnalysisProgress(10)
    setTempProtectedMask(null)

    try {
      const result = await analyzeRoomImage(activeRoom.src, {
        force: analysisStatus === 'ready' || analysisStatus === 'error',
        onProgress: ({ message, progress }) => {
          if (reqId !== analysisRequestRef.current) return
          if (message) setAnalysisMessage(message)
          if (typeof progress === 'number') setAnalysisProgress(progress)
        },
        onPreviewProtectedMask: (mask, width, height) => {
          if (reqId !== analysisRequestRef.current) return
          if (mask && width && height) {
            setTempProtectedMask({ mask, width, height })
          } else {
            setTempProtectedMask(null)
          }
        },
      })

      if (reqId !== analysisRequestRef.current) return

      setTempProtectedMask(null)
      setWallMask(result.wallMask || null)
      const walls = result.detectedWalls || []
      setDetectedWalls(walls)
      setCeilingMask(result.ceilingMask || null)
      const detectedSurfaces = result.surfaces || []
      setSurfaces(detectedSurfaces)
      setSelectedSurfaceIds(detectedSurfaces.map((s) => s.id))
      setSelectedStudioSurfaceId(walls[0]?.slotId || walls[0]?.id || 'front')
      setFocusedWallId(null)
      setMaskWidth(result.maskWidth)
      setMaskHeight(result.maskHeight)
      initManualBuffers(result.maskWidth * result.maskHeight)

      setAnalysisStatus('ready')
      setAnalysisProgress(100)

      const defaultWallMap = { ...EMPTY_WALL_COLORS }
      if (result.wallMask) {
        const seedColor = wallColor || DEFAULT_COLOR
        for (const w of walls) {
          const slotKey = w.slotId || w.id
          defaultWallMap[slotKey] = wallColors[slotKey] || seedColor
        }
        if (walls.length === 0) defaultWallMap.front = seedColor
      }
      setHistory([
        EMPTY_COLORS,
        {
          wallColor: result.wallMask ? wallColor || DEFAULT_COLOR : null,
          wallColors: defaultWallMap,
          ceilingColor: ceilingColor || null,
        },
      ])
      setHistoryIndex(1)
    } catch (err) {
      if (reqId !== analysisRequestRef.current) return
      setTempProtectedMask(null)
      setAnalysisStatus('error')
      setAnalysisError(
        err?.message || 'AI segmentation failed. Please verify your connection and retry.',
      )
    }
  }, [activeRoom?.src, analysisStatus, wallColor, ceilingColor, initManualBuffers])

  // Snapshot pending buffers before each pending edit (brush stroke / shape / polygon)
  const pushPendingSnapshot = useCallback(() => {
    if (!pendingWallAddRef.current || !pendingCeilingAddRef.current || !pendingRemoveRef.current) return
    pendingUndoStackRef.current.push({
      wallAdd: new Uint8Array(pendingWallAddRef.current),
      ceilingAdd: new Uint8Array(pendingCeilingAddRef.current),
      remove: new Uint8Array(pendingRemoveRef.current),
    })
    if (pendingUndoStackRef.current.length > 20) pendingUndoStackRef.current.shift()
    pendingRedoStackRef.current = []
  }, [])

  const applyPendingCircle = useCallback(
    (cx, cy, radius, mode, target) => {
      const pWall = pendingWallAddRef.current
      const pCeil = pendingCeilingAddRef.current
      const pRem = pendingRemoveRef.current
      if (!pWall || !pCeil || !pRem || !maskWidth || !maskHeight) return false

      const r = Math.max(2, Math.round(radius))
      const rSq = r * r
      const x0 = Math.max(0, cx - r)
      const x1 = Math.min(maskWidth - 1, cx + r)
      const y0 = Math.max(0, cy - r)
      const y1 = Math.min(maskHeight - 1, cy + r)
      const activeAdd = target === 'ceiling' ? pCeil : pWall

      let changed = false
      for (let y = y0; y <= y1; y++) {
        const dy = y - cy
        const row = y * maskWidth
        for (let x = x0; x <= x1; x++) {
          const dx = x - cx
          if (dx * dx + dy * dy > rSq) continue
          const idx = row + x
          if (mode === 'add') {
            if (activeAdd[idx] !== 255) {
              activeAdd[idx] = 255
              changed = true
            }
          } else {
            if (pRem[idx] !== 255) {
              pRem[idx] = 255
              changed = true
            }
          }
        }
      }
      return changed
    },
    [maskWidth, maskHeight],
  )

  const handleBeginPendingStroke = useCallback(() => {
    pushPendingSnapshot()
  }, [pushPendingSnapshot])

  const handlePaintPendingPoint = useCallback(
    (cx, cy, radius, mode, target) => {
      if (applyPendingCircle(cx, cy, radius, mode, target)) {
        syncPendingFlags()
      }
    },
    [applyPendingCircle, syncPendingFlags],
  )

  const handlePaintPendingLine = useCallback(
    (x0, y0, x1, y1, radius, mode, target) => {
      const r = Math.max(2, Math.round(radius))
      const dx = x1 - x0
      const dy = y1 - y0
      const dist = Math.hypot(dx, dy)
      const step = Math.max(1, r * 0.35)
      const steps = Math.max(1, Math.ceil(dist / step))
      let changed = false

      for (let s = 0; s <= steps; s++) {
        const t = s / steps
        const cx = Math.round(x0 + dx * t)
        const cy = Math.round(y0 + dy * t)
        if (applyPendingCircle(cx, cy, r, mode, target)) {
          changed = true
        }
      }
      if (changed) syncPendingFlags()
    },
    [applyPendingCircle, syncPendingFlags],
  )

  // Rasterize any closed shape (polygon, rect, ellipse) into PENDING mask buffers
  const handleApplyPendingShape = useCallback(
    (shape, mode, target) => {
      const pWall = pendingWallAddRef.current
      const pCeil = pendingCeilingAddRef.current
      const pRem = pendingRemoveRef.current
      if (!pWall || !pCeil || !pRem || !maskWidth || !maskHeight) return

      pushPendingSnapshot()

      const off = document.createElement('canvas')
      off.width = maskWidth
      off.height = maskHeight
      const ctx = off.getContext('2d', { willReadFrequently: true })
      ctx.fillStyle = '#000'
      ctx.fillRect(0, 0, maskWidth, maskHeight)
      ctx.fillStyle = '#fff'
      ctx.beginPath()

      if (shape.type === 'polygon' && shape.points?.length >= 3) {
        ctx.moveTo(shape.points[0].x, shape.points[0].y)
        for (let i = 1; i < shape.points.length; i++) {
          ctx.lineTo(shape.points[i].x, shape.points[i].y)
        }
        ctx.closePath()
      } else if (shape.type === 'rect') {
        const x = Math.min(shape.x0, shape.x1)
        const y = Math.min(shape.y0, shape.y1)
        const w = Math.abs(shape.x1 - shape.x0)
        const h = Math.abs(shape.y1 - shape.y0)
        if (w < 2 || h < 2) return
        ctx.rect(x, y, w, h)
      } else if (shape.type === 'ellipse') {
        const cx = (shape.x0 + shape.x1) / 2
        const cy = (shape.y0 + shape.y1) / 2
        const rx = Math.abs(shape.x1 - shape.x0) / 2
        const ry = Math.abs(shape.y1 - shape.y0) / 2
        if (rx < 2 || ry < 2) return
        ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2)
      } else {
        return
      }

      ctx.fill()
      const data = ctx.getImageData(0, 0, maskWidth, maskHeight).data
      const activeAdd = target === 'ceiling' ? pCeil : pWall
      const total = maskWidth * maskHeight

      for (let i = 0; i < total; i++) {
        if (data[i * 4] <= 127) continue
        if (mode === 'add') {
          activeAdd[i] = 255
        } else {
          pRem[i] = 255
        }
      }
      syncPendingFlags()
    },
    [maskWidth, maskHeight, pushPendingSnapshot, syncPendingFlags],
  )

  // Commit ALL pending GREEN Add & RED Remove selections into the manual mask layers.
  // Remove/Protect strictly takes priority over Add when masks overlap.
  const handleSubmitPending = useCallback(() => {
    const pWall = pendingWallAddRef.current
    const pCeil = pendingCeilingAddRef.current
    const pRem = pendingRemoveRef.current
    const mWall = manualWallAddRef.current
    const mCeil = manualCeilingAddRef.current
    const mRem = manualRemoveRef.current
    if (!pWall || !pCeil || !pRem || !mWall || !mCeil || !mRem) return

    const hasAdd = hasAnyMaskPixel(pWall) || hasAnyMaskPixel(pCeil)
    const hasRem = hasAnyMaskPixel(pRem)
    if (!hasAdd && !hasRem) {
      showToast('info', 'No pending selections to apply.')
      return
    }

    // Save committed manual snapshot for Undo / Redo
    manualUndoStackRef.current.push({
      wallAdd: new Uint8Array(mWall),
      ceilingAdd: new Uint8Array(mCeil),
      remove: new Uint8Array(mRem),
    })
    if (manualUndoStackRef.current.length > 20) manualUndoStackRef.current.shift()
    manualRedoStackRef.current = []

    let addedWall = false
    let addedCeil = false
    const total = mWall.length
    for (let i = 0; i < total; i++) {
      if (pRem[i] > 0) {
        // Remove/Protect ALWAYS takes priority over Add
        mRem[i] = 255
        mWall[i] = 0
        mCeil[i] = 0
      } else {
        if (pWall[i] > 0) {
          mWall[i] = 255
          mRem[i] = 0
          addedWall = true
        }
        if (pCeil[i] > 0) {
          mCeil[i] = 255
          mRem[i] = 0
          addedCeil = true
        }
      }
    }

    // Ensure the surface actually has a visible color when submitting Add Color
    if (addedWall && !wallColor) {
      setHistory((prev) => {
        const next = prev.slice(0, historyIndex + 1)
        next.push({ ...(prev[historyIndex] ?? EMPTY_COLORS), wallColor: DEFAULT_COLOR })
        setHistoryIndex(next.length - 1)
        return next
      })
    }
    if (addedCeil && !ceilingColor) {
      setHistory((prev) => {
        const next = prev.slice(0, historyIndex + 1)
        next.push({
          ...(prev[historyIndex] ?? EMPTY_COLORS),
          ceilingColor: wallColor || DEFAULT_COLOR,
        })
        setHistoryIndex(next.length - 1)
        return next
      })
    }
    if (addedWall && !selectedSurfaceIds.includes('wall')) {
      setSelectedSurfaceIds((prev) => [...prev, 'wall'])
    }
    if (addedCeil && !selectedSurfaceIds.includes('ceiling')) {
      setSelectedSurfaceIds((prev) => [...prev, 'ceiling'])
    }

    // Clear pending GREEN/RED overlays while keeping committed edits
    pWall.fill(0)
    pCeil.fill(0)
    pRem.fill(0)
    pendingUndoStackRef.current = []
    pendingRedoStackRef.current = []
    syncPendingFlags()

    showToast('success', 'Edits applied! Preview updated with your paint selection.')
  }, [historyIndex, selectedSurfaceIds, showToast, syncPendingFlags, wallColor, ceilingColor])

  // Discard ALL pending selections without touching committed edits or AI masks
  const handleCancelPending = useCallback(() => {
    if (!pendingWallAddRef.current || !pendingCeilingAddRef.current || !pendingRemoveRef.current) return
    pendingWallAddRef.current.fill(0)
    pendingCeilingAddRef.current.fill(0)
    pendingRemoveRef.current.fill(0)
    pendingUndoStackRef.current = []
    pendingRedoStackRef.current = []
    syncPendingFlags()
    showToast('info', 'Pending selections discarded.')
  }, [showToast, syncPendingFlags])

  const handleUndoManual = useCallback(() => {
    if (pendingUndoStackRef.current.length > 0 && (hasPending || pendingUndoStackRef.current.length > 0)) {
      pendingRedoStackRef.current.push({
        wallAdd: new Uint8Array(pendingWallAddRef.current),
        ceilingAdd: new Uint8Array(pendingCeilingAddRef.current),
        remove: new Uint8Array(pendingRemoveRef.current),
      })
      const prev = pendingUndoStackRef.current.pop()
      pendingWallAddRef.current = prev.wallAdd
      pendingCeilingAddRef.current = prev.ceilingAdd
      pendingRemoveRef.current = prev.remove
      syncPendingFlags()
      return
    }
    const prevCommitted = manualUndoStackRef.current.pop()
    if (prevCommitted) {
      manualRedoStackRef.current.push({
        wallAdd: new Uint8Array(manualWallAddRef.current),
        ceilingAdd: new Uint8Array(manualCeilingAddRef.current),
        remove: new Uint8Array(manualRemoveRef.current),
      })
      manualWallAddRef.current = prevCommitted.wallAdd
      manualCeilingAddRef.current = prevCommitted.ceilingAdd
      manualRemoveRef.current = prevCommitted.remove
      syncPendingFlags()
    }
  }, [hasPending, syncPendingFlags])

  const handleRedoManual = useCallback(() => {
    if (hasPending && pendingRedoStackRef.current.length > 0) {
      pendingUndoStackRef.current.push({
        wallAdd: new Uint8Array(pendingWallAddRef.current),
        ceilingAdd: new Uint8Array(pendingCeilingAddRef.current),
        remove: new Uint8Array(pendingRemoveRef.current),
      })
      const next = pendingRedoStackRef.current.pop()
      pendingWallAddRef.current = next.wallAdd
      pendingCeilingAddRef.current = next.ceilingAdd
      pendingRemoveRef.current = next.remove
      syncPendingFlags()
      return
    }
    const nextCommitted = manualRedoStackRef.current.pop()
    if (nextCommitted) {
      manualUndoStackRef.current.push({
        wallAdd: new Uint8Array(manualWallAddRef.current),
        ceilingAdd: new Uint8Array(manualCeilingAddRef.current),
        remove: new Uint8Array(manualRemoveRef.current),
      })
      manualWallAddRef.current = nextCommitted.wallAdd
      manualCeilingAddRef.current = nextCommitted.ceilingAdd
      manualRemoveRef.current = nextCommitted.remove
      syncPendingFlags()
    }
  }, [hasPending, syncPendingFlags])

  const handleClearManual = useCallback(() => {
    if (!manualRemoveRef.current || !manualWallAddRef.current || !manualCeilingAddRef.current) return
    manualUndoStackRef.current.push({
      wallAdd: new Uint8Array(manualWallAddRef.current),
      ceilingAdd: new Uint8Array(manualCeilingAddRef.current),
      remove: new Uint8Array(manualRemoveRef.current),
    })
    manualRemoveRef.current.fill(0)
    manualWallAddRef.current.fill(0)
    manualCeilingAddRef.current.fill(0)
    pendingWallAddRef.current?.fill(0)
    pendingCeilingAddRef.current?.fill(0)
    pendingRemoveRef.current?.fill(0)
    pendingUndoStackRef.current = []
    pendingRedoStackRef.current = []
    syncPendingFlags()
    showToast('info', 'Manual edits cleared. Original AI masks preserved.')
  }, [showToast, syncPendingFlags])

  // Combined pending GREEN mask for preview (active target + other target)
  const combinedPendingAddMask = useMemo(() => {
    const pW = pendingWallAddRef.current
    const pC = pendingCeilingAddRef.current
    if (!pW && !pC) return null
    if (pW && !pC) return pW
    if (pC && !pW) return pC
    const out = new Uint8Array(pW.length)
    for (let i = 0; i < out.length; i++) {
      out[i] = pW[i] > 0 || pC[i] > 0 ? 255 : 0
    }
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [maskVersion])

  const handleSelectRoom = (room) => setActiveRoom(room)

  const handleUploadPhoto = (file) => {
    const objectUrl = URL.createObjectURL(file)
    const cleanName = file.name.replace(/\.[^.]+$/, '').slice(0, 28) || 'Uploaded Room'
    const newRoom = {
      id: `uploaded-${Date.now()}`,
      name: cleanName,
      subtitle: 'Custom photo',
      src: objectUrl,
    }
    setUploadedRoom(newRoom)
    setActiveRoom(newRoom)
  }

  const handleSelectWallColor = (color) => {
    if (viewMode === 'outdoor') return
    if (analysisStatus !== 'ready' && viewMode !== '3d') return
    const current = history[historyIndex] ?? EMPTY_COLORS
    const prevMap = current.wallColors ?? EMPTY_WALL_COLORS
    const nextMap = { ...prevMap }

    if (applicationMode === 'all') {
      // Apply the exact same HEX color to EVERY wall slot AND every detected wall ID
      // while leaving ceiling color and ceiling material mode completely untouched.
      const allWallIds = new Set(WALL_SLOTS.map((s) => s.id))
      for (const w of detectedWalls) {
        if (w.slotId) allWallIds.add(w.slotId)
        if (w.id) allWallIds.add(w.id)
      }
      for (const id of allWallIds) {
        nextMap[id] = color
      }
      setSurfaceMaterialMode((prev) => {
        const nextModes = { ...prev }
        for (const id of allWallIds) {
          nextModes[id] = 'color'
        }
        return nextModes
      })
      if (focusedWallId) setFocusedWallId(null)
    } else {
      const targetId = focusedWallId || activeWallSlot || 'front'
      nextMap[targetId] = color
      // Selecting a paint color switches ONLY this wall to Paint Color Mode (keeps uploaded image saved)
      setSurfaceMaterialMode((prev) => ({ ...prev, [targetId]: 'color' }))
    }

    const nextHistory = history.slice(0, historyIndex + 1)
    nextHistory.push({ ...current, wallColor: color, wallColors: nextMap })
    setHistory(nextHistory)
    setHistoryIndex(nextHistory.length - 1)
    if (!selectedSurfaceIds.includes('wall')) {
      setSelectedSurfaceIds((prev) => [...prev, 'wall'])
    }
  }

  const handleSelectCeilingColor = (color) => {
    if (analysisStatus !== 'ready' && viewMode !== '3d') return
    const current = history[historyIndex] ?? EMPTY_COLORS
    if (current.ceilingColor?.hex?.toUpperCase() === color.hex.toUpperCase()) {
      setSurfaceMaterialMode((prev) => ({ ...prev, ceiling: 'color' }))
      return
    }
    const nextHistory = history.slice(0, historyIndex + 1)
    nextHistory.push({ ...current, ceilingColor: color })
    setHistory(nextHistory)
    setHistoryIndex(nextHistory.length - 1)
    setSurfaceMaterialMode((prev) => ({ ...prev, ceiling: 'color' }))
    if (!selectedSurfaceIds.includes('ceiling')) {
      setSelectedSurfaceIds((prev) => [...prev, 'ceiling'])
    }
  }

  const handleUndoColor = () => {
    if (canUndoColor) setHistoryIndex((i) => i - 1)
  }

  const handleRedoColor = () => {
    if (canRedoColor) setHistoryIndex((i) => i + 1)
  }

  const handleResetColors = () => {
    if (analysisStatus !== 'ready') return
    const current = history[historyIndex] ?? EMPTY_COLORS
    if (!current.wallColor && !current.ceilingColor) return
    const nextHistory = history.slice(0, historyIndex + 1)
    nextHistory.push(EMPTY_COLORS)
    setHistory(nextHistory)
    setHistoryIndex(nextHistory.length - 1)
  }

  const handleToggleSurface = (surfaceId) => {
    setSelectedSurfaceIds((prev) =>
      prev.includes(surfaceId) ? prev.filter((id) => id !== surfaceId) : [...prev, surfaceId],
    )
  }

  const handleSelectAllWalls = () => {
    const wallIds = surfaces.filter((s) => s.type === 'wall').map((s) => s.id)
    const allSelected = wallIds.every((id) => selectedSurfaceIds.includes(id))
    setSelectedSurfaceIds((prev) =>
      allSelected ? prev.filter((id) => !wallIds.includes(id)) : [...new Set([...prev, ...wallIds])],
    )
  }

  const handleToggleCeiling = () => {
    const ceiling = surfaces.find((s) => s.type === 'ceiling')
    if (ceiling) handleToggleSurface(ceiling.id)
  }

  const useWall = selectedSurfaceIds.includes('wall')
  const useCeiling = selectedSurfaceIds.includes('ceiling')

  // Focused Single Wall Editing mask & label (preserves all other state without re-running AI)
  const focusedWallObj = focusedWallId
    ? detectedWalls.find((w) => w.id === focusedWallId || w.slotId === focusedWallId) || null
    : null
  const activePreviewWallMask = focusedWallObj ? focusedWallObj.mask : wallMask
  const activePreviewWallColor = focusedWallObj
    ? wallColors[focusedWallObj.slotId || focusedWallObj.id] ?? wallColor
    : wallColor

  // Build simultaneous independent wall layers for Normal Mode & PNG export
  const activeWallLayers = useMemo(() => {
    if (focusedWallObj && applicationMode !== 'all') {
      const c = wallColors[focusedWallObj.slotId || focusedWallObj.id] ?? wallColor
      return c?.hex ? [{ id: focusedWallObj.id, mask: focusedWallObj.mask, color: c.hex }] : []
    }
    if (detectedWalls.length === 0) return null
    return detectedWalls.map((w) => {
      const slotKey = w.slotId || w.id
      const c = wallColors[slotKey] ?? wallColors[w.id] ?? wallColor
      return { id: w.id, mask: w.mask, color: c?.hex || null }
    })
  }, [focusedWallObj, applicationMode, detectedWalls, wallColors, wallColor])

  const handleSelectStudioWall = (wallId) => {
    setSelectedStudioSurfaceId(wallId)
    setActiveColorTarget('wall')
  }

  const handleOpenSingleWall = (wallId) => {
    setSelectedStudioSurfaceId(wallId)
    setFocusedWallId(wallId)
    setActiveColorTarget('wall')
    setViewMode('normal')
  }

  const handleSelectStudioCeiling = () => {
    setSelectedStudioSurfaceId('ceiling')
    setActiveColorTarget('ceiling')
  }

  return (
    <div id="top" className="min-h-screen bg-ivory text-charcoal">
      <Header />

      <main className="mx-auto flex max-w-7xl flex-col gap-4 px-3.5 py-4 sm:gap-5 sm:px-5 sm:py-5 lg:px-6">
        {/* Welcome / Hero Section (compact on tablets so workspace stays high above the fold) */}
        <section className="relative overflow-hidden rounded-3xl border border-border-warm bg-surface px-5 py-5 shadow-sm sm:px-7 sm:py-6 lg:px-8 lg:py-7">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full bg-sage-soft/80 blur-3xl"
          />
          <div className="relative flex flex-col items-start justify-between gap-6 lg:flex-row lg:items-end">
            <div className="max-w-2xl">
              <span className="mb-3 inline-flex items-center gap-1.5 rounded-full border border-sage/25 bg-sage-soft px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-sage-dark">
                <span className="h-1.5 w-1.5 rounded-full bg-sage" aria-hidden="true" />
                Interactive Paint Studio
              </span>
              <h1 className="font-display text-2xl font-bold leading-tight tracking-tight text-charcoal sm:text-4xl">
                Visualize Your Space. Discover Your Perfect Color.
              </h1>
              <p className="mt-3 max-w-xl text-sm leading-relaxed text-charcoal-muted sm:text-base">
                Upload a room photo or select a template, click AI Generate, refine any region with Brush, Polygon &amp; shapes, and paint walls and ceiling independently.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-charcoal px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-sage-dark"
              >
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="17 8 12 3 7 8" />
                  <line x1="12" y1="3" x2="12" y2="15" />
                </svg>
                Upload Your Room
              </button>
              <a
                href="#rooms"
                className="inline-flex items-center gap-1.5 rounded-xl border border-border-warm bg-ivory px-4 py-3 text-sm font-semibold text-charcoal transition hover:border-sage/50 hover:bg-sage-soft/50"
              >
                Browse Rooms
              </a>
            </div>
          </div>
        </section>

        {/* INDOOR WORKSPACE (Normal & 3D Mode) — kept mounted via hidden so state is 100% preserved */}
        <div className={viewMode === 'outdoor' ? 'hidden' : 'flex flex-col gap-6'}>
        {/* Compact Combined Smart Surfaces & Wall Color Studio card */}
        <WallColorStudio
          viewMode={viewMode}
          analysisStatus={analysisStatus}
          progressMessage={analysisMessage}
          progressValue={analysisProgress}
          errorMessage={analysisError}
          surfaces={surfaces}
          selectedSurfaceIds={selectedSurfaceIds}
          onRunAIGenerate={handleRunAIGenerate}
          onToggleSurface={handleToggleSurface}
          onClearSelection={() => setSelectedSurfaceIds([])}
          applicationMode={applicationMode}
          onChangeApplicationMode={setApplicationMode}
          wallColors={wallColors}
          ceilingColor={ceilingColor}
          surfaceImages={surfaceImages}
          surfaceMaterialMode={surfaceMaterialMode}
          onChangeMaterialMode={handleSetSurfaceMaterialMode}
          onUploadSurfaceImage={handleUploadSurfaceImage}
          onRemoveSurfaceImage={handleRemoveSurfaceImage}
          detectedWalls={detectedWalls}
          detectedWallIds={detectedWallIds}
          hasCeilingMask={Boolean(ceilingMask)}
          selectedSurfaceId={selectedStudioSurfaceId}
          onSelectWall={handleSelectStudioWall}
          onOpenSingleWall={handleOpenSingleWall}
          onSelectCeiling={handleSelectStudioCeiling}
        />

        {/* Main Workspace: Mode Switch + Main Image Card (Left) & Matched-Height Paint Color Library (Right) */}
        <div className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_360px] xl:gap-6">
          <div className="flex min-w-0 flex-col gap-2.5">
            {/* Mode Buttons immediately ABOVE the Main Image Card */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div
                className="inline-flex rounded-xl border border-border-warm bg-surface p-1 shadow-xs"
                role="tablist"
                aria-label="Workspace view mode"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewMode === 'normal'}
                  onClick={() => setViewMode('normal')}
                  className={`min-h-[42px] cursor-pointer rounded-lg px-4 py-1.5 text-xs font-semibold transition ${
                    viewMode === 'normal'
                      ? 'bg-charcoal text-white shadow-xs'
                      : 'text-charcoal-muted hover:text-charcoal'
                  }`}
                >
                  Normal
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewMode === '3d'}
                  onClick={() => setViewMode('3d')}
                  className={`min-h-[42px] cursor-pointer rounded-lg px-4 py-1.5 text-xs font-semibold transition ${
                    viewMode === '3d'
                      ? 'bg-charcoal text-white shadow-xs'
                      : 'text-charcoal-muted hover:text-charcoal'
                  }`}
                >
                  3D Mode
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewMode === 'outdoor'}
                  onClick={() => setViewMode('outdoor')}
                  className={`min-h-[42px] cursor-pointer rounded-lg px-4 py-1.5 text-xs font-semibold transition ${
                    viewMode === 'outdoor'
                      ? 'bg-charcoal text-white shadow-xs'
                      : 'text-charcoal-muted hover:text-charcoal'
                  }`}
                >
                  Outdoor
                </button>
              </div>

              <span className="text-xs text-charcoal-muted">
                {viewMode === '3d'
                  ? 'Textures & colors synced to 3D meshes'
                  : focusedWallObj && applicationMode !== 'all'
                    ? `Editing: ${focusedWallObj.label}`
                    : 'Colors & images synced with 3D Mode'}
              </span>
            </div>

            {viewMode === '3d' ? (
              <Room3DViewer
                wallColors={wallColors}
                ceilingColor={ceilingColor}
                surfaceImages={surfaceImages}
                surfaceMaterialMode={surfaceMaterialMode}
                detectedWallIds={detectedWallIds}
                selectedSurfaceId={selectedStudioSurfaceId}
                onSelectSurface={(id) => {
                  if (id === 'ceiling') {
                    handleSelectStudioCeiling()
                  } else {
                    handleSelectStudioWall(id)
                  }
                }}
              />
            ) : (
              <RoomPreview
                room={activeRoom}
                wallMask={activePreviewWallMask}
                wallLayers={activeWallLayers}
                detectedWalls={detectedWalls}
                onSelectDetectedWall={handleSelectStudioWall}
                ceilingMask={ceilingMask}
                manualRemoveMask={manualRemoveRef.current}
                manualWallAddMask={manualWallAddRef.current}
                manualCeilingAddMask={manualCeilingAddRef.current}
                pendingAddMask={combinedPendingAddMask}
                pendingRemoveMask={pendingRemoveRef.current}
                maskVersion={maskVersion}
                hasPending={hasPending}
                canUndoManual={canUndoManual}
                canRedoManual={canRedoManual}
                editorToast={editorToast}
                maskWidth={maskWidth}
                maskHeight={maskHeight}
                tempProtectedMask={tempProtectedMask}
                activeColorTarget={activeColorTarget}
                onChangeColorTarget={setActiveColorTarget}
                focusedWallLabel={
                  focusedWallObj && applicationMode !== 'all' ? focusedWallObj.label : null
                }
                onExitSingleWall={() => setFocusedWallId(null)}
                wallColor={activePreviewWallColor}
                ceilingColor={ceilingColor}
                paintStrength={paintStrength}
                useWall={useWall}
                useCeiling={useCeiling}
                analysisStatus={analysisStatus}
                analysisMessage={analysisMessage}
                analysisProgress={analysisProgress}
                analysisError={analysisError}
                canUndo={canUndoColor}
                canRedo={canRedoColor}
                onRunAIGenerate={handleRunAIGenerate}
                onBeginPendingStroke={handleBeginPendingStroke}
                onPaintPendingPoint={handlePaintPendingPoint}
                onPaintPendingLine={handlePaintPendingLine}
                onApplyPendingShape={handleApplyPendingShape}
                onSubmitPending={handleSubmitPending}
                onCancelPending={handleCancelPending}
                onUndoManual={handleUndoManual}
                onRedoManual={handleRedoManual}
                onClearManual={handleClearManual}
                onUndo={handleUndoColor}
                onRedo={handleRedoColor}
                onReset={handleResetColors}
              />
            )}
          </div>

          <ColorPalette
            activeTarget={activeColorTarget}
            activeSurfaceName={
              WALL_SLOTS.find((w) => w.id === activeWallSlot)?.name || 'Wall'
            }
            onChangeTarget={setActiveColorTarget}
            wallColor={wallColor}
            ceilingColor={ceilingColor}
            paintStrength={paintStrength}
            onChangePaintStrength={setPaintStrength}
            hasWallMask={viewMode === '3d' || Boolean(wallMask || hasAnyMaskPixel(manualWallAddRef.current))}
            hasCeilingMask={viewMode === '3d' || Boolean(ceilingMask || hasAnyMaskPixel(manualCeilingAddRef.current))}
            onSelectWallColor={handleSelectWallColor}
            onSelectCeilingColor={handleSelectCeilingColor}
            disabled={viewMode !== '3d' && analysisStatus !== 'ready'}
          />
        </div>

        {/* Ready-made Room Templates & Local Photo Upload */}
        <RoomSelector
          rooms={ROOMS}
          activeRoomId={activeRoom.id}
          onSelectRoom={handleSelectRoom}
          onUploadPhoto={handleUploadPhoto}
          uploadedRoom={uploadedRoom}
          fileInputRef={fileInputRef}
        />
        </div>

        {/* OUTDOOR WORKSPACE (Dedicated 2D Exterior Visualizer — completely independent state) */}
        <div className={viewMode === 'outdoor' ? 'block' : 'hidden'}>
          <OutdoorMode
            modeSwitcher={
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div
                  className="inline-flex rounded-xl border border-border-warm bg-surface p-1 shadow-xs"
                  role="tablist"
                  aria-label="Workspace view mode"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={false}
                    onClick={() => setViewMode('normal')}
                    className="cursor-pointer rounded-lg px-4 py-1.5 text-xs font-semibold text-charcoal-muted transition hover:text-charcoal"
                  >
                    Normal
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={false}
                    onClick={() => setViewMode('3d')}
                    className="cursor-pointer rounded-lg px-4 py-1.5 text-xs font-semibold text-charcoal-muted transition hover:text-charcoal"
                  >
                    3D Mode
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={true}
                    onClick={() => setViewMode('outdoor')}
                    className="cursor-pointer rounded-lg bg-charcoal px-4 py-1.5 text-xs font-semibold text-white shadow-xs transition"
                  >
                    Outdoor
                  </button>
                </div>
                <span className="text-xs text-charcoal-muted">
                  Independent 2D exterior mode · Indoor state preserved
                </span>
              </div>
            }
          />
        </div>

        <footer className="pb-4 text-center text-xs text-charcoal-muted">
          ColorSpace Paint Color Visualizer · Single-page interactive client demo · AI masking + Manual Pending Mask Editor.
        </footer>
      </main>
    </div>
  )
}
