export interface StoreSubscription {
  readonly unsubscribe: () => void
}

export interface ReadonlyStore<State> {
  readonly state: State
  readonly get: () => State
  readonly getSnapshot: () => State
  readonly subscribe: (listener: () => void) => StoreSubscription
}

export interface WritableStore<State> extends ReadonlyStore<State> {
  readonly setState: (updater: (previous: State) => State) => void
}

type ListenerEntry = { readonly listener: () => void }

/** Minimal subscribable snapshot store compatible with React 19 `useSyncExternalStore`. */
export function createStore<State>(initial: State): WritableStore<State> {
  let current = initial
  const listeners = new Set<ListenerEntry>()

  function get(): State {
    return current
  }

  function setState(updater: (previous: State) => State): void {
    const next = updater(current)
    if (Object.is(next, current)) return
    current = next
    for (const entry of Array.from(listeners)) {
      if (listeners.has(entry)) entry.listener()
    }
  }

  function subscribe(listener: () => void): StoreSubscription {
    const entry: ListenerEntry = { listener }
    listeners.add(entry)
    return {
      unsubscribe() {
        listeners.delete(entry)
      },
    }
  }

  return {
    get state() {
      return current
    },
    get,
    getSnapshot: get,
    subscribe,
    setState,
  }
}

export function readonlyStore<State>(store: WritableStore<State>): ReadonlyStore<State> {
  return {
    get state() {
      return store.state
    },
    get: store.get,
    getSnapshot: store.getSnapshot,
    subscribe: store.subscribe,
  }
}
