import { type Dispatch, type SetStateAction, useEffect, useState } from "react";

function read<T>(storage: Storage, key: string, initial: T, isValid: (v: unknown) => v is T): T {
  try {
    const stored: unknown = JSON.parse(storage.getItem(key) ?? "null");
    return isValid(stored) ? stored : initial;
  } catch {
    return initial;
  }
}

function write(storage: Storage, key: string, value: unknown) {
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage may be unavailable (private browsing): the value lasts until the page closes.
  }
}

/** A choice remembered on this device, the same on every portfolio (chart type, horizon). */
export function usePreference<T>(
  key: string,
  initial: T,
  isValid: (v: unknown) => v is T,
): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(() => read(localStorage, key, initial, isValid));
  return [
    value,
    (v) => {
      setValue(v);
      write(localStorage, key, v);
    },
  ];
}

/**
 * State that outlives the page while the app stays open (sessionStorage): leaving a list for a
 * detail and coming back finds it as it was. Gone when the app is closed.
 */
export function useSessionState<T>(
  key: string,
  initial: T,
  isValid: (v: unknown) => v is T,
): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => read(sessionStorage, key, initial, isValid));
  useEffect(() => write(sessionStorage, key, value), [key, value]);
  return [value, setValue];
}
