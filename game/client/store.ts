/** A tiny store the game writes to and the interface reads from. */
export interface Store<T extends object> {
  get(): T;
  /** Changes some fields. Does nothing if they're already the same. */
  set(change: Partial<T>): void;
  subscribe(listener: () => void): () => void;
}

export function createStore<T extends object>(initial: T): Store<T> {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    set(change) {
      let different = false;
      for (const key in change) {
        if (!Object.is(state[key], change[key])) {
          different = true;
          break;
        }
      }
      if (!different) return;
      state = { ...state, ...change };
      for (const listener of listeners) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
