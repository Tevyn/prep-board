import { createHash, timingSafeEqual } from 'node:crypto';
import { get, head, put, BlobNotFoundError } from '@vercel/blob';
import { clean } from './board.js';

// Admin view of the whole board blob, for /raw and for editing by script.
// Send the key in an x-admin-key header (or ?key= on the URL). It is the
// BOARD_ADMIN_KEY env var on the Vercel project.
const FILE = 'board.json';
const hash = s => createHash('sha256').update(String(s)).digest();

function authorized(req) {
  const want = process.env.BOARD_ADMIN_KEY;
  const got = req.headers['x-admin-key'] || req.query?.key;
  return Boolean(want && got) && timingSafeEqual(hash(want), hash(got));
}

async function read() {
  let etag;
  try { etag = (await head(FILE)).etag; }
  catch (e) { if (e instanceof BlobNotFoundError) return { data: { recs: {} }, etag: null }; throw e; }
  const r = await get(FILE, { access: 'private', useCache: false });
  if (!r || !r.stream) return { data: { recs: {} }, etag: null };
  return { data: JSON.parse(await new Response(r.stream).text()), etag };
}

const same = (a, b) => { const { t: _a, ...x } = a; const { t: _b, ...y } = b; return JSON.stringify(x) === JSON.stringify(y); };
const plain = v => v && typeof v === 'object' && !Array.isArray(v);

export default async function handler(req, res) {
  res.setHeader('cache-control', 'no-store');
  res.setHeader('x-robots-tag', 'noindex');
  if (!process.env.BOARD_ADMIN_KEY) return res.status(503).json({ error: 'BOARD_ADMIN_KEY is not set' });
  if (!authorized(req)) return res.status(401).json({ error: 'Wrong or missing key' });
  try {
    if (req.method === 'GET') {
      const { data, etag } = await read();
      if (etag) res.setHeader('x-board-etag', etag);
      return res.status(200).json(data);
    }
    if (req.method !== 'PUT') return res.status(405).json({ error: 'Use GET or PUT' });

    let body;
    try { body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body; }
    catch { return res.status(400).json({ error: 'Not valid JSON' }); }
    if (!plain(body) || !plain(body.recs)) return res.status(400).json({ error: 'Expected an object like {"recs": {...}}' });
    const ids = Object.keys(body.recs);
    if (ids.length > 400) return res.status(400).json({ error: 'At most 400 records' });
    const errors = [];
    const incoming = {};
    for (const id of ids) {
      const r = /^[a-z0-9]{1,24}$/.test(id) ? clean(body.recs[id]) : null;
      if (r) incoming[id] = r; else errors.push(id);
    }
    if (errors.length) return res.status(400).json({ error: 'These records have a bad id or shape: ' + errors.join(', ') });

    const { data, etag } = await read();
    const wanted = req.headers['x-board-etag'];
    if (wanted && etag && wanted !== etag) return res.status(409).json({ error: 'The board changed since you loaded it. Reload and edit again.' });
    const old = plain(data.recs) ? data.recs : {};
    const now = Date.now();
    const bump = id => Math.max(now, (old[id]?.t || 0) + 1);
    const recs = {}, changed = [], reset = [];
    // Devices only take a record whose time is newer than their own copy, so a changed
    // record gets a fresh time, and a removed one comes back reset instead of vanishing.
    for (const [id, r] of Object.entries(incoming)) {
      if (old[id] && same(r, old[id])) recs[id] = { ...r, t: old[id].t };
      else { recs[id] = { ...r, t: bump(id) }; changed.push(id); }
    }
    for (const [id, r] of Object.entries(old)) {
      if (recs[id]) continue;
      recs[id] = r.x ? { ...r, del: true, t: bump(id) } : { s: 'todo', t: bump(id), n: '', c: [] };
      reset.push(id);
    }

    try {
      await put(FILE, JSON.stringify({ recs }), { access: 'private', addRandomSuffix: false, contentType: 'application/json',
        ...(etag ? { ifMatch: etag } : { allowOverwrite: false }) });
    } catch (e) {
      const now2 = await head(FILE).then(h => h.etag, () => null);
      if (now2 !== etag) return res.status(409).json({ error: 'The board changed while saving. Reload and edit again.' });
      throw e;
    }
    const after = await head(FILE).then(h => h.etag, () => null);
    if (after) res.setHeader('x-board-etag', after);
    return res.status(200).json({ ok: true, changed, reset, recs });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: 'Storage unavailable' });
  }
}
