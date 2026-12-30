const $ = (s, el = document) => el.querySelector(s);
const main = $('#main'), syncEl = $('#sync'), dlg = $('#add');
const COLS = [['todo', 'To do'], ['doing', 'Doing'], ['done', 'Done']];
const GROUPS = [['1', 'Do first'], ['n', 'Next ten'], ['2', 'After that'], ['3', 'Later']];
const groupOf = t => t.p === 2 && (t.n || t.own) ? 'n' : String(t.p);
const KIND = { quick: 'Quick', buy: 'Buy', project: 'Project' };

const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

// Each record: { s: status, c: [checked indexes], n: note, t: time, x: {title, job, p} for added tasks, del }
let recs = load('ready.recs', {});
let dirty = new Set(load('ready.dirty', []));
const ui = { job: load('ready.job', 'all'), col: 'todo', open: new Set(), groups: {}, evt: 'quake' };

/* ---------- sync ---------- */
let timer, busy = false;
const status = m => { syncEl.textContent = m; };
const persist = () => { save('ready.recs', recs); save('ready.dirty', [...dirty]); };
function merge(remote) {
  let changed = false;
  for (const [id, r] of Object.entries(remote || {})) {
    if (!recs[id] || r.t > recs[id].t) { recs[id] = r; dirty.delete(id); changed = true; }
  }
  persist();
  return changed;
}
async function sync() {
  if (busy) return queue();
  busy = true;
  const sent = Object.fromEntries([...dirty].map(id => [id, recs[id]]));
  const n = Object.keys(sent).length;
  if (n) status('Saving');
  let ok = false;
  try {
    const res = await fetch('/api/board', n
      ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ recs: sent }) }
      : { cache: 'no-store' });
    if (!res.ok) throw new Error(res.status);
    const data = await res.json();
    for (const id in sent) if (recs[id].t === sent[id].t) dirty.delete(id);
    const typing = document.activeElement?.tagName === 'TEXTAREA';
    if (merge(data.recs) && !typing && !dlg.open) render();
    ok = true;
  } catch {}
  busy = false;
  status(!ok ? 'Saved on this device only' : dirty.size ? 'Saving' : 'Synced');
  if (ok && dirty.size) queue();
  // A failed save would otherwise wait for the next edit; try again on its own.
  if (!ok && dirty.size) { clearTimeout(timer); timer = setTimeout(sync, 15000); }
}
const queue = () => { clearTimeout(timer); timer = setTimeout(sync, 1500); };
function change(id, patch) {
  const old = rec(id);
  recs[id] = { ...old, ...patch, t: Math.max(Date.now(), (old.t || 0) + 1) };
  dirty.add(id); persist(); status('Saving'); queue();
}

/* ---------- model ---------- */
const seed = Object.fromEntries(TASKS.map(t => [t.id, t]));
const rec = id => recs[id] || { s: seed[id]?.done ? 'done' : 'todo', c: [], n: '', t: 0 };
const all = () => [
  ...TASKS,
  ...Object.entries(recs).filter(([, r]) => r.x && !r.del).map(([id, r]) => ({ id, job: r.x.job, p: r.x.p, t: r.x.title, own: true })),
];
// Rows as people see them: an epic counts once, and is done when all its stories are.
const rows = list => { const e = {}; list.forEach(t => (e[t.e || t.id] ||= []).push(t)); return Object.values(e); };
const money = n => '$' + n.toLocaleString();
const cost = c => c[1] ? `${money(c[0])} to ${money(c[1])}` : 'Free';
const jobName = id => JOBS.find(j => j.id === id)?.name || '';

/* ---------- view helpers: text always goes in as text, never as HTML ---------- */
function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'class') n.className = v;
    else n.setAttribute(k, v === true ? '' : v);
  }
  n.append(...kids.flat().filter(k => k != null && k !== false));
  return n;
}
const link = key => el('a', { href: SRC[key][1], target: '_blank', rel: 'noopener' }, SRC[key][0]);
const bullets = a => el('ul', { class: 'bul' }, a.map(x => el('li', {}, x)));

/* ---------- board ---------- */
function move(id, s) { change(id, { s }); render(); }

