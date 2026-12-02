import { useCallback, useEffect, useLayoutEffect, useState } from 'react'
import { useStoreSelector } from './_use-browser-store.js'
import type { ReadonlyStore } from '../_store.js'

interface DisposableRecorder<Options> {
  readonly store: ReadonlyStore<unknown>
  replaceOptions(options: Options): void
  start(): void
  stop(): void
  cancel(): void
  dispose(): void
}

/** Shared lifecycle and stable control callbacks for React recorder hooks. */
export function useRecorderLifecycle<Options, Recorder extends DisposableRecorder<Options>>(
  create: (options: Options) => Recorder,
  options: Options,
) {
  const [recorder] = useState(() => create(options))

  // Callbacks in the options must see the latest render's values.
  useLayoutEffect(() => {
    recorder.replaceOptions(options)
  })

  const state = useStoreSelector(
    recorder.store as ReadonlyStore<Recorder['store']['state']>,
    (snapshot) => snapshot,
  )

  useEffect(() => () => recorder.dispose(), [recorder])

  const startRecording = useCallback(() => recorder.start(), [recorder])
  const stopRecording = useCallback(() => recorder.stop(), [recorder])
  const cancelRecording = useCallback(() => recorder.cancel(), [recorder])

  return { recorder, state, startRecording, stopRecording, cancelRecording }
}
