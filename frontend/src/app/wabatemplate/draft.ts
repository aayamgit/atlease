import { useSyncExternalStore } from 'react';
import type { Form } from './templates';

/** One unfinished new template, kept in this browser only. */
const KEY = 'atl_waba_draft';
const listeners = new Set<() => void>();

/** Saves the draft, or removes it with null. False when the browser refuses storage. */
export function saveDraft(form: Form | null): boolean {
  try {
    if (form) localStorage.setItem(KEY, JSON.stringify(form));
    else localStorage.removeItem(KEY);
  } catch {
    return false;
  }
  listeners.forEach((l) => l());
  return true;
}

const read = () => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useDraft(): Form | null {
  const text = useSyncExternalStore(subscribe, read, () => null);
  if (!text) return null;
  try {
    return JSON.parse(text) as Form;
  } catch {
    return null;
  }
}