function card(t) {
  const r = rec(t.id), open = ui.open.has(t.id);
  const checked = (r.c || []).filter(i => i < (t.c?.length || 0)).length;
  const meta = [r.s !== 'todo' && t.e && EPICS[t.e].t, ui.job === 'all' && !(t.e && r.s === 'todo') && jobName(t.job), t.m ? t.m : KIND[t.k], t.$ && cost(t.$), t.c && `${checked} of ${t.c.length}`].filter(Boolean).join(', ');
  const next = { todo: ['doing', 'Start'], doing: ['done', 'Done'], done: ['todo', 'Reopen'] }[r.s];
  const box = el('article', {
    class: `card ${r.s}${t.p === 1 && r.s !== 'done' ? ' first' : ''}`, draggable: 'true',
    ondragstart: e => { e.dataTransfer.setData('text/plain', t.id); box.classList.add('drag'); },
    ondragend: () => box.classList.remove('drag'),
  },
    el('div', { class: 'line' },
      el('button', { class: 'open', 'data-k': 'open-' + t.id, 'aria-expanded': String(open), onclick: () => { open ? ui.open.delete(t.id) : ui.open.add(t.id); render(); } },
        el('b', {}, t.t), el('small', {}, meta)),
      el('button', { class: 'go', 'data-k': 'go-' + t.id, 'aria-label': `${next[1]}: ${t.t}`, onclick: () => move(t.id, next[0]) }, next[1])));
  if (open) {
    const note = el('textarea', { rows: 2, maxlength: 500, placeholder: 'Notes', 'aria-label': 'Notes for ' + t.t,
      oninput: e => change(t.id, { n: e.target.value }) });
    note.value = r.n || '';
    box.draggable = false;
    box.append(el('div', { class: 'more' },
      t.d && el('p', {}, t.d),
      t.c && el('div', { class: 'checks' }, t.c.map((x, i) => {
        const cb = el('input', { type: 'checkbox', 'data-k': `c-${t.id}-${i}`, onchange: () => {
          const set = new Set(rec(t.id).c); cb.checked ? set.add(i) : set.delete(i);
          change(t.id, { c: [...set].sort((a, b) => a - b) }); render();
        } });
        cb.checked = (r.c || []).includes(i);
        return el('label', {}, cb, x);
      })),
      t.buy && el('div', { class: 'gear' }, el('b', {}, 'Our pick'),
        el('ul', {}, el('li', {}, el('span', {}, 'Buying'), el('a', { href: t.buy[1], target: '_blank', rel: 'noopener' }, t.buy[0])))),
      PICKS[t.id] && el('div', { class: 'gear' }, el('b', {}, 'What The Prepared recommends'), el('small', {}, ` (${PICKS[t.id].y})`),
        el('ul', {}, PICKS[t.id].p.map(([what, name, url]) => el('li', {}, el('span', {}, what), url ? el('a', { href: url, target: '_blank', rel: 'noopener' }, name) : el('em', {}, name))))),
      note,
      el('div', { class: 'foot' },
        r.s === 'todo' && el('button', { class: 'go', onclick: () => move(t.id, 'done') }, 'Mark done'),
        r.s === 'doing' && el('button', { class: 'go', onclick: () => move(t.id, 'todo') }, 'Back to To do'),
        t.id === 'contact' && el('a', { href: '#card', class: 'go' }, 'Open the card'),
        t.own && el('button', { class: 'go', onclick: e => {
          if (e.target.textContent !== 'Tap again to delete') { e.target.textContent = 'Tap again to delete'; return; }
          change(t.id, { del: true }); render();
        } }, 'Delete'),
        t.src && el('span', { class: 'srcs' }, [t.src].flat().map(link)))));
  }
  return box;
}

// To do shows each epic as one row that opens to its stories.
function epic(id, stories) {
  const e = EPICS[id], open = ui.open.has('epic-' + id);
  const team = TASKS.filter(t => t.e === id), done = team.filter(t => rec(t.id).s === 'done').length;
  const meta = [ui.job === 'all' && jobName(team[0].job), `${done} of ${team.length} done`].filter(Boolean).join(', ');
  return el('section', { class: 'epic' + (team[0].p === 1 ? ' first' : '') },
    el('button', { class: 'open', 'data-k': 'epic-' + id, 'aria-expanded': String(open), onclick: () => { open ? ui.open.delete('epic-' + id) : ui.open.add('epic-' + id); render(); } },
      el('b', {}, e.t), el('small', {}, meta)),
    open && el('div', { class: 'stories' }, e.d && el('p', {}, e.d), stories.map(card)));
}
function withEpics(items) {
  const seen = new Set();
  return items.map(t => {
    if (!t.e) return card(t);
    if (seen.has(t.e)) return null;
    seen.add(t.e);
    return epic(t.e, items.filter(x => x.e === t.e));
  });
}

