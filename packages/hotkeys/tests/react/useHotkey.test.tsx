// @vitest-environment happy-dom
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { renderHook } from '@testing-library/react'
import { getHotkeyRegistry } from '../../src/index.js'
import {
  expectEnabledToggleSync,
  expectLatestClosureState,
  expectRegistrationIdPreserved,
} from './_hotkey-test-helpers'
import { useHotkey } from '../../src/react/useHotkey'
import { useRef } from 'react'

describe('useHotkey', () => {
  // Dispose the document registry between tests.
  beforeEach(() => {
    getHotkeyRegistry().dispose()
  })

  afterEach(() => {
    getHotkeyRegistry().dispose()
  })

  it('should register a hotkey handler', () => {
    const callback = vi.fn()
    const addEventListenerSpy = vi.spyOn(document, 'addEventListener')

    renderHook(() => useHotkey('Mod+S', callback, { platform: 'mac' }))

    expect(addEventListenerSpy).toHaveBeenCalledWith('keydown', expect.any(Function), false)

    addEventListenerSpy.mockRestore()
  })

  it('should unregister on unmount', () => {
    const callback = vi.fn()
    const { unmount } = renderHook(() => useHotkey('Mod+S', callback, { platform: 'mac' }))
    expect(getHotkeyRegistry().registrations.state.size).toBe(1)
    unmount()
    expect(getHotkeyRegistry().registrations.state.size).toBe(0)
  })

  it('should call callback when hotkey matches', () => {
    const callback = vi.fn()

    renderHook(() => useHotkey('Mod+S', callback, { platform: 'mac' }))

    // Simulate keydown event
    const event = new KeyboardEvent('keydown', {
      key: 's',
      metaKey: true,
      bubbles: true,
    })
    document.dispatchEvent(event)

    expect(callback).toHaveBeenCalled()
  })

  it('should not call callback when hotkey does not match', () => {
    const callback = vi.fn()

    renderHook(() => useHotkey('Mod+S', callback, { platform: 'mac' }))

    // Simulate different keydown event
    const event = new KeyboardEvent('keydown', {
      key: 'a',
      metaKey: true,
      bubbles: true,
    })
    document.dispatchEvent(event)

    expect(callback).not.toHaveBeenCalled()
  })

  it('should use keyup event when specified', () => {
    const callback = vi.fn()
    renderHook(() => useHotkey('Escape', callback, { eventType: 'keyup' }))
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(callback).not.toHaveBeenCalled()
    document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Escape', bubbles: true }))
    expect(callback).toHaveBeenCalledOnce()
  })

  describe('stale closure prevention', () => {
    it('should have access to latest state values in callback', () => {
      expectLatestClosureState((onFire) => useHotkey('Mod+S', onFire, { platform: 'mac' }))
    })

    it('should sync enabled option on every render', () => {
      expectEnabledToggleSync((cb, enabled) => useHotkey('Mod+S', cb, { platform: 'mac', enabled }))
    })

    it('should preserve registration id when toggling enabled', () => {
      expectRegistrationIdPreserved((cb, enabled) =>
        useHotkey('Mod+S', cb, { platform: 'mac', enabled }),
      )
    })
  })

  describe('target handling', () => {
    it('should wait for ref to be attached', () => {
      const callback = vi.fn()

      renderHook(() => {
        const ref = useRef<HTMLDivElement | null>(null)
        useHotkey('Mod+S', callback, { target: ref, platform: 'mac' })
        return ref
      })

      // Trigger on document - should not fire (target is ref, not document)
      document.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 's',
          metaKey: true,
          bubbles: true,
        }),
      )

      // Callback should not have been called (ref.current is null)
      expect(callback).not.toHaveBeenCalled()
    })
  })
})
