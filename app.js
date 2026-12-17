/* What's for dinner? — static GitHub Pages app.
   Data: data/dinners.json (snapshot of the "Dinners" Google Sheet + extra ideas).
   If the sheet is shared "Anyone with the link can view", new rows added to the
   sheet show up here automatically (read live via the gviz endpoint).
   History, favourites and the week plan are kept in this browser (localStorage). */

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const DAY = 86400000;
const KEY = 'dinners.v1';

const norm = s => String(s || '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();

// ---------- persisted state ----------
const store = (() => {
  let s = {};
  try { s = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) {}
  s.history ||= {}; s.favs ||= []; s.kept ||= []; s.week ||= null;
  return {
    s,
    save() { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) {} }
  };
})();
const S = store.s;

// ---------- data ----------
let ALL = [];           // every dinner with .id and .source
const byId = id => ALL.find(d => d.id === id);

function guessTags(name) {
  const n = norm(name);
  const protein = [];
  if (/chicken|wing|caesar|butter chicken|fajita|shawarma|souvlaki/.test(n)) protein.push('chicken');
  if (/beef|burger|taco|meatball|chili|lasagna|chopped cheese|sloppy|meatloaf|shepherd|bolognese|steak|nacho/.test(n)) protein.push('beef');
  if (/bacon|blt|ham|pork|rib|sausage|wiener|hot dog/.test(n)) protein.push('pork');
  if (!protein.length) protein.push('other');
  let effort = 'normal';
  if (/grilled cheese|sandwich|toast|pancake|waffle|leftover|cereal/.test(n)) effort = 'lazy';
  else if (/stew|roast|pie|ribs|slow/.test(n)) effort = 'weekend';
  else if (/taco|quesadilla|stir fry|salad|fajita|wrap/.test(n)) effort = 'quick';
  return { protein, effort, tags: [] };
}

function urlFrom(text) {
  const m = String(text || '').match(/https?:\/\/\S+/);
  return m ? m[0] : null;
}

function searchLink(d) {
  // Titles like "… | SAM THE COOKING GUY" are video titles → YouTube search; otherwise a recipe search.
  if (d.linkText && /youtube|cooking guy|\|/i.test(d.linkText))
    return 'https://www.youtube.com/results?search_query=' + encodeURIComponent(d.linkText);
  return 'https://www.google.com/search?q=' + encodeURIComponent(d.name + ' recipe');
}

async function loadSheetLive(sheetId, tab) {
  const url = `https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?tqx=out:json&headers=0&sheet=${encodeURIComponent(tab)}`;
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error('sheet ' + res.status);
  const txt = await res.text();
  const json = JSON.parse(txt.slice(txt.indexOf('(') + 1, txt.lastIndexOf(')')));
  if (json.status !== 'ok') throw new Error('sheet not ok');
  return json.table.rows.map(r => (r.c || []).map(c => (c && c.v != null ? String(c.v).trim() : '')))
    .filter(r => r[0]);
}

function mergeLive(rows, snapshot, source) {
  // Sheet is the source of truth for *which* dinners exist; snapshot supplies links/tags.
  const snap = new Map(snapshot.map(d => [norm(d.name), d]));
  return rows.map(r => {
    const [name, linkText, protein, effort] = r;
    const known = snap.get(norm(name));
    const d = known ? { ...known } : { name, ...guessTags(name) };
    if (!d.link) { const u = urlFrom(linkText); if (u) d.link = u; else if (linkText) d.linkText = linkText; }
    if (protein) d.protein = protein.toLowerCase().split(/[,/ ]+/).filter(Boolean);
    if (effort) d.effort = effort.toLowerCase();
    d.source = source;
    return d;
  });
}

async function loadData() {
  const data = await (await fetch('data/dinners.json', { cache: 'no-store' })).json();
  $('#sheetLink').href = `https://docs.google.com/spreadsheets/d/${data.sheetId}/edit`;
  let ours = data.ours.map(d => ({ ...d, source: 'ours' }));
  let un = data.unattempted.map(d => ({ ...d, source: 'unattempted' }));
  let live = false;
  try {
    const [a, b] = await Promise.all([
      loadSheetLive(data.sheetId, 'Sheet1'),
      loadSheetLive(data.sheetId, 'Unattempted ideas').catch(() => null)
    ]);
    if (a.length) { ours = mergeLive(a, data.ours, 'ours'); live = true; }
    if (b) un = mergeLive(b, data.unattempted, 'unattempted');
  } catch (e) { /* sheet not public → use snapshot */ }
  const ideas = data.ideas.map(d => ({ ...d, source: 'idea' }));
  const seen = new Set();
  ALL = [...ours, ...un, ...ideas].filter(d => {
    d.id = norm(d.name);
    if (seen.has(d.id)) return false;
    seen.add(d.id); return true;
  });
  $('#syncNote').textContent = live
    ? `${ours.length} family dinners, live from your sheet · ${un.length + ideas.length} new ideas`
    : `${ours.length} family dinners · ${un.length + ideas.length} new ideas`;
}

