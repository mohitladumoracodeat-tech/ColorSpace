'use client'

export function OutdoorPlaceholder({ onReturnIndoor }) {
  return (
    <section
      aria-label="Outdoor Mode coming soon"
      className="flex min-h-[420px] flex-col items-center justify-center rounded-2xl border border-dashed border-border-warm bg-surface px-6 py-12 text-center shadow-sm lg:min-h-[540px]"
    >
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-sage-soft text-sage-dark">
        <svg
          className="h-7 w-7"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M3 10.5L12 3l9 7.5" />
          <path d="M5 9.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.5" />
          <path d="M9 21v-6a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v6" />
        </svg>
      </div>

      <span className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-sage/25 bg-sage-soft px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-sage-dark">
        Planned for Future Update
      </span>

      <h2 className="font-display text-xl font-bold text-charcoal sm:text-2xl">
        Outdoor Mode is Coming Soon
      </h2>

      <p className="mt-2.5 max-w-md text-sm leading-relaxed text-charcoal-muted">
        Exterior facade visualization—including outdoor walls, boundary walls, gates, and daylight previews—is planned for a future release. Your indoor room colors, uploaded images, masks, and edits remain safely preserved.
      </p>

      <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
        <button
          type="button"
          onClick={() => onReturnIndoor?.('normal')}
          className="cursor-pointer rounded-xl bg-charcoal px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-sage-dark"
        >
          Back to Normal Mode
        </button>
        <button
          type="button"
          onClick={() => onReturnIndoor?.('3d')}
          className="cursor-pointer rounded-xl border border-border-warm bg-ivory px-4 py-2 text-xs font-semibold text-charcoal transition hover:border-sage/50 hover:bg-sage-soft/40"
        >
          Open 3D Mode
        </button>
      </div>
    </section>
  )
}
