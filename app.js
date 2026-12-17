/* What's for dinner? — static GitHub Pages app.
   Data: data/dinners.json (snapshot of the "Dinners" Google Sheet) and data/ingredients.json.
   If the sheet is shared "Anyone with the link can view", the sheet is read live, so new rows
   show up right away (Sheet1 = family dinners, "Unattempted ideas" = things to try;
   columns A name, B link, C protein, D effort, E notes).
   History, favourites, the week plan and the grocery checklist live in this browser (localStorage). */

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const DAY = 86400000;
const KEY = 'dinners.v1';
const norm = s => String(s || '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const today0 = () => { const t = new Date(); t.setHours(0, 0, 0, 0); return +t; };
const dayKey = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); return +d; };

// ---------- persisted state ----------
const S = (() => {
  let s = {};
  try { s = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) {}
  s.history ||= {}; s.favs ||= []; s.kept ||= []; s.week ||= null; s.checked ||= []; s.fridge ||= [];
  return s;
})();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} };

// ---------- data ----------
let ALL = [];
let ING = {};
const byId = id => ALL.find(d => d.id === id);

function guessTags(name) {
  const n = norm(name), protein = [];
  if (/chicken|wing|caesar|fajita|shawarma|souvlaki/.test(n)) protein.push('chicken');
  if (/beef|burger|taco|meatball|chili|lasagna|chopped cheese|sloppy|meatloaf|shepherd|bolognese|steak|nacho/.test(n)) protein.push('beef');
  if (/bacon|blt|ham|pork|rib|sausage|wiener|hot dog/.test(n)) protein.push('pork');
  if (!protein.length) protein.push('other');
  let effort = 'normal';
  if (/grilled cheese|sandwich|toast|pancake|waffle|leftover|cereal/.test(n)) effort = 'lazy';
  else if (/stew|roast|pie|ribs|slow/.test(n)) effort = 'weekend';
  else if (/taco|quesadilla|stir fry|salad|fajita|wrap/.test(n)) effort = 'quick';
  return { protein, effort, tags: [] };
}
const urlFrom = t => (String(t || '').match(/https?:\/\/\S+/) || [null])[0];

function searchLink(d) {
  if (d.linkText && /youtube|cooking guy|\|/i.test(d.linkText))
    return 'https://www.youtube.com/results?search_query=' + encodeURIComponent(d.linkText);
  return 'https://www.google.com/search?q=' + encodeURIComponent(d.name.replace(/\?/g, '') + ' recipe');
}

async function loadSheetLive(sheetId, tab) {
  const url = `https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?tqx=out:json&headers=0&sheet=${encodeURIComponent(tab)}`;
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error('sheet ' + res.status);
  const txt = await res.text();
  const json = JSON.parse(txt.slice(txt.indexOf('(') + 1, txt.lastIndexOf(')')));
  if (json.status !== 'ok') throw new Error('sheet not ok');
  return json.table.rows.map(r => (r.c || []).map(c => (c && c.v != null ? String(c.v).trim() : ''))).filter(r => r[0]);
}

function mergeLive(rows, snapshot, source) {
  const snap = new Map(snapshot.map(d => [norm(d.name), d]));
  return rows.map(([name, linkText, protein, effort, notes]) => {
    const known = snap.get(norm(name));
    const d = known ? { ...known } : { name, ...guessTags(name) };
    if (!d.link) { const u = urlFrom(linkText); if (u) d.link = u; else if (linkText) d.linkText = linkText; }
    if (protein) d.protein = protein.toLowerCase().split(/[,/ ]+/).filter(Boolean);
    if (effort) d.effort = effort.toLowerCase();
    if (notes) d.blurb = notes;
    d.source = source;
    return d;
  });
}

