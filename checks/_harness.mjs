/* Shared test scaffolding for checks/server.mjs and scripts/live-test.mjs
 * (2026-12-24): the in-memory Supabase with row-level security, the esbuild
 * plugin that swaps it in, and a fake `res` the endpoint can write to. Moved
 * here so the live test runs the real endpoint on exactly the stub the checks
 * trust, instead of a second copy of it. Not a check itself (no check:* script). */
import { createRequire } from 'node:module';

const requireFromHere = createRequire(import.meta.url);

/** Run a CommonJS bundle esbuild produced, with a real `require`. */
export function loadBundle(js) {
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', `${js}\nreturn module.exports;`)(mod, mod.exports, requireFromHere);
  return mod.exports;
}

/* The Supabase stub for the endpoint, with row-level security the way the real
   tables enforce it: the service key sees every row, and any other client sees
   only the rows of the user whose token it was handed. So a read that used the
   service key — or someone else's token — would come back with another
   person's rows, and the checks below would see them. */
export const AI_SUPABASE_STUB = `export function createClient(url, key, opts) {
  const s = globalThis.__ai;
  const authHeader = (opts && opts.global && opts.global.headers && opts.global.headers.Authorization) || '';
  const token = authHeader.replace(/^Bearer /, '');
  const userId = key === 'stub-service' ? null : (s.people[token] || {}).id || null;
  s.clients.push({ key, auth: authHeader });
  function rowsOf(name) {
    if (!s.tables[name]) s.tables[name] = [];
    return s.tables[name];
  }
  function allowed(row) {
    if (key === 'stub-service') return true;
    return !!userId && row.user_id === userId;
  }
  function same(a, b) {
    return JSON.stringify(a) === JSON.stringify(b);
  }
  function matches(row, where) {
    return where.every(function (w) {
      return w[1] === null ? row[w[0]] == null : row[w[0]] === w[1];
    });
  }
  function fail() {
    return s.fail ? { message: 'offline' } : null;
  }
  function table(name) {
    const st = { where: [], span: null, limit: null, order: null, cols: null };
    function shape(rows) {
      if (!st.cols) return rows.map(function (r) { return Object.assign({}, r); });
      return rows.map(function (r) {
        const o = {};
        for (const c of st.cols) o[c] = r[c];
        return o;
      });
    }
    function visible() {
      let rows = rowsOf(name).filter(allowed).filter(function (r) { return matches(r, st.where); });
      if (st.order) {
        const col = st.order.col;
        const dir = st.order.asc ? 1 : -1;
        rows = rows.slice().sort(function (a, b) { return (a[col] < b[col] ? -1 : a[col] > b[col] ? 1 : 0) * dir; });
      }
      if (st.span) rows = rows.slice(st.span[0], st.span[1] + 1);
      if (st.limit != null) rows = rows.slice(0, st.limit);
      return rows;
    }
    function read() {
      const e = fail();
      if (e) return { data: null, error: e };
      return { data: shape(visible()), error: null };
    }
    function applyUpdate(patch) {
      const hit = visible();
      const out = [];
      for (const row of hit) {
        Object.assign(row, patch);
        if (allowed(row)) out.push(row);
      }
      return out;
    }
    const q = {
      select(cols) {
        if (cols && cols !== '*') st.cols = String(cols).split(',').map(function (c) { return c.trim(); });
        return q;
      },
      eq(col, val) { st.where.push([col, val]); return q; },
      is(col, val) { st.where.push([col, val]); return q; },
      order(col, o) { st.order = { col: col, asc: !(o && o.ascending === false) }; return q; },
      limit(n) { st.limit = n; return q; },
      range(a, b) { st.span = [a, b]; return q; },
      insert(input) {
        const list = Array.isArray(input) ? input : [input];
        let err = null;
        const inserted = [];
        for (const raw of list) {
          s.inserts.push({ name: name, row: raw });
          const row = Object.assign({}, raw);
          if (name === 'memories' && !row.id) {
            s.memSeq += 1;
            row.id = 'mem-' + s.memSeq;
          }
          if (!allowed(row)) {
            err = { message: 'new row violates row-level security policy' };
            continue;
          }
          if (name === 'plans' && rowsOf(name).some(function (r) { return r.id === row.id; })) {
            err = { message: 'duplicate key value violates unique constraint' };
            continue;
          }
          rowsOf(name).push(row);
          inserted.push(row);
        }
        const e = fail() || err;
        const p = Promise.resolve({ data: e ? null : shape(inserted), error: e });
        p.select = function () {
          return {
            single: function () { return Promise.resolve({ data: e || !inserted[0] ? null : Object.assign({}, inserted[0]), error: e }); },
            then: function (ok, bad) { return p.then(ok, bad); },
          };
        };
        return p;
      },
      update(patch) {
        const p = {
          eq(col, val) { st.where.push([col, val]); return p; },
          is(col, val) { st.where.push([col, val]); return p; },
          order(col, o) { st.order = { col: col, asc: !(o && o.ascending === false) }; return p; },
          limit(n) { st.limit = n; return p; },
          select() { return p; },
          single: function () {
            const r = this.run();
            return Promise.resolve({ data: r.data ? r.data[0] || null : null, error: r.error });
          },
          run: function () {
            const e = fail();
            if (e) return { data: null, error: e };
            return { data: shape(applyUpdate(patch)), error: null };
          },
          then: function (ok, bad) {
            return Promise.resolve(this.run()).then(ok, bad);
          },
        };
        return p;
      },
      upsert(input) {
        const list = Array.isArray(input) ? input : [input];
        let err = null;
        for (const raw of list) {
          s.inserts.push({ name: name, row: raw });
          const row = Object.assign({}, raw);
          if (!allowed(row)) {
            err = { message: 'new row violates row-level security policy' };
            continue;
          }
          const rows = rowsOf(name);
          let i = -1;
          if (name === 'items') {
            i = rows.findIndex(function (r) { return same([r.user_id, r.kind, r.id], [row.user_id, row.kind, row.id]); });
          } else {
            i = rows.findIndex(function (r) { return r.id === row.id; });
          }
          if (i >= 0) rows[i] = Object.assign({}, rows[i], row);
          else rows.push(row);
        }
        const e = fail() || err;
        return Promise.resolve({ data: null, error: e });
      },
      single: function () {
        const r = read();
        return Promise.resolve({ data: r.data ? r.data[0] || null : null, error: r.error || (r.data && !r.data[0] ? { message: 'no rows' } : null) });
      },
      maybeSingle: function () {
        const r = read();
        return Promise.resolve({ data: r.data ? r.data[0] || null : null, error: r.error });
      },
      then: function (ok, bad) {
        return Promise.resolve(read()).then(ok, bad);
      },
    };
    return q;
  }
  return {
    auth: {
      async getUser(tok) {
        s.getUser += 1;
        const who = s.people[tok];
        if (!who) return { data: { user: null }, error: { message: 'no user' } };
        return { data: { user: { id: who.id, email: who.email, is_anonymous: false } }, error: null };
      },
    },
    async rpc(fn, args) {
      s.rpcs.push({ fn, args });
      return { data: 0, error: null };
    },
    from(name) { return table(name); },
  };
}
`;

export const aiStubs = {
  name: 'ai-stubs',
  setup(b) {
    b.onResolve({ filter: /^@supabase\/supabase-js$/ }, () => ({ path: 'supabase', namespace: 'aistub' }));
    b.onLoad({ filter: /.*/, namespace: 'aistub' }, () => ({ contents: AI_SUPABASE_STUB, loader: 'js' }));
  },
};

/* A res the endpoint can be handed: the calls it makes on one. */
export function fakeRes() {
  const r = {
    statusCode: 200,
    headers: {},
    chunks: [],
    body: null,
    ended: false,
    setHeader(k, v) {
      r.headers[k.toLowerCase()] = v;
      return r;
    },
    status(code) {
      r.statusCode = code;
      return r;
    },
    json(obj) {
      r.body = obj;
      r.ended = true;
      return r;
    },
    write(chunk) {
      r.chunks.push(String(chunk));
      return true;
    },
    end() {
      r.ended = true;
      return r;
    },
  };
  return r;
}

export const framesOf = (res) =>
  res.chunks
    .join('')
    .split('\n\n')
    .filter((s) => s.startsWith('data:'))
    .map((s) => JSON.parse(s.slice(5).trim()));

