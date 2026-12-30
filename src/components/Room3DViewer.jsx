import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { WALL_SLOTS, CEILING_SLOT } from '../data/walls'
import { SurfaceUploadCard } from './SurfaceUploadCard'

const DEFAULT_WALL_HEX = '#EDEAE2'
const DEFAULT_CEIL_HEX = '#F7F5F0'

// Room proportions (meters)
const ROOM_W = 5.4
const ROOM_D = 4.6
const ROOM_H = 3.0

const SURFACE_DIMS = {
  front: { w: ROOM_W, h: ROOM_H },
  back: { w: ROOM_W, h: ROOM_H },
  left: { w: ROOM_D, h: ROOM_H },
  right: { w: ROOM_D, h: ROOM_H },
  ceiling: { w: ROOM_W, h: ROOM_D },
}

const DEFAULT_CAM_POS = new THREE.Vector3(0, 0.35, 3.6)
const DEFAULT_TARGET = new THREE.Vector3(0, -0.05, -0.35)
const FIT_CAM_POS = new THREE.Vector3(4.9, 2.55, 6.2)
const FIT_TARGET = new THREE.Vector3(0, -0.1, 0)

/**
 * Applies aspect-ratio-preserving "cover" UV mapping so uploaded images
 * never stretch or distort regardless of portrait/landscape/square ratio.
 */
function applyCoverUV(texture, imgW, imgH, surfaceW, surfaceH) {
  if (!imgW || !imgH || !surfaceW || !surfaceH) return
  const imgAspect = imgW / imgH
  const surfAspect = surfaceW / surfaceH

  let repeatX = 1
  let repeatY = 1
  if (imgAspect > surfAspect) {
    // Image is wider than wall -> crop sides evenly
    repeatX = surfAspect / imgAspect
  } else {
    // Image is taller than wall -> crop top/bottom evenly
    repeatY = imgAspect / surfAspect
  }

  texture.wrapS = THREE.ClampToEdgeWrapping
  texture.wrapT = THREE.ClampToEdgeWrapping
  texture.repeat.set(repeatX, repeatY)
  texture.offset.set((1 - repeatX) / 2, (1 - repeatY) / 2)
  texture.needsUpdate = true
}