async function loadData() {
  const [data, ing] = await Promise.all([
    fetch('data/dinners.json', { cache: 'no-store' }).then(r => r.json()),
    fetch('data/ingredients.json', { cache: 'no-store' }).then(r => r.json()).catch(() => ({}))
  ]);
  ING = ing;
  $('#sheetLink').href = `https://docs.google.com/spreadsheets/d/${data.sheetId}/edit`;
  let ours = data.ours.map(d => ({ ...d, source: 'ours' }));
  let un = data.unattempted.map(d => ({ ...d, source: 'new' }));
  let live = false;
  try {
    const [a, b] = await Promise.all([
      loadSheetLive(data.sheetId, 'Sheet1'),
      loadSheetLive(data.sheetId, 'Unattempted ideas').catch(() => null)
    ]);
    if (a.length) { ours = mergeLive(a, data.ours, 'ours'); live = true; }
    if (b && b.length) un = mergeLive(b, data.unattempted, 'new');
  } catch (e) { /* sheet not public → snapshot */ }
  const seen = new Set();
  ALL = [...ours, ...un].filter(d => {
    d.id = norm(d.name);
    d.ing = (ING[d.id] || []).map(([sec, name, qty]) => ({ sec, name, qty }));
    if (seen.has(d.id)) return false;
    seen.add(d.id); return true;
  });
  $('#syncNote').textContent = `${ours.length} family dinners · ${un.length} to try` + (live ? ' · live from your sheet' : '');
}

// ---------- helpers ----------
const isOurs = d => d.source === 'ours' || S.kept.includes(d.id);
const lastMade = d => { const h = S.history[d.id]; return h && h.length ? Math.max(...h) : null; };
const timesMade = d => (S.history[d.id] || []).length;
const daysSince = d => { const t = lastMade(d); return t == null ? null : Math.round((today0() - dayKey(t)) / DAY); };
const primary = d => (d.protein.includes('beef') ? 'beef' : d.protein.includes('chicken') ? 'chicken' : 'other');
const matchProtein = (d, p) => p === 'any' || (p === 'other' ? primary(d) === 'other' : d.protein.includes(p));

function weight(d) {
  const ds = daysSince(d);
  if (ds == null) return 30;
  if (ds < 4) return 0.3;
  return Math.min(5 + ds, 60);
}
function weightedPick(list) {
  const total = list.reduce((a, d) => a + weight(d), 0);
  let r = Math.random() * total;
  for (const d of list) { r -= weight(d); if (r <= 0) return d; }
  return list[list.length - 1];
}
function sinceText(d) {
  const ds = daysSince(d);
  if (ds == null) return '';
  return ds === 0 ? 'made today' : ds === 1 ? 'made yesterday' : `made ${ds} days ago`;
}
const PROTEIN_LABEL = { beef: '🐄 Beef', chicken: '🐔 Chicken', pork: '🐖 Pork', meatless: '🥦 Meatless', other: 'Other' };
const EFFORT_LABEL = { quick: '⚡ Quick', normal: '', lazy: '🛋️ Lazy', weekend: '⏳ Takes time' };

function metaHTML(d, { tags = true } = {}) {
  const parts = d.protein.map(p => `<span class="pill ${p}">${PROTEIN_LABEL[p] || p}</span>`);
  if (!isOurs(d)) parts.push('<span class="pill new">New</span>');
  if (EFFORT_LABEL[d.effort]) parts.push(`<span class="tag">${EFFORT_LABEL[d.effort]}</span>`);
  if (tags) (d.tags || []).forEach(t => parts.push(`<span class="tag">${t}</span>`));
  const s = sinceText(d); if (s) parts.push(`<span>· ${s}</span>`);
  return `<div class="meta">${parts.join('')}</div>`;
}
const linkFor = d => d.link || searchLink(d);
const linkLabel = d => d.link ? (d.linkLabel ? `Recipe: ${d.linkLabel} ↗` : 'Recipe ↗') : 'Find a recipe ↗';
const aTag = d => `<a href="${esc(linkFor(d))}" target="_blank" rel="noopener">${esc(d.name)}</a>`;

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), 2600);
}
function markMade(d) {
  const h = (S.history[d.id] ||= []);
  if (h.some(t => dayKey(t) === today0())) { toast(`${d.name} is already logged today`); return; }
  h.push(Date.now()); save(); toast(`Logged: ${d.name}`); renderAll();
}

