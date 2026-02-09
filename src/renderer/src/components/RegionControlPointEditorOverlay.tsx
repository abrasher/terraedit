import { useMemo, useState } from 'react'

import type { ControlPointEditorState } from '@renderer/hooks/map/useMapInteractions'

interface RegionControlPointEditorOverlayProps {
  editor: ControlPointEditorState | null
  onClose: () => void
  onSetAbsolute: (value: number) => void
  onSetRelative: (delta: number) => void
  onDelete: () => void
}

function parseMetersInput(rawValue: string): number | null {
  const value = rawValue.trim().toLowerCase()
  if (!value) return null

  if (value.endsWith('cm')) {
    const parsed = Number.parseFloat(value.slice(0, -2).trim())
    return Number.isFinite(parsed) ? parsed / 100 : null
  }

  if (value.endsWith('m')) {
    const parsed = Number.parseFloat(value.slice(0, -1).trim())
    return Number.isFinite(parsed) ? parsed : null
  }

  const parsed = Number.parseFloat(value)
  return Number.isFinite(parsed) ? parsed : null
}

export function RegionControlPointEditorOverlay({
  editor,
  onClose,
  onSetAbsolute,
  onSetRelative,
  onDelete,
}: RegionControlPointEditorOverlayProps) {
  if (!editor) return null

  return (
    <RegionControlPointEditorForm
      key={`${editor.regionId}:${editor.pointId}:${editor.elevation}`}
      editor={editor}
      onClose={onClose}
      onSetAbsolute={onSetAbsolute}
      onSetRelative={onSetRelative}
      onDelete={onDelete}
    />
  )
}

interface RegionControlPointEditorFormProps {
  editor: ControlPointEditorState
  onClose: () => void
  onSetAbsolute: (value: number) => void
  onSetRelative: (delta: number) => void
  onDelete: () => void
}

function RegionControlPointEditorForm({
  editor,
  onClose,
  onSetAbsolute,
  onSetRelative,
  onDelete,
}: RegionControlPointEditorFormProps) {
  const [absoluteInput, setAbsoluteInput] = useState(editor.elevation.toFixed(2))
  const [relativeInput, setRelativeInput] = useState('')

  const positionStyle = useMemo(() => {
    return {
      left: `${Math.round(editor.pixel[0] + 10)}px`,
      top: `${Math.round(editor.pixel[1] - 10)}px`,
      transform: 'translate(0, -100%)',
    }
  }, [editor])

  const handleApplyAbsolute = () => {
    const parsed = parseMetersInput(absoluteInput)
    if (parsed === null) return
    onSetAbsolute(parsed)
  }

  const handleApplyRelative = () => {
    const parsed = parseMetersInput(relativeInput)
    if (parsed === null) return
    onSetRelative(parsed)
    setRelativeInput('')
  }

  return (
    <div
      className="pointer-events-auto absolute z-30 w-64 rounded-md border border-slate-700 bg-slate-900/95 p-3 text-slate-100 shadow-xl"
      style={positionStyle}
    >
      <div className="mb-2 flex items-center justify-between">
        <div className="text-xs font-semibold tracking-wide text-slate-300 uppercase">
          Control Point
        </div>
        <button
          type="button"
          className="text-xs text-slate-400 hover:text-slate-200"
          onClick={onClose}
          aria-label="Close control point editor"
        >
          Close
        </button>
      </div>

      <label className="mb-1 block text-xs text-slate-300">Absolute elevation (m)</label>
      <div className="mb-3 flex gap-2">
        <input
          className="min-w-0 flex-1 rounded border border-slate-700 bg-slate-800 px-2 py-1 text-sm"
          value={absoluteInput}
          onChange={(event) => setAbsoluteInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              handleApplyAbsolute()
            }
          }}
        />
        <button
          type="button"
          className="rounded border border-slate-600 px-2 py-1 text-xs hover:bg-slate-800"
          onClick={handleApplyAbsolute}
        >
          Apply
        </button>
      </div>

      <label className="mb-1 block text-xs text-slate-300">Relative change (+/- m or cm)</label>
      <div className="mb-3 flex gap-2">
        <input
          className="min-w-0 flex-1 rounded border border-slate-700 bg-slate-800 px-2 py-1 text-sm"
          placeholder="+10cm"
          value={relativeInput}
          onChange={(event) => setRelativeInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              handleApplyRelative()
            }
          }}
        />
        <button
          type="button"
          className="rounded border border-slate-600 px-2 py-1 text-xs hover:bg-slate-800"
          onClick={handleApplyRelative}
        >
          Apply
        </button>
      </div>

      <button
        type="button"
        className="rounded border border-red-500/60 px-2 py-1 text-xs text-red-200 hover:bg-red-500/10"
        onClick={onDelete}
      >
        Remove Point
      </button>
    </div>
  )
}
