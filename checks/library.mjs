#!/usr/bin/env node
/* Library check - seeds + folder ops + trash + prefs, real code.
 *
 * The checks/stores.mjs pattern. No browser, no network.
 */
import { buildSync } from 'esbuild';
import { fileURLToPath } from 'node:url';

function loadMod(path) {
  const r = buildSync({
    entryPoints: [fileURLToPath(new URL(path, import.meta.url))],
    bundle: true,
    format: 'cjs',
    platform: 'node',
    write: false,
    logLevel: 'silent',
  });
  return r.outputFiles[0].text;
}

const lib = loadMod('../src/library.ts');

const failures = [];
const check = (name, cond, detail) => {
  if (!cond) {
    failures.push(name);
    console.log('FAIL  ' + name + (detail ? ' - ' + detail : ''));
  } else {
    console.log('PASS  ' + name);
  }
};

function run(js, setup, body) {
  const store = {};
  const localStorage = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  };
  setup(store);
  const mod = { exports: {} };
  const load = new Function('module', 'exports', 'localStorage', 'Date', js + '\nreturn module.exports;');
  const ns = load(mod, mod.exports, localStorage, { now: () => 8000 });
  const names = Object.keys(ns).filter((k) => /^[A-Za-z_$][\w$]*$/.test(k));
  const fn = new Function('ns', 'localStorage', 'Date', 'const {' + names.join(', ') + '} = ns; return (' + body + ');');
  return { out: fn(ns, localStorage, { now: () => 8000 }), store };
}

// 1. Seeds: 4 files verbatim, fav f1, 1 trash row.
{
  const { out } = run(lib, () => {}, '(() => ({ n: getFiles().length, favs: getFavs(), trash: getTrash().length }))()');
  check('seeds', out.n === 4 && JSON.stringify(out.favs) === '["f1"]' && out.trash === 1, JSON.stringify(out));
}

// 2. folOf + liveOnly: drafts hidden from folders, kinds filed right.
{
  const { out } = run(lib, () => {}, '(() => ({ docs: filesIn("Documents").map((f) => f.id), routines: filesIn("Routines").map((f) => f.id), links: filesIn("Links").map((f) => f.id) }))()');
  check('folders-live', JSON.stringify(out.docs) === '["f1"]' && JSON.stringify(out.routines) === '["f3"]' && JSON.stringify(out.links) === '["f4"]', JSON.stringify(out));
}

// 3. Folder add rejects blanks + dupes.
{
  const { out } = run(lib, () => {}, '(() => ({ a: addFolder("  "), b: addFolder("Documents"), c: addFolder("Zines"), n: getFolders().length }))()');
  check('add-folder', out.n === 1 && /Name/.test(out.a) && /exists/.test(out.b) && /created/.test(out.c), JSON.stringify(out));
}

// 4. Fav flip + status flip + trash round-trip.
{
  const { out } = run(lib, () => {}, '(() => { const on = toggleFav("f3"); const st = toggleStatus("f3").st; const gone = trashFile("f3"); const back = restoreTrash(0); return { on, st, gone, back, n: getFiles().length }; })()');
  check('ops', out.on === true && out.st === 'draft' && out.gone === true && out.back === true && out.n === 4, JSON.stringify(out));
}

// 5. Bad rows drop, prefs default.
{
  const { out } = run(lib, (store) => { store['eumae:library'] = JSON.stringify({ files: [{ id: 'x', t: 'Bad', k: 'NOPE', st: 'live', v: 1, b: '', createdAt: 1 }], folders: 'nope', favs: [], trash: [], filed: {}, prefs: {} }); }, '(() => ({ n: getFiles().length, p: folderPrefs("Documents") }))()');
  check('bad-drops', out.n === 0 && out.p.view === 'list' && out.p.sort === 'name', JSON.stringify(out));
}

