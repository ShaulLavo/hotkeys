import { expect, vi } from 'vitest'
import { createHotkeyRegistry } from '../src/hotkeys'
import type { ReadonlyStore } from '../src/_store'

// Explicit US-layout fixtures; production recording must never infer a code from a key.
const fixtureCodes: Record<string, string> = {
  a: 'KeyA',
  b: 'KeyB',
  g: 'KeyG',
  s: 'KeyS',
  x: 'KeyX',
  z: 'KeyZ',
  Enter: 'Enter',
  Escape: 'Escape',
  Backspace: 'Backspace',
  Delete: 'Delete',
  Shift: 'ShiftLeft',
  Control: 'ControlLeft',
  Alt: 'AltLeft',
  Meta: 'MetaLeft',
}

/** Builds a keyboard event with independently specified logical and physical fixture values. */
export function createKeyboardEvent(
  type: 'keydown' | 'keyup',
  key: string,
  options: {
    ctrlKey?: boolean
    shiftKey?: boolean
    altKey?: boolean
    metaKey?: boolean
  } = {},
): KeyboardEvent {
  return new KeyboardEvent(type, {
    key,
    code: fixtureCodes[key],
    ctrlKey: options.ctrlKey ?? false,
    shiftKey: options.shiftKey ?? false,
    altKey: options.altKey ?? false,
    metaKey: options.metaKey ?? false,
    bubbles: true,
  })
}

interface StartGuardRecorder {
  readonly store: ReadonlyStore<{ readonly isRecording: boolean }>
  start(): void
  stop(): void
  dispose(): void
}

/**
 * Verifies that `start()` activates recording suppression and session ownership before
 * notifying synchronous store subscribers.
 */
export function expectStartGuardsBeforeNotify<Recorder extends StartGuardRecorder>(
  create: (onRecord: () => void) => Recorder,
  assertIdleAfterStop: (recorder: Recorder, onRecord: ReturnType<typeof vi.fn>) => void,
): void {
  const registry = createHotkeyRegistry()
  const registeredCallback = vi.fn()
  const onRecord = vi.fn()
  const recorder = create(onRecord)
  let dispatchedDuringNotify = false
  const sub = recorder.store.subscribe(() => {
    if (!recorder.store.state.isRecording || dispatchedDuringNotify) return
    dispatchedDuringNotify = true
    document.dispatchEvent(createKeyboardEvent('keydown', 's', { ctrlKey: true }))
  })
  try {
    registry.register('Control+S', registeredCallback, { platform: 'linux' })
    recorder.start()
    expect(dispatchedDuringNotify).toBe(true)
    expect(registeredCallback).not.toHaveBeenCalled()
  } finally {
    sub.unsubscribe()
    recorder.dispose()
    registry.dispose()
  }

  const reentrantOnRecord = vi.fn()
  const reentrant = create(reentrantOnRecord)
  let reentered = false
  const reentrantSub = reentrant.store.subscribe(() => {
    if (!reentrant.store.state.isRecording || reentered) return
    reentered = true
    reentrant.start()
    reentrant.stop()
  })
  try {
    reentrant.start()
    expect(reentered).toBe(true)
    expect(reentrant.store.state.isRecording).toBe(false)
    document.dispatchEvent(createKeyboardEvent('keydown', 'g'))
    assertIdleAfterStop(reentrant, reentrantOnRecord)
  } finally {
    reentrantSub.unsubscribe()
    reentrant.dispose()
  }
}
