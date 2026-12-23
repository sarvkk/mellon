import * as React from "react";
import type { ClientRuntime } from "./runtime";
import type { RuntimeState } from "./types";

type RuntimeValue<K extends keyof RuntimeState> = RuntimeState[K];
type RuntimeSetter<K extends keyof RuntimeState> = (
  value: RuntimeValue<K> | ((prev: RuntimeValue<K>) => RuntimeValue<K>),
) => void;

/** Subscribes a React component to a slice of the framework-agnostic store. */
export function useRuntimeState<K extends keyof RuntimeState>(
  runtime: ClientRuntime,
  key: K,
): [RuntimeValue<K>, RuntimeSetter<K>] {
  const value = React.useSyncExternalStore(
    runtime.subscribe,
    () => runtime.getState()[key],
    () => runtime.getInitialState()[key],
  );
  const setValue = React.useCallback<RuntimeSetter<K>>(
    (next) => {
      runtime.setField(key, next);
    },
    [runtime, key],
  );
  return [value, setValue];
}
