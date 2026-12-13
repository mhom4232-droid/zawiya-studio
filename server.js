// Zawiya Studio — local server. Everything runs on your own machine (127.0.0.1).
const express = require('express');
const path = require('path'), fs = require('fs');
const { spawn } = require('child_process');
const archiver = require('archiver');
const X = require('./lib/export');

const ROOT = __dirname, DATA = path.join(ROOT, 'data'), OUT = path.join(ROOT, 'output');
const PORT = +process.env.PORT || 4173;
let BASE = `http://127.0.0.1:${PORT}`;
const LOGS = path.join(__dirname, 'logs'); try { fs.mkdirSync(LOGS, { recursive: true }); } catch (e) { }
const logLine = m => { try { fs.appendFileSync(path.join(LOGS, 'studio.log'), `[${new Date().toISOString()}] ${m}\n`); } catch (e) { } };
process.on('uncaughtException', e => { logLine('uncaught: ' + (e && e.stack || e)); console.error(e); });
process.on('unhandledRejection', e => { logLine('unhandled: ' + (e && e.stack || e)); });
for (const d of ['brands', 'templates', 'projects', 'library', 'assets/logos', 'assets/photos', 'assets/backgrounds', 'assets/products', 'assets/audio', 'assets/misc', 'assets/quran']) fs.mkdirSync(path.join(DATA, d), { recursive: true });
fs.mkdirSync(OUT, { recursive: true });

const app = express();
app.use(express.json({ limit: '30mb' }));
app.use('/data', express.static(DATA, { maxAge: 0 }));
app.use('/output', express.static(OUT));
app.use(express.static(path.join(ROOT, 'public'), { maxAge: 0 }));

/* ---------- small json-file store ---------- */
const safeId = s => String(s || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 60);
const newId = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
const readJson = (f, def) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return def; } };
const writeJson = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f + '.tmp', JSON.stringify(o, null, 1)); fs.renameSync(f + '.tmp', f); };
const listDir = (dir) => fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.endsWith('.json')).map(f => readJson(path.join(dir, f))).filter(Boolean) : [];
function crud(name, dir, prefix, opts = {}) {
  const fp = id => path.join(DATA, dir, safeId(id) + '.json');
  app.get(`/api/${name}`, (q, r) => r.json(listDir(path.join(DATA, dir)).sort((a, b) => (b.updated || 0) - (a.updated || 0) || String(a.name).localeCompare(b.name))));
  app.get(`/api/${name}/:id`, (q, r) => { const o = readJson(fp(q.params.id)); o ? r.json(o) : r.status(404).json({ error: 'not found' }); });
  app.put(`/api/${name}/:id`, (q, r) => { const o = q.body; o.id = safeId(q.params.id); o.updated = Date.now(); writeJson(fp(o.id), o); r.json(o); });
  app.post(`/api/${name}`, (q, r) => { const o = q.body || {}; o.id = safeId(o.id) || newId(prefix); o.updated = Date.now(); writeJson(fp(o.id), o); r.json(o); });
  app.delete(`/api/${name}/:id`, (q, r) => { try { fs.unlinkSync(fp(q.params.id)); } catch (e) { } r.json({ ok: true }); });
}
crud('brands', 'brands', 'b_');
crud('templates', 'templates', 't_');
crud('docs', 'projects', 'd_');

/* new project from a template */
const clone = o => JSON.parse(JSON.stringify(o));
function instantiate(tpl, brandId, vars, name) {
  const d = clone(tpl); d.templateId = tpl.id; d.id = newId('d_'); d.brand = brandId || d.brand || 'zawiya';
  d.vars = { ...(tpl.vars || {}), ...(vars || {}) }; d.name = name || tpl.name; d.updated = Date.now();
  return d;
}
app.post('/api/docs/from-template', (q, r) => {
  const tpl = readJson(path.join(DATA, 'templates', safeId(q.body.templateId) + '.json')); if (!tpl) return r.status(404).json({ error: 'template not found' });
  const d = instantiate(tpl, q.body.brandId, q.body.vars, q.body.name); writeJson(path.join(DATA, 'projects', d.id + '.json'), d); r.json(d);
});

