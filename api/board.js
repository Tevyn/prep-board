import { get, head, put, BlobNotFoundError } from '@vercel/blob';
const FILE = 'board.json';
const JOBS = ['supplies', 'power', 'house', 'medical', 'pets', 'bags', 'car', 'plan', 'practice'];

// Take the ETag from head(), not from get(). get() returns the CDN's ETag header,
// which turns into a weak W/ tag once the response is compressed, and put() then
// rejects it on every try. Reading the ETag first means a save that lands in
// between makes put() fail and retry, never overwrite newer data.
async function read() {
  let etag;
  try { etag = (await head(FILE)).etag; }
  catch (e) { if (e instanceof BlobNotFoundError) return { recs: {}, etag: null }; throw e; }
  const r = await get(FILE, { access: 'private', useCache: false });
  if (!r || !r.stream) return { recs: {}, etag: null };
  return { recs: JSON.parse(await new Response(r.stream).text()).recs || {}, etag };
}

// Anyone with the link can write, so accept only the exact shape the app uses.
export function clean(r) {
  if (!r || typeof r !== 'object' || !['todo', 'doing', 'done'].includes(r.s) || !Number.isFinite(r.t)) return null;
  const out = { s: r.s, t: Math.min(r.t, Date.now() + 60000), n: String(r.n ?? '').slice(0, 500),
    c: Array.isArray(r.c) ? r.c.filter(i => Number.isInteger(i) && i >= 0 && i < 40).slice(0, 40) : [] };
  if (r.x) {
    const title = String(r.x.title ?? '').slice(0, 120);
    if (!title || !JOBS.includes(r.x.job) || ![1, 2, 3].includes(r.x.p)) return null;
    out.x = { title, job: r.x.job, p: r.x.p };
  }
  if (r.del) out.del = true;
  return out;
}

export default async function handler(req, res) {
  res.setHeader('cache-control', 'no-store');
  try {
    if (req.method === 'GET') return res.status(200).json({ recs: (await read()).recs });
    if (req.method !== 'POST') return res.status(405).end();
    const incoming = Object.entries(req.body?.recs || {}).slice(0, 300)
      .filter(([id]) => /^[a-z0-9]{1,24}$/.test(id)).map(([id, r]) => [id, clean(r)]).filter(([, r]) => r);
    for (let tries = 0; tries < 5; tries++) {
      const { recs, etag } = await read();
      let changed = false;
      for (const [id, r] of incoming) {
        if (Object.hasOwn(recs, id) ? r.t > recs[id].t : Object.keys(recs).length < 400) { recs[id] = r; changed = true; }
      }
      if (!changed) return res.status(200).json({ recs });
      try {
        await put(FILE, JSON.stringify({ recs }), { access: 'private', addRandomSuffix: false, contentType: 'application/json',
          ...(etag ? { ifMatch: etag } : { allowOverwrite: false }) });
        return res.status(200).json({ recs });
      } catch (e) {
        if (tries === 4) throw e; // another device saved first: reread and merge again
        await new Promise(ok => setTimeout(ok, 250 * 2 ** tries));
      }
    }
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: 'Storage unavailable' });
  }
}
