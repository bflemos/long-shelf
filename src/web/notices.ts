import { useSyncExternalStore } from 'react';

/** Messages that must outlive the panel they came from, such as a note that did not save. */
export interface Notice { id: number; text: string; retry?: () => void }
let list: Notice[] = [];
let next = 1;
const listeners = new Set<() => void>();
const set = (l: Notice[]) => { list = l; for (const f of listeners) f(); };
export const notify = (text: string, retry?: () => void) => set([...list.filter((n) => n.text !== text), { id: next++, text, retry }]);
export const dismiss = (id: number) => set(list.filter((n) => n.id !== id));
export const useNotices = () => useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, () => list);
