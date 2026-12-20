import { AsyncLocalStorage } from 'node:async_hooks';
import { newScope, setScopeResolver, type Scope } from '../src/storage.js';

/* One storage scope per request, on the server (S3b).
 *
 *  src/storage.ts keeps every store's value in whichever scope is current when
 *  it is read or written. In the browser that is always ROOT (the device's own
 *  localStorage). On the server it has to be the request's own scope, and it has
 *  to stay that scope across every await inside the handler: two people's turns
 *  can be in flight in one Node process at once, and a module-level "current"
 *  would hand one of them the other's stores. AsyncLocalStorage is the
 *  runtime's own answer to "which call is this continuation part of": the
 *  handler runs inside withRequestScope, and storage.ts asks the lookup below
 *  for the scope in force.
 *
 *  Nothing is held per user at module level: each call to withRequestScope
 *  makes a fresh, empty scope, and it is garbage the moment the request ends. */

const als = new AsyncLocalStorage<Scope>();

/* storage.ts's one door. It is asked before anything else; outside a
   withRequestScope call it answers undefined and storage falls back to ROOT. */
setScopeResolver(() => als.getStore());

/** Runs `fn` (the whole handler) inside a fresh request scope. */
export function withRequestScope<T>(fn: () => T): T {
  return als.run(newScope(), fn);
}
