import {
  findStrokeCandidate,
  logicalKeySlot,
  modifierMask,
  physicalSlot,
} from '../_stroke-candidates.js'
import { normalizeHotkey, parseHotkey } from '../parse.js'
import type { StrokeCandidateInput } from '../_stroke-candidates.js'
import type { KeymapBinding, KeymapPlatform } from './types.js'

export type KeymapNode<Payload> = {
  readonly next: ReadonlyMap<string, readonly (KeymapEdge<Payload> | undefined)[]>
  /** Bindings whose chord ends at this node, in table order. */
  readonly candidates: readonly KeymapBinding<Payload>[]
  /** Bindings whose chord continues past this node. */
  readonly descendants: readonly KeymapBinding<Payload>[]
}
export type KeymapEdge<Payload> = { readonly keys: string; readonly node: KeymapNode<Payload> }
type MutableNode<Payload> = {
  next: Map<string, ({ keys: string; node: MutableNode<Payload> } | undefined)[]>
  candidates: KeymapBinding<Payload>[]
  descendants: KeymapBinding<Payload>[]
}

/** Builds a stroke trie keyed by printed key and a 4-bit modifier mask; linear in the stroke count. */
export function buildKeymapTrie<Payload>(
  bindings: readonly KeymapBinding<Payload>[],
  platform: KeymapPlatform,
): KeymapNode<Payload> {
  const root = emptyNode<Payload>()
  for (const binding of bindings) insertBinding(root, binding, platform)
  return root
}

function emptyNode<Payload>(): MutableNode<Payload> {
  return { next: new Map(), candidates: [], descendants: [] }
}

function insertBinding<Payload>(
  root: MutableNode<Payload>,
  binding: KeymapBinding<Payload>,
  platform: KeymapPlatform,
) {
  let node = root
  for (const stroke of binding.chord) {
    node.descendants.push(binding)
    const parsed = parseHotkey(stroke, platform)
    const modifiers = modifierMask(parsed.alt, parsed.ctrl, parsed.meta, parsed.shift)
    const strokeKey =
      parsed.code === undefined ? logicalKeySlot(parsed.key) : physicalSlot(parsed.code)
    const edges = node.next.get(strokeKey) ?? []
    let edge = edges[modifiers]
    if (!edge)
      edge = { keys: normalizeHotkey(parsed, { mode: 'resolved', platform }), node: emptyNode() }
    edges[modifiers] = edge
    node.next.set(strokeKey, edges)
    node = edge.node
  }
  node.candidates.push(binding)
}

/**
 * Tries exact printed and physical bindings before implicit Shift on a printed glyph, then
 * a compatible positional fallback. Physical and positional matches keep the exact modifiers.
 */
export function trieStep<Payload>(
  node: KeymapNode<Payload>,
  input: StrokeCandidateInput,
  accepts: (edge: KeymapEdge<Payload>) => boolean = () => true,
): KeymapEdge<Payload> | null {
  return (
    findStrokeCandidate(input, (candidate) => {
      const edge = node.next.get(candidate.slot)?.[candidate.modifiers]
      return edge && accepts(edge) ? edge : undefined
    }) ?? null
  )
}
