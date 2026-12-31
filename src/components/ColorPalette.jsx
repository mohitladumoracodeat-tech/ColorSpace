'use client'

import { useEffect, useMemo, useState } from 'react'
import { useBirlaOpusCatalogue } from '@/hooks/useBirlaOpusCatalogue'
import { isLightColor, isValidHex, normalizeHex } from '../utils/colorEngine'

const PAGE_SIZE = 72

export function ColorPalette({
  activeTarget = 'wall', // 'wall' | 'ceiling'
  activeSurfaceName = 'Wall',
  onChangeTarget,
  wallColor = null,
  ceilingColor = null,
  paintStrength = 1.0,
  onChangePaintStrength,
  hasWallMask = false,
  hasCeilingMask = false,
  onSelectWallColor,
  onSelectCeilingColor,
  disabled = false,
}) {
  const { colours, categories, collections, loading, error, retry } = useBirlaOpusCatalogue()

  const [searchQuery, setSearchQuery] = useState('')
  const [activeCategory, setActiveCategory] = useState('All')
  const [activeCollection, setActiveCollection] = useState('All')
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)

  const selectedColor = activeTarget === 'ceiling' ? ceilingColor : wallColor
  const [customHexInput, setCustomHexInput] = useState(
    selectedColor?.hex || (activeTarget === 'ceiling' ? '#F3F4F2' : '#5E7363'),
  )
  const [hexError, setHexError] = useState('')

  useEffect(() => {
    if (selectedColor?.hex) {
      setCustomHexInput(selectedColor.hex.toUpperCase())
      setHexError('')
    } else {
      setCustomHexInput(activeTarget === 'ceiling' ? '#F3F4F2' : '#5E7363')
    }
  }, [selectedColor?.hex, activeTarget])

  // Reset pagination whenever filters change
  useEffect(() => {
    setVisibleCount(PAGE_SIZE)
  }, [searchQuery, activeCategory, activeCollection])

  const filteredColors = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return colours.filter((c) => {
      if (activeCategory !== 'All' && c.category !== activeCategory) return false
      if (activeCollection !== 'All' && c.collection !== activeCollection) return false
      if (q) {
        const matchName = String(c.name || '').toLowerCase().includes(q)
        const matchCode = String(c.shadeCode || '').toLowerCase().includes(q)
        const matchHex = String(c.hex || '').toLowerCase().includes(q)
        if (!matchName && !matchCode && !matchHex) return false
      }
      return true
    })
  }, [colours, searchQuery, activeCategory, activeCollection])

  const displayedColors = useMemo(
    () => filteredColors.slice(0, visibleCount),
    [filteredColors, visibleCount],
  )

  const hasMore = displayedColors.length < filteredColors.length
  const hasFilters =
    searchQuery.trim() !== '' || activeCategory !== 'All' || activeCollection !== 'All'

  // Split visible swatches into 3 balanced columns for the stacked overlapping deck
  const columns = useMemo(() => {
    const cols = [[], [], []]
    displayedColors.forEach((swatch, idx) => {
      cols[idx % 3].push(swatch)
    })
    return cols
  }, [displayedColors])

  const activeSurfaceLabel = activeTarget === 'ceiling' ? 'Ceiling' : activeSurfaceName

  const clearFilters = () => {
    setSearchQuery('')
    setActiveCategory('All')
    setActiveCollection('All')
  }

  const applyColor = (colorObj) => {
    if (disabled || !colorObj?.hex) return
    if (activeTarget === 'ceiling') {
      onSelectCeilingColor?.(colorObj)
    } else {
      onSelectWallColor?.(colorObj)
    }
  }

  const handleApplyCustomHex = (rawValue) => {
    if (disabled) return
    const normalized = normalizeHex(rawValue)
    if (!isValidHex(normalized)) {
      setHexError('Enter a valid 6-digit HEX code (e.g. #5E7363).')
      return
    }
    setHexError('')
    applyColor({
      id: `custom-${normalized}`,
      name: 'Custom Color',
      shadeCode: 'CUSTOM',
      hex: normalized,
      category: 'Custom',
      isOfficialHex: false,
    })
  }

  return (
    <div id="palette" className="scroll-mt-8 isolate relative z-10 h-full min-h-0">
      {/* On lg+, match the exact rendered height of the Main Image Card column beside it */}
      <div className="relative pt-9 lg:absolute lg:inset-0 lg:flex lg:flex-col">
        {/* Local Floating Selected-Color Information Panel (anchored to card, never above navbar) */}
        <div
          className="pointer-events-none absolute left-1/2 top-0 z-20 flex w-[calc(100%-24px)] max-w-[336px] -translate-x-1/2 items-center gap-3 rounded-2xl border-2 border-white bg-surface px-4 py-2.5 shadow-[0_10px_28px_rgba(42,45,43,0.14)] ring-1 ring-border-warm"
          aria-live="polite"
        >
          <span
            className="h-11 w-11 shrink-0 rounded-xl border border-black/15 shadow-inner transition-colors duration-200"
            style={{ backgroundColor: selectedColor?.hex || '#EDEAE2' }}
            aria-hidden="true"
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-sm font-bold leading-tight text-charcoal">
                {selectedColor ? selectedColor.name : 'Original Surface'}
              </span>
              <span className="shrink-0 rounded-full bg-sage-soft px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-sage-dark">
                {activeSurfaceLabel}
              </span>
            </div>
            <div className="mt-0.5 flex items-center gap-2 font-mono text-[11px] uppercase tabular-nums text-charcoal-muted">
              <span>{selectedColor?.shadeCode ? selectedColor.shadeCode : '—'}</span>
              <span>·</span>
              <span>{selectedColor?.hex || 'No paint'}</span>
            </div>
          </div>
        </div>

        <aside
          aria-label="Birla Opus Paint Color Library"
          className="relative z-10 flex min-h-0 flex-1 flex-col rounded-2xl border border-border-warm bg-surface px-4 pb-4 pt-12 shadow-sm sm:px-5"
        >
          {/* Card Header */}
          <div className="mb-2.5 flex shrink-0 items-start justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-semibold leading-tight tracking-tight text-charcoal sm:text-lg">
                Birla Opus Colour Library
              </h2>
              <p className="mt-0.5 text-[11px] text-charcoal-muted">
                {loading
                  ? 'Loading official shades…'
                  : disabled
                    ? 'Click AI Generate to enable paint colours.'
                    : `${filteredColors.length.toLocaleString()} official shades`}
              </p>
            </div>
            <span className="shrink-0 rounded-full bg-sage-soft px-2.5 py-0.5 font-mono text-[11px] font-semibold text-sage-dark">
              {filteredColors.length}
            </span>
          </div>

          {/* Independent Wall Color / Ceiling Color Switcher */}
          <div
            className="mb-2.5 grid shrink-0 grid-cols-2 gap-2"
            role="tablist"
            aria-label="Surface color target"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTarget === 'wall'}
              onClick={() => onChangeTarget?.('wall')}
              className={`flex cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-left text-xs font-semibold transition ${
                activeTarget === 'wall'
                  ? 'border-charcoal bg-charcoal text-white shadow-2xs'
                  : 'border-border-warm bg-ivory/60 text-charcoal hover:border-sage/50'
              }`}
            >
              <span className="truncate">Wall Color</span>
              <span
                className="h-3.5 w-3.5 shrink-0 rounded-sm border border-black/15"
                style={{ backgroundColor: wallColor?.hex || '#FFFFFF' }}
              />
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTarget === 'ceiling'}
              onClick={() => onChangeTarget?.('ceiling')}
              disabled={!disabled && !hasCeilingMask}
              title={
                !disabled && !hasCeilingMask
                  ? 'No ceiling detected in this image'
                  : 'Edit ceiling color'
              }
              className={`flex cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-left text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-45 ${
                activeTarget === 'ceiling'
                  ? 'border-charcoal bg-charcoal text-white shadow-2xs'
                  : 'border-border-warm bg-ivory/60 text-charcoal hover:border-sage/50'
              }`}
            >
              <span className="truncate">Ceiling Color</span>
              <span
                className="h-3.5 w-3.5 shrink-0 rounded-sm border border-black/15"
                style={{ backgroundColor: ceilingColor?.hex || '#FFFFFF' }}
              />
            </button>
          </div>

          {/* Search + Family & Collection Filters */}
          <div className="mb-2.5 flex shrink-0 flex-col gap-1.5">
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name, code (e.g. WW 0001) or HEX…"
              aria-label="Search Birla Opus colours by name or shade code"
              className="min-h-[40px] w-full rounded-xl border border-border-warm bg-ivory/70 px-3 py-2 text-xs text-charcoal placeholder:text-charcoal-muted/75 focus:border-sage focus:bg-surface focus:outline-none"
            />
            <div className="grid grid-cols-2 gap-1.5">
              <select
                aria-label="Filter colour family"
                value={activeCategory}
                onChange={(e) => setActiveCategory(e.target.value)}
                className="min-h-[40px] w-full cursor-pointer rounded-lg border border-border-warm bg-surface px-2.5 py-1.5 text-[11px] font-medium text-charcoal focus:border-sage focus:outline-none"
              >
                <option value="All">Family: All</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.name}>
                    {cat.name} ({cat.count})
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter colour collection"
                value={activeCollection}
                onChange={(e) => setActiveCollection(e.target.value)}
                className="min-h-[40px] w-full cursor-pointer rounded-lg border border-border-warm bg-surface px-2.5 py-1.5 text-[11px] font-medium text-charcoal focus:border-sage focus:outline-none"
              >
                <option value="All">Collection: All</option>
                {collections.map((col) => (
                  <option key={col.id} value={col.name}>
                    {col.name} ({col.count})
                  </option>
                ))}
              </select>
            </div>

            {hasFilters && (
              <div className="flex items-center justify-between px-0.5 text-[10px]">
                <span className="text-charcoal-muted">
                  Showing {displayedColors.length} of {filteredColors.length}
                </span>
                <button
                  type="button"
                  onClick={clearFilters}
                  className="cursor-pointer font-semibold text-sage-dark hover:underline"
                >
                  Clear filters
                </button>
              </div>
            )}
          </div>

          {/* Loading / Error / Empty / 3-Column Tightly Overlapping Stacked Swatch Deck */}
          <div className="thin-scroll min-h-[240px] max-h-[420px] flex-1 overflow-y-auto px-1 pb-2 pt-4 lg:min-h-0 lg:max-h-none">
            {loading && (
              <div className="flex h-40 flex-col items-center justify-center gap-2 text-xs text-charcoal-muted">
                <div className="h-5 w-5 animate-spin rounded-full border-2 border-sage/30 border-t-sage" />
                Loading Birla Opus catalogue…
              </div>
            )}

            {!loading && error && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-center text-xs text-amber-800">
                <p>{error}</p>
                <button
                  type="button"
                  onClick={retry}
                  className="mt-2 cursor-pointer rounded-lg bg-charcoal px-3 py-1 text-[11px] font-semibold text-white"
                >
                  Retry
                </button>
              </div>
            )}

            {!loading && !error && filteredColors.length === 0 && (
              <div className="py-8 text-center text-xs text-charcoal-muted">
                No matching Birla Opus shades found.
              </div>
            )}

            {!loading && !error && displayedColors.length > 0 && (
              <>
                <div className="grid grid-cols-3 gap-2">
                  {columns.map((colSwatches, colIdx) => (
                    <div key={colIdx} className="flex flex-col pb-4">
                      {colSwatches.map((swatch, rowIdx) => {
                        const isSelected =
                          (selectedColor?.id && selectedColor.id === swatch.id) ||
                          selectedColor?.hex?.toUpperCase() === swatch.hex?.toUpperCase()
                        const light = isLightColor(swatch.hex)
                        return (
                          <button
                            key={swatch.id}
                            type="button"
                            disabled={
                              disabled ||
                              (activeTarget === 'wall' ? !hasWallMask : !hasCeilingMask)
                            }
                            onClick={() => applyColor(swatch)}
                            aria-label={`${swatch.name} ${swatch.shadeCode} ${swatch.hex}`}
                            aria-pressed={isSelected}
                            title={`${swatch.name} (${swatch.shadeCode} · ${swatch.hex})`}
                            className={`relative h-[68px] w-full cursor-pointer rounded-xl border opacity-100 transition-transform duration-200 ease-out disabled:cursor-not-allowed ${
                              rowIdx > 0 ? '-mt-7' : ''
                            } ${
                              isSelected
                                ? '-translate-y-3 border-2 border-charcoal shadow-lg ring-2 ring-white'
                                : 'border-black/20 shadow-[0_-2px_5px_rgba(0,0,0,0.12)] hover:-translate-y-3 hover:shadow-md'
                            }`}
                            style={{
                              backgroundColor: swatch.hex,
                              zIndex: isSelected ? 40 : rowIdx + 1,
                            }}
                          >
                            {isSelected && (
                              <span
                                className={`absolute right-1.5 top-1.5 flex h-4 w-4 items-center justify-center rounded-full shadow-xs ${
                                  light ? 'bg-charcoal text-white' : 'bg-white text-charcoal'
                                }`}
                                aria-hidden="true"
                              >
                                <svg
                                  className="h-2.5 w-2.5"
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="3.2"
                                >
                                  <polyline points="20 6 9 17 4 12" />
                                </svg>
                              </span>
                            )}
                          </button>
                        )
                      })}
                    </div>
                  ))}
                </div>

                {hasMore && (
                  <button
                    type="button"
                    onClick={() => setVisibleCount((n) => n + PAGE_SIZE)}
                    className="mt-1 min-h-[44px] w-full cursor-pointer rounded-xl border border-border-warm bg-ivory py-2 text-xs font-semibold text-charcoal transition hover:border-sage hover:text-sage-dark"
                  >
                    Load more ({filteredColors.length - displayedColors.length} remaining)
                  </button>
                )}
              </>
            )}
          </div>

          {/* Custom HEX Color Picker */}
          <div className="mt-3 shrink-0 rounded-xl border border-border-warm bg-ivory/70 p-2.5">
            <label
              htmlFor="custom-hex-input"
              className="mb-1 block text-[11px] font-semibold text-charcoal"
            >
              Custom {activeTarget === 'ceiling' ? 'Ceiling' : 'Wall'} HEX
            </label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                disabled={disabled}
                aria-label={`Pick custom ${activeTarget} color`}
                value={
                  isValidHex(normalizeHex(customHexInput))
                    ? normalizeHex(customHexInput)
                    : '#5E7363'
                }
                onChange={(e) => {
                  if (disabled) return
                  const val = e.target.value.toUpperCase()
                  setCustomHexInput(val)
                  setHexError('')
                  applyColor({
                    id: `custom-${val}`,
                    name: 'Custom Color',
                    shadeCode: 'CUSTOM',
                    hex: val,
                    category: 'Custom',
                    isOfficialHex: false,
                  })
                }}
                className="h-8 w-9 shrink-0 cursor-pointer overflow-hidden rounded-lg border border-border-warm bg-surface p-0.5 disabled:cursor-not-allowed"
              />
              <input
                id="custom-hex-input"
                type="text"
                disabled={disabled}
                value={customHexInput}
                onChange={(e) => {
                  setCustomHexInput(e.target.value)
                  setHexError('')
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    handleApplyCustomHex(customHexInput)
                  }
                }}
                placeholder={activeTarget === 'ceiling' ? '#F3F4F2' : '#5E7363'}
                maxLength={7}
                className="w-full rounded-lg border border-border-warm bg-surface px-2.5 py-1.5 font-mono text-xs uppercase text-charcoal focus:border-sage focus:outline-none focus:ring-2 focus:ring-sage/20 disabled:cursor-not-allowed"
              />
              <button
                type="button"
                disabled={disabled}
                onClick={() => handleApplyCustomHex(customHexInput)}
                className="shrink-0 cursor-pointer whitespace-nowrap rounded-lg bg-sage px-2.5 py-1.5 text-xs font-semibold text-white transition hover:bg-sage-dark disabled:cursor-not-allowed"
              >
                {activeTarget === 'ceiling' ? 'Apply Ceiling' : 'Apply Wall'}
              </button>
            </div>
            {hexError && <p className="mt-1 text-[11px] font-medium text-red-600">{hexError}</p>}
          </div>

          {/* Paint Coverage Slider */}
          <div className="mt-2 shrink-0 rounded-xl border border-border-warm bg-ivory/60 px-3 py-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <label htmlFor="paint-strength-slider" className="font-semibold text-charcoal">
                Paint Coverage
              </label>
              <span className="font-mono font-semibold text-sage-dark">
                {Math.round(paintStrength * 100)}%
              </span>
            </div>
            <input
              id="paint-strength-slider"
              type="range"
              min="0.6"
              max="1"
              step="0.02"
              disabled={disabled}
              value={paintStrength}
              onChange={(e) => onChangePaintStrength?.(Number(e.target.value))}
              className="mt-1 w-full accent-sage disabled:cursor-not-allowed"
            />
          </div>
        </aside>
      </div>
    </div>
  )
}
