"use client";
import { useSyncExternalStore } from "react";
let now = Date.now();
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;
function update() { now = Date.now(); for (const listener of listeners) listener(); }
function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!timer) {
    now = Date.now();
    timer = setInterval(update, 1000);
    document.addEventListener("visibilitychange", update);
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size && timer) {
      clearInterval(timer); timer = undefined;
      document.removeEventListener("visibilitychange", update);
    }
  };
}
const snapshot = () => now;
const serverSnapshot = () => 0;
/** Expiry must progress even if status polling fails or the tab was backgrounded. */
export function useTrackingClock() { return useSyncExternalStore(subscribe, snapshot, serverSnapshot); }
