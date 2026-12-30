'use client'

import { useRef } from 'react'
import { WALL_SLOTS, CEILING_SLOT } from '../data/walls'

const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp']

function InlineImageUpload({
  surfaceId,
  label,
  imageInfo = null,
  materialMode = 'color',
  onChangeMode,
  onUpload,
  onRemove,
}) {
  const inputRef = useRef(null)

  const handleFile = (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (!ALLOWED_IMAGE_TYPES.includes(file.type)) return
    onUpload?.(surfaceId, file)
  }

  return (
    <div className="mt-2 border-t border-border-warm/70 pt-2">
      <input
        ref={inputRef}
        type="file"
        accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
        onChange={handleFile}
        className="hidden"
        aria-label={`Upload texture image for ${label}`}
      />

      {imageInfo?.url ? (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-1.5">
            <img
              src={imageInfo.url}
              alt={`${label} texture`}
              className="h-7 w-7 shrink-0 rounded-md border border-black/15 object-cover"
            />
            <div className="flex min-w-0 flex-1 items-center justify-end gap-1">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  inputRef.current?.click()
                }}
                className="cursor-pointer rounded border border-border-warm bg-surface px-1.5 py-0.5 text-[9px] font-semibold text-charcoal hover:border-sage"
              >
                Replace
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  onRemove?.(surfaceId)
                }}
                className="cursor-pointer rounded border border-border-warm bg-surface px-1.5 py-0.5 text-[9px] font-semibold text-charcoal-muted hover:text-red-600"
              >
                Remove
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1 rounded-lg bg-ivory p-0.5">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onChangeMode?.(surfaceId, 'color')
              }}
              className={`cursor-pointer rounded-md py-0.5 text-[9px] font-semibold transition ${
                materialMode === 'color'
                  ? 'bg-charcoal text-white'
                  : 'text-charcoal-muted hover:text-charcoal'
              }`}
            >
              Color
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onChangeMode?.(surfaceId, 'image')
              }}
              className={`cursor-pointer rounded-md py-0.5 text-[9px] font-semibold transition ${
                materialMode === 'image'
                  ? 'bg-sage text-white'
                  : 'text-charcoal-muted hover:text-charcoal'
              }`}
            >
              Image
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            inputRef.current?.click()
          }}
          className="inline-flex w-full cursor-pointer items-center justify-center gap-1 rounded-lg border border-dashed border-border-warm bg-surface px-2 py-1 text-[10px] font-semibold text-charcoal-muted transition hover:border-sage hover:text-sage-dark"
        >
          <svg
            className="h-3 w-3"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
            <polyline points="17 8 12 3 7 8" />
            <line x1="12" y1="3" x2="12" y2="15" />
          </svg>
          Upload
        </button>
      )}
    </div>
  )
}

