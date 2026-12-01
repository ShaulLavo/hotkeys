// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildKeymapTrie, trieStep } from '../src/adapter/index.js'
import {
  createBrowserDispatcher,
  createHotkeyRegistry,
  createKeyInput,
  keyInputFromKeyboardEvent,
  matchesKeyInput,
} from '../src/index.js'
import type { Hotkey, HotkeyRegistry, KeyInput, Platform } from '../src/index.js'

const disposers: Array<() => void> = []

afterEach(() => {
  while (disposers.length) disposers.pop()!()
  document.body.innerHTML = ''
})

function track<T extends { dispose: () => void }>(resource: T): T {
  disposers.push(() => resource.dispose())
  return resource
}

function makeEvent(
  type: 'keydown' | 'keyup',
  init: {
    key: string
    code: string
    ctrlKey?: boolean
    altKey?: boolean
    shiftKey?: boolean
    metaKey?: boolean
    isComposing?: boolean
    altGraph?: boolean
  },
): KeyboardEvent {
  const event = new KeyboardEvent(type, {
    key: init.key,
    code: init.code,
    ctrlKey: init.ctrlKey ?? false,
    altKey: init.altKey ?? false,
    shiftKey: init.shiftKey ?? false,
    metaKey: init.metaKey ?? false,
    isComposing: init.isComposing ?? false,
    bubbles: true,
    cancelable: true,
  })
  if (init.altGraph !== undefined) {
    Object.defineProperty(event, 'getModifierState', {
      value: (modifier: string) => modifier === 'AltGraph' && init.altGraph,
    })
  }
  return event
}