function board() {
  const tasks = all(), shown = tasks.filter(t => ui.job === 'all' || t.job === ui.job);
  const by = s => shown.filter(t => rec(t.id).s === s);
  const tally = list => { const r = rows(list); return `${r.filter(g => g.every(t => rec(t.id).s === 'done')).length}/${r.length}`; };
  const count = s => s === 'todo' ? rows(by(s)).length : by(s).length;
  const job = JOBS.find(j => j.id === ui.job);
  const jobBtn = (id, name, list) => el('button', { 'data-k': 'job-' + id, 'aria-pressed': String(ui.job === id),
    onclick: () => { ui.job = id; ui.groups = {}; save('ready.job', id); render(); } }, name, el('small', {}, tally(list)));
  const first = shown.filter(t => t.p === 1 && rec(t.id).s !== 'done');
  const sum = i => Math.round(first.reduce((n, t) => n + (t.$?.[i] || 0), 0) / 10) * 10;

  const todo = by('todo'), groups = GROUPS.filter(([g]) => todo.some(t => groupOf(t) === g));
  const colBody = s => {
    const list = by(s);
    if (!list.length) return el('p', { class: 'empty' }, { todo: 'Nothing left here.', doing: 'Nothing in progress.', done: 'Finished tasks land here.' }[s]);
    if (s !== 'todo') return list.sort((a, b) => rec(b.id).t - rec(a.id).t).map(card);
    return groups.map(([p, name], i) => {
      const open = ui.groups[p] ?? (ui.job !== 'all' || i === 0);
      const items = list.filter(t => groupOf(t) === p);
      return el('section', {},
        el('button', { class: 'grp g' + p, 'data-k': 'grp-' + p, 'aria-expanded': String(open), onclick: () => { ui.groups[p] = !open; render(); } }, name, el('span', {}, rows(items).length)),
        open && withEpics(items));
    });
  };

  return el('div', { class: 'layout' },
    el('div', { class: 'jobs', role: 'group', 'aria-label': 'Jobs' },
      jobBtn('all', 'All jobs', tasks), JOBS.map(j => jobBtn(j.id, j.name, tasks.filter(t => t.job === j.id)))),
    el('div', {},
      el('div', { class: 'head' },
        el('div', {}, el('h2', {}, job ? job.name : 'All jobs'),
          el('p', {}, job ? job.goal + ' ' : first.length ? `${first.length} left to do first, very roughly ${money(sum(0))} to ${money(sum(1))} in supplies.` : 'Do first is done.', job && el('a', { href: '#guide-' + job.id }, 'Read the guide'))),
        el('button', { class: 'btn', 'data-k': 'add', onclick: openAdd }, 'Add task')),
      el('div', { class: 'seg', role: 'group', 'aria-label': 'Column' }, COLS.map(([s, n]) =>
        el('button', { 'data-k': 'seg-' + s, 'aria-pressed': String(ui.col === s), onclick: () => { ui.col = s; render(); } }, `${n} ${count(s)}`))),
      el('div', { class: 'cols' }, COLS.map(([s, n]) => {
        const c = el('section', { class: 'col' + (ui.col === s ? ' on' : ''), 'aria-label': n,
          ondragover: e => { e.preventDefault(); c.classList.add('over'); },
          ondragleave: e => { if (!c.contains(e.relatedTarget)) c.classList.remove('over'); },
          ondrop: e => { e.preventDefault(); const id = e.dataTransfer.getData('text/plain'); if (all().some(t => t.id === id)) move(id, s); else render(); },
        }, el('h3', {}, n, el('span', {}, count(s))), colBody(s));
        return c;
      }))));
}

function openAdd() {
  const f = $('form', dlg); f.reset();
  f.job.replaceChildren(...JOBS.map(j => el('option', { value: j.id }, j.name)));
  if (ui.job !== 'all') f.job.value = ui.job;
  dlg.returnValue = ''; dlg.showModal();
}
$('[data-close]').addEventListener('click', () => dlg.close(''));
dlg.addEventListener('close', () => {
  const f = $('form', dlg), title = f.title.value.trim();
  if (dlg.returnValue !== 'ok' || !title) return;
  const id = 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  change(id, { s: 'todo', x: { title, job: f.job.value, p: +f.p.value } });
  ui.col = 'todo'; ui.groups[f.p.value === '2' ? 'n' : f.p.value] = true; render();
});