export function WallColorStudio({
  viewMode = 'normal', // 'normal' | '3d'
  // Smart Surfaces (merged inside this single compact card)
  analysisStatus = 'idle',
  progressMessage = '',
  progressValue = 0,
  errorMessage = '',
  surfaces = [],
  selectedSurfaceIds = [],
  onRunAIGenerate,
  onToggleSurface,
  onClearSelection,
  // Wall Color Studio controls (color details + image upload combined in each card)
  applicationMode, // 'individual' | 'all' | 'mixed'
  onChangeApplicationMode,
  wallColors = {},
  ceilingColor = null,
  surfaceImages = {},
  surfaceMaterialMode = {},
  onChangeMaterialMode,
  onUploadSurfaceImage,
  onRemoveSurfaceImage,
  detectedWalls = [],
  detectedWallIds = [],
  hasCeilingMask = false,
  selectedSurfaceId = 'front',
  onSelectWall,
  onOpenSingleWall,
  onSelectCeiling,
}) {
  const is3D = viewMode === '3d'

  return (
    <section
      aria-label="Smart Surfaces and Wall Color Studio"
      className="rounded-2xl border border-border-warm bg-surface px-4 py-3.5 shadow-sm sm:px-5"
    >
      {/* Top Row: Compact Title + Application Mode Selector */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-sage-soft text-sage-dark"
            aria-hidden="true"
          >
            <svg
              className="h-3.5 w-3.5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="3" y="3" width="18" height="18" rx="2" />
              <path d="M3 9h18M9 21V9" />
            </svg>
          </span>
          <div className="min-w-0">
            <h2 className="font-display text-xs font-bold uppercase tracking-wider text-charcoal sm:text-sm">
              Smart Surfaces &amp; Wall Color Studio
            </h2>
          </div>
        </div>

        {/* Inline compact mask status when analyzing / error */}
        <div className="flex flex-wrap items-center gap-2">
          {analysisStatus === 'analyzing' && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-sage-soft px-2.5 py-1 text-[11px] font-semibold text-sage-dark">
              <span className="h-2.5 w-2.5 animate-spin rounded-full border-2 border-sage/30 border-t-sage" />
              {progressMessage || 'Analyzing…'} {Math.round(progressValue ?? 0)}%
            </span>
          )}
          {analysisStatus === 'error' && (
            <div className="flex items-center gap-1.5">
              <span className="max-w-[190px] truncate text-[11px] font-medium text-amber-800">
                {errorMessage || 'Analysis unavailable'}
              </span>
              <button
                type="button"
                onClick={onRunAIGenerate}
                className="cursor-pointer rounded-lg bg-charcoal px-2 py-1 text-[10px] font-semibold text-white hover:bg-sage-dark"
              >
                Retry
              </button>
            </div>
          )}

          {/* Application Mode Switcher */}
          <div
            className="inline-flex rounded-xl border border-border-warm bg-ivory p-0.5"
            role="tablist"
            aria-label="Color application mode"
          >
            {[
              { id: 'individual', label: 'Individual' },
              { id: 'all', label: 'All Walls' },
              { id: 'mixed', label: 'Mixed' },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                role="tab"
                aria-selected={applicationMode === m.id}
                onClick={() => onChangeApplicationMode?.(m.id)}
                className={`cursor-pointer rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                  applicationMode === m.id
                    ? 'bg-charcoal text-white shadow-2xs'
                    : 'text-charcoal-muted hover:text-charcoal'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Compact Surface Mask Checkboxes (only when AI analysis is ready) */}
      {analysisStatus === 'ready' && surfaces.length > 0 && (
        <div className="mb-2.5 flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="mr-1 text-[10px] font-semibold uppercase tracking-wide text-charcoal-muted">
            Masks:
          </span>
          {surfaces.map((surface) => {
            const isChecked = selectedSurfaceIds.includes(surface.id)
            return (
              <label
                key={surface.id}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2 py-0.5 text-[11px] transition ${
                  isChecked
                    ? 'border-sage bg-sage-soft/70 text-charcoal'
                    : 'border-border-warm bg-ivory/50 text-charcoal-muted hover:border-sage/50'
                }`}
              >
                <input
                  type="checkbox"
                  checked={isChecked}
                  onChange={() => onToggleSurface?.(surface.id)}
                  className="h-3 w-3 cursor-pointer rounded accent-sage"
                />
                <span className="font-semibold text-charcoal">{surface.label}</span>
                {typeof surface.coveragePercent === 'number' && (
                  <span className="text-[10px] text-charcoal-muted">{surface.coveragePercent}%</span>
                )}
              </label>
            )
          })}
          {selectedSurfaceIds.length > 0 && (
            <button
              type="button"
              onClick={onClearSelection}
              className="cursor-pointer rounded-lg px-1.5 py-0.5 text-[10px] font-medium text-charcoal-muted hover:text-charcoal"
            >
              Clear
            </button>
          )}
        </div>
      )}

      {/* Unified 5-Surface Cards:
          - Normal Mode: ONLY the first card ("Wall") is active & clickable; the other 4 are blurred & disabled.
          - 3D Mode: ALL 5 cards (Front Wall, Left Wall, Right Wall, Back Wall, Ceiling) are active & clickable. */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        {WALL_SLOTS.map((slot, idx) => {
          const isLockedInNormal = !is3D && idx > 0
          const isSelected = is3D ? selectedSurfaceId === slot.id : idx === 0
          const cardTitle = !is3D && idx === 0 ? 'Wall' : slot.name
          const color = wallColors[slot.id] || null
          const detectedObj = detectedWalls.find((w) => (w.slotId || w.id) === slot.id) || null
          const detected = Boolean(detectedObj) || detectedWallIds.includes(slot.id)
          const imageInfo = surfaceImages[slot.id] || null
          const matMode = surfaceMaterialMode[slot.id] || (imageInfo?.url ? 'image' : 'color')
          return (
            <div
              key={slot.id}
              aria-disabled={isLockedInNormal}
              onClick={() => {
                if (isLockedInNormal) return
                onSelectWall?.(slot.id)
              }}
              role="button"
              tabIndex={isLockedInNormal ? -1 : 0}
              onKeyDown={(e) => {
                if (isLockedInNormal) return
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  onSelectWall?.(slot.id)
                }
              }}
              className={`flex flex-col justify-between rounded-xl border px-2.5 py-2.5 text-left transition ${
                isLockedInNormal
                  ? 'pointer-events-none select-none border-border-warm bg-ivory/30 opacity-40 blur-[1.5px]'
                  : isSelected
                    ? 'cursor-pointer border-sage bg-sage-soft/50 ring-1 ring-sage/35'
                    : 'cursor-pointer border-border-warm bg-ivory/40 hover:border-sage/50 hover:bg-surface'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-1">
                  <span className="truncate text-[11px] font-bold text-charcoal">{cardTitle}</span>
                  <div className="flex shrink-0 items-center gap-1">
                    {detected && (
                      <span className="rounded-full bg-sage-soft px-1.5 py-0.5 text-[9px] font-semibold text-sage-dark">
                        {detectedObj ? `${detectedObj.coveragePercent}%` : 'AI'}
                      </span>
                    )}
                    {isSelected && (
                      <span className="h-2 w-2 rounded-full bg-charcoal" title="Active" />
                    )}
                  </div>
                </div>

                {/* Color Details */}
                <div className="mt-1.5 flex items-center justify-between gap-1.5">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span
                      className="h-5 w-5 shrink-0 rounded-md border border-black/15 shadow-inner"
                      style={{ backgroundColor: color?.hex || '#EDEAE2' }}
                    />
                    <span className="truncate font-mono text-[10px] uppercase text-charcoal-muted">
                      {color?.hex || 'Original'}
                    </span>
                  </div>

                  {detected && !is3D && !isLockedInNormal && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        onOpenSingleWall?.(slot.id)
                      }}
                      className="cursor-pointer rounded border border-border-warm bg-surface px-1.5 py-0.5 text-[9px] font-semibold text-charcoal hover:border-sage hover:text-sage-dark"
                    >
                      Edit
                    </button>
                  )}
                </div>
              </div>

              {/* Combined Image Upload / Replace / Remove + Color|Image toggle */}
              <InlineImageUpload
                surfaceId={slot.id}
                label={cardTitle}
                imageInfo={imageInfo}
                materialMode={matMode}
                onChangeMode={onChangeMaterialMode}
                onUpload={onUploadSurfaceImage}
                onRemove={onRemoveSurfaceImage}
              />
            </div>
          )
        })}

        {/* Independent Ceiling Card (blurred & disabled in Normal Mode; active in 3D Mode) */}
        <div
          aria-disabled={!is3D}
          onClick={() => {
            if (!is3D) return
            onSelectCeiling?.()
          }}
          role="button"
          tabIndex={!is3D ? -1 : 0}
          onKeyDown={(e) => {
            if (!is3D) return
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              onSelectCeiling?.()
            }
          }}
          className={`flex flex-col justify-between rounded-xl border px-2.5 py-2.5 text-left transition ${
            !is3D
              ? 'pointer-events-none select-none border-border-warm bg-ivory/30 opacity-40 blur-[1.5px]'
              : selectedSurfaceId === CEILING_SLOT.id
                ? 'cursor-pointer border-sage bg-sage-soft/50 ring-1 ring-sage/35'
                : 'cursor-pointer border-border-warm bg-ivory/40 hover:border-sage/50 hover:bg-surface'
          }`}
        >
          <div>
            <div className="flex items-center justify-between gap-1">
              <span className="truncate text-[11px] font-bold text-charcoal">{CEILING_SLOT.name}</span>
              <div className="flex shrink-0 items-center gap-1">
                {hasCeilingMask && (
                  <span className="rounded-full bg-sage-soft px-1.5 py-0.5 text-[9px] font-semibold text-sage-dark">
                    AI
                  </span>
                )}
                {selectedSurfaceId === CEILING_SLOT.id && (
                  <span className="h-2 w-2 rounded-full bg-charcoal" title="Active" />
                )}
              </div>
            </div>

            {/* Color Details */}
            <div className="mt-1.5 flex min-w-0 items-center gap-1.5">
              <span
                className="h-5 w-5 shrink-0 rounded-md border border-black/15 shadow-inner"
                style={{ backgroundColor: ceilingColor?.hex || '#F7F5F0' }}
              />
              <span className="truncate font-mono text-[10px] uppercase text-charcoal-muted">
                {ceilingColor?.hex || 'Original'}
              </span>
            </div>
          </div>

          {/* Combined Image Upload / Replace / Remove + Color|Image toggle */}
          <InlineImageUpload
            surfaceId={CEILING_SLOT.id}
            label={CEILING_SLOT.name}
            imageInfo={surfaceImages[CEILING_SLOT.id] || null}
            materialMode={
              surfaceMaterialMode[CEILING_SLOT.id] ||
              (surfaceImages[CEILING_SLOT.id]?.url ? 'image' : 'color')
            }
            onChangeMode={onChangeMaterialMode}
            onUpload={onUploadSurfaceImage}
            onRemove={onRemoveSurfaceImage}
          />
        </div>
      </div>
    </section>
  )
}
