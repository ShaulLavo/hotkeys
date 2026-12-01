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
 * Visits stroke candidates in priority order so `matchKeyInput` and `trieStep` share one matcher:
 * exact printed key (3), exact physical `[code]` (3), implicit-Shift glyph (2), then positional
 * fallback via `codeToLogicalKey` (1, gated on `allowsCodeFallback`).
 *
 * During IME composition, emits zero printable, physical, implicit-Shift, or positional-fallback
 * candidates; only exact named non-printable keys (e.g. Escape, Enter, Tab) are emitted.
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

  if (input.key) {
    const exact = visit({ source: 'key', slot: input.key, key: input.key, modifiers, score: 3 })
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
      slot: input.key,
      key: input.key,
      modifiers: modifiers & ~8,
      score: 2,
    })
    if (implicit !== undefined) return implicit
  }

  if (!allowsCodeFallback(input)) return undefined
  const fallbackKey = codeToLogicalKey(input.code)
  if (!fallbackKey || fallbackKey === input.key) return undefined
  return visit({ source: 'fallback', slot: fallbackKey, key: fallbackKey, modifiers, score: 1 })
}

function isComposingNamedKey(key: string): boolean {
  if (!key || isPrintableKey(key)) return false
  return key !== 'Process' && key !== 'Dead' && key !== 'Unidentified'
}