// 6. Sort orders name/date/kind.
{
  const { out } = run(lib, () => {}, '(() => { const fs = getFiles(); return { byName: sortFiles(fs, "name", "asc").map((f) => f.id), byDate: sortFiles(fs, "date", "desc").map((f) => f.id) }; })()');
  check('sort', JSON.stringify(out.byDate) === '["f4","f3","f2","f1"]' && out.byName[0] === 'f4', JSON.stringify(out));
}

// 7. saveEdit pushes hist + bumps v; restoreVersion swaps back.
{
  const { out } = run(lib, () => {}, '(() => { const e = saveEdit("f1", "Gym split - v4", "Push/pull/legs, 6 days."); const r = restoreVersion("f1", 3); const f = getFiles().find((x) => x.id === "f1"); return { v1: e.v, hist1: e.hist.length, v2: r.v, body: f.b, hist2: f.hist.length }; })()');
  check('versions', out.v1 === 4 && out.hist1 === 1 && out.v2 === 5 && out.body === 'Push/pull/legs, 5 days.' && out.hist2 === 2, JSON.stringify(out));
}

// 8. Bad hist rows fail the file; old files without hist still load.
{
  const { out } = run(lib, (store) => { store['eumae:library'] = JSON.stringify({ files: [{ id: 'x', t: 'Bad hist', k: 'DOC', st: 'live', v: 1, b: '', hist: [{ v: 'x' }], createdAt: 1 }, { id: 'y', t: 'Old file', k: 'DOC', st: 'live', v: 1, b: '', createdAt: 1 }], folders: [], favs: [], trash: [], filed: {}, prefs: {} }); }, '(() => getFiles().map((f) => f.id))()');
  check('hist-migration', JSON.stringify(out) === '["y"]', JSON.stringify(out));
}

// 9. One row per file (Dec 26): files and settings split and join back.
{
  const { out } = run(lib, () => {}, `(() => {
    const files = getLibFilesRaw();
    const settings = snapshotLibSettings();
    restoreLibFiles([...files, { id: 'n1', t: 'New', k: 'DOC', st: 'live', v: 1, b: '', createdAt: 5 }, { id: 'bad' }]);
    const afterFiles = getFiles().map((f) => f.id);
    restoreLibSettings({ ...settings, folders: ['Work'], favs: ['n1'] });
    return { n: files.length, hasFilesInSettings: 'files' in settings, afterFiles, folders: getFolders(), favs: getFavs(), keptFiles: getFiles().length };
  })()`);
  check('split-files-settings', out.n === 4 && !out.hasFilesInSettings && out.afterFiles.includes('n1') && !out.afterFiles.includes('bad') && JSON.stringify(out.folders) === '["Work"]' && JSON.stringify(out.favs) === '["n1"]' && out.keptFiles === 5, JSON.stringify(out));
}

// 10. An old one-row shelf hands over its files only when the device has none.
{
  const { out } = run(lib, (store) => { store['eumae:library'] = JSON.stringify({ files: [], folders: [], favs: [], trash: [], filed: {}, prefs: {} }); }, `(() => {
    restoreLibSettings({ files: [{ id: 'old', t: 'Old', k: 'DOC', st: 'live', v: 1, b: '', createdAt: 1 }], folders: [], favs: [], trash: [], filed: {}, prefs: {} });
    const first = getFiles().map((f) => f.id);
    restoreLibSettings({ files: [{ id: 'other', t: 'Other', k: 'DOC', st: 'live', v: 1, b: '', createdAt: 1 }], folders: [], favs: [], trash: [], filed: {}, prefs: {} });
    return { first, second: getFiles().map((f) => f.id) };
  })()`);
  check('legacy-shelf', JSON.stringify(out.first) === '["old"]' && JSON.stringify(out.second) === '["old"]', JSON.stringify(out));
}

if (failures.length) {
  console.error('library: ' + failures.length + ' failed: ' + failures.join(', '));
  process.exit(1);
}
console.log('all 10 passed');