// ---------- helpers ----------
const isOurs = d => d.source === 'ours' || S.kept.includes(d.id);
const lastMade = d => { const h = S.history[d.id]; return h && h.length ? Math.max(...h) : null; };
const timesMade = d => (S.history[d.id] || []).length;
const daysSince = d => { const t = lastMade(d); return t == null ? null : Math.floor((Date.now() - t) / DAY); };
const primary = d => (d.protein.includes('beef') ? 'beef' : d.protein.includes('chicken') ? 'chicken' : 'other');
const matchProtein = (d, p) => p === 'any' || (p === 'other' ? primary(d) === 'other' : d.protein.includes(p));

function weight(d) {
  const ds = daysSince(d);
  if (ds == null) return 30;        // never made here
  if (ds < 4) return 0.3;           // just had it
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
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), 2200);
}

function markMade(d) {
  (S.history[d.id] ||= []).push(Date.now());
  store.save(); toast(`Logged: ${d.name}`); renderAll();
}

// ---------- tabs & chips ----------
$$('.tab').forEach(b => b.onclick = () => {
  $$('.tab').forEach(x => x.classList.toggle('active', x === b));
  $$('.panel').forEach(p => p.classList.toggle('active', p.id === b.dataset.tab));
  window.scrollTo({ top: 0 });
});
const chipVal = name => $(`.chips[data-filter="${name}"] .chip.on`).dataset.v;
$$('.chips').forEach(g => g.addEventListener('click', e => {
  const c = e.target.closest('.chip'); if (!c) return;
  $$('.chip', g).forEach(x => x.classList.toggle('on', x === c));
  renderAll();
}));

// ---------- Tonight ----------
let current = null;
function tonightPool() {
  const p = chipVal('protein'), ef = chipVal('effort'), withNew = $('#includeNew').checked;
  return ALL.filter(d => (withNew || isOurs(d)) && matchProtein(d, p) && (ef === 'any' || d.effort === ef));
}
function showPick(d) {
  const card = $('#pickCard');
  card.classList.remove('empty');
  card.innerHTML = `
    <div class="meta">${metaHTML(d)}</div>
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
    card.classList.remove('empty');
    card.innerHTML = `<h2>${esc(d.name)}</h2>`;
    if (++n > 9) { clearInterval(flick); card.classList.remove('spinning'); current = weightedPick(pool); showPick(current); }
  }, 60);
};
$('#makeIt').onclick = () => current && markMade(current);

// ---------- Week ----------
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
function weekDates(n) {
  const out = [], t = new Date(); t.setHours(12, 0, 0, 0);
  for (let i = 0; i < n; i++) out.push(new Date(t.getTime() + i * DAY));
  return out;
}
function pickForSlot(slot, used) {
  let pool = ALL.filter(d => !used.has(d.id));
  if (slot.kind === 'lazy') pool = pool.filter(d => isOurs(d) && d.effort === 'lazy');
  else if (slot.kind === 'new') {
    pool = pool.filter(d => !isOurs(d) && (slot.weekend || d.effort !== 'weekend'));
    const byP = pool.filter(d => slot.protein === 'any' || primary(d) === slot.protein);
    if (byP.length) pool = byP;
  }
  else {
    pool = pool.filter(d => isOurs(d) && d.effort !== 'lazy' && (slot.weekend || d.effort !== 'weekend'));
    if (slot.protein !== 'any') pool = pool.filter(d => primary(d) === slot.protein);
  }
  if (!pool.length) pool = ALL.filter(d => !used.has(d.id) && isOurs(d));
  return weightedPick(pool);
}
function buildSlots(n) {
  const dates = weekDates(n);
  const slots = dates.map(dt => ({ date: +dt, weekend: dt.getDay() === 0 || dt.getDay() === 6, kind: 'main', protein: 'any' }));
  if ($('#weekLazy').checked) {
    const i = dates.findIndex(d => d.getDay() === 5); slots[i >= 0 ? i : n - 1].kind = 'lazy';
  }
  if ($('#weekNew').checked) {
    let i = dates.findIndex((d, k) => (d.getDay() === 6 || d.getDay() === 0) && slots[k].kind === 'main');
    if (i < 0) i = slots.findIndex(s => s.kind === 'main');
    if (i >= 0) slots[i].kind = 'new';
  }
  const cycle = ['beef', 'chicken', 'beef', 'chicken', 'any'];
  let c = Math.random() < .5 ? 0 : 1;
  slots.forEach(s => { if (s.kind === 'main') s.protein = cycle[c++ % cycle.length]; });
  // the new-idea night goes to whichever of beef/chicken has fewer nights
  const n2 = p => slots.filter(s => s.protein === p).length;
  slots.forEach(s => { if (s.kind === 'new') s.protein = n2('beef') <= n2('chicken') ? 'beef' : 'chicken'; });
  return slots;
}
$('#planWeek').onclick = () => {
  const n = +$('#nights').value;
  const old = S.week && S.week.length === n ? S.week : null;
  const slots = buildSlots(n);
  const used = new Set(old ? old.filter(x => x.locked).map(x => x.id) : []);
  S.week = slots.map((s, i) => {
    if (old && old[i].locked && byId(old[i].id)) return { ...old[i], date: s.date };
    const d = pickForSlot(s, used); used.add(d.id);
    return { ...s, id: d.id, locked: false };
  });
  store.save(); renderWeek();
};
function renderWeek() {
  const ul = $('#weekList'); ul.innerHTML = '';
  if (!S.week) { $('#weekFoot').hidden = true; return; }
  S.week.forEach((w, i) => {
    const d = byId(w.id); if (!d) return;
    const li = document.createElement('li');
    li.innerHTML = `
      <div class="day">${DOW[new Date(w.date).getDay()]}</div>
      <div><div class="name"><a href="${esc(linkFor(d))}" target="_blank" rel="noopener">${esc(d.name)}</a></div>${metaHTML(d, { tags: false })}</div>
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
        const slot = { ...w, protein: w.kind === 'main' ? (w.protein || primary(d)) : 'any' };
        w.id = pickForSlot(slot, used).id; w.locked = false;
      }
      store.save(); renderWeek();
    };
    ul.appendChild(li);
  });
  const ds = S.week.map(w => byId(w.id)).filter(Boolean);
  const cnt = p => ds.filter(d => primary(d) === p).length;
  $('#balance').textContent = `🐄 ${cnt('beef')} beef · 🐔 ${cnt('chicken')} chicken · ${cnt('other')} other`;
  $('#weekFoot').hidden = false;
}
$('#copyWeek').onclick = async () => {
  const txt = S.week.map(w => `${DOW[new Date(w.date).getDay()]}: ${byId(w.id)?.name || ''}`).join('\n');
  try { await navigator.clipboard.writeText(txt); toast('Plan copied'); } catch (e) { prompt('Copy this:', txt); }
};

