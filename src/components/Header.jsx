'use client'

export function Header() {
  return (
    <header className="relative z-40 border-b border-border-warm bg-surface">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-3.5 py-2.5 sm:px-5 sm:py-3 lg:px-6">
        {/* Brand Logo / Name */}
        <a href="#top" className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-sage text-white shadow-sm">
            <svg
              className="h-5 w-5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M19 11h-6V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-6a2 2 0 0 0-2-2Z" />
              <path d="M13 5l6 6" />
              <circle cx="8" cy="14" r="2.2" fill="currentColor" opacity="0.35" />
            </svg>
          </span>
          <div className="flex flex-col">
            <span className="font-display text-base font-bold leading-tight tracking-tight text-charcoal sm:text-lg">
              ColorSpace
            </span>
            <span className="text-[11px] font-medium leading-tight text-charcoal-muted">
              Paint Color Visualizer
            </span>
          </div>
        </a>

        {/* Simple navigation-style labels (visible on tablets & desktop) */}
        <nav aria-label="Section navigation" className="hidden items-center gap-2 sm:flex md:gap-5">
          <a
            href="#visualizer"
            className="inline-flex min-h-[40px] items-center rounded-lg px-2.5 text-sm font-medium text-charcoal-muted transition-colors hover:bg-ivory hover:text-charcoal"
          >
            Visualizer
          </a>
          <a
            href="#rooms"
            className="inline-flex min-h-[40px] items-center rounded-lg px-2.5 text-sm font-medium text-charcoal-muted transition-colors hover:bg-ivory hover:text-charcoal"
          >
            Rooms
          </a>
          <a
            href="#palette"
            className="inline-flex min-h-[40px] items-center rounded-lg px-2.5 text-sm font-medium text-charcoal-muted transition-colors hover:bg-ivory hover:text-charcoal"
          >
            Palette
          </a>
        </nav>

        {/* Demo Badge */}
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-sage/25 bg-sage-soft px-3 py-1 text-xs font-semibold tracking-wide text-sage-dark">
            <span className="h-1.5 w-1.5 rounded-full bg-sage" aria-hidden="true" />
            Client Demo
          </span>
        </div>
      </div>
    </header>
  )
}
