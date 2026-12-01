import { isSingleLetterKey } from './constants.js'
import {
  allowsCodeFallback,
  allowsImplicitShift,
  codeToLogicalKey,
  isPrintableKey,
} from './_keyboard-event.js'
import type { KeyInput } from './key-input.js'

export type StrokeCandidateSource = 'key' | 'code' | 'fallback'

export type StrokeCandidate = {
  readonly source: StrokeCandidateSource
  readonly slot: string
  readonly key?: string
  readonly code?: string
  readonly modifiers: number
  readonly score: 1 | 2 | 3
}

export type StrokeCandidateInput = Readonly<Pick<KeyInput, 'key' | 'code' | 'modifiers'>> & {
  readonly composing?: boolean
}

export function modifierMask(alt: boolean, ctrl: boolean, meta: boolean, shift: boolean): number {
  return (alt ? 1 : 0) | (ctrl ? 2 : 0) | (meta ? 4 : 0) | (shift ? 8 : 0)
}

export function physicalSlot(code: string): string {
  return `[${code}]`
}

/**
 * Canonical slot key for logical bindings across trie insertion, trie lookup, and standalone
 * matching. Single-code-point case-folding maps `ß`/`ẞ` and supplementary-plane letter pairs
 * (`𐐀`/`𐐨`) to the same slot while preserving accents and multi-code-point expansions like `İ`.
 */
export function logicalKeySlot(key: string): string {
  if (key.length === 1) {
    const code = key.charCodeAt(0)
    if (code >= 97 && code <= 122) return key
    if (code >= 65 && code <= 90) return String.fromCharCode(code + 32)
  }
  if (!isSingleLetterKey(key)) return key
  const lower = key.toLowerCase()
  return isSingleLetterKey(lower) ? lower : key
}

/**
 * Visits stroke candidates in priority order so `matchKeyInput` and `trieStep` share one matcher:
 * exact printed key (3), exact physical `[code]` (3), implicit-Shift glyph (2), then positional
 * fallback via `codeToLogicalKey` (1, gated on `allowsCodeFallback`).
 *
 * During IME composition, emits zero printable, Space, physical, implicit-Shift, or
 * positional-fallback candidates; only exact named non-printable keys (e.g. Escape, Enter, Tab)
 * are emitted.
 */
export function findStrokeCandidate<T>(
  input: StrokeCandidateInput,
  visit: (candidate: StrokeCandidate) => T | undefined,
): T | undefined {
  const { alt, ctrl, meta, shift, altGraph } = input.modifiers
  // AltGr synthesizes Control+Alt to type a glyph; suppress synthetic ctrl/alt for all candidates.
  const modifiers = modifierMask(alt && !altGraph, ctrl && !altGraph, meta, shift)

  if (input.composing) {
    if (!isComposingNamedKey(input.key)) return undefined
    return visit({ source: 'key', slot: input.key, key: input.key, modifiers, score: 3 })
  }

  const keySlot = input.key ? logicalKeySlot(input.key) : ''
  if (keySlot) {
    const exact = visit({ source: 'key', slot: keySlot, key: input.key, modifiers, score: 3 })
    if (exact !== undefined) return exact
  }

  if (input.code) {
    const physical = visit({
      source: 'code',
      slot: physicalSlot(input.code),
      code: input.code,
      modifiers,
      score: 3,
    })
    if (physical !== undefined) return physical
  }

  if (shift && allowsImplicitShift(input.key)) {
    const implicit = visit({
      source: 'key',
      slot: keySlot,
      key: input.key,
      modifiers: modifiers & ~8,
      score: 2,
    })
    if (implicit !== undefined) return implicit
  }

  if (!allowsCodeFallback(input)) return undefined
  const fallbackKey = codeToLogicalKey(input.code)
  if (!fallbackKey) return undefined
  const fallbackSlot = logicalKeySlot(fallbackKey)
  if (fallbackSlot === keySlot) return undefined
  return visit({
    source: 'fallback',
    slot: fallbackSlot,
    key: fallbackKey,
    modifiers,
    score: 1,
  })
}

function isComposingNamedKey(key: string): boolean {
  if (!key || isPrintableKey(key)) return false
  // Normalization converts literal `' '` into `'Space'`; Space is printable text input during IME.
  return key !== 'Space' && key !== 'Process' && key !== 'Dead' && key !== 'Unidentified'
}