/* ---------- assets ---------- */
const CATS = ['logos', 'photos', 'backgrounds', 'products', 'quran', 'audio', 'misc'];
const EXT = /\.(png|jpe?g|webp|gif|svg|mp3|m4a|wav|ogg|aac)$/i;
app.get('/api/assets', (q, r) => {
  const out = [];
  for (const c of CATS) { const d = path.join(DATA, 'assets', c); if (!fs.existsSync(d)) continue; for (const f of fs.readdirSync(d)) if (EXT.test(f)) out.push({ cat: c, name: f, url: `/data/assets/${c}/${encodeURIComponent(f)}`, kind: /\.(mp3|m4a|wav|ogg|aac)$/i.test(f) ? 'audio' : 'image', mtime: fs.statSync(path.join(d, f)).mtimeMs }); }
  r.json(out.sort((a, b) => b.mtime - a.mtime));
});
app.post('/api/assets/:cat', express.raw({ type: () => true, limit: '300mb' }), (q, r) => {
  const cat = CATS.includes(q.params.cat) ? q.params.cat : 'misc';
  let name = String(q.query.name || 'file').replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, '_');
  if (!EXT.test(name)) return r.status(400).json({ error: 'نوع الملف غير مدعوم' });
  const dir = path.join(DATA, 'assets', cat); let f = path.join(dir, name), n = 1;
  while (fs.existsSync(f)) { const e = path.extname(name); f = path.join(dir, path.basename(name, e) + '_' + (n++) + e); }
  fs.writeFileSync(f, q.body); r.json({ cat, name: path.basename(f), url: `/data/assets/${cat}/${encodeURIComponent(path.basename(f))}` });
});
/* ---------- local AI background removal (no cloud; model ships inside the npm package) ---------- */
let _removeBg = null, _cutQueue = Promise.resolve();
async function getRemover() {
  if (_removeBg) return _removeBg;
  try { _removeBg = (await import('@imgly/background-removal-node')).removeBackground; }
  catch (e) { logLine('removeBg load: ' + e.message); throw new Error('ميزة إزالة الخلفية الذكية غير مثبّتة. شغّل ملف install-ai.bat مع الإنترنت مرة واحدة (تحميل كبير) ثم أعد تشغيل الاستديو.'); }
  return _removeBg;
}
function assetFile(url) {
  const rel = decodeURIComponent(String(url || '').split('?')[0]).replace(/^\/+/, '');
  const file = path.join(ROOT, rel), base = path.join(DATA, 'assets') + path.sep;
  return (file.startsWith(base) && fs.existsSync(file)) ? file : null;
}
function cutoutFile(file) {
  const job = _cutQueue.then(async () => {
    const rm = await getRemover();
    const blob = await rm(require('url').pathToFileURL(file).href, { model: 'medium', output: { format: 'image/png' } });
    const dir = path.dirname(file), stem = path.basename(file, path.extname(file)).replace(/-cut(_\d+)?$/, '');
    let out = path.join(dir, stem + '-cut.png'), n = 1; while (fs.existsSync(out)) out = path.join(dir, stem + '-cut_' + (n++) + '.png');
    fs.writeFileSync(out, Buffer.from(await blob.arrayBuffer()));
    return { url: '/data/assets/' + path.basename(dir) + '/' + encodeURIComponent(path.basename(out)) };
  });
  _cutQueue = job.catch(() => { });
  return job;
}
app.post('/api/cutout', express.json(), (q, r) => {
  const file = assetFile(q.body && q.body.url);
  if (!file) return r.status(400).json({ error: 'الصورة غير موجودة في المكتبة' });
  cutoutFile(file).then(j => r.json(j), e => { logLine('cutout: ' + e.message); r.status(500).json({ error: e.message }); });
});
// make sure a shop has a background-free owner photo (adds brand.ownerCut; never touches the original photo)
async function ensureOwnerCut(brand) {
  if (!brand || brand.ownerCut || !brand.owner) return;
  const file = assetFile(brand.owner); if (!file) return;
  try { const j = await cutoutFile(file); brand.ownerCut = j.url; const f = path.join(DATA, 'brands', safeId(brand.id) + '.json'); const cur = readJson(f); if (cur) { cur.ownerCut = j.url; writeJson(f, cur); } }
  catch (e) { logLine('ensureOwnerCut ' + brand.id + ': ' + e.message); }
}
app.delete('/api/assets/:cat/:name', (q, r) => {
  const cat = CATS.includes(q.params.cat) ? q.params.cat : null; if (!cat) return r.status(400).end();
  try { fs.unlinkSync(path.join(DATA, 'assets', cat, path.basename(q.params.name))); } catch (e) { } r.json({ ok: true });
});

/* ---------- verses / duas library + orders (simple lists) ---------- */
const listApi = (name, file, def) => {
  const f = path.join(DATA, 'library', file);
  app.get(`/api/${name}`, (q, r) => r.json(readJson(f, def)));
  app.put(`/api/${name}`, (q, r) => { writeJson(f, q.body); r.json({ ok: true }); });
};
listApi('verses', 'verses.json', []);
listApi('orders', 'orders.json', []);
listApi('leads', 'leads.json', []);
listApi('subs', 'subs.json', []);
listApi('settings', 'settings.json', {});

