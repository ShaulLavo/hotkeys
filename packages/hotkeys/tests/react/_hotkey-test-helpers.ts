import { act, renderHook } from '@testing-library/react'
import { useState } from 'react'
import { expect, vi } from 'vitest'
import { getHotkeyRegistry } from '../../src'

function dispatchMacModS(): void {
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 's', metaKey: true, bubbles: true }))
}

export function expectLatestClosureState(useBinding: (onFire: () => void) => void): void {
  const capturedValues: Array<number> = []
  const { result, rerender } = renderHook(() => {
    const [count, setCount] = useState(0)
    useBinding(() => capturedValues.push(count))
    return { count, setCount }
  })

  dispatchMacModS()
  expect(capturedValues).toEqual([0])

  act(() => {
    result.current.setCount(5)
  })
  rerender()
  dispatchMacModS()
  expect(capturedValues).toEqual([0, 5])

  act(() => {
    result.current.setCount(10)
  })
  rerender()
  dispatchMacModS()
  expect(capturedValues).toEqual([0, 5, 10])
}

export function expectEnabledToggleSync(
  useBinding: (callback: () => void, enabled: boolean) => void,
): void {
  const callback = vi.fn()
  const { rerender } = renderHook(
    ({ enabled }: { enabled: boolean }) => useBinding(callback, enabled),
    { initialProps: { enabled: true } },
  )

  dispatchMacModS()
  expect(callback).toHaveBeenCalledTimes(1)

  rerender({ enabled: false })
  dispatchMacModS()
  expect(callback).toHaveBeenCalledTimes(1)

  rerender({ enabled: true })
  dispatchMacModS()
  expect(callback).toHaveBeenCalledTimes(2)
}

export function expectRegistrationIdPreserved(
  useBinding: (callback: () => void, enabled: boolean) => void,
): void {
  const callback = vi.fn()
  const manager = getHotkeyRegistry()
  const { rerender } = renderHook(
    ({ enabled }: { enabled: boolean }) => useBinding(callback, enabled),
    { initialProps: { enabled: true } },
  )

  const idBefore = Array.from(manager.registrations.state.keys())[0]
  expect(manager.registrations.state.size).toBe(1)
  expect(idBefore).toBeDefined()

  rerender({ enabled: false })
  expect(manager.registrations.state.size).toBe(1)
  expect(Array.from(manager.registrations.state.keys())[0]).toBe(idBefore)
  expect(manager.registrations.state.get(idBefore!)?.options.enabled).toBe(false)

  rerender({ enabled: true })
  expect(Array.from(manager.registrations.state.keys())[0]).toBe(idBefore)
  expect(manager.registrations.state.get(idBefore!)?.options.enabled).not.toBe(false)
}
