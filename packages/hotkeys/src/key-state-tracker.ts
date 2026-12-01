import { createStore, readonlyStore } from './_store.js'
import type { ReadonlyStore } from './_store.js'
import { MODIFIER_KEYS, normalizeKeyName } from './constants.js'

/**
 * State interface for the KeyStateTracker.
 */
export interface KeyStateTrackerState {
  /**
   * Array of currently held key names (normalized, e.g. "Control", "A").
   */
  heldKeys: Array<string>
  /**
   * Map from normalized key name to the physical `event.code` (e.g. "KeyA", "ShiftLeft").
   * Useful for debugging which physical key was pressed.
   */
  heldCodes: Record<string, string>
  readonly activeCodes: readonly string[]
}

/**
 * Returns the default state for KeyStateTracker.
 */
function getDefaultKeyStateTrackerState(): KeyStateTrackerState {
  return {
    heldKeys: [],
    heldCodes: {},
    activeCodes: [],
  }
}

/**
 * Singleton tracker for currently held keyboard keys.
 *
 * This class maintains a list of all keys currently being pressed,
 * which is useful for:
 * - Displaying currently held keys to users
 * - Custom shortcut recording for rebinding
 * - Complex chord detection
 *
 * State Management:
 * - Exposes a subscribable snapshot store via `tracker.store`
 * - State can be accessed via `tracker.store.state` or `tracker.store.getSnapshot()`
 * - When using framework adapters (React), use `useHeldKeys` and `useHeldKeyCodes` hooks for reactive state
 *
 * @example
 * ```ts
 * const tracker = KeyStateTracker.getInstance()
 *
 * // Access state directly
 * console.log(tracker.store.state.heldKeys) // ['Control', 'Shift']
 *
 * // Subscribe to changes
 * const subscription = tracker.store.subscribe(() => {
 *   console.log('Currently held:', tracker.store.state.heldKeys)
 * })
 *
 * // Check current state
 * console.log(tracker.getHeldKeys()) // ['Control', 'Shift']
 * console.log(tracker.isKeyHeld('Control')) // true
 *
 * // Cleanup
 * subscription.unsubscribe()
 * ```
 */
export class KeyStateTracker {
  static #instance: KeyStateTracker | null = null

  #store = createStore<KeyStateTrackerState>(getDefaultKeyStateTrackerState())

  /**
   * Subscribable store containing the tracker state.
   * Use this to subscribe to state changes or read the current snapshot.
   */
  readonly store: ReadonlyStore<KeyStateTrackerState> = readonlyStore(this.#store)

  #heldEntries: Map<string, { key: string; code: string }> = new Map()
  #keydownListener: ((event: KeyboardEvent) => void) | null = null
  #keyupListener: ((event: KeyboardEvent) => void) | null = null
  #blurListener: (() => void) | null = null
  #visibilityListener: (() => void) | null = null

  private constructor() {
    this.#setupListeners()
  }

  /**
   * Gets the singleton instance of KeyStateTracker.
   */
  static getInstance(): KeyStateTracker {
    if (!KeyStateTracker.#instance) {
      KeyStateTracker.#instance = new KeyStateTracker()
    }
    return KeyStateTracker.#instance
  }

  /**
   * Resets the singleton instance. Useful for testing.
   */
  static resetInstance(): void {
    KeyStateTracker.#instance?.dispose()
  }

  /**
   * Sets up the keyboard event listeners.
   */
  #setupListeners(): void {
    if (typeof document === 'undefined') {
      return // SSR safety
    }

    this.#keydownListener = (event: KeyboardEvent) => {
      const key = normalizeKeyName(event.key)
      const identity = event.code || `key:${key}`
      if (!this.#heldEntries.has(identity)) {
        this.#heldEntries.set(identity, { key, code: event.code })
        this.#syncState()
      }
    }

    this.#keyupListener = (event: KeyboardEvent) => {
      const key = normalizeKeyName(event.key)
      const identity = event.code || `key:${key}`
      this.#heldEntries.delete(identity)

      // Code-less keyup events can only be paired by their logical key.
      if (!event.code) {
        for (const [entryIdentity, entry] of this.#heldEntries) {
          if (entry.key === key) this.#heldEntries.delete(entryIdentity)
        }
      }

