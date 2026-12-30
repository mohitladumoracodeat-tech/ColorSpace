'use client'

export function ControlsBar({
  canUndo,
  canRedo,
  canReset,
  showComparison,
  hasColor,
  downloaded,
  onUndo,
  onRedo,
  onReset,
  onToggleComparison,
  onDownload,
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-warm bg-ivory/60 px-4 py-3 sm:px-5">
      <div className="flex flex-wrap items-center gap-2">
        {/* Undo */}
        <button
          type="button"
          onClick={onUndo}
          disabled={!canUndo}
          title="Undo last color change"
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-border-warm bg-surface px-3 py-2 text-xs font-semibold text-charcoal shadow-2xs transition hover:border-sage/50 hover:bg-sage-soft/40 disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:border-border-warm disabled:hover:bg-surface"
        >
          <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9 14 4 9l5-5" />
            <path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5v0a5.5 5.5 0 0 1-5.5 5.5H11" />
          </svg>
          Undo
        </button>

        {/* Redo */}
        <button
          type="button"
          onClick={onRedo}
          disabled={!canRedo}
          title="Redo color change"
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-border-warm bg-surface px-3 py-2 text-xs font-semibold text-charcoal shadow-2xs transition hover:border-sage/50 hover:bg-sage-soft/40 disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:border-border-warm disabled:hover:bg-surface"
        >
          <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="m15 14 5-5-5-5" />
            <path d="M20 9H9.5A5.5 5.5 0 0 0 4 14.5v0A5.5 5.5 0 0 0 9.5 20H13" />
          </svg>
          Redo
        </button>

        {/* Reset */}
        <button
          type="button"
          onClick={onReset}
          disabled={!canReset}
          title="Reset to original image"
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-border-warm bg-surface px-3 py-2 text-xs font-semibold text-charcoal shadow-2xs transition hover:border-sage/50 hover:bg-sage-soft/40 disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:border-border-warm disabled:hover:bg-surface"
        >
          <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
            <path d="M3 3v5h5" />
          </svg>
          Reset
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {/* Before / After Comparison Toggle */}
        <button
          type="button"
          onClick={onToggleComparison}
          disabled={!hasColor}
          aria-pressed={showComparison}
          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold shadow-2xs transition disabled:cursor-not-allowed disabled:opacity-45 ${
            showComparison && hasColor
              ? 'border-sage bg-sage text-white'
              : 'border-border-warm bg-surface text-charcoal hover:border-sage/50 hover:bg-sage-soft/40'
          }`}
        >
          <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <line x1="12" y1="4" x2="12" y2="20" />
          </svg>
          Before / After
        </button>

        {/* Download Design */}
        <button
          type="button"
          onClick={onDownload}
          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white shadow-sm transition ${
            downloaded ? 'bg-sage hover:bg-sage-dark' : 'bg-charcoal hover:bg-sage-dark'
          }`}
        >
          {downloaded ? (
            <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="20 6 9 17 4 12" />
            </svg>
          ) : (
            <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line x1="12" y1="15" x2="12" y2="3" />
            </svg>
          )}
          {downloaded ? 'Saved PNG' : 'Download Design'}
        </button>
      </div>
    </div>
  )
}
