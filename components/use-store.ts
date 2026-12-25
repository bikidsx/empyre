import { useSyncExternalStore } from "react";
import type { Store } from "@/game/client/store";

/** Re-renders only when the chosen part of the store changes. */
export function useStore<T extends object, S>(store: Store<T>, select: (state: T) => S): S {
  const read = () => select(store.get());
  return useSyncExternalStore(store.subscribe, read, read);
}
