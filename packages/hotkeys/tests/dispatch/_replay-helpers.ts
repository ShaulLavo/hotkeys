import { vi } from 'vitest'
import type { BrowserDispatcher } from '../../src'

export function resetReplayDom(dispatcher: BrowserDispatcher | undefined): void {
  dispatcher?.dispose()
  document.body.replaceChildren()
  Reflect.deleteProperty(document, 'execCommand')
  vi.useRealTimers()
}

export function dispatchLetterKey(target: Element, value: string): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    key: value,
    code: `Key${value.toUpperCase()}`,
    bubbles: true,
    cancelable: true,
    composed: true,
  })
  target.dispatchEvent(event)
  return event
}
