import { afterEach, expect, test, vi } from 'vitest'
import {
  createBrowserDispatcher,
  type BrowserDispatcher,
  type BrowserDispatcherOptions,
  type ChordOutcome,
} from '../../src'

type Listening = { readonly target: string; readonly type: string; readonly capture: boolean }

let dispatcher: BrowserDispatcher | undefined
const cleanups: (() => void)[] = []
afterEach(() => {
  dispatcher?.dispose()
  dispatcher = undefined
  for (const cleanup of cleanups.splice(0)) cleanup()
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

function keyEvent(type: 'keydown' | 'keyup', key: string, init: KeyboardEventInit = {}) {
  return new KeyboardEvent(type, {
    key,
    code: `Key${key.toUpperCase()}`,
    bubbles: true,
    cancelable: true,
    composed: true,
    ...init,
  })
}

function press(target: Element, key: string, init: KeyboardEventInit = {}) {
  const down = keyEvent('keydown', key, init)
  target.dispatchEvent(down)
  const up = keyEvent('keyup', key, init)
  target.dispatchEvent(up)
  return { down, up }
}

type KeyListenerLog = { readonly added: Listening[]; readonly removed: Listening[] }

/** Records the key listeners a dispatcher adds to or removes from the document and `root`. */
function recordKeyListeners(root: HTMLElement | Document): KeyListenerLog {
  const log: KeyListenerLog = { added: [], removed: [] }
  const record = (target: string, owner: EventTarget) => {
    const add = owner.addEventListener.bind(owner)
    const remove = owner.removeEventListener.bind(owner)
    const entry = (type: string, options: boolean | EventListenerOptions | undefined) => ({
      target,
      type,
      capture: typeof options === 'boolean' ? options : Boolean(options?.capture),
    })
    const isKey = (type: string) => type === 'keydown' || type === 'keyup'
    vi.spyOn(owner, 'addEventListener').mockImplementation((type, listener, options) => {
      if (isKey(type)) log.added.push(entry(type, options))
      add(type, listener, options)
    })
    vi.spyOn(owner, 'removeEventListener').mockImplementation((type, listener, options) => {
      if (isKey(type)) log.removed.push(entry(type, options))
      remove(type, listener, options)
    })
  }
  record('document', document)
  if (root !== document) record('root', root)
  return log
}

/** A host that owns key capture: one document capture listener offers each key first. */
function hostCapture(d: BrowserDispatcher, owned: string[]) {
  const offer = (event: KeyboardEvent) => {
    if (d.claimKeybinding(event)) owned.push(`${event.type}:${event.key}`)
  }
  document.addEventListener('keydown', offer, true)
  document.addEventListener('keyup', offer, true)
  cleanups.push(() => {
    document.removeEventListener('keydown', offer, true)
    document.removeEventListener('keyup', offer, true)
  })
}

function hostOwned(options: BrowserDispatcherOptions = {}) {
  const field = document.createElement('div')
  field.tabIndex = 0
  document.body.append(field)
  const keyListeners = recordKeyListeners(options.root ?? document)
  const outcomes: ChordOutcome[] = []
  const calls: string[] = []
  const d = createBrowserDispatcher({
    listenKeys: false,
    platform: 'linux',
    keymap: [
      { keys: 'Control+K Control+C', command: 'comment' },
      { keys: 'Control+B', command: 'bold' },
    ],
    onSequence: (event) => void outcomes.push(event.outcome),
    ...options,
  })
  dispatcher = d
  d.attachElement(
    d.createNode({
      commands: {
        comment: () => void calls.push('comment'),
        bold: () => void calls.push('bold'),
      },
    }),
    field,
  )
  return { d, field, keyListeners, calls, outcomes }
}

test('a host-owned dispatcher adds no key listeners, even while a chord is pending', () => {
  const { d, field, keyListeners, calls } = hostOwned({ root: document.body })
  expect(keyListeners.added).toEqual([])
  // Nothing hears a key until a host offers it.
  const unheard = press(field, 'b', { ctrlKey: true })
  expect(unheard.down.defaultPrevented).toBe(false)
  expect(calls).toEqual([])

  hostCapture(d, [])
  const hostListeners = keyListeners.added.length
  press(field, 'k', { ctrlKey: true })
  expect(d.pending()?.keys).toBe('Control+K')
  expect(d.wantsCapture()).toBe(true)
  expect(keyListeners.added).toHaveLength(hostListeners)
})

test('a host-owned dispatcher removes no key listeners on keys or dispose', () => {
  const { d, field, keyListeners } = hostOwned({ root: document.body })
  hostCapture(d, [])
  press(field, 'k', { ctrlKey: true })
  press(field, 'c', { ctrlKey: true })
  d.dispose()
  dispatcher = undefined
  expect(keyListeners.removed).toEqual([])
  expect(d.claimKeybinding(keyEvent('keydown', 'b', { ctrlKey: true }))).toBe(false)
})

test('the default dispatcher still listens on its root and document', () => {
  const field = document.createElement('div')
  document.body.append(field)
  const { added } = recordKeyListeners(field)
  dispatcher = createBrowserDispatcher({ root: field, platform: 'linux' })
  expect(added).toEqual([
    { target: 'root', type: 'keydown', capture: false },
    { target: 'document', type: 'keyup', capture: true },
  ])
})

test('keys offered only through claimKeybinding resolve bindings, chords and releases', () => {
  const { d, field, calls, outcomes } = hostOwned()
  const owned: string[] = []
  hostCapture(d, owned)

  const bold = press(field, 'b', { ctrlKey: true })
  expect(bold.down.defaultPrevented).toBe(true)
  expect(bold.up.defaultPrevented).toBe(true)
  press(field, 'k', { ctrlKey: true })
  press(field, 'c', { ctrlKey: true })
  const plain = press(field, 'x')

  expect(calls).toEqual(['bold', 'comment'])
  expect(outcomes).toEqual(['completed'])
  expect(owned).toEqual(['keydown:b', 'keyup:b', 'keydown:k', 'keyup:k', 'keydown:c', 'keyup:c'])
  expect(plain.down.defaultPrevented).toBe(false)
  expect(plain.up.defaultPrevented).toBe(false)
})

test('an offer is idempotent per event, so a host may offer before and after its own steps', () => {
  const { d, field, calls } = hostOwned()
  const event = keyEvent('keydown', 'b', { ctrlKey: true })
  field.dispatchEvent(event)
  expect(d.claimKeybinding(event)).toBe(true)
  expect(d.claimKeybinding(event)).toBe(true)
  expect(calls).toEqual(['bold'])
})

test.each([
  [
    'blur',
    () => {
      window.dispatchEvent(new Event('blur'))
    },
  ],
  [
    'hidden',
    () => {
      vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
      document.dispatchEvent(new Event('visibilitychange'))
    },
  ],
  [
    'pointer',
    () => {
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    },
  ],
] as const)('a host-owned dispatcher still cancels a pending chord on %s', (outcome, end) => {
  const { d, field, calls, outcomes } = hostOwned()
  hostCapture(d, [])
  const down = keyEvent('keydown', 'k', { ctrlKey: true })
  field.dispatchEvent(down)
  expect(d.pending()).not.toBeNull()
  end()
  expect(d.pending()).toBeNull()
  expect(outcomes).toEqual([outcome])
  field.dispatchEvent(keyEvent('keydown', 'c', { ctrlKey: true }))
  expect(calls).toEqual([])
})

test('focus leaving an element root supersedes a pending chord', () => {
  const root = document.createElement('div')
  const field = document.createElement('input')
  const outside = document.createElement('input')
  root.append(field)
  document.body.append(root, outside)
  const outcomes: ChordOutcome[] = []
  const d = createBrowserDispatcher({
    listenKeys: false,
    root,
    platform: 'linux',
    keymap: [{ keys: 'Control+K Control+C', command: 'comment' }],
    onSequence: (event) => void outcomes.push(event.outcome),
  })
  dispatcher = d
  hostCapture(d, [])
  field.focus()
  field.dispatchEvent(keyEvent('keydown', 'k', { ctrlKey: true }))
  expect(d.pending()).not.toBeNull()
  field.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: outside }))
  expect(d.pending()).toBeNull()
  expect(outcomes).toEqual(['superseded'])
})

test('blur releases held keys and resets observers on a host-owned dispatcher', () => {
  const { d, field } = hostOwned()
  const resets: string[] = []
  d.observeKeys({ beforeKey: () => {}, reset: (reason) => void resets.push(reason) })
  hostCapture(d, [])
  field.dispatchEvent(keyEvent('keydown', 'b', { ctrlKey: true }))
  window.dispatchEvent(new Event('blur'))
  expect(resets).toEqual(['blur'])
  // The release after blur is no longer the dispatcher's.
  const up = keyEvent('keyup', 'b', { ctrlKey: true })
  field.dispatchEvent(up)
  expect(up.defaultPrevented).toBe(false)
})