// ---------- All ----------
function renderAllList() {
  const q = norm($('#search').value), p = chipVal('allProtein'), sort = $('#sort').value;
  let list = ALL.filter(isOurs)
    .filter(d => !q || norm(d.name + ' ' + (d.tags || []).join(' ')).includes(q))
    .filter(d => p === 'fav' ? S.favs.includes(d.id) : matchProtein(d, p));
  if (sort === 'name') list.sort((a, b) => a.name.localeCompare(b.name));
  if (sort === 'count') list.sort((a, b) => timesMade(b) - timesMade(a));
  if (sort === 'stale') list.sort((a, b) => (lastMade(a) ?? 0) - (lastMade(b) ?? 0));
  $('#allList').innerHTML = list.map(d => `
    <li data-id="${d.id}">
      <div class="title"><a href="${esc(linkFor(d))}" target="_blank" rel="noopener">${esc(d.name)}</a></div>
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
    store.save(); renderAllList();
  }
};
$('#search').oninput = renderAllList;
$('#sort').onchange = renderAllList;

// ---------- New ----------
function renderNew() {
  const p = chipVal('newProtein');
  const list = ALL.filter(d => !isOurs(d) && matchProtein(d, p))
    .sort((a, b) => (a.source === 'unattempted' ? -1 : 0) - (b.source === 'unattempted' ? -1 : 0));
  $('#newList').innerHTML = list.map(d => `
    <li data-id="${d.id}">
      <div class="title"><a href="${esc(linkFor(d))}" target="_blank" rel="noopener">${esc(d.name)}</a>${d.source === 'unattempted' ? ' <span class="tag">from your sheet</span>' : ''}</div>
      <div class="acts"><button class="ghost" data-a="keep">👍 Keep it</button></div>
      ${d.blurb ? `<p class="blurb">${esc(d.blurb)}</p>` : ''}
      ${metaHTML(d)}
    </li>`).join('') || '<p class="fine">You\'ve kept them all.</p>';
}
$('#newList').onclick = e => {
  const b = e.target.closest('button[data-a="keep"]'); if (!b) return;
  const d = byId(b.closest('li').dataset.id);
  S.kept.push(d.id); store.save();
  toast(`${d.name} added to your dinners. Add it to the sheet so every device gets it.`);
  renderAll();
};

$('#resetHist').onclick = () => {
  if (confirm('Clear made-it history, favourites, kept ideas and the week plan on this device?')) {
    S.history = {}; S.favs = []; S.kept = []; S.week = null; store.save(); renderAll();
  }
};

function renderAll() { renderWeek(); renderAllList(); renderNew(); }

loadData().then(renderAll).catch(err => {
  $('#syncNote').textContent = 'Could not load the dinner list.';
  console.error(err);
});
