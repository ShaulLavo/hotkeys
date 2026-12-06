import { normalizeKeyName } from './constants.js'
import { shouldIgnoreInputEvent } from './_event-target.js'
import { beginRecording, captureRecordingEvent, endRecording } from './_recording-guard.js'
import { keyInputFromKeyboardEvent } from './adapters/browser.js'
import { isModifierKey, normalizeHotkey, parseKeyInput } from './parse.js'
import { validateHotkey } from './validate.js'
import type {
  RecorderKeyMode,
  RecorderModifierMode,
  RecorderOptions,
  RecorderRejection,
} from './recorder-options.js'
import type { Hotkey } from './hotkey.types.js'

/**
 * Converts a keydown to a replayable chord, preserving physical codes by default.
 * Returns null for composition, modifier-only input, or unusable physical input.
 * Key mode retains the produced character; neither mode guesses layout letters.
 */
export function hotkeyChordFromKeydown(
  event: KeyboardEvent,
  platform: 'mac' | 'windows' | 'linux',
  recordBy: RecorderKeyMode = 'code',
  modifierMode: RecorderModifierMode = 'adaptive',
): Hotkey | null {
  const input = keyInputFromKeyboardEvent(event, platform)
  if (input.composing || isModifierKey(normalizeKeyName(event.key)) || event.key === 'AltGraph')
    return null
  if (
    recordBy === 'code' &&
    (!/^[A-Za-z][A-Za-z0-9]*$/.test(event.code) ||
      event.code === 'Unidentified' ||
      input.modifiers.altGraph)
  )
    return null
  const parsed = parseKeyInput(input)
  const options = { platform, mode: modifierMode === 'adaptive' ? 'adaptive' : 'resolved' } as const
  if (recordBy === 'code') {
    // Remove logical identity rather than placing a physical code in the key field.
    const { ctrl, shift, alt, meta, modifiers } = parsed
    return normalizeHotkey(
      { ctrl, shift, alt, meta, modifiers, code: event.code },
      options,
    ) as Hotkey
  }
  return parsed.key ? (normalizeHotkey(parsed, options) as Hotkey) : null
}

/**
 * Explains why a physical chord cannot be recorded before syntax/policy checks.
 * Logical mode deliberately accepts produced characters instead of requiring a code.
 */
function chordRejection(
  event: KeyboardEvent,
  options: RecorderOptions,
): RecorderRejection | undefined {
  if (options.recordBy === 'key') return undefined
  // AltGr is character entry, often reported as synthetic Ctrl+Alt; macOS Option is handled separately.
  if (keyInputFromKeyboardEvent(event, options.platform).modifiers.altGraph)
    return {
      reason: 'alt-graph',
      message:
        'AltGraph character entry cannot be recorded as a physical shortcut. Use key mode for characters.',
    }
  if (!/^[A-Za-z][A-Za-z0-9]*$/.test(event.code) || event.code === 'Unidentified')
    return {
      reason: 'missing-code',
      message: 'This event has no usable physical key code.',
    }
  return undefined
}

/** Starts a capture-phase recording session and returns an idempotent teardown function. */
export function startRecordingSession(
  owner: object,
  getOptions: () => RecorderOptions & { ignoreInputs?: boolean },
  fallbackPlatform: 'mac' | 'windows' | 'linux',
  onCancel: () => void,
  onClear: () => void,
  onKey: (event: KeyboardEvent, platform: 'mac' | 'windows' | 'linux') => void,
): () => void {
  let active = true
  beginRecording(owner)

  const handler = (event: KeyboardEvent) => {
    if (!active) return
    const options = getOptions()
    // If ignoreInputs is enabled (default) and focus is in an input element,
    // let the event pass through so the user can type normally.
    // Escape is the exception — it should always cancel recording.
    if (
      options.ignoreInputs !== false &&
      event.key !== 'Escape' &&
      shouldIgnoreInputEvent(event, document, document)
    )
      return

    const platform = options.platform ?? fallbackPlatform
    if (keyInputFromKeyboardEvent(event, platform).composing) return
    captureRecordingEvent(event)
    event.preventDefault()
    event.stopPropagation()
    if (event.repeat) return
    if (event.key === 'Escape') {
      onCancel()
      return
    }
    if (
      (event.key === 'Backspace' || event.key === 'Delete') &&
      !event.ctrlKey &&
      !event.shiftKey &&
      !event.altKey &&
      !event.metaKey
    ) {
      onClear()
      return
    }
    onKey(event, platform)
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('keydown', handler, true)
  }

  return () => {
    endRecording(owner)
    if (!active) return
    active = false
    if (typeof document !== 'undefined') {
      document.removeEventListener('keydown', handler, true)
    }
  }
}

/** Parses and validates one recorded chord, forwarding rejections to options.onReject. */
export function captureRecordedChord(
  event: KeyboardEvent,
  options: RecorderOptions,
  platform: 'mac' | 'windows' | 'linux',
): Hotkey | null {
  if (isModifierKey(event.key) || event.key === 'AltGraph') return null
  const rejection = chordRejection(event, { ...options, platform })
  if (rejection) {
    options.onReject?.(rejection)
    return null
  }
  const finalHotkey = hotkeyChordFromKeydown(
    event,
    platform,
    options.recordBy,
    options.modifierMode,
  )
  if (finalHotkey === null) return null

  const validation = validateHotkey(finalHotkey)
  if (!validation.valid) {
    options.onReject?.({
      reason: 'invalid',
      message: validation.errors.join('; '),
      hotkey: finalHotkey,
    })
    return null
  }
  return finalHotkey
}
