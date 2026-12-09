/**
 * A tiny in-memory cache for expensive admin reads. Each server process has its own copy,
 * so a value can be at most `ttlMs` old. Callers that ask for the same key at the same time
 * share one run of the function instead of each hitting the database.
 */
interface Entry {
  at: number;
  value: unknown;
}

const store = new Map<string, Entry>();
const inFlight = new Map<string, Promise<unknown>>();
const MAX_ENTRIES = 500;

export const memo = async <T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> => {
  const hit = store.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value as T;

  const running = inFlight.get(key);
  if (running) return running as Promise<T>;

  const promise = fn()
    .then((value) => {
      if (store.size >= MAX_ENTRIES) store.delete(store.keys().next().value as string);
      store.set(key, { at: Date.now(), value });
      return value;
    })
    .finally(() => inFlight.delete(key));
  inFlight.set(key, promise);
  return promise;
};

/** Drops every cached value whose key starts with the prefix. Call it after a write. */
export const forget = (prefix: string) => {
  for (const key of store.keys()) if (key.startsWith(prefix)) store.delete(key);
};
