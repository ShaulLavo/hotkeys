import { createStore, readonlyStore } from './_store.js'
import type { ReadonlyStore } from './_store.js'
import { findHotkeyConflicts } from './conflicts.js'
import { captureRecordedChord, startRecordingSession } from './_recorder-chord.js'
import { parseHotkey } from './parse.js'
import { detectPlatform } from './platform.js'
import type { HotkeyRecorderValidationContext, RecorderOptions } from './recorder-options.js'
import type { Hotkey } from './hotkey.types.js'

/**
 * State interface for the HotkeyRecorder.
 */
export interface HotkeyRecorderState {
  /** Whether recording is currently active */
  isRecording: boolean
  /** The currently recorded hotkey (for live preview) */
  recordedHotkey: Hotkey | null
}

/**
 * Options for configuring a HotkeyRecorder instance.
 */
export interface HotkeyRecorderOptions extends RecorderOptions {
  /** Return true to accept, or false/a message to reject while staying in recording mode. */
  validate?: (hotkey: Hotkey, context: HotkeyRecorderValidationContext) => boolean | string
  /** Callback when a hotkey is successfully recorded */
  onRecord: (hotkey: Hotkey) => void
  /** Optional callback when recording is cancelled (Escape pressed) */
  onCancel?: () => void
  /** Optional callback when shortcut is cleared (Backspace/Delete pressed) */
  onClear?: () => void
  /**
   * Whether to ignore keyboard events from input-like elements (text inputs,
   * textarea, select, contenteditable). When true, typing in inputs passes
   * through normally instead of being captured as a hotkey recording.
   * Escape always works regardless of this setting.
   * @default true
   */
  ignoreInputs?: boolean
}

/**
 * Framework-agnostic class for recording keyboard shortcuts.
 *
 * This class handles all the complexity of capturing keyboard events,
 * converting them to hotkey strings, and handling edge cases like
 * Escape to cancel or Backspace/Delete to clear.
 *
 * State Management:
 * - Exposes a subscribable snapshot store via `recorder.store`
 * - State can be accessed via `recorder.store.state` or `recorder.store.getSnapshot()`
 * - When using framework adapters (React), use `useHotkeyRecorder` for reactive state
 *
 * @example
 * ```ts
 * const recorder = new HotkeyRecorder({
 *   onRecord: (hotkey) => {
 *     console.log('Recorded:', hotkey)
 *   },
 *   onCancel: () => {
 *     console.log('Recording cancelled')
 *   },
 * })
 *
 * // Start recording
 * recorder.start()
 *
 * // Access state directly
 * console.log(recorder.store.state.isRecording) // true
 *
 * // Subscribe to changes
 * const subscription = recorder.store.subscribe(() => {
 *   console.log('Recording:', recorder.store.state.isRecording)
 * })
 *
 * // Cleanup
 * recorder.dispose()
 * subscription.unsubscribe()
 * ```
 */
export class HotkeyRecorder {
  #store = createStore<HotkeyRecorderState>({
    isRecording: false,
    recordedHotkey: null,
  })

  /**
   * Subscribable store containing the recorder state.
   * Use this to subscribe to state changes or read the current snapshot.
   */
  readonly store: ReadonlyStore<HotkeyRecorderState> = readonlyStore(this.#store)

  #stopSession: (() => void) | null = null
  #options: HotkeyRecorderOptions
  #platform: 'mac' | 'windows' | 'linux'

  constructor(options: HotkeyRecorderOptions) {
    this.#options = { ...options }
    this.#platform = detectPlatform()
  }

  /**
   * Patches options and callbacks, retaining omitted fields. Recording state is preserved.
   */
  setOptions(options: Partial<HotkeyRecorderOptions>): void {
    this.replaceOptions({ ...this.#options, ...options })
  }

  /** Replaces the configuration, clearing omitted callbacks and restoring defaults. */
  replaceOptions(options: HotkeyRecorderOptions): void {
    this.#options = { ...options }
  }

  /**
   * Start recording a new hotkey.
   *
   * Sets up a keydown event listener that captures keyboard events
   * and converts them to hotkey strings. Recording continues until
   * a valid hotkey is recorded, Escape is pressed, or stop/cancel is called.
   */
  start(): void {
    // Prevent starting recording if already recording
    if (this.#stopSession) {
      return
    }

    this.#store.setState(() => ({
      isRecording: true,
      recordedHotkey: null,
    }))

    this.#stopSession = startRecordingSession(
      this,
      () => this.#options,
      this.#platform,
      () => this.cancel(),
      () => {
        this.stop()
        this.#options.onClear?.()
      },
      (event, platform) => {
        const finalHotkey = captureRecordedChord(event, this.#options, platform)
        if (finalHotkey === null) return
        this.#completeRecord(event, finalHotkey, platform)
      },
    )
  }

  #completeRecord(
    event: KeyboardEvent,
    finalHotkey: Hotkey,
    platform: 'mac' | 'windows' | 'linux',
  ): void {
    const accepted = this.#options.validate?.(finalHotkey, {
      event,
      parsedHotkey: parseHotkey(finalHotkey, platform),
    })
    if (accepted !== undefined && accepted !== true) {
      this.#options.onReject?.({
        reason: 'validation',
        message: typeof accepted === 'string' ? accepted : 'This shortcut is not allowed.',
        hotkey: finalHotkey,
      })
      return
    }
    if (this.#options.detectConflicts) {
      const conflicts = findHotkeyConflicts(finalHotkey, {
        ...(typeof this.#options.detectConflicts === 'object' ? this.#options.detectConflicts : {}),
        platform,
        events: [event],
      })
      if (conflicts.length) {
        this.#options.onReject?.({
          reason: 'conflict',
          message: 'This shortcut conflicts with a registered binding.',
          hotkey: finalHotkey,
          conflicts,
        })
        return
      }
    }
    // Remove listener FIRST to prevent any additional events
    this.#stopSession?.()
    this.#stopSession = null

    // Update store state immediately
    this.#store.setState(() => ({
      isRecording: false,
      recordedHotkey: finalHotkey,
    }))

    // Call callback AFTER listener is removed and state is set
    this.#options.onRecord(finalHotkey)
  }

  /**
   * Stop recording (same as cancel, but doesn't call onCancel).
   *
   * Removes the event listener and resets the recording state.
   */
  stop(): void {
    this.#stopSession?.()
    this.#stopSession = null

    // Update store state
    this.#store.setState(() => ({
      isRecording: false,
      recordedHotkey: null,
    }))
  }

  /**
   * Cancel recording without saving.
   *
   * Removes the event listener, resets the recording state, and calls
   * the onCancel callback if provided.
   */
  cancel(): void {
    this.stop()
    this.#options.onCancel?.()
  }

  /**
   * Clean up event listeners and reset state.
   *
   * Call this when you're done with the recorder to ensure
   * all event listeners are properly removed.
   */
  [Symbol.dispose](): void {
    this.dispose()
  }

  dispose(): void {
    this.stop()
  }
}
