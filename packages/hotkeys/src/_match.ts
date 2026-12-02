import { detectPlatform } from './platform.js'
import { keysEqual } from './_keyboard-event.js'
import { findStrokeCandidate, logicalKeySlot, modifierMask } from './_stroke-candidates.js'
import { parseHotkey } from './parse.js'
import type { KeyboardEventMatch } from './match.js'
import type { Hotkey, ParsedHotkey } from './hotkey.types.js'
import type { KeyInput } from './key-input.js'

/** Matches a key input and reports the winning candidate and release identity. */
export function matchKeyInput(
  input: KeyInput,
  hotkey: Hotkey | ParsedHotkey,
  platform: 'mac' | 'windows' | 'linux' = detectPlatform(),
): KeyboardEventMatch {
  const parsed = typeof hotkey === 'string' ? parseHotkey(hotkey, platform) : hotkey
  const targetModifiers = modifierMask(parsed.alt, parsed.ctrl, parsed.meta, parsed.shift)
  const targetSlot = parsed.code === undefined ? logicalKeySlot(parsed.key) : undefined

  const matched = findStrokeCandidate(input, (candidate) => {
    if (candidate.modifiers !== targetModifiers) return undefined
    if (parsed.code !== undefined) {
      return candidate.code === parsed.code ? candidate : undefined
    }
    return candidate.key !== undefined && candidate.slot === targetSlot ? candidate : undefined
  })

  if (!matched) return { matched: false, score: 0 }
  // Preserve the triggering code so keyup can reset a shortcut even if its character changes.
  return {
    matched: true,
    score: matched.score,
    source: matched.source,
    identity: { key: input.key, code: input.code },
  }
}

/** Compares two already-parsed hotkey strokes for structural identity. */
export function areParsedHotkeysEqual(a: ParsedHotkey, b: ParsedHotkey): boolean {
  if (a.ctrl !== b.ctrl || a.alt !== b.alt || a.shift !== b.shift || a.meta !== b.meta) return false
  if (a.code !== undefined || b.code !== undefined) return a.code === b.code
  return keysEqual(a.key, b.key)
}