/* ---------- guide and events ---------- */
const guide = () => el('div', { class: 'prose' },
  el('h2', {}, 'How to think about it'),
  el('ol', { class: 'order' }, WHY.map(x => el('li', {}, x))),
  JOBS.map(j => el('section', { class: 'sec', id: 'guide-' + j.id },
    el('h3', {}, j.name), el('p', { class: 'goal' }, j.goal), bullets(j.know),
    el('p', { class: 'skip' }, el('b', {}, 'Skip: '), j.skip),
    j.gear && el('details', { class: 'gear' }, el('summary', {}, 'Their gear picks'),
      el('ul', {}, j.gear.map(([what, name, year, src]) => el('li', {}, el('span', {}, what), el('a', { href: SRC[src][1], target: '_blank', rel: 'noopener' }, name), el('small', {}, year))))),
    el('div', { class: 'links' }, el('a', { href: '#board', onclick: () => { ui.job = j.id; ui.groups = {}; save('ready.job', j.id); } }, 'Open tasks'), j.src.map(link)))));

function now() {
  const e = EVENTS.find(x => x.id === ui.evt);
  return el('div', { class: 'prose evt' },
    el('h2', {}, 'What is happening?'),
    el('div', { class: 'tabs' }, EVENTS.map(x => el('button', { 'data-k': 'evt-' + x.id, 'aria-pressed': String(x.id === ui.evt), onclick: () => { ui.evt = x.id; render(); } }, x.name))),
    e.steps.map(([h, s]) => [el('h4', {}, h), bullets(s)]).flat(),
    el('div', { class: 'links' }, [e.src].flat().map(link)));
}

/* ---------- printable card: stays on this device, never sent to the shared board ---------- */
const CARD = [
  ['People', [['c1', 'Me'], ['c2', 'Partner'], ['c3', 'Out-of-town contact, text first'], ['c4', 'Nearby friend or neighbor']]],
  ['Places', [['p1', 'Meeting spot near home'], ['p2', 'Backup meeting spot'], ['p3', 'Nearest emergency hub'], ['p4', 'Will take us and the animals']]],
  ['Animals and health', [['a1', 'Vet'], ['a2', 'Emergency vet'], ['a3', 'Doctor and pharmacy'], ['a4', 'Medications and allergies']]],
  ['House', [['h1', 'Gas valve is'], ['h2', 'Water valve is'], ['h3', 'Insurer and policy number']]],
];
function cardPage() {
  const vals = load('ready.card', {});
  return el('div', { class: 'prose cardpage' },
    el('h2', {}, 'Emergency card'),
    el('p', { class: 'lead noprint' }, 'Fill this in, print two copies, and put one in each bag. What you type stays in this browser and is not shared with the board, so type it on the device you will print from.'),
    CARD.map(([h, f]) => el('section', {}, el('h3', {}, h), f.map(([k, label]) => {
      const i = el('input', { id: 'card-' + k, maxlength: 160, autocomplete: 'off', oninput: e => { vals[k] = e.target.value; save('ready.card', vals); } });
      i.value = vals[k] || '';
      return el('label', {}, el('span', {}, label), i);
    }))),
    el('section', {}, el('h3', {}, 'Numbers and rules'), bullets([
      'City Light outages: 206-684-3000',
      'Gas leak, PSE: 1-888-225-5773. Leave first, no switches, call from a distance.',
      'Gas: shut off only if you smell or hear a leak. Water: close the house valve after a big quake.',
      'Unsafe water: boil 1 minute, or 8 drops of plain 6% bleach per gallon (6 drops of 8.25%), wait 30 minutes. Double if cloudy or very cold.',
      'Headache or sick near a heater: get outside. It may be carbon monoxide.',
    ])),
    el('div', { class: 'links noprint' }, el('button', { class: 'btn', onclick: () => print() }, 'Print'), link('hubs'), link('light'), link('pse')));
}

/* ---------- routing ---------- */
function render() {
  const [view, sub] = (location.hash.slice(1) || 'board').split('-');
  const key = document.activeElement?.dataset?.k, jobsX = $('.jobs')?.scrollLeft || 0;
  main.replaceChildren(({ guide, now, card: cardPage }[view] || board)());
  document.querySelectorAll('.top nav a').forEach(a =>
    a.hash === '#' + (['guide', 'now', 'card'].includes(view) ? view : 'board') ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  if ($('.jobs')) $('.jobs').scrollLeft = jobsX;
  if (key) main.querySelector(`[data-k="${key}"]`)?.focus({ preventScroll: true });
  return sub;
}
addEventListener('hashchange', () => {
  const sub = render();
  scrollTo(0, 0);
  if (sub) document.getElementById('guide-' + sub)?.scrollIntoView();
});
document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); else if (dirty.size) { clearTimeout(timer); sync(); } });
addEventListener('online', sync);
render();
sync();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