describe('unified stroke-candidate parity across matchKeyInput, trieStep, BrowserDispatcher, and HotkeyRegistry keyup', () => {
  const parityCases: ReadonlyArray<{
    readonly name: string
    readonly binding: Hotkey
    readonly platform: Platform
    readonly event: Parameters<typeof makeEvent>[1]
    readonly expected: boolean
  }> = [
    {
      name: 'macOS WebKit Option reporting AltGraph still matches Alt+A',
      binding: 'Alt+A',
      platform: 'mac',
      event: { key: 'å', code: 'KeyA', altKey: true, altGraph: true },
      expected: true,
    },
    {
      name: 'Windows AltGr suppresses synthetic Control+Alt on Control+Alt+Q',
      binding: 'Control+Alt+Q',
      platform: 'windows',
      event: { key: '@', code: 'KeyQ', ctrlKey: true, altKey: true, altGraph: true },
      expected: false,
    },
    {
      name: 'Windows AltGr matches produced glyph @',
      binding: '@' as Hotkey,
      platform: 'windows',
      event: { key: '@', code: 'KeyQ', ctrlKey: true, altKey: true, altGraph: true },
      expected: true,
    },
    {
      name: 'Numpad digit positional fallback when NumLock is off (Clear -> 5)',
      binding: 'Control+5',
      platform: 'linux',
      event: { key: 'Clear', code: 'Numpad5', ctrlKey: true },
      expected: true,
    },
    {
      name: 'NumpadAdd positional fallback',
      binding: 'Control++' as Hotkey,
      platform: 'linux',
      event: { key: 'Dead', code: 'NumpadAdd', ctrlKey: true },
      expected: true,
    },
    {
      name: 'NumpadEnter positional fallback',
      binding: 'Control+Enter',
      platform: 'linux',
      event: { key: 'Dead', code: 'NumpadEnter', ctrlKey: true },
      expected: true,
    },
    {
      name: 'Space positional fallback for macOS Option+Space NBSP',
      binding: 'Alt+Space',
      platform: 'mac',
      event: { key: '\u00a0', code: 'Space', altKey: true },
      expected: true,
    },
    {
      name: 'exact physical [Code] matches across layouts',
      binding: 'Control+[KeyS]' as Hotkey,
      platform: 'linux',
      event: { key: 'r', code: 'KeyS', ctrlKey: true },
      expected: true,
    },
    {
      name: 'non-QWERTY ASCII letter does not fall back to physical key position',
      binding: 'Mod+B',
      platform: 'mac',
      event: { key: 'x', code: 'KeyB', metaKey: true },
      expected: false,
    },
    {
      name: 'non-QWERTY ASCII letter matches its layout key',
      binding: 'Mod+X',
      platform: 'mac',
      event: { key: 'x', code: 'KeyB', metaKey: true },
      expected: true,
    },
    {
      name: 'composing Process+KeyA never falls back to A',
      binding: 'A',
      platform: 'linux',
      event: { key: 'Process', code: 'KeyA', isComposing: true },
      expected: false,
    },
    {
      name: 'composing Process+NumpadEnter never falls back to Enter',
      binding: 'Enter',
      platform: 'linux',
      event: { key: 'Process', code: 'NumpadEnter', isComposing: true },
      expected: false,
    },
    {
      name: 'composing Process+Space never falls back to Space',
      binding: 'Space',
      platform: 'linux',
      event: { key: 'Process', code: 'Space', isComposing: true },
      expected: false,
    },
    {
      name: 'composing Dead+KeyE never falls back to E',
      binding: 'Alt+E',
      platform: 'mac',
      event: { key: 'Dead', code: 'KeyE', altKey: true, isComposing: true },
      expected: false,
    },
    {
      name: 'composing literal Space never matches Space',
      binding: 'Space',
      platform: 'linux',
      event: { key: ' ', code: 'Space', isComposing: true },
      expected: false,
    },
    {
      name: 'Unicode case pair ß binding matches ẞ event identically in matcher and trie',
      binding: 'ß' as Hotkey,
      platform: 'linux',
      event: { key: 'ẞ', code: 'Minus' },
      expected: true,
    },
    {
      name: 'Unicode case pair ẞ binding matches ß event identically in matcher and trie',
      binding: 'ẞ' as Hotkey,
      platform: 'linux',
      event: { key: 'ß', code: 'Minus' },
      expected: true,
    },
    {
      name: 'supplementary-plane Deseret uppercase 𐐀 binding matches lowercase 𐐨 identically',
      binding: '𐐀' as Hotkey,
      platform: 'linux',
      event: { key: '𐐨', code: '' },
      expected: true,
    },
    {
      name: 'supplementary-plane Deseret lowercase 𐐨 binding matches uppercase 𐐀 identically',
      binding: '𐐨' as Hotkey,
      platform: 'linux',
      event: { key: '𐐀', code: '' },
      expected: true,
    },
  ]

  it.each(parityCases)('$name', ({ binding, platform, event, expected }) => {
    const keydown = makeEvent('keydown', event)
    const input = keyInputFromKeyboardEvent(keydown, platform)

    // 1. matchKeyInput
    expect(matchesKeyInput(input, binding, platform)).toBe(expected)

    // 2. trieStep
    const trie = buildKeymapTrie([{ chord: [binding], payload: 'hit' }], platform)
    expect(trieStep(trie, input)?.node.candidates[0]?.payload === 'hit').toBe(expected)

    // 3. BrowserDispatcher
    const dispatched = vi.fn()
    const dispatcher = createBrowserDispatcher({
      root: document,
      platform,
      keymap: [{ keys: binding, command: 'hit' }],
    })
    try {
      dispatcher.createNode({ commands: { hit: dispatched } }).focus()
      document.dispatchEvent(makeEvent('keydown', event))
      expect(dispatched.mock.calls.length === 1).toBe(expected)
    } finally {
      dispatcher.dispose()
    }

    // 4. HotkeyRegistry keyup
    const onKeyUp = vi.fn()
    const registry = createHotkeyRegistry({ document })
    try {
      registry.register(binding, onKeyUp, {
        platform,
        eventType: 'keyup',
        ignoreInputs: false,
      })
      document.dispatchEvent(makeEvent('keyup', event))
      expect(onKeyUp.mock.calls.length === 1).toBe(expected)
    } finally {
      registry.dispose()
    }
  })

  it('handles composing named keys: matchKeyInput and trieStep match Escape while dispatcher and registry keyup yield to IME', () => {
    const composingEscape: KeyInput = createKeyInput({
      key: 'Escape',
      code: 'Escape',
      composing: true,
    })
    expect(matchesKeyInput(composingEscape, 'Escape', 'linux')).toBe(true)
    expect(matchesKeyInput(composingEscape, '[Escape]' as Hotkey, 'linux')).toBe(false)

    const trie = buildKeymapTrie(
      [
        { chord: ['Escape'], payload: 'logical' },
        { chord: ['[Escape]'], payload: 'physical' },
      ],
      'linux',
    )
    expect(trieStep(trie, composingEscape)?.node.candidates[0]?.payload).toBe('logical')

    const dispatched = vi.fn()
    const dispatcher = track(
      createBrowserDispatcher({
        root: document,
        platform: 'linux',
        keymap: [{ keys: 'Escape', command: 'cancel' }],
      }),
    )
    dispatcher.createNode({ commands: { cancel: dispatched } }).focus()
    document.dispatchEvent(
      makeEvent('keydown', { key: 'Escape', code: 'Escape', isComposing: true }),
    )
    expect(dispatched).not.toHaveBeenCalled()

    const onKeyUp = vi.fn()
    const registry = track(createHotkeyRegistry({ document }))
    registry.register('Escape', onKeyUp, {
      platform: 'linux',
      eventType: 'keyup',
      ignoreInputs: false,
    })
    const keyup = makeEvent('keyup', { key: 'Escape', code: 'Escape', isComposing: true })
    document.dispatchEvent(keyup)
    expect(onKeyUp).not.toHaveBeenCalled()
    expect(keyup.defaultPrevented).toBe(false)
  })

  it('releases requireReset when a keypad fallback key is released with modifier still held', () => {
    const registry = track(createHotkeyRegistry({ document }))
    const callback = vi.fn()
    registry.register('Control+5', callback, {
      platform: 'linux',
      requireReset: true,
      ignoreInputs: false,
    })

    document.dispatchEvent(makeEvent('keydown', { key: 'Clear', code: 'Numpad5', ctrlKey: true }))
    expect(callback).toHaveBeenCalledTimes(1)

    // Holding does not re-fire while requireReset is armed.
    document.dispatchEvent(makeEvent('keydown', { key: 'Clear', code: 'Numpad5', ctrlKey: true }))
    expect(callback).toHaveBeenCalledTimes(1)

    // Releasing Numpad5 with Control still held unlatches requireReset by physical code.
    document.dispatchEvent(makeEvent('keyup', { key: 'Clear', code: 'Numpad5', ctrlKey: true }))
    document.dispatchEvent(makeEvent('keydown', { key: 'Clear', code: 'Numpad5', ctrlKey: true }))
    expect(callback).toHaveBeenCalledTimes(2)
  })

  it('passes resolved platform into resetReleased on keyup for macOS Option+AltGraph', () => {
    const platformSpy = vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel')
    try {
      const registry = track(createHotkeyRegistry({ document }))
      const callback = vi.fn()
      registry.register('Alt+A', callback, {
        platform: 'mac',
        requireReset: true,
        ignoreInputs: false,
      })

      document.dispatchEvent(
        makeEvent('keydown', { key: 'å', code: 'KeyA', altKey: true, altGraph: true }),
      )
      expect(callback).toHaveBeenCalledTimes(1)

      // Holding does not re-fire while requireReset is armed.
      document.dispatchEvent(
        makeEvent('keydown', { key: 'å', code: 'KeyA', altKey: true, altGraph: true }),
      )
      expect(callback).toHaveBeenCalledTimes(1)

      // Keyup with AltGraph on macOS still releases the shortcut.
      document.dispatchEvent(
        makeEvent('keyup', { key: 'a', code: 'KeyA', altKey: true, altGraph: true }),
      )
      document.dispatchEvent(
        makeEvent('keydown', { key: 'å', code: 'KeyA', altKey: true, altGraph: true }),
      )
      expect(callback).toHaveBeenCalledTimes(2)
    } finally {
      platformSpy.mockRestore()
    }
  })
})

