import { useCallback, useEffect, useLayoutEffect } from 'react'
import { useStoreSelector } from './_use-browser-store.js'
import type { ReadonlyStore } from '../_store.js'

interface ControlledRecorder<State, Options> {
  readonly store: ReadonlyStore<State>
  replaceOptions(options: Options): void
  start(): void
  stop(): void
  cancel(): void
  dispose(): void
}

/** Shared lifecycle and stable control callbacks for React recorder hooks. */
export function useRecorderControls<State, Options>(
  recorder: ControlledRecorder<State, Options>,
  options: Options,
) {
  useLayoutEffect(() => {
    recorder.replaceOptions(options)
  })
  const state = useStoreSelector(recorder.store, (snapshot) => snapshot)
  useEffect(() => () => recorder.dispose(), [recorder])
  const startRecording = useCallback(() => recorder.start(), [recorder])
  const stopRecording = useCallback(() => recorder.stop(), [recorder])
  const cancelRecording = useCallback(() => recorder.cancel(), [recorder])
  return { state, startRecording, stopRecording, cancelRecording }
}
