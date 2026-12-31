import { StrictMode, useRef, useState, type RefObject } from 'react'
import { createRoot } from 'react-dom/client'
import { createPortal, flushSync } from 'react-dom'
import {
  createBrowserDispatcher,
  createHotkeyRegistry,
  getKeyStateTracker,
  type KeymapEntry,
} from '@shaulavo/hotkeys'
import { createHotkeysContext, useHotkeys, useKeyHold } from '@shaulavo/hotkeys/react'

type Commands = { workspace: void; editor: void; chord: void }
const App = createHotkeysContext<Commands>()
const keymap: readonly KeymapEntry<Commands>[] = [
  { keys: 'Mod+B', command: 'workspace', context: 'Workspace' },
  { keys: 'Mod+B', command: 'editor', context: 'Editor' },
  { keys: 'Mod+K Mod+C', command: 'chord', context: 'Workspace' },
]

const shadowHost = document.body.appendChild(document.createElement('div'))
const shadow = shadowHost.attachShadow({ mode: 'open' })
const slottedInput = shadowHost.appendChild(document.createElement('input'))
slottedInput.setAttribute('aria-label', 'Slotted editor')

const frames = ['first', 'second'].map((id) => {
  const frame = document.body.appendChild(document.createElement('iframe'))
  frame.id = id
  const doc = frame.contentDocument!
  const button = doc.body.appendChild(doc.createElement('button'))
  button.textContent = id
  return { frame, registry: createHotkeyRegistry({ document: doc }) }
})
verifyAdoptedShadowFocus(frames[0]!.frame.contentDocument!)

function verifyAdoptedShadowFocus(destination: Document) {
  const host = document.createElement('div')
  const shadow = host.attachShadow({ mode: 'open' })
  const input = shadow.appendChild(document.createElement('input'))
  destination.body.appendChild(host)
  const dispatcher = createBrowserDispatcher({ root: destination })
  try {
    input.focus()
    const node = dispatcher.createNode({ commands: { go: () => true } })
    dispatcher.attachElement(node, host)
    if (dispatcher.nodeForElement(input) !== node || !dispatcher.dispatchCommand('go')) {
      throw new Error('An adopted shadow root must route commands before any key event')
    }
    const fragment = Object.assign(destination.createDocumentFragment(), { host })
    const unrelated = fragment.appendChild(destination.createElement('input'))
    if (dispatcher.nodeForElement(unrelated) !== null) {
      throw new Error('A detached fragment must not inherit focus from a host property')
    }
  } finally {
    dispatcher.dispose()
    host.remove()
  }
}

const external = createBrowserDispatcher<Commands>({ keymap, platform: 'linux', capture: true })
const sentinel = external.createNode({ commands: { workspace: () => {} } })
const output = document.querySelector('pre')!
function log(message: string) {
  output.textContent += message + '\n'
}
const rows = [
  { id: 'save', hotkey: 'F8', callback: () => log('registered'), options: { target: null } },
] as const

function Editor() {
  const targetRef = useRef<HTMLTextAreaElement>(null)
  // oxlint-disable-next-line oxc-react-compiler/refs -- exercises passing a RefObject to useFocusNode (read only inside effects)
  App.useFocusNode({
    context: 'Editor',
    target: targetRef,
    commands: { editor: () => log('editor') },
  })
  return <EditorField target={targetRef} />
}

function EditorField({ target }: { target: RefObject<HTMLTextAreaElement | null> }) {
  const [version, setVersion] = useState(0)
  return (
    <>
      <button onClick={() => setVersion((current) => current + 1)}>Replace editor</button>
      <textarea key={version} aria-label='Editor' ref={target} />
    </>
  )
}

function SlottedEditor() {
  const [version, setVersion] = useState(0)
  const { ref, dispatcher } = App.useFocusNode({
    context: 'Editor',
    commands: { editor: () => log('slotted-editor') },
  })

  function reattach() {
    flushSync(() => setVersion((current) => current + 1))
    dispatcher?.dispatchCommand('editor')
  }

  return (
    <>
      <button onMouseDown={(event) => event.preventDefault()} onClick={reattach}>
        Reattach slotted editor
      </button>
      {createPortal(
        <div ref={(element) => ref(element)} data-version={version}>
          <slot />
        </div>,
        shadow,
      )}
    </>
  )
}

function Status() {
  const pending = App.usePendingChord()
  const left = useKeyHold('[ShiftLeft]')
  const right = useKeyHold('[ShiftRight]')
  return (
    <>
      <output aria-label='Pending'>{pending?.keys ?? 'idle'}</output>
      <output aria-label='Shift'>
        {Number(left)}
        {Number(right)}
      </output>
    </>
  )
}

function Workspace() {
  useHotkeys(rows)
  return (
    <App.FocusScope
      context='Workspace'
      commands={{
        workspace: () => log('workspace'),
        chord: () => log('chord'),
      }}
    >
      <button>Workspace</button>
      <Editor />
      <SlottedEditor />
      <Status />
    </App.FocusScope>
  )
}