// ---------- tabs & chips ----------
function showTab(name) {
  $$('.tab').forEach(x => x.classList.toggle('active', x.dataset.tab === name));
  $$('.panel').forEach(p => p.classList.toggle('active', p.id === name));
  window.scrollTo({ top: 0 });
}
$$('.tab').forEach(b => b.onclick = () => showTab(b.dataset.tab));
const chipVal = name => $(`.chips[data-filter="${name}"] .chip.on`).dataset.v;
$$('.chips[data-filter]').forEach(g => g.addEventListener('click', e => {
  const c = e.target.closest('.chip'); if (!c) return;
  $$('.chip', g).forEach(x => x.classList.toggle('on', x === c));
  renderAll();
}));

// ---------- Tonight ----------
const MEAT_RE = /ground beef|chicken|stewing beef|pork|ribs|sausage|kielbasa|wings/i;
function planFor(t) { return S.week && S.week.find(w => dayKey(w.date) === dayKey(t)); }
function renderBanner() {
  const b = $('#planBanner');
  const tn = planFor(Date.now()), tm = planFor(Date.now() + DAY);
  let html = '';
  if (tn) { const d = byId(tn.id); if (d) html += `<div>Tonight's plan: <b>${aTag(d)}</b></div>`; }
  if (tm) {
    const d = byId(tm.id);
    if (d) {
      html += `<div>Tomorrow: ${esc(d.name)}</div>`;
      const meat = d.ing.filter(i => i.sec === 'Meat' && MEAT_RE.test(i.name));
      if (meat.length) html += `<div class="thaw">🧊 Move <b>${meat.map(i => esc((i.qty ? i.qty + ' ' : '') + i.name.toLowerCase())).join(' + ')}</b> from the freezer to the fridge tonight.</div>`;
    }
  }
  b.innerHTML = html; b.hidden = !html;
}

let current = null;
function tonightPool() {
  const p = chipVal('protein'), ef = chipVal('effort'), withNew = $('#includeNew').checked;
  return ALL.filter(d => (withNew || isOurs(d)) && matchProtein(d, p) && (ef === 'any' || d.effort === ef));
}
function showPick(d) {
  const card = $('#pickCard');
  card.classList.remove('empty');
  card.innerHTML = `
    ${metaHTML(d)}
    <h2>${esc(d.name)}</h2>
    ${d.blurb ? `<p class="blurb">${esc(d.blurb)}</p>` : ''}
    <a class="reclink" href="${esc(linkFor(d))}" target="_blank" rel="noopener">${linkLabel(d)}</a>`;
  $('#makeIt').hidden = false;
}
$('#spin').onclick = () => {
  const pool = tonightPool().filter(d => d !== current);
  if (!pool.length) { toast('Nothing matches those filters'); return; }
  const card = $('#pickCard'); card.classList.add('spinning');
  let n = 0; const flick = setInterval(() => {
    const d = pool[Math.floor(Math.random() * pool.length)];
    card.classList.remove('empty'); card.innerHTML = `<h2>${esc(d.name)}</h2>`;
    if (++n > 9) { clearInterval(flick); card.classList.remove('spinning'); current = weightedPick(pool); showPick(current); }
  }, 60);
};
$('#makeIt').onclick = () => current && markMade(current);

