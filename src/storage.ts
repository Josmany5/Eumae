export interface Store<T> {
  read(): T;
  write(value: T): void;
  snapshot(): T;
  restore(value: T): void;
}

export interface StoreOptions<T> {
  seed: () => T;
  normalize: (parsed: unknown) => T;
  fallback?: () => T;
  persistNormalized?: boolean;
}

type WriteListener = (key: string) => void;
const writeListeners = new Set<WriteListener>();

export function onStoreWrite(listener: WriteListener): () => void {
  writeListeners.add(listener);
  return () => {
    writeListeners.delete(listener);
  };
}

/* ── Scopes (S3b) ────────────────────────────────────────────────────────── *
 *  A scope is one storage world: the same store modules and the same `eumae:`
 *  keys, but its own copy of every value. The browser runs in ROOT, whose
 *  reads and writes go straight to the device's localStorage — nothing changes
 *  there. A server request runs in a scope of its own with an empty map
 *  (`newScope`, bound per request by api/_scope.ts), so two people's turns in
 *  one Node process never see each other's data and nothing is kept at module
 *  level between them; the scope is garbage the moment the request ends. */

export interface Scope {
  /** What this scope holds, key -> the same JSON string localStorage keeps.
   *  ROOT's own map is never read or written: ROOT goes to the device. */
  kv: Map<string, string>;
  /** When on, a store this scope was never given throws on read instead of
   *  seeding example data — the rule that keeps a missing row from becoming
   *  invented rows once a server loader fills the scope (S6). Off by default. */
  strict: boolean;
}

/** The browser's scope: the device's own localStorage. */
export const ROOT: Scope = { kv: new Map(), strict: false };

/** A fresh, empty scope — one per server request. */
export function newScope(strict = false): Scope {
  return { kv: new Map(), strict };
}

function rawGet(scope: Scope, key: string): string | null {
  if (scope !== ROOT) {
    const got = scope.kv.get(key);
    return got === undefined ? null : got;
  }
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function rawSet(scope: Scope, key: string, value: string): void {
  if (scope !== ROOT) {
    scope.kv.set(key, value);
    return;
  }
  try {
    localStorage.setItem(key, value);
  } catch {
    /* Storage full — in-memory still works. */
  }
}

/* The scope a read or write belongs to. The server binds its AsyncLocalStorage
   lookup here (api/_scope.ts), so a continuation after any await still finds
   the scope of the request it belongs to; the browser never sets one. */
let active: Scope | null = null;
let lookup: (() => Scope | undefined) | null = null;

export function setScopeResolver(fn: (() => Scope | undefined) | null): void {
  lookup = fn;
}

export function currentScope(): Scope {
  return lookup?.() ?? active ?? ROOT;
}

/** Runs fn inside `scope` and puts the previous scope back afterwards — for
 *  synchronous use (tests, one-task tools). Code that awaits under a scope on
 *  the server needs the AsyncLocalStorage binding in api/_scope.ts instead. */
export function runInScope<T>(scope: Scope, fn: () => T): T {
  const prev = active;
  active = scope;
  try {
    return fn();
  } finally {
    active = prev;
  }
}

/* Every store keeps its value in memory after the first read — one copy per
 * scope, so clearing the device at sign-out removes what is on disk and this
 * copy with it; without that the old value would still be handed out until
 * the page reloads. */
const resetters = new Set<() => void>();

export function resetStores(): void {
  for (const fn of [...resetters]) fn();
}

export function createStore<T>(key: string, options: StoreOptions<T>): Store<T> {
  const caches = new WeakMap<Scope, T>();
  resetters.add(() => {
    caches.delete(ROOT);
  });

  function read(): T {
    const scope = currentScope();
    if (caches.has(scope)) return caches.get(scope) as T;
    const raw = rawGet(scope, key);
    if (raw === null) {
      if (scope.strict) throw new Error(`"${key}" was not given to this scope`);
      const seeded = options.seed();
      caches.set(scope, seeded);
      return seeded;
    }
    try {
      const parsed: unknown = JSON.parse(raw);
      const value = options.normalize(parsed);
      caches.set(scope, value);
      if (options.persistNormalized && JSON.stringify(value) !== JSON.stringify(parsed)) {
        rawSet(scope, key, JSON.stringify(value));
      }
      return value;
    } catch (e) {
      /* A value that will not parse fell back to example data; a strict scope
         must not invent rows either. */
      if (scope.strict) throw e;
      const value = (options.fallback ?? options.seed)();
      caches.set(scope, value);
      return value;
    }
  }

  function write(value: T): void {
    const scope = currentScope();
    caches.set(scope, value);
    rawSet(scope, key, JSON.stringify(value));
    /* Listeners are the browser's (sync.ts, the UI): a server scope has none. */
    if (scope === ROOT) {
      for (const listener of [...writeListeners]) listener(key);
    }
  }

  function snapshot(): T {
    return JSON.parse(JSON.stringify(read())) as T;
  }

  function restore(value: T): void {
    write(value);
  }

  return { read, write, snapshot, restore };
}
