import { useSyncExternalStore } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { collection, onSnapshot, Timestamp, type QueryDocumentSnapshot } from "firebase/firestore";
import { auth, db } from "@/lib/firebase/config";

/**
 * A Firestore collection kept in memory and in sync with a listener, for the nutrition pages: foods, saved meals
 * and plan templates are small staff-only collections that every nutrition page reads synchronously (food lookups,
 * macro totals). The listener starts with the first subscriber, keeps running a minute after the last one leaves
 * (so moving between nutrition pages doesn't re-read everything), and restarts when the signed-in user changes.
 */

export type LiveStatus = "loading" | "ready" | "error";

export interface LiveSnapshot<T> {
  status: LiveStatus;
  items: T[];
  byId: ReadonlyMap<string, T>;
  error: Error | null;
}

export interface LiveCollection<T> {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => LiveSnapshot<T>;
  /** Resolves once the collection has loaded (or rejects if it can't be read). Starts the listener if needed. */
  ready: () => Promise<LiveSnapshot<T>>;
}

const KEEP_ALIVE_MS = 60_000;

export function createLiveCollection<T extends { id: string }>(
  name: string,
  fromDoc: (doc: QueryDocumentSnapshot) => T,
  compare?: (a: T, b: T) => number
): LiveCollection<T> {
  const loading: LiveSnapshot<T> = { status: "loading", items: [], byId: new Map(), error: null };
  let snapshot = loading;
  let unsubscribe: (() => void) | null = null;
  let stopTimer: ReturnType<typeof setTimeout> | null = null;
  const listeners = new Set<() => void>();
  let waiters: { resolve: (s: LiveSnapshot<T>) => void; reject: (e: Error) => void }[] = [];

  const publish = (next: LiveSnapshot<T>) => {
    snapshot = next;
    if (next.status !== "loading") {
      const pending = waiters;
      waiters = [];
      for (const w of pending) {
        if (next.status === "ready") w.resolve(next);
        else w.reject(next.error ?? new Error(`${name} could not be loaded`));
      }
    }
    listeners.forEach((l) => l());
  };

  const start = () => {
    if (unsubscribe) return;
    unsubscribe = onSnapshot(
      collection(db, name),
      (result) => {
        const items: T[] = [];
        for (const doc of result.docs) {
          try {
            items.push(fromDoc(doc));
          } catch (error) {
            // One malformed doc must not hide the rest of the library.
            console.warn(`Skipping ${name}/${doc.id}:`, error);
          }
        }
        if (compare) items.sort(compare);
        publish({ status: "ready", items, byId: new Map(items.map((i) => [i.id, i])), error: null });
      },
      (error) => {
        console.error(`Error listening to ${name}:`, error);
        unsubscribe = null;
        publish({ status: "error", items: [], byId: new Map(), error });
      }
    );
  };

  const stop = () => {
    if (stopTimer) clearTimeout(stopTimer);
    stopTimer = null;
    unsubscribe?.();
    unsubscribe = null;
    snapshot = loading;
  };

  // Another account signing in must never see the previous one's cache.
  if (typeof window !== "undefined") {
    let currentUid: string | null | undefined;
    onAuthStateChanged(auth, (user) => {
      const uid = user?.uid ?? null;
      if (currentUid !== undefined && uid !== currentUid) {
        stop();
        if (listeners.size > 0 && uid) start();
        publish(loading);
      }
      currentUid = uid;
    });
  }

  return {
    subscribe(listener) {
      listeners.add(listener);
      if (stopTimer) {
        clearTimeout(stopTimer);
        stopTimer = null;
      }
      if (!unsubscribe && snapshot.status !== "error") start();
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0 && !stopTimer) stopTimer = setTimeout(stop, KEEP_ALIVE_MS);
      };
    },
    getSnapshot: () => snapshot,
    ready() {
      if (snapshot.status === "ready") return Promise.resolve(snapshot);
      if (snapshot.status === "error") {
        // Try again: the error may have been a sign-in race.
        snapshot = loading;
      }
      start();
      if (listeners.size === 0 && !stopTimer) stopTimer = setTimeout(stop, KEEP_ALIVE_MS);
      return new Promise((resolve, reject) => waiters.push({ resolve, reject }));
    },
  };
}

export function useLiveCollection<T>(store: LiveCollection<T>): LiveSnapshot<T> {
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
}

/** One status for several collections: error if any failed, loading until all are ready. */
export function combinedStatus(...snapshots: LiveSnapshot<unknown>[]): LiveStatus {
  if (snapshots.some((s) => s.status === "error")) return "error";
  return snapshots.every((s) => s.status === "ready") ? "ready" : "loading";
}

/** A stored time as an ISO string: Firestore Timestamps (pending writes are estimated), or strings as they are. */
export function toIso(value: unknown): string {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (typeof value === "string" && value) return value;
  return new Date().toISOString();
}

/** Firestore rejects `undefined`; optional fields are left out instead. Arrays and plain objects are cleaned deeply. */
export function withoutUndefined<T>(value: T): T {
  if (Array.isArray(value)) return value.map(withoutUndefined) as T;
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) out[k] = withoutUndefined(v);
    }
    return out as T;
  }
  return value;
}

/** Who is writing: the signed-in coach or admin (useSignedInCoach). */
export interface Author {
  uid: string;
  role: string;
}

/** Library docs (foods, meals, plans): the author or an admin may change them (Firestore rules agree). */
export function canEditLibraryDoc(createdBy: string | null | undefined, author: Author): boolean {
  return author.role === "admin" || (!!createdBy && createdBy === author.uid);
}