// ---------- Fridge ----------
function allIngredientNames() {
  const set = new Set();
  ALL.forEach(d => d.ing.forEach(i => set.add(i.name)));
  return [...set].sort();
}
function renderFridge() {
  $('#fridgeChips').innerHTML = S.fridge.map(f => `<button class="chip on x" data-f="${esc(f)}">${esc(f)}</button>`).join('');
  const ul = $('#fridgeList');
  if (!S.fridge.length) { ul.innerHTML = ''; return; }
  const want = S.fridge.map(norm);
  const hits = ALL.map(d => ({ d, got: d.ing.filter(i => want.some(w => norm(i.name).includes(w) || w.includes(norm(i.name)))) }))
    .filter(x => x.got.length)
    .sort((a, b) => b.got.length - a.got.length || (isOurs(b.d) - isOurs(a.d)) || weight(b.d) - weight(a.d))
    .slice(0, 12);
  ul.innerHTML = hits.map(({ d, got }) => `
    <li><div class="title">${aTag(d)}</div><div></div>
      <div class="match">Uses <b>${got.map(i => esc(i.name.toLowerCase())).join(', ')}</b></div>
      ${metaHTML(d, { tags: false })}</li>`).join('') || '<p class="fine">No dinners use those.</p>';
}
function addFridge() {
  const v = $('#fridgeIn').value.split(',').map(s => s.trim()).filter(Boolean);
  v.forEach(x => { if (!S.fridge.some(f => norm(f) === norm(x))) S.fridge.push(x); });
  $('#fridgeIn').value = ''; save(); renderFridge();
}
$('#fridgeAdd').onclick = addFridge;
$('#fridgeIn').onkeydown = e => { if (e.key === 'Enter') addFridge(); };
$('#fridgeChips').onclick = e => {
  const c = e.target.closest('[data-f]'); if (!c) return;
  S.fridge = S.fridge.filter(f => f !== c.dataset.f); save(); renderFridge();
};