export function Room3DViewer({
  wallColors = {},
  ceilingColor = null,
  surfaceImages = {},
  surfaceMaterialMode = {},
  detectedWallIds = [],
  selectedSurfaceId = 'front',
  onSelectSurface,
  onUploadSurfaceImage,
  onRemoveSurfaceImage,
  onChangeMaterialMode,
}) {
  const mountRef = useRef(null)
  const meshesRef = useRef({})
  const bordersRef = useRef({})
  const loadedTexturesRef = useRef({}) // { [surfaceId]: { url, texture } }
  const controlsRef = useRef(null)
  const cameraRef = useRef(null)
  const [hoveredId, setHoveredId] = useState(null)

  const handleResetCamera = () => {
    if (cameraRef.current && controlsRef.current) {
      cameraRef.current.position.copy(DEFAULT_CAM_POS)
      controlsRef.current.target.copy(DEFAULT_TARGET)
      controlsRef.current.update()
    }
  }

  const handleFitRoom = () => {
    if (cameraRef.current && controlsRef.current) {
      cameraRef.current.position.copy(FIT_CAM_POS)
      controlsRef.current.target.copy(FIT_TARGET)
      controlsRef.current.update()
    }
  }

  // Initialize Three.js architectural room inside a spacious, bounded spatial workspace
  useEffect(() => {
    const container = mountRef.current
    if (!container) return

    const width = container.clientWidth || 720
    const height = container.clientHeight || 520

    const scene = new THREE.Scene()
    scene.background = new THREE.Color('#ECE8DF')
    // Subtle atmospheric fade creates an expansive, calm spatial studio horizon
    scene.fog = new THREE.Fog('#ECE8DF', 12, 34)

    const camera = new THREE.PerspectiveCamera(54, width / height, 0.1, 80)
    camera.position.copy(DEFAULT_CAM_POS)
    cameraRef.current = camera

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false })
    renderer.setSize(width, height)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.02
    container.appendChild(renderer.domElement)

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.08
    controls.enablePan = true
    controls.screenSpacePanning = true
    controls.minDistance = 1.1
    controls.maxDistance = 14
    controls.maxPolarAngle = Math.PI * 0.72
    controls.minPolarAngle = Math.PI * 0.12
    controls.target.copy(DEFAULT_TARGET)

    // Keep navigation generous yet bounded so the user can never lose the room
    const clampTarget = () => {
      controls.target.x = Math.max(-6, Math.min(6, controls.target.x))
      controls.target.y = Math.max(-1.5, Math.min(2.6, controls.target.y))
      controls.target.z = Math.max(-6, Math.min(6, controls.target.z))
    }
    controls.addEventListener('change', clampTarget)
    controls.update()
    controlsRef.current = controls

    // Soft balanced architectural lighting
    scene.add(new THREE.AmbientLight('#FFFFFF', 0.92))
    const keyLight = new THREE.DirectionalLight('#FFFBF2', 0.52)
    keyLight.position.set(3.2, 5.2, 4.0)
    scene.add(keyLight)
    const fillLight = new THREE.DirectionalLight('#E8F0F4', 0.28)
    fillLight.position.set(-4.0, 2.8, -3.2)
    scene.add(fillLight)

    const disposables = []

    // Bounded Infinite Canvas / Spatial Workspace plane + subtle studio grid
    const workspaceSize = 56
    const wsGeo = new THREE.PlaneGeometry(workspaceSize, workspaceSize)
    const wsMat = new THREE.MeshStandardMaterial({
      color: '#E7E2D8',
      roughness: 0.98,
      metalness: 0,
    })
    const wsFloor = new THREE.Mesh(wsGeo, wsMat)
    wsFloor.rotation.x = -Math.PI / 2
    wsFloor.position.y = -ROOM_H / 2 - 0.02
    scene.add(wsFloor)
    disposables.push(wsGeo, wsMat)

    const grid = new THREE.GridHelper(workspaceSize, 56, '#C9C3B7', '#DAD4C8')
    grid.position.y = -ROOM_H / 2 - 0.015
    scene.add(grid)
    disposables.push(grid.geometry, grid.material)

    const halfW = ROOM_W / 2
    const halfD = ROOM_D / 2
    const halfH = ROOM_H / 2

    // Outer subtle architectural shell so exterior orbiting looks crisp & solid
    const shellMat = new THREE.MeshStandardMaterial({
      color: '#DFD9CE',
      roughness: 0.95,
      side: THREE.BackSide,
    })
    const createSurface = (id, w, h, position, rotation, defaultHex) => {
      const geo = new THREE.PlaneGeometry(w, h)
      // THREE.FrontSide enables true hardware backface culling:
      // - Inward-facing normals keep ALL interior walls & ceiling 100% solid from inside.
      // - Any wall between an exterior camera and the room becomes automatically transparent,
      //   revealing the interior walls without duplicate geometry, z-fighting, or texture leakage.
      const mat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(defaultHex),
        roughness: 0.9,
        metalness: 0.0,
        side: THREE.FrontSide,
      })
      const mesh = new THREE.Mesh(geo, mat)
      mesh.position.set(...position)
      mesh.rotation.set(...rotation)
      mesh.userData.surfaceId = id
      scene.add(mesh)

      // Crisp selectable border highlight
      const edgesGeo = new THREE.EdgesGeometry(geo)
      const lineMat = new THREE.LineBasicMaterial({
        color: new THREE.Color('#5E7363'),
        transparent: true,
        opacity: 0,
      })
      const border = new THREE.LineSegments(edgesGeo, lineMat)
      border.position.copy(mesh.position)
      border.rotation.copy(mesh.rotation)
      scene.add(border)

      meshesRef.current[id] = mesh
      bordersRef.current[id] = border
      disposables.push(geo, mat, edgesGeo, lineMat)
      return mesh
    }
    disposables.push(shellMat)

    // 4 Individual Walls (stable surface IDs: front, left, right, back)
    createSurface('front', ROOM_W, ROOM_H, [0, 0, -halfD], [0, 0, 0], DEFAULT_WALL_HEX)
    createSurface('left', ROOM_D, ROOM_H, [-halfW, 0, 0], [0, Math.PI / 2, 0], DEFAULT_WALL_HEX)
    createSurface('right', ROOM_D, ROOM_H, [halfW, 0, 0], [0, -Math.PI / 2, 0], DEFAULT_WALL_HEX)
    createSurface('back', ROOM_W, ROOM_H, [0, 0, halfD], [0, Math.PI, 0], DEFAULT_WALL_HEX)

    // Independent Ceiling (stable surface ID: ceiling)
    createSurface('ceiling', ROOM_W, ROOM_D, [0, halfH, 0], [Math.PI / 2, 0, 0], DEFAULT_CEIL_HEX)

    // Architectural oak floor (inward/upward-facing FrontSide, non-paintable)
    const floorGeo = new THREE.PlaneGeometry(ROOM_W, ROOM_D)
    const floorMat = new THREE.MeshStandardMaterial({
      color: '#C5B095',
      roughness: 0.78,
      metalness: 0.02,
      side: THREE.FrontSide,
    })
    const floorMesh = new THREE.Mesh(floorGeo, floorMat)
    floorMesh.position.set(0, -halfH, 0)
    floorMesh.rotation.set(-Math.PI / 2, 0, 0)
    scene.add(floorMesh)
    disposables.push(floorGeo, floorMat)

    // Crisp baseboards along all 4 walls
    const trimMat = new THREE.MeshStandardMaterial({ color: '#F5F2EC', roughness: 0.6 })
    const trimH = 0.14
    const makeTrim = (w, d, pos) => {
      const geo = new THREE.BoxGeometry(w, trimH, d)
      const mesh = new THREE.Mesh(geo, trimMat)
      mesh.position.set(...pos)
      scene.add(mesh)
      disposables.push(geo)
    }
    makeTrim(ROOM_W, 0.04, [0, -halfH + trimH / 2, -halfD + 0.02])
    makeTrim(ROOM_W, 0.04, [0, -halfH + trimH / 2, halfD - 0.02])
    makeTrim(0.04, ROOM_D, [-halfW + 0.02, -halfH + trimH / 2, 0])
    makeTrim(0.04, ROOM_D, [halfW - 0.02, -halfH + trimH / 2, 0])
    disposables.push(trimMat)

    // Minimalist architectural window on the right wall
    const frameMat = new THREE.MeshStandardMaterial({ color: '#FFFFFF', roughness: 0.5 })
    const glassMat = new THREE.MeshStandardMaterial({
      color: '#D8E7F0',
      roughness: 0.15,
      metalness: 0.1,
    })
    const winGeo = new THREE.BoxGeometry(0.05, 1.45, 1.7)
    const winMesh = new THREE.Mesh(winGeo, frameMat)
    winMesh.position.set(halfW - 0.025, 0.18, -0.3)
    scene.add(winMesh)
    const paneGeo = new THREE.PlaneGeometry(1.52, 1.28)
    const paneMesh = new THREE.Mesh(paneGeo, glassMat)
    paneMesh.position.set(halfW - 0.052, 0.18, -0.3)
    paneMesh.rotation.set(0, -Math.PI / 2, 0)
    scene.add(paneMesh)
    disposables.push(frameMat, glassMat, winGeo, paneGeo)

    // Raycaster for clicking/hovering individual 3D walls & ceiling
    const raycaster = new THREE.Raycaster()
    const pointer = new THREE.Vector2()
    let downPos = { x: 0, y: 0 }

    const getHitId = (e) => {
      const rect = renderer.domElement.getBoundingClientRect()
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1
      raycaster.setFromCamera(pointer, camera)
      const hits = raycaster.intersectObjects(Object.values(meshesRef.current), false)
      return hits[0]?.object?.userData?.surfaceId || null
    }

    const onPointerMove = (e) => {
      const id = getHitId(e)
      setHoveredId(id)
      renderer.domElement.style.cursor = id ? 'pointer' : 'grab'
    }

    const onPointerDown = (e) => {
      downPos = { x: e.clientX, y: e.clientY }
    }

    const onPointerUp = (e) => {
      const moved = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y)
      if (moved > 6) return
      const id = getHitId(e)
      if (id) onSelectSurface?.(id)
    }

    renderer.domElement.addEventListener('pointermove', onPointerMove)
    renderer.domElement.addEventListener('pointerdown', onPointerDown)
    renderer.domElement.addEventListener('pointerup', onPointerUp)

    const onResize = () => {
      const w = container.clientWidth || 720
      const h = container.clientHeight || 520
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      renderer.setSize(w, h)
    }
    window.addEventListener('resize', onResize)

    let rafId = 0
    const animate = () => {
      rafId = requestAnimationFrame(animate)
      controls.update()
      renderer.render(scene, camera)
    }
    animate()

    return () => {
      cancelAnimationFrame(rafId)
      window.removeEventListener('resize', onResize)
      controls.removeEventListener('change', clampTarget)
      renderer.domElement.removeEventListener('pointermove', onPointerMove)
      renderer.domElement.removeEventListener('pointerdown', onPointerDown)
      renderer.domElement.removeEventListener('pointerup', onPointerUp)
      controls.dispose()
      // Dispose any uploaded wall/ceiling textures
      for (const entry of Object.values(loadedTexturesRef.current)) {
        entry?.texture?.dispose()
      }
      loadedTexturesRef.current = {}
      for (const d of disposables) d.dispose()
      renderer.dispose()
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement)
      }
      meshesRef.current = {}
      bordersRef.current = {}
    }
  }, [onSelectSurface])

  // Synchronize per-surface uploaded textures & paint colors ONLY for affected meshes
  useEffect(() => {
    const loader = new THREE.TextureLoader()
    const allIds = [...WALL_SLOTS.map((w) => w.id), CEILING_SLOT.id]

    for (const id of allIds) {
      const mesh = meshesRef.current[id]
      if (!mesh) continue

      const imgUrl = surfaceImages[id]?.url || null
      const mode = surfaceMaterialMode[id] || (imgUrl ? 'image' : 'color')
      const showImage = mode === 'image' && Boolean(imgUrl)
      const cached = loadedTexturesRef.current[id]
      const targetColor =
        id === 'ceiling'
          ? ceilingColor?.hex || DEFAULT_CEIL_HEX
          : wallColors[id]?.hex || DEFAULT_WALL_HEX

      if (showImage) {
        // Load texture ONLY if URL changed for this specific surface ID
        if (cached?.url !== imgUrl) {
          if (cached?.texture) cached.texture.dispose()
          const dims = SURFACE_DIMS[id]
          const entry = { url: imgUrl, texture: null }
          loadedTexturesRef.current[id] = entry

          loader.load(imgUrl, (texture) => {
            // Guard against stale async load if user quickly replaced/removed the image
            if (loadedTexturesRef.current[id]?.url !== imgUrl) {
              texture.dispose()
              return
            }
            texture.colorSpace = THREE.SRGBColorSpace
            applyCoverUV(
              texture,
              texture.image?.naturalWidth || texture.image?.width,
              texture.image?.naturalHeight || texture.image?.height,
              dims.w,
              dims.h,
            )
            entry.texture = texture
            mesh.material.map = texture
            // Use pure white base color when texture is active so original image colors are faithful
            mesh.material.color.set('#FFFFFF')
            mesh.material.roughness = 0.85
            mesh.material.needsUpdate = true
          })
        } else if (cached?.texture) {
          mesh.material.map = cached.texture
          mesh.material.color.set('#FFFFFF')
          mesh.material.needsUpdate = true
        }
      } else {
        // Image removed (or never uploaded) -> dispose obsolete texture & restore stored paint color
        if (cached?.texture) {
          cached.texture.dispose()
        }
        delete loadedTexturesRef.current[id]
        mesh.material.map = null
        mesh.material.color.set(targetColor)
        mesh.material.roughness = 0.9
        mesh.material.needsUpdate = true
      }
    }
  }, [surfaceImages, surfaceMaterialMode, wallColors, ceilingColor])

  // Highlight selected or hovered surface border in 3D
  useEffect(() => {
    for (const [id, border] of Object.entries(bordersRef.current)) {
      const isActive = id === selectedSurfaceId
      const isHover = id === hoveredId
      border.material.opacity = isActive ? 0.95 : isHover ? 0.45 : 0
    }
  }, [selectedSurfaceId, hoveredId])

  const isSurfaceInImageMode = (id) => {
    const hasImg = Boolean(surfaceImages[id]?.url)
    if (!hasImg) return false
    const mode = surfaceMaterialMode[id] || 'image'
    return mode === 'image'
  }

  const activeMeta =
    selectedSurfaceId === 'ceiling'
      ? CEILING_SLOT
      : WALL_SLOTS.find((w) => w.id === selectedSurfaceId) || WALL_SLOTS[0]
  const hasActiveImage = isSurfaceInImageMode(activeMeta.id)
  const activeHex =
    selectedSurfaceId === 'ceiling'
      ? ceilingColor?.hex || DEFAULT_CEIL_HEX
      : wallColors[activeMeta.id]?.hex || DEFAULT_WALL_HEX
  const isDetectedInPhoto =
    selectedSurfaceId === 'ceiling' || detectedWallIds.includes(activeMeta.id)

  return (
    <div className="overflow-hidden rounded-2xl border border-border-warm bg-surface shadow-sm">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-warm px-4 py-3 sm:px-5">
        <div className="flex items-center gap-3 min-w-0">
          {hasActiveImage ? (
            <img
              src={surfaceImages[activeMeta.id].url}
              alt={activeMeta.label}
              className="h-7 w-7 shrink-0 rounded-lg border border-black/15 object-cover shadow-inner"
            />
          ) : (
            <span
              className="h-7 w-7 shrink-0 rounded-lg border border-black/15 shadow-inner"
              style={{ backgroundColor: activeHex }}
            />
          )}
          <div className="min-w-0">
            <h2 className="truncate font-display text-sm font-semibold text-charcoal sm:text-base">
              3D Spatial Workspace · {activeMeta.label}
            </h2>
            <p className="truncate text-xs text-charcoal-muted">
              Drag to orbit · Right-drag to pan · Scroll to zoom · Click any wall or ceiling
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleFitRoom}
            className="cursor-pointer rounded-xl border border-border-warm bg-ivory px-3 py-1.5 text-xs font-semibold text-charcoal transition hover:border-sage/50 hover:bg-sage-soft/40"
          >
            Fit Room
          </button>
          <button
            type="button"
            onClick={handleResetCamera}
            className="cursor-pointer rounded-xl border border-border-warm bg-ivory px-3 py-1.5 text-xs font-semibold text-charcoal transition hover:border-sage/50 hover:bg-sage-soft/40"
          >
            Reset View
          </button>
        </div>
      </div>

      {/* Three.js Spacious Bounded Spatial Workspace */}
      <div className="relative aspect-[4/3] min-h-[420px] w-full bg-[#ECE8DF] sm:aspect-[16/11] lg:min-h-[540px]">
        <div ref={mountRef} className="h-full w-full" />

        {/* Technical status pill */}
        <span className="pointer-events-none absolute left-3 top-3 rounded-full bg-charcoal/70 px-2.5 py-1 text-[10px] font-medium text-white backdrop-blur-xs">
          Spatial 3D Preview · {hasActiveImage ? 'Custom image texture applied' : isDetectedInPhoto ? 'Linked to detected surface' : 'Estimated wall proportion'}
        </span>

        {/* Quick 3D surface pills */}
        <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 flex-wrap justify-center gap-1 rounded-full border border-white/60 bg-white/85 p-1 shadow-sm backdrop-blur-sm">
          {WALL_SLOTS.map((slot) => (
            <button
              key={slot.id}
              type="button"
              onClick={() => onSelectSurface?.(slot.id)}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-semibold transition ${
                selectedSurfaceId === slot.id
                  ? 'bg-charcoal text-white'
                  : 'text-charcoal hover:bg-ivory'
              }`}
            >
              {isSurfaceInImageMode(slot.id) ? (
                <img
                  src={surfaceImages[slot.id].url}
                  alt=""
                  className="h-2.5 w-2.5 rounded-full border border-black/20 object-cover"
                />
              ) : (
                <span
                  className="h-2.5 w-2.5 rounded-full border border-black/20"
                  style={{ backgroundColor: wallColors[slot.id]?.hex || DEFAULT_WALL_HEX }}
                />
              )}
              {slot.name.replace(' Wall', '')}
            </button>
          ))}
          <button
            type="button"
            onClick={() => onSelectSurface?.('ceiling')}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-semibold transition ${
              selectedSurfaceId === 'ceiling'
                ? 'bg-charcoal text-white'
                : 'text-charcoal hover:bg-ivory'
            }`}
          >
            {isSurfaceInImageMode('ceiling') ? (
              <img
                src={surfaceImages.ceiling.url}
                alt=""
                className="h-2.5 w-2.5 rounded-full border border-black/20 object-cover"
              />
            ) : (
              <span
                className="h-2.5 w-2.5 rounded-full border border-black/20"
                style={{ backgroundColor: ceilingColor?.hex || DEFAULT_CEIL_HEX }}
              />
            )}
            Ceiling
          </button>
        </div>
      </div>

      {/* 3D Mode: EXACTLY FIVE upload cards inside Main Image Card (4 walls + ceiling) */}
      <div className="border-t border-border-warm bg-surface px-4 py-3 sm:px-5">
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-charcoal-muted">
            Surface Texture Images (5 Slots)
          </span>
          <span className="text-[11px] text-charcoal-muted">
            Mapped directly to each 3D mesh
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
          {[...WALL_SLOTS, CEILING_SLOT].map((slot) => {
            const imgInfo = surfaceImages[slot.id] || null
            const matMode = surfaceMaterialMode[slot.id] || (imgInfo?.url ? 'image' : 'color')
            return (
              <SurfaceUploadCard
                key={slot.id}
                surfaceId={slot.id}
                label={slot.name}
                imageInfo={imgInfo}
                materialMode={matMode}
                isSelected={selectedSurfaceId === slot.id}
                onSelectSurface={onSelectSurface}
                onChangeMode={onChangeMaterialMode}
                onUpload={onUploadSurfaceImage}
                onRemove={onRemoveSurfaceImage}
                compact
              />
            )
          })}
        </div>
      </div>
    </div>
  )
}