/* ---------- health ---------- */
app.get('/api/health', async (q, r) => {
  const h = { browser: false, ffmpeg: false, errors: [] };
  try { await X.getBrowser(); h.browser = true; } catch (e) { h.errors.push(e.message); }
  await new Promise(res => { const p = spawn(X.ffmpegPath, ['-version']); p.on('error', () => { h.errors.push('ffmpeg غير موجود'); res(); }); p.on('close', c => { h.ffmpeg = c === 0; res(); }); });
  r.json(h);
});

/* ---------- export jobs ---------- */
const jobs = {};
const pad2 = n => String(n).padStart(2, '0');
// local date+time (Windows-safe, no colons): 2026-12-09_10-44
const stamp = () => { const d = new Date(); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}_${pad2(d.getHours())}-${pad2(d.getMinutes())}`; };
// never reuse an existing export folder: adds -2, -3 ... and reserves the name immediately
const uniqueDir = (parent, name) => {
  fs.mkdirSync(parent, { recursive: true });
  for (let n = 1; n < 1000; n++) {
    const dir = path.join(parent, n === 1 ? name : `${name}-${n}`);
    try { fs.mkdirSync(dir); return dir; } catch (e) { if (e.code !== 'EEXIST') throw e; }
  }
  throw new Error('too many export folders');
};
const slug = s => String(s || 'design').replace(/[^\w؀-ۿ-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'design';

/* ---------- daily backup of data/ (writes only inside backups/, keeps the last 7 days) ---------- */
const BACKUPS = path.join(ROOT, 'backups');
function dailyBackup() {
  try {
    const day = stamp().slice(0, 10), dest = path.join(BACKUPS, day);
    if (fs.existsSync(dest)) return;
    fs.mkdirSync(BACKUPS, { recursive: true });
    const tmp = dest + '.tmp'; fs.rmSync(tmp, { recursive: true, force: true });
    fs.cpSync(DATA, tmp, { recursive: true }); fs.renameSync(tmp, dest);
    const days = fs.readdirSync(BACKUPS).filter(n => /^\d{4}-\d{2}-\d{2}$/.test(n)).sort();
    days.slice(0, Math.max(0, days.length - 7)).forEach(n => fs.rmSync(path.join(BACKUPS, n), { recursive: true, force: true }));
    logLine('backup ok ' + day);
  } catch (e) { logLine('backup failed: ' + e.message); }
}

/* ---------- monthly usage per brand (posters / videos delivered) ---------- */
const USAGE_F = path.join(DATA, 'library', 'usage.json');
function recordUsage(tasks) {
  try {
    const u = readJson(USAGE_F, {}), ym = stamp().slice(0, 7), seen = new Set();
    for (const t of tasks) {
      const bid = t.doc && t.doc.brand; if (!bid) continue;
      const key = [bid, t.base, t.kind, t.outDir].join('|'); if (seen.has(key)) continue; seen.add(key);
      const video = t.kind === 'mp4'; if (!video && (t.doc.tags || []).includes('video')) continue;
      const bm = (u[bid] = u[bid] || {}); const rec = (bm[ym] = bm[ym] || { posters: 0, videos: 0 });
      if (video) rec.videos++; else rec.posters++;
    }
    writeJson(USAGE_F, u);
  } catch (e) { logLine('usage failed: ' + e.message); }
}
app.get('/api/usage', (q, r) => r.json(readJson(USAGE_F, {})));
app.put('/api/usage', (q, r) => { writeJson(USAGE_F, q.body || {}); r.json({ ok: true }); });

async function runTask(task, job, share) {
  const { doc, brand, kind, base, outDir } = task; fs.mkdirSync(outDir, { recursive: true });
  const common = { doc, brand, outDir, base, scale: task.scale || 1, baseUrl: BASE, onProgress: p => { job.progress = (share.done + p) / share.total; } };
  const files = kind === 'mp4' ? await X.exportMp4({ ...common, fps: task.fps || 30 }) : await X.exportPng(common);
  share.done += 1; job.progress = share.done / share.total;
  return files;
}
function startJob(tasks, zipDirs) {
  const id = newId('j_'); const job = jobs[id] = { id, status: 'running', progress: 0, files: [], zips: [], error: null, started: Date.now() };
  const rel = f => '/output/' + path.relative(OUT, f).split(path.sep).map(encodeURIComponent).join('/');
  (async () => {
    const share = { done: 0, total: tasks.length };
    try {
      for (const t of tasks) { const fl = await runTask(t, job, share); fl.forEach(f => job.files.push(rel(f))); }
      for (const dir of zipDirs || []) {
        const zf = path.join(dir, '_pack.zip');
        await new Promise((res, rej) => { const o = fs.createWriteStream(zf), a = archiver('zip', { zlib: { level: 6 } }); o.on('close', res); a.on('error', rej); a.pipe(o); a.glob('*', { cwd: dir, ignore: ['_pack.zip'] }); a.finalize(); });
        job.zips.push({ name: path.basename(path.dirname(dir)), url: rel(zf) });
      }
      job.zip = job.zips[0] && job.zips[0].url;
      recordUsage(tasks);
      job.status = 'done'; job.progress = 1;
    } catch (e) { console.error(e); job.status = 'error'; job.error = e.message; }
  })();
  return job;
}
const brandOf = id => readJson(path.join(DATA, 'brands', safeId(id) + '.json'), null);

/* single design: {doc, kinds:['png','mp4'], scale} */
app.post('/api/export', (q, r) => {
  const { doc, kinds = ['png'], scale = 1 } = q.body; const brand = brandOf(doc.brand) || { colors: {} };
  const outDir = uniqueDir(path.join(OUT, safeId(doc.brand) || 'misc'), stamp() + '_' + slug(doc.name)); const base = slug(doc.name);
  const job = startJob(kinds.map(k => ({ doc, brand, kind: k, base, outDir, scale })), null); job.dir = path.relative(OUT, outDir); r.json({ id: job.id });
});
/* pack: {templateIds:[], brandIds:[], vars:{}, kinds:[], scale, packName, varsByBrand:{brandId:{...}}} */
app.post('/api/pack', async (q, r) => {
  const b = q.body; const tasks = []; const pack = slug(b.packName || 'pack'); const zipDirs = [];
  const brandIds = (b.brandIds && b.brandIds.length) ? b.brandIds : ['zawiya'];
  for (const bid of brandIds) await ensureOwnerCut(brandOf(bid));
  for (const bid of brandIds) {
    const brand = brandOf(bid); if (!brand) continue; const outDir = uniqueDir(path.join(OUT, safeId(bid)), stamp() + '_' + pack); zipDirs.push(outDir);
    for (const tid of b.templateIds || []) {
      const tpl = readJson(path.join(DATA, 'templates', safeId(tid) + '.json')); if (!tpl) continue;
      const doc = instantiate(tpl, bid, { ...(b.vars || {}), ...((b.varsByBrand || {})[bid] || {}) });
      for (const k of b.kinds || ['png']) { if (k === 'mp4' && !['video', 'animated'].some(x => (tpl.tags || []).includes(x))) continue; tasks.push({ doc, brand, kind: k, base: slug(tpl.id), outDir, scale: k === 'mp4' ? 1 : (b.scale || 1) }); }
    }
  }
  if (!tasks.length) return r.status(400).json({ error: 'لا توجد مهام' });
  const job = startJob(tasks, zipDirs); r.json({ id: job.id, folders: [...new Set(tasks.map(t => path.relative(OUT, t.outDir)))] });
});
app.get('/api/jobs/:id', (q, r) => r.json(jobs[q.params.id] || { status: 'missing' }));

function listen(port, tries) {
  const srv = app.listen(port, '127.0.0.1', () => {
    BASE = `http://127.0.0.1:${port}`; logLine('started ' + BASE); dailyBackup(); setInterval(dailyBackup, 6 * 3600 * 1000).unref();
    console.log(`\n  استديو زاوية يعمل على:  ${BASE}\n  (اترك هذه النافذة مفتوحة أثناء العمل)\n`);
    if (process.env.OPEN_BROWSER === '1') { try { require('child_process').exec(process.platform === 'win32' ? `start "" "${BASE}"` : process.platform === 'darwin' ? `open "${BASE}"` : `xdg-open "${BASE}"`); } catch (e) { } }
  });
  srv.on('error', e => {
    if (e.code === 'EADDRINUSE' && tries > 0) { logLine(`port ${port} busy`); return listen(port + 1, tries - 1); }
    logLine('listen error: ' + e.message); console.error('تعذّر تشغيل الخادم: ' + e.message); process.exit(1);
  });
  return srv;
}
const server = listen(PORT, 10);
process.on('SIGINT', async () => { await X.closeBrowser(); process.exit(0); });
module.exports = { app, instantiate, uniqueDir };
