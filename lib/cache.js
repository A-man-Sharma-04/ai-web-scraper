/**
 * Minimal in-memory LRU cache with TTL.
 * Module instances are per-process: on Vercel each warm function instance
 * keeps its own cache, which is exactly the behaviour we want.
 */
export function createCache({ maxEntries = 100, ttlMs = 30 * 60 * 1000 } = {}) {
  const store = new Map();

  function get(key) {
    const entry = store.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      store.delete(key);
      return null;
    }
    // Refresh recency: delete + set moves the key to the end of the Map.
    store.delete(key);
    store.set(key, entry);
    return entry.value;
  }

  function set(key, value) {
    if (store.has(key)) store.delete(key);
    store.set(key, { value, expiresAt: Date.now() + ttlMs });
    while (store.size > maxEntries) {
      const oldest = store.keys().next().value;
      store.delete(oldest);
    }
    return value;
  }

  function clear() {
    store.clear();
  }

  return { get, set, clear, get size() { return store.size; } };
}
