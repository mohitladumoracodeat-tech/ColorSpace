'use client'

export function SurfaceSelector({
  status, // 'idle' | 'analyzing' | 'ready' | 'error'
  progressMessage,
  progressValue,
  errorMessage,
  surfaces = [],
  selectedSurfaceIds = [],
  wallColor = null,
  ceilingColor = null,
  onRunAIGenerate,
  onToggleSurface,
  onSelectAllWalls,
  onToggleCeiling,
  onClearSelection,
}) {
  const wallSurfaces = surfaces.filter((s) => s.type === 'wall')
  const ceilingSurface = surfaces.find((s) => s.type === 'ceiling')
  const allWallsSelected =
    wallSurfaces.length > 0 && wallSurfaces.every((w) => selectedSurfaceIds.includes(w.id))
  const isDisabled = status !== 'ready'

  return (
    <section
      aria-label="Smart Surfaces"
      className="rounded-2xl border border-border-warm bg-surface px-4 py-3.5 shadow-sm sm:px-5"
    >
      {/* Single horizontal row across desktop/tablet; horizontal scroll on narrow mobile */}
      <div className="thin-scroll flex flex-nowrap items-center justify-between gap-4 overflow-x-auto pb-0.5">
        {/* Left: Compact Heading */}
        <div className="flex shrink-0 items-center gap-2.5">
          <span
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-sage-soft text-sage-dark"
            aria-hidden="true"
          >
            <svg
              className="h-4 w-4"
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
          <div className="whitespace-nowrap">
            <h2 className="font-display text-xs font-bold uppercase tracking-wider text-charcoal sm:text-sm">
              Smart Surfaces
            </h2>
            <p className="text-[11px] text-charcoal-muted">
              {status === 'analyzing'
                ? progressMessage || 'Analyzing surfaces…'
                : status === 'ready'
                  ? 'Choose detected surfaces'
                  : status === 'error'
                    ? 'Analysis unavailable'
                    : 'Run AI Generate to detect'}
            </p>
          </div>
        </div>

        {/* Middle & Right: State-specific horizontal controls */}
        <div className="flex shrink-0 flex-nowrap items-center gap-2">
          {/* Idle */}
          {status === 'idle' && (
            <button
              type="button"
              onClick={onRunAIGenerate}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl bg-charcoal px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-sage-dark"
            >
              <svg className="h-3.5 w-3.5 text-sage-soft" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <path d="M12 3l1.9 5.8h6.1l-4.9 3.6 1.9 5.8-5-3.6-5 3.6 1.9-5.8L4 8.8h6.1z" />
              </svg>
              AI Generate
            </button>
          )}

          {/* Analyzing */}
          {status === 'analyzing' && (
            <div className="flex shrink-0 items-center gap-2.5 rounded-xl border border-sage/25 bg-sage-soft/50 px-3 py-2">
              <div className="h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-sage/30 border-t-sage" />
              <div className="h-1.5 w-24 overflow-hidden rounded-full bg-white/80 sm:w-36">
                <div
                  className="h-full rounded-full bg-sage transition-all duration-300"
                  style={{ width: `${Math.min(100, Math.max(12, progressValue ?? 25))}%` }}
                />
              </div>
              <span className="whitespace-nowrap font-mono text-[11px] font-semibold text-sage-dark">
                {Math.round(progressValue ?? 0)}%
              </span>
            </div>
          )}

          {/* Error */}
          {status === 'error' && (
            <div role="alert" className="flex shrink-0 items-center gap-2">
              <span className="max-w-[220px] truncate text-[11px] font-medium text-amber-800 sm:max-w-xs">
                {errorMessage || 'Could not detect surfaces.'}
              </span>
              <button
                type="button"
                onClick={onRunAIGenerate}
                className="inline-flex shrink-0 cursor-pointer items-center whitespace-nowrap rounded-lg bg-charcoal px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-sage-dark"
              >
                Retry
              </button>
            </div>
          )}

          {/* Ready: Single-row surface chips & quick toggles */}
          {status === 'ready' && surfaces.length > 0 && (
            <>
              {surfaces.map((surface) => {
                const isSelected = selectedSurfaceIds.includes(surface.id)
                const chipColor = surface.type === 'ceiling' ? ceilingColor : wallColor
                return (
                  <label
                    key={surface.id}
                    className={`flex shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-xl border px-3 py-2 text-xs transition ${
                      isSelected
                        ? 'border-sage bg-sage-soft/60 text-charcoal ring-1 ring-sage/30'
                        : 'border-border-warm bg-ivory/50 text-charcoal hover:border-sage/50 hover:bg-surface'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isSelected}
                      disabled={isDisabled}
                      onChange={() => onToggleSurface?.(surface.id)}
                      className="h-3.5 w-3.5 shrink-0 cursor-pointer rounded border-border-warm accent-sage"
                    />
                    <span className="font-semibold">{surface.label}</span>
                    {typeof surface.coveragePercent === 'number' && (
                      <span className="text-[11px] text-charcoal-muted">
                        {surface.coveragePercent}%
                      </span>
                    )}
                    {isSelected && chipColor?.hex && (
                      <span
                        className="h-3.5 w-3.5 shrink-0 rounded-sm border border-black/15"
                        style={{ backgroundColor: chipColor.hex }}
                        title={`${chipColor.name} (${chipColor.hex})`}
                      />
                    )}
                  </label>
                )
              })}

              <span className="mx-0.5 h-5 w-px shrink-0 bg-border-warm" aria-hidden="true" />

              {wallSurfaces.length > 0 && (
                <button
                  type="button"
                  disabled={isDisabled}
                  onClick={onSelectAllWalls}
                  className={`shrink-0 cursor-pointer whitespace-nowrap rounded-full border px-3 py-1.5 text-[11px] font-semibold transition ${
                    allWallsSelected
                      ? 'border-charcoal bg-charcoal text-white'
                      : 'border-border-warm bg-ivory text-charcoal hover:border-sage/50'
                  }`}
                >
                  All Walls
                </button>
              )}

              {ceilingSurface && (
                <button
                  type="button"
                  disabled={isDisabled}
                  onClick={onToggleCeiling}
                  className={`shrink-0 cursor-pointer whitespace-nowrap rounded-full border px-3 py-1.5 text-[11px] font-semibold transition ${
                    selectedSurfaceIds.includes(ceilingSurface.id)
                      ? 'border-charcoal bg-charcoal text-white'
                      : 'border-border-warm bg-ivory text-charcoal hover:border-sage/50'
                  }`}
                >
                  Ceiling
                </button>
              )}

              {selectedSurfaceIds.length > 0 && (
                <button
                  type="button"
                  onClick={onClearSelection}
                  className="shrink-0 cursor-pointer whitespace-nowrap rounded-full border border-border-warm bg-surface px-2.5 py-1.5 text-[11px] font-medium text-charcoal-muted transition hover:text-charcoal"
                >
                  Clear
                </button>
              )}
            </>
          )}

          {status === 'ready' && surfaces.length === 0 && (
            <span className="whitespace-nowrap text-xs text-charcoal-muted">
              No clear wall or ceiling surfaces detected.
            </span>
          )}
        </div>
      </div>
    </section>
  )
}