function Fixture() {
  const [swapped, setSwapped] = useState(false)
  const registry = frames[swapped ? 1 : 0]!.registry
  const ownership = swapped
    ? { dispatcher: external }
    : { keymap, platform: 'linux' as const, capture: true }
  return (
    <>
      <button onClick={() => setSwapped(true)}>Swap</button>
      <App.HotkeysProvider registry={registry} {...ownership}>
        <Workspace />
      </App.HotkeysProvider>
    </>
  )
}

const ReactRoot = createRoot(document.querySelector('main')!)
const listeners = trackKeyListeners()
const baseline = listeners()
ReactRoot.render(
  <StrictMode>
    <Fixture />
  </StrictMode>,
)
document.querySelector('body > button')!.addEventListener('click', () => {
  const editor = document.querySelector('textarea')!
  ReactRoot.unmount()
  getKeyStateTracker().dispose()
  const after = listeners()
  const ownedReleased = JSON.stringify(after) === JSON.stringify(baseline)
  if (!ownedReleased) console.error('Listener snapshot:', JSON.stringify({ baseline, after }))
  const nodesReleased =
    external.nodeForElement(editor) === null && external.nodeForElement(slottedInput) === null
  const rowsReleased = frames.every(({ registry }) => registry.registrations.state.size === 0)
  const externalRetained = external.dispatchCommandFrom(sentinel, 'workspace')
  external.dispose()
  shadowHost.remove()
  for (const { frame, registry } of frames) {
    const handle = registry.register('F9', () => {})
    handle.dispose()
    registry.dispose()
    frame.remove()
  }
  log([ownedReleased, nodesReleased, rowsReleased, externalRetained].join(','))
})

verifyScopedReplay()

function tap(target: HTMLElement, key: string) {
  const code = `Key${key.toUpperCase()}`
  const init = { key, code, bubbles: true, composed: true, cancelable: true }
  const down = new KeyboardEvent('keydown', init)
  target.dispatchEvent(down)
  target.dispatchEvent(new KeyboardEvent('keyup', init))
  return down
}

function verifyScopedReplay() {
  const panel = shadow.appendChild(document.createElement('div'))
  const button = panel.appendChild(document.createElement('button'))
  const registry = createHotkeyRegistry()
  const calls: (KeyboardEvent | string)[] = []
  try {
    registry.register('G', () => void calls.push('document'))
    registry.register('G', (event) => void calls.push(event), { target: panel })
    registry.register(['G', 'H'], () => void calls.push('chord'), { target: panel })
    button.focus()
    const prefix = tap(button, 'g')
    if (!prefix.defaultPrevented || !registry.dispatcher.pending() || calls.length) {
      throw new Error('G must wait for H')
    }
    const mismatch = tap(button, 'x')
    if (mismatch.defaultPrevented || calls.length !== 1 || calls[0] !== prefix) {
      throw new Error('G X must replay the original G in the panel and leave X alone')
    }

    tap(button, 'g')
    button.blur()
    tap(document.body, 'x')
    if (calls.length !== 1 || registry.dispatcher.pending()) {
      throw new Error('Moving focus must cancel the pending G')
    }
  } finally {
    registry.dispose()
    panel.remove()
  }
}

function trackKeyListeners() {
  const nativeAdd = EventTarget.prototype.addEventListener
  const nativeRemove = EventTarget.prototype.removeEventListener
  type Handler = EventListenerOrEventListenerObject | null
  const active = new Map<EventTarget, Map<string, Set<Handler>>>()
  const windowEvents = new Set(['keydown', 'keyup', 'blur'])
  const documentEvents = new Set([
    'keydown',
    'keyup',
    'focusout',
    'visibilitychange',
    'pointerdown',
  ])

  function eventsForDocument(target: EventTarget) {
    return target === document ? documentEvents : null
  }

  function handlers(target: EventTarget, type: string, options?: boolean | EventListenerOptions) {
    const tracked = target === window ? windowEvents : eventsForDocument(target)
    if (!tracked?.has(type)) return undefined
    let events = active.get(target)
    if (!events) active.set(target, (events = new Map()))
    const key = `${type}:${typeof options === 'boolean' ? options : Boolean(options?.capture)}`
    let callbacks = events.get(key)
    if (!callbacks) events.set(key, (callbacks = new Set()))
    return callbacks
  }
  EventTarget.prototype.addEventListener = function (type, callback, options) {
    nativeAdd.call(this, type, callback, options)
    handlers(this, type, options)?.add(callback)
  }
  EventTarget.prototype.removeEventListener = function (type, callback, options) {
    nativeRemove.call(this, type, callback, options)
    handlers(this, type, options)?.delete(callback)
  }
  return () =>
    Array.from(active, ([target, events]) =>
      Array.from(events, ([event, callbacks]) =>
        Array.from(callbacks, (callback) => [
          target === window ? 'window' : 'document',
          event,
          typeof callback === 'function' ? callback.name : String(callback),
        ]),
      ).flat(),
    ).flat()
}