// ---------- Week ----------
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
function pickForSlot(slot, used) {
  let pool = ALL.filter(d => !used.has(d.id));
  if (slot.kind === 'lazy') pool = pool.filter(d => isOurs(d) && d.effort === 'lazy');
  else if (slot.kind === 'new') {
    pool = pool.filter(d => !isOurs(d) && d.ing.length && (slot.weekend || d.effort !== 'weekend'));
    const byP = pool.filter(d => slot.protein === 'any' || primary(d) === slot.protein);
    if (byP.length) pool = byP;
  } else {
    pool = pool.filter(d => isOurs(d) && d.effort !== 'lazy' && (slot.weekend || d.effort !== 'weekend'));
    if (slot.protein !== 'any') pool = pool.filter(d => primary(d) === slot.protein);
  }
  if (!pool.length) pool = ALL.filter(d => !used.has(d.id) && isOurs(d));
  return weightedPick(pool);
}
function buildSlots(n) {
  const dates = []; for (let i = 0; i < n; i++) dates.push(new Date(today0() + i * DAY + 12 * 3600000));
  const slots = dates.map(dt => ({ date: +dt, weekend: dt.getDay() === 0 || dt.getDay() === 6, kind: 'main', protein: 'any' }));
  if ($('#weekLazy').checked) { const i = dates.findIndex(d => d.getDay() === 5); slots[i >= 0 ? i : n - 1].kind = 'lazy'; }
  if ($('#weekNew').checked) {
    let i = slots.findIndex(s => s.weekend && s.kind === 'main');
    if (i < 0) i = slots.findIndex(s => s.kind === 'main');
    if (i >= 0) slots[i].kind = 'new';
  }
  const cycle = ['beef', 'chicken', 'beef', 'chicken', 'any'];
  let c = Math.random() < .5 ? 0 : 1;
  slots.forEach(s => { if (s.kind === 'main') s.protein = cycle[c++ % cycle.length]; });
  const cnt = p => slots.filter(s => s.protein === p).length;
  slots.forEach(s => { if (s.kind === 'new') s.protein = cnt('beef') <= cnt('chicken') ? 'beef' : 'chicken'; });
  return slots;
}
$('#planWeek').onclick = () => {
  const slots = buildSlots(+$('#nights').value);
  const locked = new Map((S.week || []).filter(w => w.locked && byId(w.id)).map(w => [dayKey(w.date), w]));
  const used = new Set([...locked.values()].map(w => w.id));
  S.week = slots.map(s => {
    const l = locked.get(dayKey(s.date));
    if (l) return { ...s, id: l.id, locked: true };
    const d = pickForSlot(s, used); used.add(d.id);
    return { ...s, id: d.id, locked: false };
  });
  S.checked = []; save(); renderAll();
};
function renderWeek() {
  const ul = $('#weekList'); ul.innerHTML = '';
  if (!S.week) { $('#weekFoot').hidden = true; return; }
  S.week.forEach(w => {
    const d = byId(w.id); if (!d) return;
    const li = document.createElement('li');
    if (dayKey(w.date) < today0()) li.className = 'past';
    li.innerHTML = `
      <div class="day">${DOW[new Date(w.date).getDay()]}</div>
      <div><div class="name">${aTag(d)}</div>${metaHTML(d, { tags: false })}</div>
      <div class="btns">
        <button class="icon ${w.locked ? 'on' : ''}" title="Lock" data-a="lock">${w.locked ? '🔒' : '🔓'}</button>
        <button class="icon" title="Swap" data-a="swap">🔄</button>
        <button class="icon" title="Made it" data-a="made">✅</button>
      </div>`;
    li.onclick = e => {
      const a = e.target.closest('button')?.dataset.a; if (!a) return;
      if (a === 'lock') w.locked = !w.locked;
      if (a === 'made') { markMade(d); return; }
      if (a === 'swap') {
        const used = new Set(S.week.map(x => x.id));
        w.id = pickForSlot({ ...w, protein: w.kind === 'main' ? (w.protein || primary(d)) : 'any' }, used).id;
        w.locked = false;
      }
      save(); renderAll();
    };
    ul.appendChild(li);
  });
  const ds = S.week.map(w => byId(w.id)).filter(Boolean);
  const cnt = p => ds.filter(d => primary(d) === p).length;
  $('#balance').textContent = `🐄 ${cnt('beef')} beef · 🐔 ${cnt('chicken')} chicken · ${cnt('other')} other`;
  $('#weekFoot').hidden = false;
}
const planText = () => S.week.map(w => `${DOW[new Date(w.date).getDay()]}: ${byId(w.id)?.name || ''}`).join('\n');
async function copyText(txt, msg) {
  try { await navigator.clipboard.writeText(txt); toast(msg); } catch (e) { prompt('Copy this:', txt); }
}
$('#copyWeek').onclick = () => copyText(planText(), 'Plan copied');
$('#shareWeek').onclick = async () => {
  const payload = { s: dayKey(S.week[0].date), d: S.week.map(w => w.id) };
  const url = location.origin + location.pathname + '#plan=' + encodeURIComponent(btoa(unescape(encodeURIComponent(JSON.stringify(payload)))));
  if (navigator.share) {
    try { await navigator.share({ title: "This week's dinners", text: planText() + '\n\n', url }); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  copyText(url, 'Link copied. Anyone who opens it gets this plan.');
};
function importSharedPlan() {
  const m = location.hash.match(/plan=([^&]+)/); if (!m) return;
  history.replaceState(null, '', location.pathname);
  try {
    const p = JSON.parse(decodeURIComponent(escape(atob(decodeURIComponent(m[1])))));
    const ids = p.d.filter(id => byId(id));
    if (!ids.length) return;
    const week = p.d.map((id, i) => ({ id, i })).filter(x => byId(x.id)).map(({ id, i }) => {
      const date = p.s + i * DAY + 12 * 3600000, dt = new Date(date), d = byId(id);
      return { date, weekend: dt.getDay() === 0 || dt.getDay() === 6, kind: isOurs(d) ? (d.effort === 'lazy' ? 'lazy' : 'main') : 'new', protein: primary(d), id, locked: false };
    });
    if (!S.week || confirm('Replace your week plan with the one that was shared?')) {
      S.week = week; S.checked = []; save(); showTab('week'); toast('Shared plan loaded');
    }
  } catch (e) { console.warn('bad plan link', e); }
}

// ---------- Groceries ----------
const SEC_ORDER = ['Meat', 'Produce', 'Dairy & eggs', 'Bakery', 'Frozen', 'Pantry'];
const STAPLE_RE = /seasoning|sauce|soy|sugar|honey|mayo|ketchup|mustard|syrup|rice|flour|cornstarch|broth|spice|powder|dressing|jam|glaze|sriracha|vinegar|oil|pesto|roux|soup mix|gravy mix|pancake mix|crackers|breadcrumbs|panko/i;
function parseQty(q) {
  const m = String(q || '').match(/^([\d.]+)\s*(.*)$/);
  return m ? { n: parseFloat(m[1]), u: m[2] } : null;
}
function groceryItems() {
  if (!S.week) return [];
  const map = new Map();
  S.week.filter(w => dayKey(w.date) >= today0()).forEach(w => {
    const d = byId(w.id); if (!d) return;
    d.ing.forEach(i => {
      const k = norm(i.name);
      const e = map.get(k) || { sec: i.sec, name: i.name, qtys: [], for: [] };
      if (i.qty) e.qtys.push(i.qty);
      if (!e.for.includes(d.name)) e.for.push(d.name);
      map.set(k, e);
    });
  });
  return [...map.values()].map(e => {
    const sums = {};
    e.qtys.forEach(q => { const p = parseQty(q); if (p) sums[p.u] = (sums[p.u] || 0) + p.n; });
    let qty = Object.entries(sums).map(([u, n]) => `${+n.toFixed(2)}${u ? ' ' + u : ''}`).join(' + ');
    if (!qty && e.for.length > 1) qty = `×${e.for.length}`;
    return { ...e, qty, key: norm(e.name), staple: e.sec === 'Pantry' && STAPLE_RE.test(e.name) };
  });
}
function renderGroceries() {
  const items = groceryItems();
  $('#groEmpty').hidden = !!items.length; $('#groBody').hidden = !items.length;
  if (!items.length) return;
  const sum = re => items.filter(i => re.test(i.name) && i.sec === 'Meat').map(i => `${i.name}: ${i.qty || '1'}`);
  $('#proteinTotals').innerHTML = [...sum(/ground beef/i).map(t => '🐄 ' + t), ...sum(/chicken/i).map(t => '🐔 ' + t)]
    .map(t => `<span class="t">${esc(t)}</span>`).join('');
  const hide = $('#hidePantry').checked;
  $('#groList').innerHTML = SEC_ORDER.map(sec => {
    const list = items.filter(i => i.sec === sec && !(hide && i.staple)).sort((a, b) => a.name.localeCompare(b.name));
    if (!list.length) return '';
    return `<div class="gsec"><h3>${sec}</h3>${list.map(i => `
      <div class="gitem ${S.checked.includes(i.key) ? 'done' : ''}" data-k="${esc(i.key)}">
        <span class="box"></span>
        <span><span class="nm">${esc(i.name)}</span><span class="for">${esc(i.for.join(' · '))}</span></span>
        <span class="q">${esc(i.qty)}</span>
      </div>`).join('')}</div>`;
  }).join('');
}
$('#groList').onclick = e => {
  const it = e.target.closest('.gitem'); if (!it) return;
  const k = it.dataset.k;
  S.checked = S.checked.includes(k) ? S.checked.filter(x => x !== k) : [...S.checked, k];
  save(); it.classList.toggle('done');
};
$('#hidePantry').onchange = renderGroceries;
$('#clearGro').onclick = () => { S.checked = []; save(); renderGroceries(); };
$('#copyGro').onclick = () => {
  const hide = $('#hidePantry').checked, items = groceryItems();
  const txt = SEC_ORDER.map(sec => {
    const l = items.filter(i => i.sec === sec && !S.checked.includes(i.key) && !(hide && i.staple));
    return l.length ? `${sec.toUpperCase()}\n` + l.map(i => `- ${i.name}${i.qty ? ' (' + i.qty + ')' : ''}`).join('\n') : '';
  }).filter(Boolean).join('\n\n');
  copyText(txt, 'Grocery list copied');
};

// ---------- All ----------
function renderAllList() {
  const q = norm($('#search').value), p = chipVal('allProtein'), sort = $('#sort').value;
  let list = ALL.filter(isOurs)
    .filter(d => !q || norm(d.name + ' ' + (d.tags || []).join(' ') + ' ' + d.ing.map(i => i.name).join(' ')).includes(q))
    .filter(d => p === 'fav' ? S.favs.includes(d.id) : matchProtein(d, p));
  if (sort === 'name') list.sort((a, b) => a.name.localeCompare(b.name));
  if (sort === 'count') list.sort((a, b) => timesMade(b) - timesMade(a));
  if (sort === 'stale') list.sort((a, b) => (lastMade(a) ?? 0) - (lastMade(b) ?? 0));
  $('#allList').innerHTML = list.map(d => `
    <li data-id="${d.id}">
      <div class="title">${aTag(d)}</div>
      <div class="acts">
        <button class="icon ${S.favs.includes(d.id) ? 'on' : ''}" data-a="fav" title="Favourite">${S.favs.includes(d.id) ? '⭐' : '☆'}</button>
        <button class="icon" data-a="made" title="Made it tonight">✅</button>
      </div>
      ${metaHTML(d)}
    </li>`).join('') || '<p class="fine">Nothing matches.</p>';
}
$('#allList').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  const d = byId(b.closest('li').dataset.id);
  if (b.dataset.a === 'made') return markMade(d);
  if (b.dataset.a === 'fav') {
    S.favs = S.favs.includes(d.id) ? S.favs.filter(x => x !== d.id) : [...S.favs, d.id];
    save(); renderAllList();
  }
};
$('#search').oninput = renderAllList;
$('#sort').onchange = renderAllList;

// ---------- New ----------
function renderNew() {
  const p = chipVal('newProtein');
  const list = ALL.filter(d => !isOurs(d) && matchProtein(d, p));
  $('#newList').innerHTML = list.map(d => `
    <li data-id="${d.id}">
      <div class="title">${aTag(d)}</div>
      <div class="acts"><button class="ghost" data-a="keep">👍 Keep it</button></div>
      ${d.blurb ? `<p class="blurb">${esc(d.blurb)}</p>` : ''}
      ${metaHTML(d)}
    </li>`).join('') || '<p class="fine">You\'ve kept them all.</p>';
}
$('#newList').onclick = e => {
  const b = e.target.closest('button[data-a="keep"]'); if (!b) return;
  const d = byId(b.closest('li').dataset.id);
  S.kept.push(d.id); save();
  toast(`${d.name} is now in your dinners on this device. Move it to Sheet1 so everyone gets it.`);
  renderAll();
};

$('#resetHist').onclick = () => {
  if (confirm('Clear made-it history, favourites, kept ideas, the week plan and the grocery checklist on this device?')) {
    S.history = {}; S.favs = []; S.kept = []; S.week = null; S.checked = []; S.fridge = []; save(); renderAll();
  }
};

function renderAll() { renderBanner(); renderWeek(); renderGroceries(); renderAllList(); renderNew(); renderFridge(); }

loadData().then(() => {
  $('#ingList').innerHTML = allIngredientNames().map(n => `<option value="${esc(n)}">`).join('');
  importSharedPlan();
  renderAll();
}).catch(err => {
  $('#syncNote').textContent = 'Could not load the dinner list.';
  console.error(err);
});
