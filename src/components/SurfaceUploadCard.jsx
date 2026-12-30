'use client'

import { useRef } from 'react'

const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp']

/**
 * Reusable per-surface image upload control integrated inside the Main Image Card.
 * - Normal Mode renders EXACTLY ONE instance bound to the selected wall/ceiling.
 * - 3D Mode renders EXACTLY FIVE instances (Front, Left, Right, Back, Ceiling).
 */
export function SurfaceUploadCard({
  surfaceId,
  label,
  imageInfo = null,
  materialMode = 'color',
  isSelected = false,
  unavailableNote = null,
  onSelectSurface,
  onChangeMode,
  onUpload,
  onRemove,
  compact = false,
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
    <div
      onClick={() => onSelectSurface?.(surfaceId)}
      role={onSelectSurface ? 'button' : undefined}
      tabIndex={onSelectSurface ? 0 : undefined}
      onKeyDown={(e) => {
        if (onSelectSurface && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault()
          onSelectSurface(surfaceId)
        }
      }}
      className={`rounded-xl border transition ${
        onSelectSurface ? 'cursor-pointer' : ''
      } ${
        isSelected
          ? 'border-sage bg-sage-soft/45 ring-1 ring-sage/30'
          : 'border-border-warm bg-ivory/50 hover:border-sage/50'
      } ${compact ? 'p-2.5' : 'px-3.5 py-2.5'}`}
    >
      <input
        ref={inputRef}
        type="file"
        accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
        onChange={handleFile}
        className="hidden"
        aria-label={`Upload texture image for ${label}`}
      />

      {compact ? (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-1.5">
            <span className="truncate text-[11px] font-bold text-charcoal">{label}</span>
            {isSelected && (
              <span className="shrink-0 rounded-full bg-charcoal px-1.5 py-0.5 text-[8px] font-semibold text-white">
                Active
              </span>
            )}
          </div>

          {imageInfo?.url ? (
            <>
              <div className="flex items-center gap-2">
                <img
                  src={imageInfo.url}
                  alt={`${label} texture`}
                  className="h-9 w-9 shrink-0 rounded-lg border border-black/15 object-cover shadow-2xs"
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[10px] font-medium text-charcoal" title={imageInfo.name}>
                    {imageInfo.name}
                  </div>
                  <div className="mt-0.5 flex items-center gap-1">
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
              </div>

              <div className="grid grid-cols-2 gap-1 rounded-lg bg-surface p-0.5">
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
            </>
          ) : (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                inputRef.current?.click()
              }}
              className="inline-flex w-full cursor-pointer items-center justify-center gap-1 rounded-lg border border-dashed border-border-warm bg-surface px-2 py-2 text-[10px] font-semibold text-charcoal-muted transition hover:border-sage hover:text-sage-dark"
            >
              <svg className="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="17 8 12 3 7 8" />
                <line x1="12" y1="3" x2="12" y2="15" />
              </svg>
              Upload
            </button>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-charcoal">
                {label} · Texture / Reference Image
              </span>
              {unavailableNote && (
                <span className="rounded-full bg-ivory-dark px-2 py-0.5 text-[10px] font-medium text-charcoal-muted">
                  {unavailableNote}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-[11px] text-charcoal-muted">
              {imageInfo?.url
                ? materialMode === 'image'
                  ? 'Image texture active (paint color saved)'
                  : 'Paint color active (uploaded image saved)'
                : 'Select another wall above to manage its image separately.'}
            </p>
          </div>

          {imageInfo?.url ? (
            <div className="flex flex-wrap items-center gap-2.5">
              <img
                src={imageInfo.url}
                alt={`${label} texture`}
                className="h-9 w-9 shrink-0 rounded-lg border border-black/15 object-cover shadow-2xs"
              />
              <div className="grid w-32 grid-cols-2 gap-1 rounded-lg bg-surface p-0.5">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    onChangeMode?.(surfaceId, 'color')
                  }}
                  className={`cursor-pointer rounded-md py-1 text-[10px] font-semibold transition ${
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
                  className={`cursor-pointer rounded-md py-1 text-[10px] font-semibold transition ${
                    materialMode === 'image'
                      ? 'bg-sage text-white'
                      : 'text-charcoal-muted hover:text-charcoal'
                  }`}
                >
                  Image
                </button>
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  inputRef.current?.click()
                }}
                className="cursor-pointer rounded-lg border border-border-warm bg-surface px-2.5 py-1.5 text-[11px] font-semibold text-charcoal transition hover:border-sage"
              >
                Replace
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  onRemove?.(surfaceId)
                }}
                className="cursor-pointer rounded-lg border border-border-warm bg-surface px-2.5 py-1.5 text-[11px] font-semibold text-charcoal-muted transition hover:text-red-600"
              >
                Remove
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                inputRef.current?.click()
              }}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-dashed border-border-warm bg-surface px-3.5 py-2 text-xs font-semibold text-charcoal transition hover:border-sage hover:text-sage-dark"
            >
              <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="17 8 12 3 7 8" />
                <line x1="12" y1="3" x2="12" y2="15" />
              </svg>
              Upload Image
            </button>
          )}
        </div>
      )}
    </div>
  )
}