describe('HotkeyRegistry focus-tree, availability, and snapshot publication', () => {
  function setupRegistryWithChildScope() {
    const registry: HotkeyRegistry = track(createHotkeyRegistry({ document }))
    const outside = document.createElement('div')
    const panel = document.createElement('div')
    const button = document.createElement('button')
    panel.append(button)
    document.body.append(outside, panel)

    const childAction = vi.fn()
    const childNode = registry.dispatcher.createNode({
      parent: registry.rootNode,
      context: 'ChildPanel',
      commands: { 'child.action': childAction },
    })
    registry.dispatcher.attachElement(childNode, panel)

    return { registry, outside, panel, button, childNode, childAction }
  }

  it('keeps registry shortcuts working inside child FocusNode, outside it, and on document-targeted events', () => {
    const { registry, outside, button } = setupRegistryWithChildScope()
    const globalSave = vi.fn()
    registry.register('Control+S', globalSave, { platform: 'linux', ignoreInputs: false })

    button.dispatchEvent(makeEvent('keydown', { key: 's', code: 'KeyS', ctrlKey: true }))
    outside.dispatchEvent(makeEvent('keydown', { key: 's', code: 'KeyS', ctrlKey: true }))
    document.dispatchEvent(makeEvent('keydown', { key: 's', code: 'KeyS', ctrlKey: true }))

    expect(globalSave).toHaveBeenCalledTimes(3)
  })

  it('does not reject non-registry commands in isAvailable on child FocusNodes', () => {
    // Hosts composing multiple keymaps use BrowserDispatcher directly; this checks the registry's
    // own isAvailable filter does not reject commands absent from its private entries map.
    const { registry, button, childAction } = setupRegistryWithChildScope()
    registry.dispatcher.setKeymap([
      { keys: 'Control+K', command: 'child.action', context: 'ChildPanel' },
    ])

    button.dispatchEvent(makeEvent('keydown', { key: 'k', code: 'KeyK', ctrlKey: true }))
    expect(childAction).toHaveBeenCalledTimes(1)
  })

  it('does not focus rootNode or complete a pending chord from a detached attached panel', () => {
    const { registry, panel, childNode, childAction } = setupRegistryWithChildScope()
    const chordDone = vi.fn()
    childNode.handle('panel.chord', chordDone)
    registry.dispatcher.setKeymap([
      { keys: ['Control+K', 'Control+C'], command: 'panel.chord', context: 'ChildPanel' },
    ])
    void childAction

    // Start the chord while panel is connected and DOM focus stays on body.
    panel.dispatchEvent(makeEvent('keydown', { key: 'k', code: 'KeyK', ctrlKey: true }))
    expect(registry.dispatcher.pending()).not.toBeNull()

    // Remove the panel from the document without detaching its element mapping yet.
    panel.remove()

    const continuation = makeEvent('keydown', { key: 'c', code: 'KeyC', ctrlKey: true })
    let claimed = false
    panel.addEventListener('keydown', (ev) => {
      claimed = registry.dispatcher.claimKeybinding(ev)
    })
    panel.dispatchEvent(continuation)

    expect(claimed).toBe(false)
    expect(chordDone).not.toHaveBeenCalled()
    expect(registry.dispatcher.focused()).toBeNull()
    expect(registry.dispatcher.pending()).toBeNull()
  })

  it('cancels pending chords synchronously on register and unregister so timers cannot fire stale bindings', () => {
    vi.useFakeTimers()
    try {
      const registry = track(createHotkeyRegistry({ document, timeoutMs: 250 }))
      const shortCallback = vi.fn()
      const longCallback = vi.fn()
      registry.register('Control+K', shortCallback, { platform: 'linux', ignoreInputs: false })
      const longHandle = registry.register(['Control+K', 'Control+C'], longCallback, {
        platform: 'linux',
        ignoreInputs: false,
      })

      // Disposing the longer chord while prefix is pending cancels the timer synchronously.
      document.dispatchEvent(makeEvent('keydown', { key: 'k', code: 'KeyK', ctrlKey: true }))
      expect(registry.dispatcher.pending()).not.toBeNull()
      longHandle.dispose()
      expect(registry.dispatcher.pending()).toBeNull()
      vi.advanceTimersByTime(500)
      expect(shortCallback).not.toHaveBeenCalled()
      expect(longCallback).not.toHaveBeenCalled()

      // Registering a new keydown binding while a chord is pending also cancels synchronously.
      registry.register(['Control+K', 'Control+D'], longCallback, {
        platform: 'linux',
        ignoreInputs: false,
      })
      document.dispatchEvent(makeEvent('keydown', { key: 'k', code: 'KeyK', ctrlKey: true }))
      expect(registry.dispatcher.pending()).not.toBeNull()
      registry.register('Control+E', vi.fn(), { platform: 'linux', ignoreInputs: false })
      expect(registry.dispatcher.pending()).toBeNull()
      vi.advanceTimersByTime(500)
      expect(shortCallback).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('publishes registrations only on structural mutations, never on trigger, and cancels pending chords on binding updates', () => {
    const registry = track(createHotkeyRegistry({ document }))
    const snapshots: Array<ReadonlyMap<string, unknown>> = []
    const subscription = registry.registrations.subscribe(() => {
      snapshots.push(registry.registrations.getSnapshot())
    })
    try {
      const chordCallback = vi.fn()
      const handle = registry.register(['Control+K', 'Control+C'], chordCallback, {
        platform: 'linux',
      })
      expect(snapshots).toHaveLength(1)
      const afterRegister = registry.registrations.getSnapshot()

      // Start chord and complete it — zero snapshot publications on fire.
      document.dispatchEvent(makeEvent('keydown', { key: 'k', code: 'KeyK', ctrlKey: true }))
      document.dispatchEvent(makeEvent('keydown', { key: 'c', code: 'KeyC', ctrlKey: true }))
      expect(chordCallback).toHaveBeenCalledTimes(1)
      expect(snapshots).toHaveLength(1)
      expect(registry.registrations.getSnapshot()).toBe(afterRegister)

      // Programmatic trigger also publishes zero new snapshots.
      expect(registry.trigger(handle.id)).toBe(true)
      expect(chordCallback).toHaveBeenCalledTimes(2)
      expect(snapshots).toHaveLength(1)
      expect(registry.registrations.getSnapshot()).toBe(afterRegister)

      // Start chord again, then update bindings — cancels pending chord and publishes once.
      document.dispatchEvent(makeEvent('keydown', { key: 'k', code: 'KeyK', ctrlKey: true }))
      expect(registry.dispatcher.pending()).not.toBeNull()
      handle.setOptions({ enabled: false })
      expect(registry.dispatcher.pending()).toBeNull()
      expect(snapshots).toHaveLength(2)

      handle.dispose()
      expect(snapshots).toHaveLength(3)
    } finally {
      subscription.unsubscribe()
    }
  })

  it('preserves fallthrough when a declining callback registers or disposes an unrelated shortcut', () => {
    const registry = track(createHotkeyRegistry({ document }))
    const olderF8 = vi.fn()
    registry.register('F8', olderF8, {
      platform: 'linux',
      ignoreInputs: false,
      conflictBehavior: 'allow',
    })
    const unrelatedF9 = registry.register('F9', vi.fn(), {
      platform: 'linux',
      ignoreInputs: false,
    })
    registry.register(
      'F8',
      () => {
        unrelatedF9.dispose()
        return false
      },
      { platform: 'linux', ignoreInputs: false, conflictBehavior: 'allow' },
    )

    const disposeEvent = makeEvent('keydown', { key: 'F8', code: 'F8' })
    document.dispatchEvent(disposeEvent)
    expect(olderF8).toHaveBeenCalledTimes(1)
    expect(disposeEvent.defaultPrevented).toBe(true)

    // Registering an unrelated shortcut inside a declining callback also preserves fallthrough.
    registry.register(
      'F8',
      () => {
        registry.register('F10', vi.fn(), { platform: 'linux', ignoreInputs: false })
        return false
      },
      { platform: 'linux', ignoreInputs: false, conflictBehavior: 'allow' },
    )

    const registerEvent = makeEvent('keydown', { key: 'F8', code: 'F8' })
    document.dispatchEvent(registerEvent)
    expect(olderF8).toHaveBeenCalledTimes(2)
    expect(registerEvent.defaultPrevented).toBe(true)
  })

  it('skips a registration disabled or moved to keyup by a declining callback and continues to the next eligible one', () => {
    const registry = track(createHotkeyRegistry({ document }))
    const oldestF8 = vi.fn()
    const middleDisabled = vi.fn()
    const middleKeyup = vi.fn()
    registry.register('F8', oldestF8, {
      platform: 'linux',
      ignoreInputs: false,
      conflictBehavior: 'allow',
    })
    const keyupHandle = registry.register('F8', middleKeyup, {
      platform: 'linux',
      ignoreInputs: false,
      conflictBehavior: 'allow',
    })
    const disabledHandle = registry.register('F8', middleDisabled, {
      platform: 'linux',
      ignoreInputs: false,
      conflictBehavior: 'allow',
    })
    registry.register(
      'F8',
      () => {
        disabledHandle.setOptions({ enabled: false })
        keyupHandle.setOptions({ eventType: 'keyup' })
        return false
      },
      { platform: 'linux', ignoreInputs: false, conflictBehavior: 'allow' },
    )

    const event = makeEvent('keydown', { key: 'F8', code: 'F8' })
    document.dispatchEvent(event)
    expect(middleDisabled).not.toHaveBeenCalled()
    expect(middleKeyup).not.toHaveBeenCalled()
    expect(oldestF8).toHaveBeenCalledTimes(1)
    expect(event.defaultPrevented).toBe(true)
  })

  it('runs a synchronously dispatched unrelated registration and preserves outer keydown fallthrough', () => {
    const registry = track(createHotkeyRegistry({ document }))
    const olderF8 = vi.fn()
    const nestedF9 = vi.fn()
    registry.register('F8', olderF8, {
      platform: 'linux',
      ignoreInputs: false,
      conflictBehavior: 'allow',
    })
    registry.register(
      'F8',
      () => {
        registry.register('F9', nestedF9, { platform: 'linux', ignoreInputs: false })
        const inner = makeEvent('keydown', { key: 'F9', code: 'F9' })
        document.dispatchEvent(inner)
        expect(inner.defaultPrevented).toBe(true)
        return false
      },
      { platform: 'linux', ignoreInputs: false, conflictBehavior: 'allow' },
    )

    const outer = makeEvent('keydown', { key: 'F8', code: 'F8' })
    document.dispatchEvent(outer)
    expect(nestedF9).toHaveBeenCalledTimes(1)
    expect(olderF8).toHaveBeenCalledTimes(1)
    expect(outer.defaultPrevented).toBe(true)
  })

  it('skips a registration whose platform strokes changed mid-dispatch but keeps one restored to its original strokes', () => {
    const registry = track(createHotkeyRegistry({ document }))
    const oldest = vi.fn()
    const middle = vi.fn()
    registry.register('Control+S', oldest, {
      platform: 'linux',
      ignoreInputs: false,
      conflictBehavior: 'allow',
    })
    const middleHandle = registry.register('Mod+S', middle, {
      platform: 'linux',
      ignoreInputs: false,
      conflictBehavior: 'allow',
    })

    let mode: 'change' | 'restore' = 'restore'
    registry.register(
      'Control+S',
      () => {
        middleHandle.setOptions({ platform: 'mac' })
        if (mode === 'restore') middleHandle.setOptions({ platform: 'linux' })
        return false
      },
      { platform: 'linux', ignoreInputs: false, conflictBehavior: 'allow' },
    )

    // Toggled to mac and back to linux before declining: middle still matches Control+S and runs.
    document.dispatchEvent(makeEvent('keydown', { key: 's', code: 'KeyS', ctrlKey: true }))
    expect(middle).toHaveBeenCalledTimes(1)
    expect(oldest).not.toHaveBeenCalled()

    // Changed to mac without restoring: middle no longer matches Control+S, so oldest runs.
    mode = 'change'
    document.dispatchEvent(makeEvent('keydown', { key: 's', code: 'KeyS', ctrlKey: true }))
    expect(middle).toHaveBeenCalledTimes(1)
    expect(oldest).toHaveBeenCalledTimes(1)
  })

  it('cancels a nested pending chord on membership change without dropping outer keydown fallthrough', () => {
    const registry = track(createHotkeyRegistry({ document }))
    const olderF8 = vi.fn()
    const nestedChord = vi.fn()
    registry.register('F8', olderF8, {
      platform: 'linux',
      ignoreInputs: false,
      conflictBehavior: 'allow',
    })
    registry.register(
      'F8',
      () => {
        registry.register(['F9', 'F10'], nestedChord, { platform: 'linux', ignoreInputs: false })
        document.dispatchEvent(makeEvent('keydown', { key: 'F9', code: 'F9' }))
        expect(registry.dispatcher.pending()).not.toBeNull()
        registry.register('F11', vi.fn(), { platform: 'linux', ignoreInputs: false })
        expect(registry.dispatcher.pending()).toBeNull()
        return false
      },
      { platform: 'linux', ignoreInputs: false, conflictBehavior: 'allow' },
    )

    const outer = makeEvent('keydown', { key: 'F8', code: 'F8' })
    document.dispatchEvent(outer)
    expect(registry.dispatcher.pending()).toBeNull()
    expect(nestedChord).not.toHaveBeenCalled()
    expect(olderF8).toHaveBeenCalledTimes(1)
    expect(outer.defaultPrevented).toBe(true)
  })

  it('does not re-arm a disposed chord when mismatch recovery clears a nested pending chord', () => {
    const registry = track(createHotkeyRegistry({ document }))
    const removedChord = registry.register(['F11', 'F12'], vi.fn(), {
      platform: 'linux',
      ignoreInputs: false,
    })
    const shortF8 = vi.fn(() => {
      document.dispatchEvent(makeEvent('keydown', { key: 'F9', code: 'F9' }))
      removedChord.dispose()
    })
    registry.register('F8', shortF8, { platform: 'linux', ignoreInputs: false })
    registry.register(['F8', 'F10'], vi.fn(), { platform: 'linux', ignoreInputs: false })
    registry.register(['F9', 'F12'], vi.fn(), { platform: 'linux', ignoreInputs: false })

    document.dispatchEvent(makeEvent('keydown', { key: 'F8', code: 'F8' }))
    expect(registry.dispatcher.pending()?.keys).toBe('F8')

    const mismatch = makeEvent('keydown', { key: 'F11', code: 'F11' })
    document.dispatchEvent(mismatch)

    expect(shortF8).toHaveBeenCalledTimes(1)
    expect(registry.dispatcher.pending()).toBeNull()
    expect(mismatch.defaultPrevented).toBe(false)
  })

  it('invalidates the live trie and cancels pending chords when a registration subscriber throws', () => {
    const registry = track(createHotkeyRegistry({ document }))
    const singleF8 = vi.fn()
    registry.register('F8', singleF8, { platform: 'linux', ignoreInputs: false })

    let armFailure = false
    const subscription = registry.registrations.subscribe(() => {
      if (!armFailure) return
      armFailure = false
      // Dispatches F8 while F8 F9 is provisionally registered, rebuilding the trie and pending F8.
      document.dispatchEvent(makeEvent('keydown', { key: 'F8', code: 'F8' }))
      throw new Error('subscriber boom')
    })

    try {
      armFailure = true
      expect(() =>
        registry.register(['F8', 'F9'], vi.fn(), { platform: 'linux', ignoreInputs: false }),
      ).toThrow('subscriber boom')

      // Rollback must cancel the provisional chord and invalidate the trie.
      expect(registry.dispatcher.pending()).toBeNull()
      document.dispatchEvent(makeEvent('keydown', { key: 'F8', code: 'F8' }))
      expect(singleF8).toHaveBeenCalledTimes(1)
      expect(registry.dispatcher.pending()).toBeNull()
    } finally {
      subscription.unsubscribe()
    }
  })
})