      // When a modifier key is released, clear any non-modifier keys still
      // marked as held. On macOS, the OS intercepts modifier+key combos
      // (e.g. Cmd+S) and swallows the keyup event for the non-modifier key,
      // leaving it permanently stuck in the held set.
      if (MODIFIER_KEYS.has(key)) {
        for (const [entryIdentity, entry] of this.#heldEntries) {
          if (!MODIFIER_KEYS.has(entry.key)) {
            this.#heldEntries.delete(entryIdentity)
          }
        }
      }

      this.#syncState()
    }

    // Keys released while the window is unfocused or hidden never report their keyup.
    this.#blurListener = () => this.reset()
    this.#visibilityListener = () => {
      if (document.visibilityState === 'hidden') this.reset()
    }

    // Observe keys before document dispatchers can consume a chord or its release.
    window.addEventListener('keydown', this.#keydownListener, true)
    window.addEventListener('keyup', this.#keyupListener, true)
    window.addEventListener('blur', this.#blurListener)
    document.addEventListener('visibilitychange', this.#visibilityListener)
  }

  /** Forgets every held key, for hosts that know keyups were lost (paste, dictation tools). */
  reset(): void {
    if (this.#heldEntries.size === 0) return
    this.#heldEntries.clear()
    this.#syncState()
  }

  /**
   * Syncs the internal Set to the Store state.
   */
  #syncState(): void {
    const keys = new Set<string>()
    const codes = new Map<string, string>()
    const activeCodes: string[] = []
    for (const { key, code } of this.#heldEntries.values()) {
      keys.add(key)
      codes.set(key, code)
      if (code) activeCodes.push(code)
    }
    this.#store.setState(() => ({
      heldKeys: Array.from(keys),
      heldCodes: Object.fromEntries(codes),
      activeCodes,
    }))
  }

  /**
   * Removes the keyboard event listeners.
   */
  #removeListeners(): void {
    if (typeof document === 'undefined') {
      return
    }

    if (this.#keydownListener) {
      window.removeEventListener('keydown', this.#keydownListener, true)
      this.#keydownListener = null
    }

    if (this.#keyupListener) {
      window.removeEventListener('keyup', this.#keyupListener, true)
      this.#keyupListener = null
    }

    if (this.#visibilityListener) {
      document.removeEventListener('visibilitychange', this.#visibilityListener)
      this.#visibilityListener = null
    }
    if (this.#blurListener) {
      window.removeEventListener('blur', this.#blurListener)
      this.#blurListener = null
    }
  }

  /**
   * Gets an array of currently held key names.
   *
   * @returns Array of key names currently being pressed
   */
  getHeldKeys(): Array<string> {
    return this.store.state.heldKeys
  }

  /**
   * Checks if a specific key is currently being held.
   *
   * @param key - The key name to check (case-insensitive)
   * @returns True if the key is currently held
   */
  isKeyHeld(key: string): boolean {
    return isHeld(this.store.state, key)
  }

  /**
   * Checks if any of the given keys are currently held.
   *
   * @param keys - Array of key names to check
   * @returns True if any of the keys are currently held
   */
  isAnyKeyHeld(keys: Array<string>): boolean {
    return keys.some((key) => this.isKeyHeld(key))
  }

  /**
   * Checks if all of the given keys are currently held.
   *
   * @param keys - Array of key names to check
   * @returns True if all of the keys are currently held
   */
  areAllKeysHeld(keys: Array<string>): boolean {
    return keys.every((key) => this.isKeyHeld(key))
  }

  /**
   * Destroys the tracker and removes all listeners.
   */
  [Symbol.dispose](): void {
    this.dispose()
  }

  dispose(): void {
    if (KeyStateTracker.#instance === this) KeyStateTracker.#instance = null
    this.#removeListeners()
    this.reset()
  }
}

/**
 * Gets the singleton KeyStateTracker instance.
 * Convenience function for accessing the tracker.
 */
export function getKeyStateTracker(): KeyStateTracker {
  return KeyStateTracker.getInstance()
}

export function isHeld(state: KeyStateTrackerState, key: string): boolean {
  const code = /^\[([A-Za-z][A-Za-z0-9]*)\]$/.exec(key)?.[1]
  return code === undefined
    ? state.heldKeys.includes(normalizeKeyName(key))
    : state.activeCodes.includes(code)
}
