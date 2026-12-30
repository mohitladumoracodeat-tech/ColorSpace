import { WALL_SLOTS, CEILING_SLOT } from '../data/walls'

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
  // Wall Color Studio controls
  applicationMode, // 'individual' | 'all' | 'mixed'
  onChangeApplicationMode,
  wallColors = {},
  ceilingColor = null,
  surfaceImages = {},
  surfaceMaterialMode = {},
  onChangeMaterialMode,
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

        {/* Inline compact mask status when analyzing / error / ready */}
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
          <span className="mr-1 font-semibold uppercase tracking-wide text-charcoal-muted text-[10px]">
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

      {/* Compact Unified 5-Surface Selection Row (no duplicate upload controls) */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        {WALL_SLOTS.map((slot) => {
          const isSelected = selectedSurfaceId === slot.id
          const color = wallColors[slot.id] || null
          const detectedObj = detectedWalls.find((w) => (w.slotId || w.id) === slot.id) || null
          const detected = Boolean(detectedObj) || detectedWallIds.includes(slot.id)
          const hasImage = Boolean(surfaceImages[slot.id]?.url)
          const matMode = surfaceMaterialMode[slot.id] || (hasImage ? 'image' : 'color')
          return (
            <div
              key={slot.id}
              onClick={() => onSelectWall?.(slot.id)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  onSelectWall?.(slot.id)
                }
              }}
              className={`flex cursor-pointer flex-col justify-between rounded-xl border px-2.5 py-2 text-left transition ${
                isSelected
                  ? 'border-sage bg-sage-soft/50 ring-1 ring-sage/35'
                  : 'border-border-warm bg-ivory/40 hover:border-sage/50 hover:bg-surface'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="truncate text-[11px] font-bold text-charcoal">{slot.name}</span>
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

                <div className="flex shrink-0 items-center gap-1">
                  {hasImage && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        onChangeMaterialMode?.(slot.id, matMode === 'image' ? 'color' : 'image')
                      }}
                      title="Toggle Color / Image material mode"
                      className={`cursor-pointer rounded px-1.5 py-0.5 text-[9px] font-semibold transition ${
                        matMode === 'image'
                          ? 'bg-sage text-white'
                          : 'bg-charcoal text-white'
                      }`}
                    >
                      {matMode === 'image' ? 'Img' : 'Clr'}
                    </button>
                  )}
                  {detected && !is3D && (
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
            </div>
          )
        })}

        {/* Independent Ceiling Card */}
        <div
          onClick={() => onSelectCeiling?.()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              onSelectCeiling?.()
            }
          }}
          className={`flex cursor-pointer flex-col justify-between rounded-xl border px-2.5 py-2 text-left transition ${
            selectedSurfaceId === CEILING_SLOT.id
              ? 'border-sage bg-sage-soft/50 ring-1 ring-sage/35'
              : 'border-border-warm bg-ivory/40 hover:border-sage/50 hover:bg-surface'
          }`}
        >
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

          <div className="mt-1.5 flex items-center justify-between gap-1.5">
            <div className="flex min-w-0 items-center gap-1.5">
              <span
                className="h-5 w-5 shrink-0 rounded-md border border-black/15 shadow-inner"
                style={{ backgroundColor: ceilingColor?.hex || '#F7F5F0' }}
              />
              <span className="truncate font-mono text-[10px] uppercase text-charcoal-muted">
                {ceilingColor?.hex || 'Original'}
              </span>
            </div>

            {Boolean(surfaceImages[CEILING_SLOT.id]?.url) && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  const current = surfaceMaterialMode[CEILING_SLOT.id] || 'image'
                  onChangeMaterialMode?.(CEILING_SLOT.id, current === 'image' ? 'color' : 'image')
                }}
                title="Toggle Color / Image material mode"
                className={`cursor-pointer rounded px-1.5 py-0.5 text-[9px] font-semibold transition ${
                  (surfaceMaterialMode[CEILING_SLOT.id] || 'image') === 'image'
                    ? 'bg-sage text-white'
                    : 'bg-charcoal text-white'
                }`}
              >
                {(surfaceMaterialMode[CEILING_SLOT.id] || 'image') === 'image' ? 'Img' : 'Clr'}
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}
