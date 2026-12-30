'use client'

import { useRef, useState } from 'react'

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024 // 10 MB

export function RoomSelector({
  rooms,
  activeRoomId,
  onSelectRoom,
  onUploadPhoto,
  uploadedRoom,
  fileInputRef: externalFileInputRef,
}) {
  const internalFileInputRef = useRef(null)
  const fileInputRef = externalFileInputRef || internalFileInputRef
  const [uploadError, setUploadError] = useState('')
  const [isDragging, setIsDragging] = useState(false)

  const validateAndLoadFile = (file) => {
    setUploadError('')
    if (!file) return

    if (!ALLOWED_TYPES.includes(file.type)) {
      setUploadError('Please upload a JPG, PNG, or WEBP image.')
      return
    }

    if (file.size > MAX_FILE_SIZE_BYTES) {
      setUploadError('File is too large. Maximum size is 10 MB.')
      return
    }

    onUploadPhoto(file)
  }

  const handleFileChange = (event) => {
    const file = event.target.files?.[0]
    validateAndLoadFile(file)
    // Reset input so re-selecting the same file triggers onChange
    event.target.value = ''
  }

  const handleDrop = (event) => {
    event.preventDefault()
    setIsDragging(false)
    const file = event.dataTransfer.files?.[0]
    validateAndLoadFile(file)
  }

  return (
    <section
      id="rooms"
      aria-label="Room selection and photo upload"
      className="scroll-mt-20 rounded-2xl border border-border-warm bg-surface p-5 shadow-sm sm:p-6"
    >
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-sm font-bold uppercase tracking-wider text-charcoal">
            Room Templates
          </h2>
          <p className="mt-0.5 text-xs text-charcoal-muted">
            Select a ready-made interior or upload your own photo (processed locally in your browser).
          </p>
        </div>

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-sage/30 bg-sage-soft px-3.5 py-2 text-xs font-semibold text-sage-dark transition hover:bg-sage hover:text-white"
        >
          <svg
            className="h-4 w-4"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
            <polyline points="17 8 12 3 7 8" />
            <line x1="12" y1="3" x2="12" y2="15" />
          </svg>
          Upload Your Room
        </button>

        <input
          ref={fileInputRef}
          type="file"
          accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
          onChange={handleFileChange}
          className="hidden"
          aria-label="Upload room photo"
        />
      </div>

      {/* Room Thumbnail Gallery */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {rooms.map((room) => {
          const isActive = activeRoomId === room.id
          return (
            <button
              key={room.id}
              type="button"
              onClick={() => {
                setUploadError('')
                onSelectRoom(room)
              }}
              aria-pressed={isActive}
              className={`group flex cursor-pointer flex-col overflow-hidden rounded-xl border text-left transition ${
                isActive
                  ? 'border-sage bg-sage-soft/50 ring-2 ring-sage/30'
                  : 'border-border-warm bg-ivory/40 hover:border-sage/50 hover:bg-surface'
              }`}
            >
              <div className="relative aspect-[4/3] w-full overflow-hidden bg-ivory-dark">
                <img
                  src={room.src}
                  alt={room.name}
                  className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                  loading="lazy"
                />
                {isActive && (
                  <span className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-sage text-white shadow">
                    <svg className="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  </span>
                )}
              </div>
              <div className="px-2.5 py-2">
                <div className="truncate text-xs font-semibold text-charcoal">{room.name}</div>
                <div className="truncate text-[11px] text-charcoal-muted">{room.subtitle}</div>
              </div>
            </button>
          )
        })}

        {/* Upload Dropzone / Active Uploaded Room Card */}
        <div
          onDragOver={(e) => {
            e.preventDefault()
            setIsDragging(true)
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          onClick={() => {
            if (uploadedRoom && activeRoomId !== uploadedRoom.id) {
              setUploadError('')
              onSelectRoom(uploadedRoom)
            } else {
              fileInputRef.current?.click()
            }
          }}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              if (uploadedRoom && activeRoomId !== uploadedRoom.id) {
                setUploadError('')
                onSelectRoom(uploadedRoom)
              } else {
                fileInputRef.current?.click()
              }
            }
          }}
          className={`flex cursor-pointer flex-col overflow-hidden rounded-xl border border-dashed text-left transition ${
            activeRoomId === uploadedRoom?.id
              ? 'border-sage bg-sage-soft/50 ring-2 ring-sage/30'
              : isDragging
                ? 'border-sage bg-sage-soft'
                : 'border-border-warm bg-ivory/60 hover:border-sage/60 hover:bg-sage-soft/30'
          }`}
        >
          {uploadedRoom ? (
            <>
              <div className="relative aspect-[4/3] w-full overflow-hidden bg-ivory-dark">
                <img
                  src={uploadedRoom.src}
                  alt={uploadedRoom.name}
                  className="h-full w-full object-cover"
                />
                <span className="absolute left-1.5 top-1.5 rounded bg-charcoal/75 px-1.5 py-0.5 text-[10px] font-medium text-white">
                  Uploaded
                </span>
                {activeRoomId === uploadedRoom.id && (
                  <span className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-sage text-white shadow">
                    <svg className="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  </span>
                )}
              </div>
              <div className="px-2.5 py-2">
                <div className="truncate text-xs font-semibold text-charcoal">{uploadedRoom.name}</div>
                <div className="truncate text-[11px] text-charcoal-muted">Click to replace</div>
              </div>
            </>
          ) : (
            <div className="flex h-full min-h-[110px] flex-col items-center justify-center px-2 py-4 text-center">
              <span className="mb-1.5 flex h-8 w-8 items-center justify-center rounded-full bg-surface text-sage shadow-xs">
                <svg
                  className="h-4 w-4"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M12 5v14M5 12h14" />
                </svg>
              </span>
              <span className="text-xs font-semibold text-charcoal">Your Photo</span>
              <span className="mt-0.5 text-[10px] text-charcoal-muted">JPG, PNG, WEBP · Max 10 MB</span>
            </div>
          )}
        </div>
      </div>

      {uploadError && (
        <div
          role="alert"
          className="mt-3 flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700"
        >
          <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="12" cy="12" r="10" />
            <line x1="12" y1="8" x2="12" y2="12" />
            <line x1="12" y1="16" x2="12.01" y2="16" />
          </svg>
          <span>{uploadError}</span>
        </div>
      )}
    </section>
  )
}
