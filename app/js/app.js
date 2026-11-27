import { Viewer } from './viewer.js';
import { LAYERS, LAYER_BY_ID, DEFAULT_LODS } from './layers.js';
import { runChecks, SEVERITY, missingInfo } from './checks.js';
import { readSchedule, readLevels, readNotes, readSection, readSpecPage, specFor, specConcrete, readSheetIndex, readSiteLevels, textLines } from './sheetdata.js';
import { groundElements } from './ground.js';
import { splitFinishes, coatElements } from './finishes.js';
import { foundationElements, foundationOf, FOUNDATION_TYPES, readFoundationText, findPileCircles } from './foundation.js';
import { footprint } from './ground.js';
import { siteworksElements, excavation } from './siteworks.js';
import { handoverItems, INSPECTIONS, INSP_STATUS, inspOf, packData } from './workflow.js';
import { ROOM_RE, roomNameOf, detectRooms, roomElements, furnish, insideRoom } from './rooms.js';
import { PACKAGES, TRADE_BY_ID, tradesFor, tradesOfElement, STATUS, matrixColumns, shortName, cellOf, statusOf, blockersOf, elementStatus } from './trades.js';
import { fileStatus, NEED_NAME, TYPE_COUNTS } from './projectFile.js';
import { buildDemoProject, DEMO_VERSION } from './demo.js';
import * as store from './store.js';
import { readPlan, renderPage } from './plans.js';
import { extract, findScale, detect, buildElements, cropTo } from './ingest.js';
import { BUILDING_TYPES, TYPE_BY_ID, THRESHOLD_LABELS, profileOf, thresholdsOf } from './buildingTypes.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let P = null;            // current project
let issues = [];
let lods = { ...DEFAULT_LODS };
const lastLod = {};
let selected = null;     // element id
let activeIssue = null;  // issue id
let saveTimer = null;

const viewer = new Viewer($('#canvasHost'), { onPick: id => selectElement(id) });

const STATUSES = ['פתוח', 'בביצוע', 'ממתין לבדיקה', 'סגור'];
const KINDS = { task: 'משימה', defect: 'ליקוי', rfi: 'בקשת הבהרה למתכנן' };

// ---------------- persistence ----------------
function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => store.saveProject(P), 300);
}
const issueKey = i => i.rule + ':' + i.elements.slice(0, 2).join('|');

// ---------------- boot ----------------
async function boot() {
  let list = await store.listProjects();
  if (!list.length) {
    await store.saveProject(buildDemoProject());
    list = await store.listProjects();
  }
  const last = localStorage.getItem('cp_last');
  await loadProject(list.find(p => p.id === last)?.id || list[0].id);
}

async function refreshProjectList() {
  const list = await store.listProjects();
  $('#projSel').innerHTML = list.map(p => `<option value="${esc(p.id)}" ${p.id === P?.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('');
}

async function loadProject(id) {
  P = await store.getProject(id);
  P.tasks ||= []; P.subs ||= []; P.dismissed ||= {}; P.checklists ||= {}; P.progress ||= {}; P.inspections ||= {}; P.diary ||= {};
  if (P.demo && P.demoVersion !== DEMO_VERSION) {
    // the demo building was improved: rebuild it, keep the user's own work
    const fresh = buildDemoProject(P.buildingType);
    Object.assign(P, { buildingType: fresh.buildingType, elements: fresh.elements, levels: fresh.levels, notes: fresh.notes, axes: fresh.axes,
      site: fresh.site, inspections: P.inspections && Object.keys(P.inspections).length ? P.inspections : fresh.inspections, sheets: [...fresh.sheets, ...P.sheets.filter(s => s.uploaded)], demoVersion: DEMO_VERSION });
    // the old sample had 4 subcontractors without a trade: give it the full list
    if (!P.subs.some(s => s.tradeId) && P.subs.every(s => /^s\d$/.test(s.id))) P.subs = fresh.subs;
    if (!Object.keys(P.progress).length) P.progress = fresh.progress;
    await store.saveProject(P);
  }
  // older projects named the trade in free text: link it to the structured list where the name matches
  for (const s of P.subs) if (!s.tradeId) s.tradeId = tradesFor(P, profileOf(P)).find(t => t.name.includes(s.trade) || (s.trade || '').includes(t.name.split(' ')[0]))?.id || null;
  // ground markers and surfaces are drawn from the levels read (not stored as elements)
  P.elements = P.elements.filter(e => !/^(ground|coat|fnd)-/.test(String(e.id)) && e.layer !== 'foundation');
  splitFinishes(P.elements); // finishes: a layer per trade
  const fnd = foundationNow();
  P.elements = P.elements.filter(e => !/^sw-/.test(String(e.id)));
  P.elements = P.elements.concat(groundElements(P), coatElements(P.elements), fnd, excavation(fnd, footprint(P.elements)), siteworksElements(P.elements, footprint(P.elements)));
  for (const el of P.elements) el.trades = tradesOfElement(el);
  localStorage.setItem('cp_last', id);
  selected = null; activeIssue = null;
  viewer.state.hidden = new Set(P.hidden || []);
  viewer.load(P);
  viewer.home();
  viewer.set({ lods, isolate: null, highlight: null, selected: null, trades: null, statusColors: null });
  prog = { on: false, trades: null, label: null };
  rerunChecks();
  renderFloorSel(); renderLayers(); renderTrades(); renderTasks(); renderPlans(); renderCard();
  syncProgBtn();
  await refreshProjectList();
  const b = $('#banner');
  b.hidden = !P.demo;
  b.innerHTML = `זה <b>${esc(profileOf(P).name)} לדוגמה</b> שנבנה בקוד, עם טעויות שהוכנסו בכוונה כדי להראות את הבדיקות. אפשר להחליף סוג מבנה בכפתור "סוג המבנה".`;
  $('#typeBtn').textContent = profileOf(P).name;
}

function rerunChecks() {
  issues = runChecks(P);
  const open = issues.filter(i => !P.dismissed[issueKey(i)]);
  $('#issueCount').textContent = open.length || '';
  renderIssues();
}

// The foundation under the ground-floor columns, of the type read from the plans or chosen in the settings.
function foundationNow() {
  const at0 = t => P.elements.filter(e => e.level === 0 && e.type === t && e.c);
  const seen = [];
  for (const e of (at0('column').length ? at0('column') : at0('arch_column'))) if (!seen.some(c => Math.hypot(c.x - e.c[0], c.z - e.c[2]) < 0.3)) seen.push({ x: e.c[0], z: e.c[2], grid: e.grid || '' });
  const fp = footprint(P.elements);
  if (!fp) return [];
  const slab0 = P.elements.find(e => e.type === 'slab' && e.level === 0 && e.s);
  const top = slab0 ? slab0.c[1] - slab0.s[1] / 2 : -0.2;
  const { elements } = foundationElements(P, profileOf(P), { cols: seen, fp, top, sheet: P.foundationRead?.source || (P.demo ? 'S-101' : 'משוער') });
  if (elements.length && !P.levels.some(l => l.i === -1)) P.levels.unshift({ i: -1, name: 'ביסוס', elev: top });
  return elements;
}

// ---------------- tabs ----------------
document.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => {
  document.querySelectorAll('.tabs button').forEach(x => x.classList.toggle('on', x === b));
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('on', t.id === 'tab-' + b.dataset.tab));
}));

// ---------------- layers tab ----------------
const PRESETS = [
  ['שלד', { site: 1, foundation: 2, structure: 3, rebar: 0, walls: 0, electric: 0, plumbing: 0, hvac: 0, fire: 0, waterproof: 0, plaster: 0, tiling: 0, drywall: 0, paint: 0, facade: 0 }],
  ['שלד וברזל', { site: 0, foundation: 1, structure: 1, rebar: 3, walls: 0, electric: 0, plumbing: 0, hvac: 0, fire: 0, waterproof: 0, plaster: 0, tiling: 0, drywall: 0, paint: 0, facade: 0 }],
  ['מערכות', { site: 0, foundation: 0, structure: 2, rebar: 0, walls: 0, electric: 3, plumbing: 3, hvac: 3, fire: 3, waterproof: 0, plaster: 0, tiling: 0, drywall: 0, paint: 0, facade: 0 }],
  ['בניין מלא', { aluminium: 2, doors: 1, metalwork: 1, insulation: 0, lowv: 0, lift: 1, site: 3, foundation: 1, structure: 3, rebar: 0, walls: 2, electric: 2, plumbing: 2, hvac: 2, fire: 2, waterproof: 1, plaster: 0, tiling: 2, drywall: 1, paint: 1, facade: 1 }],
  ['גמרים', { site: 0, foundation: 0, structure: 1, rebar: 0, walls: 1, electric: 0, plumbing: 0, hvac: 0, fire: 0, waterproof: 2, plaster: 1, tiling: 2, drywall: 1, paint: 0, facade: 0, interior: 0, rooms: 0 }],
  ['חדרים', { site: 0, foundation: 0, structure: 1, rebar: 0, walls: 1, electric: 0, plumbing: 0, hvac: 0, fire: 0, waterproof: 0, plaster: 0, tiling: 0, drywall: 0, paint: 0, facade: 0, interior: 0, rooms: 1 }],
  ['עיצוב פנים', { aluminium: 1, doors: 1, metalwork: 1, site: 0, foundation: 0, structure: 1, rebar: 0, walls: 2, electric: 2, plumbing: 2, hvac: 0, fire: 0, waterproof: 0, plaster: 0, tiling: 2, drywall: 0, paint: 1, facade: 0, interior: 3, rooms: 0 }],
];

function renderLayers() {
  const t = $('#tab-layers');
  t.innerHTML = `
    <div class="search"><input id="findEl" type="search" placeholder="חיפוש רכיב: עמוד C2, קורה, שקע..." autocomplete="off"><div id="findRes"></div></div>
    <div class="presets">${PRESETS.map(([n], k) => `<button data-preset="${k}" class="chip">${n}</button>`).join('')}</div>
    <ul class="layers">${LAYERS.map((l, i) => `${l.group && LAYERS[i - 1]?.group !== l.group ? `<li class="lgroup"><b>${esc(l.group)}</b>${i === 0 ? '<small>כל שכבה נבנית ע"י קבלן אחר, לפי סדר העבודה</small>' : ''}</li>` : ''}
      <li>
        <div class="lrow ${lods[l.id] ? '' : 'off'}">
          <button class="ltoggle" data-toggle="${l.id}" aria-pressed="${!!lods[l.id]}" style="--c:${l.color}">
            <span class="sw"></span><span class="lname">${l.name}</span>
          </button>
          <span class="weights" role="radiogroup" aria-label="רמת פירוט, ${l.name}">${[1, 2, 3].slice(0, l.maxLod || 3).map(v =>
            `<button data-layer="${l.id}" data-lod="${v}" class="${(lods[l.id] || 0) >= v ? 'on' : ''}" aria-pressed="${(lods[l.id] || 0) === v}" aria-label="רמה ${v}: ${esc(l.lods[v - 1])}" title="${esc(l.lods[v - 1])}"><i style="--w:${v === 1 ? 1.5 : v === 2 ? 3 : 5}px"></i></button>`).join('')}</span>
        </div>
        <div class="lcap">${lods[l.id] ? esc(l.lods.slice(0, lods[l.id]).join(' ').replace(/ \+ /g, ', ').replace(/^\+ /, '')) : 'מוסתר'}</div>
      </li>`).join('')}</ul>
    <p class="hint">לחיצה על רכיב במודל פותחת את הפרטים שלו. גרירה מסובבת, גלגלת או צביטה מקרבת, ושתי אצבעות או לחצן ימני מזיזים.</p>`;
  t.querySelectorAll('.weights button').forEach(b => b.addEventListener('click', () => {
    lods[b.dataset.layer] = +b.dataset.lod;
    viewer.set({ lods }); renderLayers();
  }));
  t.querySelectorAll('[data-toggle]').forEach(b => b.addEventListener('click', () => {
    const id = b.dataset.toggle;
    if (lods[id]) { lastLod[id] = lods[id]; lods[id] = 0; } else lods[id] = lastLod[id] || 1;
    viewer.set({ lods }); renderLayers();
  }));
  t.querySelectorAll('[data-preset]').forEach(b => b.addEventListener('click', () => {
    lods = { ...PRESETS[+b.dataset.preset][1] };
    viewer.set({ lods }); renderLayers();
  }));
  const inp = $('#findEl');
  inp.addEventListener('input', () => {
    const q = inp.value.trim();
    const res = q.length < 2 ? [] : P.elements.filter(e => e.name.includes(q) || (e.grid || '') === q.toUpperCase()).slice(0, 25);
    $('#findRes').innerHTML = res.map(e => `<button data-id="${e.id}"><span class="sw" style="background:${LAYER_BY_ID[e.layer].color}"></span>${esc(e.name)}</button>`).join('');
    $('#findRes').querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
      const el = P.elements.find(x => x.id === b.dataset.id);
      if ((lods[el.layer] || 0) < el.lod) { lods[el.layer] = el.lod; viewer.set({ lods }); renderLayers(); }
      selectElement(el.id); viewer.focus([el.id]);
    }));
  });
}

// ---------------- subcontractors: packages, floor matrix, progress colours ----------------
let prog = { on: false, trades: null, label: null };
const activeTrades = () => tradesFor(P, profileOf(P));
const subOf = tradeId => P.subs.find(s => s.tradeId === tradeId);
const keyOfEl = e => e.layer === 'site' ? 'site' : String(e.level);

// Show only these trades' elements, at full detail, in the model.
function showTrades(set, label) {
  prog.trades = set; prog.label = label;
  if (set) {
    const layers = new Set(P.elements.filter(e => (e.trades || []).some(t => set.has(t))).map(e => e.layer));
    lods = Object.fromEntries(LAYERS.map(l => [l.id, layers.has(l.id) ? 3 : 0]));
  } else lods = { ...DEFAULT_LODS, walls: 2, aluminium: 1, doors: 1, metalwork: 1, tiling: 1 };
  renderLayers();
  applyProgress();
}

function applyProgress() {
  let colors = null;
  if (prog.on) {
    const cols = matrixColumns(P);
    colors = new Map();
    for (const el of P.elements) {
      const s = elementStatus(P, el, cols, prog.trades);
      if (s) colors.set(el.id, STATUS[s].color);
    }
  }
  viewer.set({ lods, trades: prog.trades, statusColors: colors });
  syncProgBtn();
}

function syncProgBtn() {
  const b = $('#progBtn');
  b.setAttribute('aria-pressed', prog.on);
  b.textContent = prog.on ? 'מראה אמיתי' : 'צבע לפי התקדמות';
  const lg = $('#progLegend');
  if (lg) lg.hidden = !prog.on;
}
$('#progBtn').addEventListener('click', () => { prog.on = !prog.on; applyProgress(); renderTrades(); });

function showFloor(col) {
  const sel = $('#floorSel');
  if (col.kind === 'site') { sel.value = 'all'; lods = { ...lods, site: 3 }; }
  else { sel.value = `only:${col.level}`; if (![...sel.options].some(o => o.value === sel.value)) sel.value = 'all'; }
  viewer.set({ floor: sel.value === 'all' ? { mode: 'all', n: 0 } : { mode: 'only', n: col.level } });
}

function renderTrades() {
  const tab = $('#tab-trades');
  const view = tab.dataset.tv || 'matrix';
  tab.innerHTML = `<div class="seg" role="tablist" aria-label="תצוגה">${[['matrix', 'מי איפה'], ['insp', 'בדיקות'], ['diary', 'יומן עבודה']].map(([k, n]) =>
    `<button role="tab" aria-selected="${k === view}" data-tv="${k}" class="${k === view ? 'on' : ''}">${n}</button>`).join('')}</div><div id="tradesBody"></div>`;
  tab.querySelectorAll('[data-tv]').forEach(b => b.onclick = () => { tab.dataset.tv = b.dataset.tv; renderTrades(); });
  const body = tab.querySelector('#tradesBody');
  if (view === 'insp') renderInspections(body);
  else if (view === 'diary') renderDiary(body);
  else renderMatrix(body);
}

function renderInspections(t) {
  const active = activeTrades();
  const cols = matrixColumns(P);
  const list = INSPECTIONS.filter(i => active.some(x => x.id === i.trade));
  t.innerHTML = `
    <p class="hint">בדיקות שסוגרות שלב. כל אחת עם תאריך, מי בדק ותמונה. התוכנה מתריעה כשקבלן מתחיל לפני שהבדיקה שלפניו עברה (למשל ריצוף לפני בדיקת הצפה).</p>
    <div class="legend">${Object.entries(INSP_STATUS).map(([k, s]) => `<span><i style="--st:${s.color}"></i>${s.name}</span>`).join('')}</div>
    <div class="matrix-wrap"><table class="matrix">
      <thead><tr><th class="tname">בדיקה</th>${cols.map(c => `<th><span class="colh">${esc(shortName(c))}</span></th>`).join('')}</tr></thead>
      <tbody>${list.map(i => `<tr><th class="tname"><span class="trh">${esc(i.name)}<small>${esc(i.who)}</small></span></th>${cols.map(c => {
        if (!i.scope.includes(c.kind)) return '<td class="na" aria-hidden="true"></td>';
        const x = inspOf(P, i.id, c.key), st = x?.s || 'pending';
        const late = i.blocks && st !== 'passed' && statusOf(P, i.blocks, c.key) !== 'none';
        return `<td><button class="cell${late ? ' warn' : ''}" style="--st:${INSP_STATUS[st].color}${st === 'pending' ? ';background:#eef2f5;box-shadow:inset 0 0 0 1px var(--rule)' : ''}" data-i="${i.id}" data-k="${c.key}" aria-label="${esc(i.name)}, ${esc(c.name)}: ${INSP_STATUS[st].name}${late ? `, ${esc(TRADE_BY_ID[i.blocks].name)} כבר התחילו` : ''}" title="${esc(c.name)}: ${INSP_STATUS[st].name}${x?.d && st !== 'pending' ? ' ' + esc(x.d) : ''}">${late ? '!' : ''}</button></td>`;
      }).join('')}</tr>`).join('')}</tbody>
    </table></div>
    <p class="hint">סימן קריאה: הקבלן שאחרי הבדיקה כבר התחיל בקומה הזו, והבדיקה עוד לא עברה.</p>`;
  t.querySelectorAll('[data-i]').forEach(b => b.onclick = () => inspectionForm(b.dataset.i, b.dataset.k));
}

// ---------------- daily log: mostly filled by itself from what was recorded that day ----------------
function dayEvents(day) {
  const cols = matrixColumns(P);
  const cn = k => cols.find(c => c.key === k)?.name || k;
  const ev = [];
  for (const [tid, cells] of Object.entries(P.progress || {})) for (const [k, c] of Object.entries(cells || {})) {
    for (const [d, st] of c.log || []) if (d.slice(0, 10) === day) ev.push(`${TRADE_BY_ID[tid]?.name || tid}, ${cn(k)}: ${STATUS[st]?.name || st}`);
    if (c.handover?.signed?.slice(0, 10) === day) ev.push(`קבלת שטח: ${TRADE_BY_ID[tid]?.name || tid}, ${cn(k)}`);
    for (const p of c.photos || []) if (p.d?.slice(0, 10) === day) ev.push(`תיעוד סיום: ${TRADE_BY_ID[tid]?.name || tid}, ${cn(k)}`);
  }
  for (const [iid, cells] of Object.entries(P.inspections || {})) for (const [k, c] of Object.entries(cells || {}))
    if (c.d === day && c.s !== 'pending') ev.push(`${INSPECTIONS.find(i => i.id === iid)?.name || iid}, ${cn(k)}: ${INSP_STATUS[c.s]?.name}${c.by ? ` (${c.by})` : ''}`);
  for (const x of P.tasks) {
    if (x.created?.slice(0, 10) === day) ev.push(`${KINDS[x.kind]} נפתח: ${x.title}`);
    for (const [d, st] of x.log || []) if (d.slice(0, 10) === day) ev.push(`${KINDS[x.kind]} "${x.title}": ${st}`);
  }
  return ev;
}

function renderDiary(t) {
  const day = t.dataset.day || $('#tab-trades').dataset.day || new Date().toISOString().slice(0, 10);
  const D = P.diary[day] || {};
  const working = activeTrades().filter(x => Object.values(P.progress?.[x.id] || {}).some(c => c.s === 'work' || c.s === 'check'));
  const ev = dayEvents(day);
  const days = [...new Set([...Object.keys(P.diary), ...[...Array(14)].map((_, i) => new Date(Date.now() - i * 864e5).toISOString().slice(0, 10)).filter(d => dayEvents(d).length)])].sort().reverse().slice(0, 20);
  t.innerHTML = `
    <div class="row"><label>יום <input type="date" id="dDay" value="${day}"></label><button id="dPrint" class="ghost">הדפסה</button></div>
    <h4 class="dh">מה נרשם היום (אוטומטי)</h4>
    ${ev.length ? `<ul class="log">${ev.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '<p class="muted">לא נרשמו היום שינויים במצב, בדיקות או משימות.</p>'}
    <form id="dForm" class="form">
      <label>מזג אוויר <select name="weather">${['', 'בהיר', 'חם מאוד', 'גשום', 'רוח חזקה', 'קר'].map(w => `<option ${w === (D.weather || '') ? 'selected' : ''}>${w}</option>`).join('')}</select></label>
      <fieldset class="choice"><legend>עובדים באתר</legend>
        ${working.length ? working.map(x => { const s = subOf(x.id); return `<label class="wk">${esc(x.name)}${s ? ` <small>${esc(s.name)}</small>` : ''}<input type="number" min="0" max="200" inputmode="numeric" name="w_${x.id}" value="${D.workers?.[x.id] ?? ''}" aria-label="מספר עובדים, ${esc(x.name)}"></label>`; }).join('') : '<p class="muted">אין קבלנים בעבודה לפי המטריצה.</p>'}
      </fieldset>
      <label>מה נעשה, אירועים, ביקורים <textarea name="notes" rows="4">${esc(D.notes || '')}</textarea></label>
      ${D.photos?.length ? `<div class="thumbs">${D.photos.map((p, k) => `<img src="${p.src}" alt="תמונה ${k + 1}">`).join('')}</div>` : ''}
      <div class="actions"><button type="submit" class="accent">שמירת היום</button><label class="btn ghost">תמונה<input type="file" accept="image/*" capture="environment" id="dPhoto" hidden></label></div>
    </form>
    ${days.length ? `<h4 class="dh">ימים קודמים</h4><div class="presets">${days.map(d => `<button class="chip ${d === day ? 'on' : ''}" data-day="${d}">${esc(new Date(d).toLocaleDateString('he-IL'))}</button>`).join('')}</div>` : ''}`;
  const save = (extra = {}) => {
    const f = new FormData(t.querySelector('#dForm'));
    const workers = {};
    for (const x of working) { const v = f.get('w_' + x.id); if (v !== '' && v != null) workers[x.id] = +v; }
    P.diary[day] = { ...D, weather: f.get('weather'), notes: f.get('notes'), workers, ...extra };
    persist();
  };
  t.querySelector('#dDay').onchange = e => { $('#tab-trades').dataset.day = e.target.value; renderTrades(); };
  t.querySelectorAll('[data-day]').forEach(b => b.onclick = () => { $('#tab-trades').dataset.day = b.dataset.day; renderTrades(); });
  t.querySelector('#dForm').onsubmit = e => { e.preventDefault(); save(); toast('היום נשמר ביומן'); renderTrades(); };
  t.querySelector('#dPhoto').onchange = async e => { const f = e.target.files[0]; if (!f) return; save({ photos: [...(D.photos || []), { src: await store.shrinkImage(f), d: new Date().toISOString() }] }); renderTrades(); };
  t.querySelector('#dPrint').onclick = () => {
    const w = Object.entries(P.diary[day]?.workers || D.workers || {});
    $('#modalBody').innerHTML = `<div class="mhead"><h3>יומן עבודה, ${esc(new Date(day).toLocaleDateString('he-IL'))}</h3><button class="x" aria-label="סגירה">×</button></div>
      <p><b>${esc(P.name)}</b>${(P.diary[day]?.weather) ? `, מזג אוויר: ${esc(P.diary[day].weather)}` : ''}</p>
      ${w.length ? `<p>עובדים: ${w.map(([k, n]) => `${esc(TRADE_BY_ID[k]?.name || k)} ${n}`).join(', ')}. סה"כ ${w.reduce((a, [, n]) => a + n, 0)}.</p>` : ''}
      ${ev.length ? `<ul class="log">${ev.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      ${P.diary[day]?.notes ? `<p class="clause">${esc(P.diary[day].notes)}</p>` : ''}
      <div class="actions"><button onclick="print()">הדפסה</button></div>`;
    $('#modalBody .x').onclick = () => $('#modal').close();
    $('#modal').showModal();
  };
}

function renderMatrix(t) {
  const tab = $('#tab-trades');
  const active = activeTrades();
  const cols = matrixColumns(P);
  const pkgSel = tab.dataset.pkg || 'all';
  const shown = active.filter(x => pkgSel === 'all' || x.pkg === pkgSel);
  const counts = TYPE_COUNTS[profileOf(P).id];
  const cell = (tr, c) => {
    if (!tr.scope.includes(c.kind)) return '<td class="na" aria-hidden="true"></td>';
    const st = statusOf(P, tr.id, c.key);
    const bl = st !== 'none' && blockersOf(P, tr, c.key, active).length;
    const note = cellOf(P, tr.id, c.key)?.note;
    return `<td><button class="cell st-${st}${bl ? ' warn' : ''}" data-t="${tr.id}" data-k="${c.key}" aria-label="${esc(tr.name)}, ${esc(c.name)}: ${STATUS[st].name}${bl ? ', נכנס לפני שהקודמים אושרו' : ''}" title="${esc(c.name)}: ${STATUS[st].name}${note ? ' · ' + esc(note) : ''}">${bl ? '!' : ''}</button></td>`;
  };
  t.innerHTML = `
    <p class="hint">כל קבלן מנוהל בנפרד. החבילות רק מקבצות אותם לתצוגה: לחיצה על חבילה מציגה במודל רק את הרכיבים שלה. ב${esc(profileOf(P).name)} יש בדרך כלל ${counts ? counts[1] : '?'} קבלני משנה.</p>
    <div class="presets" role="group" aria-label="חבילות עבודה">
      <button class="chip ${pkgSel === 'all' ? 'on' : ''}" data-pkg="all">הכול</button>
      ${PACKAGES.filter(p => active.some(x => x.pkg === p.id)).map(p => `<button class="chip ${pkgSel === p.id ? 'on' : ''}" data-pkg="${p.id}">${esc(p.name)}</button>`).join('')}
    </div>
    <div class="row"><label class="inline-check"><input type="checkbox" id="progOn" ${prog.on ? 'checked' : ''}> לצבוע את המודל לפי התקדמות</label></div>
    <div class="legend" aria-label="מקרא">${Object.entries(STATUS).map(([k, s]) => `<span><i class="st-${k}"></i>${s.name}</span>`).join('')}<span><i class="st-work warn">!</i>נכנס לפני שהקודם אושר</span></div>
    <div class="matrix-wrap"><table class="matrix">
      <thead><tr><th class="tname">קבלן משנה</th>${cols.map(c => `<th><button class="colh" data-col="${c.key}" title="להציג במודל: ${esc(c.name)}">${esc(shortName(c))}</button></th>`).join('')}</tr></thead>
      <tbody>${PACKAGES.map(p => {
        const rows = shown.filter(x => x.pkg === p.id);
        if (!rows.length) return '';
        return `<tr class="pkg"><th colspan="${cols.length + 1}"><button class="pkgh" data-pkg="${p.id}">${esc(p.name)}</button></th></tr>` + rows.map(tr => {
          const s = subOf(tr.id);
          return `<tr><th class="tname"><button class="trh" data-trade="${tr.id}">${esc(tr.name)}<small>${s ? esc(s.name) : 'לא שויך קבלן'}</small></button></th>${cols.map(c => cell(tr, c)).join('')}</tr>`;
        }).join('');
      }).join('')}</tbody>
    </table></div>
    <p class="hint">לחיצה על משבצת: עדכון מצב, הערה, הגיליונות של הקבלן ושליחה אליו. לחיצה על כותרת קומה: הצגת הקומה במודל. לחיצה על שם קבלן: רק הרכיבים שלו.</p>
    <div class="row"><button id="subsBtn2" class="ghost">רשימת הקבלנים וטלפונים (${P.subs.length})</button>${prog.trades ? `<button id="tradesAll" class="ghost">להציג את כל הבניין</button>` : ''}</div>`;
  t.querySelectorAll('[data-pkg]').forEach(b => b.onclick = () => {
    const id = b.dataset.pkg;
    tab.dataset.pkg = id;
    showTrades(id === 'all' ? null : new Set(active.filter(x => x.pkg === id).map(x => x.id)), id === 'all' ? null : PACKAGES.find(p => p.id === id).name);
    renderTrades();
  });
  t.querySelectorAll('[data-trade]').forEach(b => b.onclick = () => {
    const tr = TRADE_BY_ID[b.dataset.trade];
    if (!P.elements.some(e => (e.trades || []).includes(tr.id))) { toast(`ל${tr.name} אין עדיין רכיבים במודל. הם יופיעו כשתועלה תוכנית שמראה את העבודה שלהם.`); return; }
    showTrades(new Set([tr.id]), tr.name); renderTrades();
  });
  t.querySelectorAll('[data-col]').forEach(b => b.onclick = () => {
    if (!prog.on) { prog.on = true; applyProgress(); }
    showFloor(cols.find(c => c.key === b.dataset.col)); renderTrades();
    viewer.focus(P.elements.filter(e => keyOfEl(e) === b.dataset.col && (!prog.trades || (e.trades || []).some(x => prog.trades.has(x)))).map(e => e.id));
  });
  t.querySelectorAll('.cell').forEach(b => b.onclick = () => cellForm(b.dataset.t, b.dataset.k));
  t.querySelector('#progOn').onchange = e => { prog.on = e.target.checked; applyProgress(); };
  t.querySelector('#subsBtn2').onclick = subsForm;
  const all = t.querySelector('#tradesAll');
  if (all) all.onclick = () => { tab.dataset.pkg = 'all'; showTrades(null); renderTrades(); };
}

function toast(msg) {
  const b = $('#toast');
  b.hidden = false; b.textContent = msg;
  clearTimeout(toast.t); toast.t = setTimeout(() => { b.hidden = true; }, 5000);
}

// One cell of the matrix: a trade on a floor.
function cellForm(tradeId, key) {
  const tr = TRADE_BY_ID[tradeId];
  const cols = matrixColumns(P);
  const col = cols.find(c => c.key === key);
  const stored = cellOf(P, tradeId, key);
  const cur = JSON.parse(JSON.stringify(stored || { s: 'none' }));
  cur.handover ||= { done: {}, photos: [] };
  cur.photos ||= [];
  const sub = subOf(tradeId);
  const bl = blockersOf(P, tr, key, activeTrades());
  const discs = Object.entries(DISC_TRADES).filter(([, ts]) => ts.includes(tradeId)).map(([d]) => d);
  const sheets = latestSheets().filter(s => discs.includes(s.disc));
  const hand = handoverItems(tradeId);
  const from = tr.after.map(a => TRADE_BY_ID[a]?.name).filter(Boolean);
  const ins = INSPECTIONS.filter(i => (i.trade === tradeId || i.blocks === tradeId) && i.scope.includes(col.kind));
  const b = $('#modalBody');
  let s = cur.s;
  const thumbs = (arr, attr) => arr.length ? `<div class="thumbs">${arr.map((p, k) => `<figure><img src="${p.src || p}" alt="תמונה ${k + 1}" data-${attr}="${k}"><figcaption>${p.d ? esc(new Date(p.d).toLocaleDateString('he-IL')) : ''}</figcaption></figure>`).join('')}</div>` : '';
  const draw = () => {
    const H = cur.handover;
    b.innerHTML = `
      <div class="mhead"><h3>${esc(tr.name)}, ${esc(col.name)}</h3><button class="x" aria-label="סגירה">×</button></div>
      <p class="muted">${sub ? `${esc(sub.name)}${sub.phone ? `, <span dir="ltr">${esc(sub.phone)}</span>` : ''}` : 'לא שויך קבלן. אפשר לשייך ברשימת הקבלנים.'}${from.length ? `. נכנס אחרי: ${from.join(', ')}` : ''}</p>
      ${bl.length ? `<div class="blockers"><b>עוד לא אושרו בקומה הזו:</b> ${bl.map(x => `${esc(TRADE_BY_ID[x].name)} (${STATUS[statusOf(P, x, key)].name})`).join(', ')}. כדאי לעשות קבלת שטח לפני שהקבלן נכנס.</div>` : ''}
      <div class="status-pick" role="radiogroup" aria-label="מצב">${Object.entries(STATUS).map(([k, x]) => `<button type="button" role="radio" aria-checked="${k === s}" data-s="${k}" class="spick ${k === s ? 'on' : ''}"><i class="st-${k}"></i>${x.name}</button>`).join('')}</div>
      <label class="form">הערה <textarea id="cNote" rows="2" placeholder="למשל: חסרים שני חלונות בדירה הצפונית">${esc(cur.note || '')}</textarea></label>
      <details class="hand" ${s !== 'none' && !H.signed ? 'open' : ''}><summary>קבלת שטח${from.length ? ` מ${esc(from.join(', '))}` : ''}: ${H.signed ? `<b class="ok-text">התקבל ב-${esc(new Date(H.signed).toLocaleDateString('he-IL'))}</b>` : 'לא נרשמה'}</summary>
        <p class="hint">לפני שהקבלן מתחיל: עוברים יחד על השטח, מסמנים ומצלמים. כך יודעים אחר כך מאיזה מצב הוא התחיל.</p>
        <ul class="check">${hand.map((t, i) => `<li><label><input type="checkbox" data-h="${i}" ${H.done[i] ? 'checked' : ''}> ${esc(t)}</label></li>`).join('')}</ul>
        ${thumbs(H.photos, 'hp')}
        <div class="row"><label class="btn ghost">צילום השטח<input type="file" accept="image/*" capture="environment" id="hPhoto" hidden></label>
          ${H.signed ? '<button id="hUnsign" class="ghost">ביטול קבלת השטח</button>' : '<button id="hSign" class="ghost">השטח התקבל</button>'}</div>
      </details>
      <details class="hand"><summary>תיעוד סיום (${cur.photos.length} תמונות)</summary>
        <p class="hint">תמונה עם תאריך כשהקבלן מסיים. אם קבלן אחר פוגע אחר כך בעבודה, רואים מה היה המצב.</p>
        ${thumbs(cur.photos, 'fp')}
        <label class="btn ghost">צילום סיום<input type="file" accept="image/*" capture="environment" id="fPhoto" hidden></label>
      </details>
      ${ins.length ? `<div class="rel"><b>בדיקות</b>${ins.map(i => { const x = inspOf(P, i.id, key); return `<button class="issue-link" data-ins="${i.id}">${esc(i.name)}: ${INSP_STATUS[x?.s || 'pending'].name}${x?.d && x?.s !== 'pending' ? `, ${esc(x.d)}` : ''}${x?.by ? `, ${esc(x.by)}` : ''}</button>`; }).join('')}</div>` : ''}
      ${cur.log?.length ? `<details><summary>היסטוריה (${cur.log.length})</summary><ul class="log">${cur.log.slice().reverse().map(([d, x]) => `<li>${esc(new Date(d).toLocaleDateString('he-IL'))}: ${esc(STATUS[x]?.name || x)}</li>`).join('')}</ul></details>` : ''}
      ${sheets.length ? `<div class="rel"><b>הגיליונות של הקבלן (גרסה אחרונה)</b>${sheets.map(x => `<div class="mini"><span dir="ltr">${esc(x.no || '')}</span> ${esc(x.title || '')}, גרסה ${esc(x.rev || '?')}</div>`).join('')}</div>` : ''}
      <div class="actions">
        <button id="cSave" class="accent">שמירה</button>
        <button id="cShow" class="ghost">הצגה במודל</button>
        ${sub?.phone ? `<a class="btn ghost" target="_blank" rel="noopener" id="cWa">WhatsApp לקבלן</a>` : ''}
      </div>`;
    const keepNote = () => { cur.note = b.querySelector('#cNote').value; };
    b.querySelector('.x').onclick = () => $('#modal').close();
    b.querySelectorAll('[data-s]').forEach(x => x.onclick = () => { s = x.dataset.s; keepNote(); draw(); });
    b.querySelectorAll('[data-h]').forEach(x => x.onchange = () => { cur.handover.done[x.dataset.h] = x.checked; });
    b.querySelector('#hPhoto').onchange = async e => { const f = e.target.files[0]; if (!f) return; keepNote(); cur.handover.photos.push({ src: await store.shrinkImage(f), d: new Date().toISOString() }); draw(); };
    b.querySelector('#fPhoto').onchange = async e => { const f = e.target.files[0]; if (!f) return; keepNote(); cur.photos.push({ src: await store.shrinkImage(f), d: new Date().toISOString() }); draw(); };
    const sign = b.querySelector('#hSign');
    if (sign) sign.onclick = () => {
      const missing = hand.filter((_, i) => !cur.handover.done[i]);
      if (missing.length && !confirm(`לא סומנו: ${missing.join(', ')}.\nלרשום קבלת שטח בכל זאת?`)) return;
      keepNote(); cur.handover.signed = new Date().toISOString(); cur.handover.from = from; draw();
    };
    const uns = b.querySelector('#hUnsign');
    if (uns) uns.onclick = () => { keepNote(); delete cur.handover.signed; draw(); };
    b.querySelectorAll('[data-hp],[data-fp]').forEach(img => img.onclick = () => window.open(img.src, '_blank'));
    b.querySelectorAll('[data-ins]').forEach(x => x.onclick = () => inspectionForm(x.dataset.ins, key));
    const wa = b.querySelector('#cWa');
    if (wa) wa.href = waLink(sub.phone, `${tr.name}, ${col.name}: ${STATUS[s].name}\n${b.querySelector('#cNote').value || ''}\n${sheets.length ? 'גיליונות עדכניים: ' + sheets.map(x => `${x.no} גרסה ${x.rev || '?'}`).join(', ') + '\n' : ''}(${P.name})`);
    b.querySelector('#cSave').onclick = () => {
      const note = b.querySelector('#cNote').value.trim();
      const log = [...(stored?.log || [])];
      if ((stored?.s || 'none') !== s) log.push([new Date().toISOString(), s]);
      const H = cur.handover;
      const keepH = H.signed || H.photos.length || Object.values(H.done).some(Boolean);
      ((P.progress ||= {})[tradeId] ||= {})[key] = { s, d: new Date().toISOString().slice(0, 10), ...(note ? { note } : {}), ...(log.length ? { log } : {}),
        ...(keepH ? { handover: H } : {}), ...(cur.photos.length ? { photos: cur.photos } : {}) };
      persist(); $('#modal').close(); rerunChecks(); renderTrades(); applyProgress(); renderCard();
    };
    b.querySelector('#cShow').onclick = () => {
      $('#modal').close();
      if (!P.elements.some(e => (e.trades || []).includes(tradeId))) { toast(`ל${tr.name} אין עדיין רכיבים במודל.`); return; }
      prog.on = true; showTrades(new Set([tradeId]), tr.name); showFloor(col); renderTrades();
      viewer.focus(P.elements.filter(e => (e.trades || []).includes(tradeId) && keyOfEl(e) === key).map(e => e.id));
    };
  };
  draw();
  $('#modal').showModal();
}

// ---------------- inspections (milestones) ----------------
function inspectionForm(id, key) {
  const ins = INSPECTIONS.find(i => i.id === id);
  const col = matrixColumns(P).find(c => c.key === key);
  const cur = JSON.parse(JSON.stringify(inspOf(P, id, key) || { s: 'pending' }));
  cur.photos ||= [];
  const b = $('#modalBody');
  const draw = () => {
    b.innerHTML = `
      <div class="mhead"><h3>${esc(ins.name)}, ${esc(col.name)}</h3><button class="x" aria-label="סגירה">×</button></div>
      <p class="muted">בודק: ${esc(ins.who)}.${ins.blocks ? ` ${esc(TRADE_BY_ID[ins.blocks].name)} לא אמורים להתחיל לפני שהבדיקה עוברת.` : ''}</p>
      <div class="status-pick" role="radiogroup" aria-label="תוצאה">${Object.entries(INSP_STATUS).map(([k, x]) => `<button type="button" role="radio" aria-checked="${k === cur.s}" data-s="${k}" class="spick ${k === cur.s ? 'on' : ''}" style="--st:${x.color}"><i></i>${x.name}</button>`).join('')}</div>
      <div class="form">
        <label>תאריך <input type="date" id="iDate" value="${esc(cur.d || new Date().toISOString().slice(0, 10))}"></label>
        <label>מי בדק <input id="iBy" value="${esc(cur.by || '')}" placeholder="${esc(ins.who)}"></label>
        <label>הערה <textarea id="iNote" rows="2">${esc(cur.note || '')}</textarea></label>
      </div>
      ${cur.photos.length ? `<div class="thumbs">${cur.photos.map((p, k) => `<img src="${p.src}" alt="תמונה ${k + 1}">`).join('')}</div>` : ''}
      <div class="actions"><button id="iSave" class="accent">שמירה</button><label class="btn ghost">תמונה או אישור חתום<input type="file" accept="image/*" capture="environment" id="iPhoto" hidden></label></div>`;
    const keep = () => { cur.d = b.querySelector('#iDate').value; cur.by = b.querySelector('#iBy').value.trim(); cur.note = b.querySelector('#iNote').value.trim(); };
    b.querySelector('.x').onclick = () => $('#modal').close();
    b.querySelectorAll('[data-s]').forEach(x => x.onclick = () => { keep(); cur.s = x.dataset.s; draw(); });
    b.querySelector('#iPhoto').onchange = async e => { const f = e.target.files[0]; if (!f) return; keep(); cur.photos.push({ src: await store.shrinkImage(f), d: new Date().toISOString() }); draw(); };
    b.querySelector('#iSave').onclick = () => {
      keep();
      ((P.inspections ||= {})[id] ||= {})[key] = { s: cur.s, d: cur.d, ...(cur.by ? { by: cur.by } : {}), ...(cur.note ? { note: cur.note } : {}), ...(cur.photos.length ? { photos: cur.photos } : {}) };
      persist(); $('#modal').close(); rerunChecks(); renderTrades();
    };
  };
  draw();
  $('#modal').showModal();
}

// The contractor's page: today's snapshot packed into the link itself (there is no server).
async function contractorLink(sub) {
  const tr = TRADE_BY_ID[sub.tradeId];
  const cols = matrixColumns(P).filter(c => tr.scope.includes(c.kind));
  const active = activeTrades();
  const discs = Object.entries(DISC_TRADES).filter(([, ts]) => ts.includes(tr.id)).map(([d]) => d);
  const data = {
    v: 1, p: P.name, t: tr.name, s: sub.name, m: (P.managerPhone || '').replace(/\D/g, '').replace(/^0/, '972'), d: new Date().toISOString().slice(0, 10),
    f: cols.map(c => { const x = cellOf(P, tr.id, c.key); return [c.name, x?.s || 'none', x?.note || '', blockersOf(P, tr, c.key, active).map(b => TRADE_BY_ID[b].name).join(', '), x?.handover?.signed ? 1 : 0]; }),
    k: P.tasks.filter(x => x.subId === sub.id && x.status !== 'סגור').map(x => [KINDS[x.kind], x.title, x.due || '', x.status, P.elements.find(e => e.id === x.elementId)?.name || '']),
    g: latestSheets().filter(x => discs.includes(x.disc)).map(x => [x.no || '', x.title || '', x.rev || '', x.date || '']),
    i: INSPECTIONS.filter(i => i.trade === tr.id || i.blocks === tr.id).flatMap(i => cols.filter(c => i.scope.includes(c.kind)).map(c => [i.name, c.name, inspOf(P, i.id, c.key)?.s || 'pending'])),
  };
  return new URL('contractor.html#' + await packData(data), location.href).href;
}

// A sheet changed: tell the subcontractors it belongs to, with what changed.
function changeNotice(sheet, prevRev) {
  const trades = (DISC_TRADES[sheet.disc] || []).filter(id => activeTrades().some(t => t.id === id));
  const subs = P.subs.filter(s => trades.includes(s.tradeId));
  const text = `עדכון תוכנית בפרויקט ${P.name}: גיליון ${sheet.no || sheet.title} עודכן${prevRev ? ` מגרסה ${prevRev}` : ''} לגרסה ${sheet.rev || '?'}${sheet.date ? ` (${sheet.date})` : ''}.
נא לעבוד רק לפי הגרסה החדשה ולהוציא מהשטח עותקים ישנים.
מה השתנה: מסומן בענני התיקון ובטבלת התיקונים בגיליון.`;
  const b = $('#modalBody');
  b.innerHTML = `<div class="mhead"><h3>הודעה על שינוי: ${esc(sheet.no || sheet.title)}</h3><button class="x" aria-label="סגירה">×</button></div>
    <p class="hint">הגיליון שייך ל: ${trades.map(id => esc(TRADE_BY_ID[id].name)).join(', ') || 'לא נמצא קבלן לפי המקצוע'}. התוכנה עוד לא קוראת את ענני התיקון, ולכן ההודעה מפנה אליהם.</p>
    <p class="clause">${esc(text)}</p>
    <ul class="subs">${subs.map(s => `<li><b>${esc(s.name)}</b>, ${esc(TRADE_BY_ID[s.tradeId].name)} ${s.phone ? `<a class="btn ghost mini-btn" target="_blank" rel="noopener" href="${waLink(s.phone, text)}">WhatsApp</a>` : '<span class="muted">אין טלפון</span>'}</li>`).join('') || '<li class="muted">אין קבלנים משויכים לתחומים האלה.</li>'}</ul>
    <div class="actions"><a class="btn ghost" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(text)}">שליחה לקבוצה או לאיש קשר אחר</a></div>`;
  b.querySelector('.x').onclick = () => $('#modal').close();
  $('#modal').showModal();
}

// Which trades each discipline's sheets belong to (the architects: every sheet has an owner on site).
const DISC_TRADES = {
  'אדריכלות': ['masonry', 'aluminium', 'stone', 'plaster', 'tiling', 'drywall', 'carpentry', 'metal', 'paint', 'marble', 'waterproof', 'kitchen'],
  'קונסטרוקציה': ['earth', 'piles', 'frame', 'rebar', 'steel'],
  'חשמל': ['electric', 'lowv', 'pa'], 'אינסטלציה': ['plumbing'], 'מיזוג אוויר': ['hvac'], 'כיבוי אש': ['fire'], 'בטיחות': ['fire'],
  'פיתוח': ['landscape', 'shade', 'pool'], 'מפרט': [], 'עיצוב פנים': ['carpentry', 'kitchen', 'marble', 'electric', 'plumbing'],
};
function latestSheets() {
  const by = {};
  for (const s of P.sheets) {
    const k = s.no || s.id;
    if (!by[k] || (s.date || '') > (by[k].date || '')) by[k] = s;
  }
  return Object.values(by);
}

// ---------------- floors and cuts ----------------
function renderFloorSel() {
  const opts = [['all', 'כל הבניין']];
  for (const l of P.levels) { opts.push([`upto:${l.i}`, `עד ${l.name}`]); opts.push([`only:${l.i}`, `רק ${l.name}`]); }
  $('#floorSel').innerHTML = opts.map(([v, n]) => `<option value="${v}">${esc(n)}</option>`).join('');
}
$('#floorSel').addEventListener('change', e => {
  const [mode, n] = e.target.value.split(':');
  viewer.set({ floor: { mode, n: +n } });
});
const applyCut = () => viewer.setCut({ y: $('#cutYOn').checked ? +$('#cutY').value : null, x: $('#cutXOn').checked ? +$('#cutX').value : null });
['cutYOn', 'cutY', 'cutXOn', 'cutX'].forEach(id => $('#' + id).addEventListener('input', () => {
  if (id === 'cutY') $('#cutYOn').checked = true;
  if (id === 'cutX') $('#cutXOn').checked = true;
  applyCut();
}));
document.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => { if (viewer.walk) walkOut(); b.dataset.view === 'home' ? viewer.home() : viewer.view(b.dataset.view); }));
$('#lookBtn').addEventListener('click', e => {
  const disc = viewer.state.look !== 'disc';
  viewer.set({ look: disc ? 'disc' : 'real' });
  e.currentTarget.setAttribute('aria-pressed', disc);
  e.currentTarget.textContent = disc ? 'מראה אמיתי' : 'צבע לפי מקצוע';
});
$('#estBtn').addEventListener('click', e => {
  const on = !viewer.state.estMode;
  // only estimated dimensions (heights, sills, thicknesses) - those are what the checks depend on
  const set = new Set(P.elements.filter(x => x.est && Object.keys(x.est).some(k => /גובה|אדן|עובי|מפלס/.test(k))).map(x => x.id));
  viewer.set({ estMode: on, highlight: on ? set : null, hlColor: on ? '#e0a100' : null });
  e.currentTarget.setAttribute('aria-pressed', on);
  e.currentTarget.textContent = on ? 'להסתיר משוער' : 'מה משוער';
});
$('#restoreAll').addEventListener('click', () => {
  P.hidden = []; viewer.state.hidden = new Set(); activeIssue = null;
  prog.trades = null; const tt = $('#tab-trades'); if (tt) tt.dataset.pkg = 'all';
  viewer.set({ isolate: null, highlight: null, trades: null });
  renderTrades();
  persist(); renderIssues(); renderCard();
});

// ---------------- element card ----------------
function selectElement(id) {
  selected = id;
  viewer.set({ selected: id });
  renderCard();
}

function elIssues(id) { return issues.filter(i => i.elements.includes(id)); }

function renderCard() {
  renderCardInner();
  // keep the focused element visible beside the card, not under it
  viewer.setPad(!$('#card').hidden && innerWidth > 820 ? 185 : 0);
}

function renderCardInner() {
  const c = $('#card');
  const iss = activeIssue && issues.find(i => i.id === activeIssue);
  if (!selected && !iss) { c.hidden = true; return; }
  c.hidden = false;
  if (!selected && iss) return renderIssueCard(iss);
  const el = P.elements.find(e => e.id === selected);
  if (!el) { c.hidden = true; return; }
  const L = LAYER_BY_ID[el.layer];
  const lvl = P.levels.find(l => l.i === el.level);
  const sheet = P.sheets.find(s => s.no === el.src?.sheet && s.rev === el.src?.rev);
  const related = elIssues(el.id);
  const tasks = P.tasks.filter(t => t.elementId === el.id);
  c.innerHTML = `
    <button class="x" aria-label="סגירה">×</button>
    <div class="ctype"><span class="sw" style="background:${L.color}"></span>${esc(L.name)}${lvl ? ', ' + esc(lvl.name) : ''}</div>
    <h3>${esc(el.name)}</h3>
    <table class="props">${Object.entries(el.props || {}).map(([k, v]) => {
      const est = el.est?.[k], inf = el.inferred?.[k], tracked = el.est || el.inferred;
      const tag = est ? '<span class="cert est">משוער</span>' : inf ? '<span class="cert inf">הוסק</span>' : tracked ? '<span class="cert read">נקרא</span>' : '';
      return `<tr><th>${esc(k)}</th><td>${esc(v)} ${tag}${est ? `<div class="why">${esc(est)}</div>` : inf ? `<div class="why">${esc(inf)}</div>` : ''}</td></tr>`;
    }).join('')}</table>
    <div class="source">
      <div><b>מקור:</b> תוכנית ${esc(el.src?.sheet || '—')}${el.src?.rev ? `, גרסה ${esc(el.src.rev)}` : ''}${sheet ? ` (${esc(sheet.title)})` : ''}</div>
      <div><b>ודאות:</b> ${esc(el.src?.conf || 'לא ידוע')}</div>
    </div>
    ${(() => {
      const ts = (el.trades || []).filter(id => TRADE_BY_ID[id]);
      if (!ts.length) return '';
      const key = el.layer === 'site' ? 'site' : String(el.level);
      return `<div class="rel"><b>${ts.length > 1 ? 'קבלנים, לפי סדר העבודה' : 'קבלן'}</b>${ts.map(id => { const st = statusOf(P, id, key), s = subOf(id);
        return `<button class="issue-link trade-link" data-cell="${id}" data-key="${key}"><i class="dot st-${st}"></i>${esc(TRADE_BY_ID[id].name)}${s ? `, ${esc(s.name)}` : ''}<small>${STATUS[st].name}</small></button>`; }).join('')}</div>`;
    })()}
    ${(() => { const cl = specFor(el, P.spec); return cl.length ? `<div class="rel"><b>מפרט טכני (${esc(P.specSheet || '')})</b>${cl.map(c => `<button class="issue-link" data-clause="${esc(c.num)}"><span dir="ltr">${esc(c.num)}</span> ${esc(c.title)}</button>`).join('')}</div>` : ''; })()}
    ${el.room ? roomSection(el) : ''}
    ${related.length ? `<div class="rel"><b>התראות על הרכיב (${related.length})</b>${related.map(i => `<button class="issue-link sev-${i.severity}" data-issue="${i.id}">${esc(i.title)}</button>`).join('')}</div>` : ''}
    ${tasks.length ? `<div class="rel"><b>משימות (${tasks.length})</b>${tasks.map(t => `<div class="mini">${esc(KINDS[t.kind])}: ${esc(t.title)}, ${esc(t.status)}</div>`).join('')}</div>` : ''}
    <div class="actions">
      ${el.room ? '<button data-a="roomIso" class="accent">בידוד החדר</button><button data-a="walk" class="accent">להיכנס לחדר</button>' : ''}
      <button data-a="hide" class="ghost">הסתרה</button>
      <button data-a="isolate" class="ghost">בידוד</button>
      <button data-a="focus" class="ghost">התמקדות</button>
      <button data-a="task">משימה לקבלן</button>
      <button data-a="rfi" class="accent">יש כאן טעות: בקשת שינוי</button>
    </div>`;
  c.querySelector('.x').onclick = () => { selectElement(null); };
  c.querySelectorAll('[data-issue]').forEach(b => b.onclick = () => openIssue(b.dataset.issue));
  c.querySelectorAll('[data-cell]').forEach(b => b.onclick = () => cellForm(b.dataset.cell, b.dataset.key));
  c.querySelectorAll('[data-clause]').forEach(b => b.onclick = () => {
    const cl = P.spec.find(x => x.num === b.dataset.clause);
    $('#modalBody').innerHTML = `<div class="mhead"><h3>סעיף <span dir="ltr">${esc(cl.num)}</span></h3><button class="x" aria-label="סגירה">×</button></div>
      <p class="hint">מתוך ${esc(P.specSheet || 'המפרט')}, עמוד ${cl.page}. הטקסט כפי שנקרא מהקובץ.</p><p class="clause">${esc(cl.text)}</p>`;
    $('#modalBody .x').onclick = () => $('#modal').close();
    $('#modal').showModal();
  });
  const ri = c.querySelector('[data-a=roomIso]');
  if (ri) ri.onclick = () => isolateRoom(el);
  const rw = c.querySelector('[data-a=walk]');
  if (rw) rw.onclick = () => walkInto(el);
  c.querySelectorAll('[data-roomlayer]').forEach(b => b.onclick = () => isolateRoom(el, b.dataset.roomlayer));
  c.querySelector('[data-a=hide]').onclick = () => {
    viewer.state.hidden.add(el.id); P.hidden = [...viewer.state.hidden]; persist(); selectElement(null);
  };
  c.querySelector('[data-a=isolate]').onclick = () => { viewer.set({ isolate: new Set([el.id]) }); viewer.focus([el.id]); };
  c.querySelector('[data-a=focus]').onclick = () => viewer.focus([el.id]);
  c.querySelector('[data-a=task]').onclick = () => taskForm({ elementId: el.id, kind: 'task' });
  c.querySelector('[data-a=rfi]').onclick = () => taskForm({ elementId: el.id, kind: 'rfi', title: `בקשת שינוי: ${el.name}` });
}

// ---------------- rooms: what a room is made of, what runs through it, who works in it ----------------
function roomSection(el) {
  const inside = insideRoom(P.elements, el);
  const byLayer = {};
  for (const e of inside) (byLayer[e.layer] ||= []).push(e);
  const key = String(el.level);
  const trades = [...new Set(inside.flatMap(e => e.trades || []))].filter(id => TRADE_BY_ID[id]);
  const ids = new Set(inside.map(e => e.id));
  const iss = issues.filter(i => !P.dismissed[issueKey(i)] && i.elements.some(id => ids.has(id)));
  const fin = inside.filter(e => ['tiling', 'plaster', 'paint', 'drywall', 'waterproof'].includes(e.layer)).map(e => e.props?.['ריצוף'] || e.props?.['חיפוי'] || e.props?.['סוג']).filter(Boolean);
  return `<div class="rel"><b>ממה החדר בנוי ומה עובר בו</b>${Object.entries(byLayer).map(([l, a]) =>
      `<button class="issue-link" data-roomlayer="${l}"><span class="sw" style="background:${LAYER_BY_ID[l]?.color}"></span>${esc(LAYER_BY_ID[l]?.name || l)}<small>${a.length} רכיבים</small></button>`).join('')}</div>
    ${fin.length ? `<p class="mini"><b>גמרים:</b> ${esc([...new Set(fin)].join(', '))}</p>` : ''}
    ${trades.length ? `<div class="rel"><b>קבלנים בחדר, ${esc(P.levels.find(l => l.i === el.level)?.name || '')}</b>${trades.map(id => { const st = statusOf(P, id, key); return `<button class="issue-link trade-link" data-cell="${id}" data-key="${key}"><i class="dot st-${st}"></i>${esc(TRADE_BY_ID[id].name)}<small>${STATUS[st].name}</small></button>`; }).join('')}</div>` : ''}
    ${iss.length ? `<div class="rel"><b>התראות בחדר (${iss.length})</b>${iss.slice(0, 8).map(i => `<button class="issue-link sev-${i.severity}" data-issue="${i.id}">${esc(i.title)}</button>`).join('')}</div>` : ''}`;
}

// Like isolating an organ: only the room and what is in it (optionally one system).
function isolateRoom(el, layer) {
  // leave out what is much bigger than the room (the whole floor slab, a rebar mesh): it would hide the room
  const area = (el.room.x1 - el.room.x0) * (el.room.z1 - el.room.z0);
  const inside = insideRoom(P.elements, el).filter(e => !layer || e.layer === layer)
    .filter(e => !(e.shape === 'box' || e.shape === 'grid') || !e.s || e.s[0] * e.s[2] <= area * 1.3 || ['wall'].includes(e.type))
    .filter(e => e.type !== 'rebar_mesh');
  const ids = new Set([el.id, ...inside.map(e => e.id)]);
  if (layer) { lods[layer] = Math.max(lods[layer] || 0, 3); }
  lods.rooms = Math.max(lods.rooms || 0, 1);
  viewer.set({ lods, isolate: ids });
  renderLayers();
  viewer.focus([el.id]);
}

// ---------------- walking inside, at eye level ----------------
let walkSaved = null;
function walkInto(target) {
  let lv, x, z, yaw = 0;
  if (target?.room) {
    const r = target.room; lv = target.level; x = (r.x0 + r.x1) / 2; z = (r.z0 + r.z1) / 2;
    yaw = r.x1 - r.x0 > r.z1 - r.z0 ? Math.PI / 2 : 0;
  } else {
    lv = target?.level ?? 0;
    const rooms = P.elements.filter(e => e.type === 'room' && e.level === lv).sort((a, b) => b.room.area - a.room.area);
    if (rooms.length) return walkInto(rooms[0]);
    const g = P.elements.filter(e => e.level === lv && e.type === 'wall' && e.c);
    if (!g.length) { toast('אין קירות בקומה הזו, אין לאן להיכנס.'); return; }
    x = g.reduce((a, e) => a + e.c[0], 0) / g.length; z = g.reduce((a, e) => a + e.c[2], 0) / g.length;
  }
  const elev = P.levels.find(l => l.i === lv)?.elev ?? 0;
  const floorTop = Math.max(elev, ...P.elements.filter(e => e.level === lv && e.type === 'flooring' && e.c).map(e => e.c[1] + e.s[1] / 2));
  walkSaved ||= { lods: { ...lods }, floor: $('#floorSel').value, cutY: $('#cutYOn').checked, cutX: $('#cutXOn').checked };
  lods = { aluminium: 2, doors: 1, metalwork: 1, lowv: 2, lift: 2, siteworks: 0, earthworks: 0, insulation: 0, site: 0, foundation: 0, structure: 3, rebar: 0, walls: 2, electric: 2, plumbing: 2, hvac: 3, fire: 3, waterproof: 0, plaster: 1, tiling: 2, drywall: 1, paint: 1, facade: 0, interior: 3, rooms: 0 };
  $('#cutYOn').checked = false; $('#cutXOn').checked = false; applyCut();
  selected = null; activeIssue = null;
  viewer.set({ lods, floor: { mode: 'walk', n: lv }, isolate: null, highlight: null, selected: null });
  renderLayers(); renderCard();
  viewer.enterWalk({ x, y: floorTop + 1.6, z, yaw });
  $('#walkUI').hidden = false; $('#banner').hidden = true;
  $('#walkWhere').textContent = target?.room ? target.name : (P.levels.find(l => l.i === lv)?.name || '');
}
function walkOut() {
  viewer.exitWalk();
  $('#walkUI').hidden = true; $('#banner').hidden = !P.demo;
  if (walkSaved) {
    lods = walkSaved.lods; $('#floorSel').value = walkSaved.floor;
    $('#cutYOn').checked = walkSaved.cutY; $('#cutXOn').checked = walkSaved.cutX; applyCut();
    const [mode, n] = walkSaved.floor.split(':');
    viewer.set({ lods, floor: { mode, n: +n || 0 } });
    walkSaved = null; renderLayers();
  }
}
$('#walkExit').onclick = walkOut;
$('#walkBtn').onclick = () => {
  const [mode, n] = $('#floorSel').value.split(':');
  walkInto({ level: mode === 'all' ? 0 : Math.max(0, +n || 0) });
};
document.querySelectorAll('[data-walk]').forEach(b => {
  const k = b.dataset.walk;
  const on = e => { e.preventDefault(); viewer.walk?.keys.add(k); };
  const off = () => viewer.walk?.keys.delete(k);
  b.addEventListener('pointerdown', on); b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off); b.addEventListener('pointerleave', off);
});
addEventListener('keydown', e => { if (e.key === 'Escape' && viewer.walk && !$('#modal').open) walkOut(); });

// ---------------- issues ----------------
function renderIssues() {
  const t = $('#tab-issues');
  const open = issues.filter(i => !P.dismissed[issueKey(i)]);
  const dism = issues.filter(i => P.dismissed[issueKey(i)]);
  const groups = Object.keys(SEVERITY).map(s => [s, open.filter(i => i.severity === s)]).filter(([, l]) => l.length);
  t.innerHTML = `
    <div class="row"><button id="prepour">רשימת בדיקה לפני יציקה</button></div>
    <p class="hint">כל התראה היא "לבדיקה", לא קביעה שמשהו תקין או לא תקין. האחריות נשארת אצל המתכננים.</p>
    ${groups.map(([s, l]) => `<h4 class="sevh sev-${s}">${SEVERITY[s].label} (${l.length})</h4>
      <ul class="issues">${l.map(i => `<li><button data-issue="${i.id}" class="${activeIssue === i.id ? 'on' : ''}">${esc(i.title)}<small>${esc(i.who)}${i.assumed ? ' <span class="cert est">תלוי בהנחה</span>' : ''}</small></button></li>`).join('')}</ul>`).join('')}
    ${!open.length ? '<p class="muted">אין התראות פתוחות.</p>' : ''}
    ${dism.length ? `<details><summary>סומנו כלא בעיה (${dism.length})</summary><ul class="issues">${dism.map(i => `<li><button data-issue="${i.id}">${esc(i.title)}<small>${esc(P.dismissed[issueKey(i)])}</small></button></li>`).join('')}</ul></details>` : ''}`;
  t.querySelectorAll('[data-issue]').forEach(b => b.onclick = () => openIssue(b.dataset.issue));
  $('#prepour').onclick = prePour;
}

function openIssue(id) {
  const i = issues.find(x => x.id === id);
  activeIssue = id; selected = null;
  viewer.set({ highlight: new Set(i.elements), isolate: null, selected: null, hlColor: null, estMode: false });
  viewer.focus(i.elements.slice(0, 30));
  renderIssues(); renderCard();
}

function renderIssueCard(i) {
  const c = $('#card');
  const dismissed = P.dismissed[issueKey(i)];
  c.innerHTML = `
    <button class="x" aria-label="סגירה">×</button>
    <div class="ctype sev-${i.severity}">${SEVERITY[i.severity].label}</div>
    <h3>${esc(i.title)}</h3>
    ${i.assumed ? `<p class="assumed"><span class="cert est">תלוי בהנחה</span> ההתראה נשענת על ערך משוער: ${esc(i.assumed)}</p>` : ''}
    <p>${esc(i.detail)}</p>
    <p><b>מה לעשות:</b> ${esc(i.action)}</p>
    <p><b>מול מי:</b> ${esc(i.who)}, <b>תוכניות:</b> ${[...new Set(i.sheets)].map(s => `<span dir="ltr">${esc(s)}</span>`).join(', ')}</p>
    <div class="rel"><b>רכיבים</b>${i.elements.slice(0, 12).map(id => {
      const e = P.elements.find(x => x.id === id); return e ? `<button class="issue-link" data-el="${id}">${esc(e.name)}</button>` : '';
    }).join('')}${i.elements.length > 12 ? `<div class="mini">ועוד ${i.elements.length - 12}</div>` : ''}</div>
    ${dismissed ? `<p class="muted">סומן כלא בעיה: ${esc(dismissed)}</p>` : ''}
    <div class="actions">
      <button data-a="rfi" class="accent">בקשת הבהרה למתכנן</button>
      <button data-a="task">משימה לקבלן</button>
      ${dismissed ? '<button data-a="undo" class="ghost">להחזיר לרשימה</button>' : '<button data-a="dismiss" class="ghost">זו לא בעיה</button>'}
      <button data-a="clear" class="ghost">ניקוי הדגשה</button>
    </div>`;
  c.querySelector('.x').onclick = () => { activeIssue = null; viewer.set({ highlight: null }); renderIssues(); renderCard(); };
  c.querySelectorAll('[data-el]').forEach(b => b.onclick = () => { selected = b.dataset.el; viewer.set({ selected }); viewer.focus([selected]); renderCard(); });
  c.querySelector('[data-a=rfi]').onclick = () => taskForm({ kind: 'rfi', issueId: issueKey(i), elementId: i.elements[0], title: i.title, notes: i.detail + '\n' + i.action, assignee: i.who });
  c.querySelector('[data-a=task]').onclick = () => taskForm({ kind: 'task', issueId: issueKey(i), elementId: i.elements[0], title: i.title });
  c.querySelector('[data-a=clear]').onclick = () => { activeIssue = null; viewer.set({ highlight: null }); renderIssues(); renderCard(); };
  const d = c.querySelector('[data-a=dismiss]');
  if (d) d.onclick = () => {
    const why = prompt('למה זו לא בעיה? (למשל: אושר בטלפון ע"י הקונסטרוקטור)');
    if (!why) return;
    P.dismissed[issueKey(i)] = why + ', ' + new Date().toLocaleDateString('he-IL');
    persist(); rerunChecks(); renderCard();
  };
  const u = c.querySelector('[data-a=undo]');
  if (u) u.onclick = () => { delete P.dismissed[issueKey(i)]; persist(); rerunChecks(); renderCard(); };
}

// ---------------- pre-pour checklist ----------------
function prePour() {
  const slabs = P.elements.filter(e => e.type === 'slab' && e.level > 0);
  const body = $('#modalBody');
  const draw = (slabId) => {
    const slab = P.elements.find(e => e.id === slabId);
    const L = slab.level, below = L - 1;
    const inPour = new Set(P.elements.filter(e => (e.level === L && (e.type === 'slab' || e.type === 'balcony'))
      || (e.level === below && ['beam', 'column', 'core_wall'].includes(e.type))).map(e => e.id));
    const sleeves = P.elements.filter(e => e.type === 'sleeve' && ((e.level === L && /תקרה/.test(e.name)) || (e.level === below && /קורה/.test(e.name))));
    const mesh = P.elements.find(e => e.type === 'rebar_mesh' && e.level === below);
    const lights = P.elements.filter(e => e.type === 'light' && e.level === below).length;
    const blockers = issues.filter(i => !P.dismissed[issueKey(i)] && i.elements.some(id => inPour.has(id)));
    const items = [
      ['concrete', `סוג בטון: ${P.notes['בטון תקרות'] || '?'} (לפי ${P.notesSheet}). לוודא בתעודת המשלוח.`],
      ['cover', `כיסוי בטון: ${P.notes['כיסוי בטון'] || '?'}. לבדוק מרחקים (ספייסרים).`],
      ['rebar', `ברזל: ${mesh ? mesh.props['רשת'] : 'לפי רשימות הברזל'}. בדיקת ברזל ע"י המהנדס לפני יציקה, ולתעד ביומן.`],
      ['sleeves', `שרוולים ופתחים: ${sleeves.length} לפי התוכניות (${sleeves.map(s => s.props['מטרה'] || s.name).join('; ')}). לוודא שכולם במקום לפני היציקה.`],
      ['elec', `צנרת חשמל ונקודות מאור בתקרה: ${lights} נקודות מאור בקומה שמתחת.`],
      ['forms', 'טפסות ותמיכות נבדקו, מפלסים נמדדו.'],
      ['clean', 'ניקוי התבנית, הרטבה, ויברטור זמין.'],
      ['samples', 'נטילת קוביות בטון לבדיקת חוזק.'],
    ];
    const st = (P.checklists[slabId] ||= {});
    body.innerHTML = `
      <div class="mhead"><h3>רשימת בדיקה לפני יציקה</h3><button class="x" aria-label="סגירה">×</button></div>
      <label>יציקה: <select id="ppSel">${slabs.map(s => `<option value="${s.id}" ${s.id === slabId ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>
      ${blockers.length ? `<div class="blockers"><b>לסגור לפני היציקה (${blockers.length}):</b><ul>${blockers.map(i => `<li class="sev-${i.severity}">${esc(i.title)}</li>`).join('')}</ul></div>` : '<p class="ok">אין התראות פתוחות על רכיבי היציקה הזו.</p>'}
      <ul class="check">${items.map(([k, txt]) => `<li><label><input type="checkbox" data-k="${k}" ${st[k] ? 'checked' : ''}> ${esc(txt)}</label></li>`).join('')}</ul>
      <p class="hint">הרשימה נבנית מכל התוכניות יחד. היא לא מחליפה את בדיקת המהנדס.</p>
      <div class="actions"><button id="ppPrint">הדפסה</button></div>`;
    body.querySelector('.x').onclick = () => $('#modal').close();
    body.querySelector('#ppSel').onchange = e => draw(e.target.value);
    body.querySelectorAll('[data-k]').forEach(cb => cb.onchange = () => { st[cb.dataset.k] = cb.checked; persist(); });
    body.querySelector('#ppPrint').onclick = () => window.print();
  };
  draw(slabs[0].id);
  $('#modal').showModal();
}

// ---------------- tasks and subcontractors ----------------
function waLink(phone, text) {
  let d = String(phone || '').replace(/\D/g, '');
  if (d.startsWith('0')) d = '972' + d.slice(1);
  return `https://wa.me/${d}?text=${encodeURIComponent(text)}`;
}

function renderTasks() {
  const t = $('#tab-tasks');
  const open = P.tasks.filter(x => x.status !== 'סגור');
  $('#taskCount').textContent = open.length || '';
  const filter = t.dataset.filter || 'open';
  const list = P.tasks.filter(x => filter === 'all' || (filter === 'open' ? x.status !== 'סגור' : x.kind === filter))
    .sort((a, b) => (a.created < b.created ? 1 : -1));
  const who = x => P.subs.find(s => s.id === x.subId)?.name || x.assignee || 'לא שויך';
  t.innerHTML = `
    <div class="row"><button id="newTask">משימה חדשה</button><button id="subsBtn" class="ghost">קבלני משנה (${P.subs.length})</button></div>
    <div class="presets">${[['open', 'פתוחות'], ['rfi', 'בקשות הבהרה'], ['defect', 'ליקויים'], ['all', 'הכול']].map(([k, n]) => `<button class="chip ${filter === k ? 'on' : ''}" data-f="${k}">${n}</button>`).join('')}</div>
    ${list.length ? `<ul class="tasks">${list.map(x => {
      const el = P.elements.find(e => e.id === x.elementId);
      return `<li class="task" data-id="${x.id}">
        <div class="trow"><span class="kind k-${x.kind}">${KINDS[x.kind]}</span><b>${esc(x.title)}</b></div>
        <div class="tmeta">${esc(who(x))}${x.due ? ', עד ' + esc(x.due) : ''}${el ? ', ' + esc(el.name) : ''}</div>
        ${x.notes ? `<div class="tnotes">${esc(x.notes)}</div>` : ''}
        ${x.photos?.length ? `<div class="thumbs">${x.photos.map((p, k) => `<img src="${p}" alt="תמונה ${k + 1}" data-big="${k}">`).join('')}</div>` : ''}
        <div class="tact">
          <select data-a="status" aria-label="סטטוס">${STATUSES.map(s => `<option ${s === x.status ? 'selected' : ''}>${s}</option>`).join('')}</select>
          ${el ? '<button data-a="show" class="ghost">במודל</button>' : ''}
          <a class="btn ghost" target="_blank" rel="noopener" href="${waLink(P.subs.find(s => s.id === x.subId)?.phone, `${KINDS[x.kind]}: ${x.title}\n${el ? 'מיקום: ' + el.name + '\n' : ''}${x.due ? 'עד: ' + x.due + '\n' : ''}${x.notes || ''}\n(${P.name})`)}">WhatsApp</a>
          <label class="btn ghost">תמונה<input type="file" accept="image/*" capture="environment" data-a="photo" hidden></label>
          <button data-a="del" class="ghost danger" aria-label="מחיקה">מחיקה</button>
        </div></li>`;
    }).join('')}</ul>` : '<p class="muted">אין משימות. אפשר ליצור משימה מכאן, מכרטיס של רכיב או מהתראה.</p>'}`;
  t.querySelector('#newTask').onclick = () => taskForm({ kind: 'task' });
  t.querySelector('#subsBtn').onclick = subsForm;
  t.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { t.dataset.filter = b.dataset.f; renderTasks(); });
  t.querySelectorAll('.task').forEach(li => {
    const x = P.tasks.find(k => k.id === li.dataset.id);
    li.querySelector('[data-a=status]').onchange = e => { x.status = e.target.value; x.log = [...(x.log || []), [new Date().toISOString(), e.target.value]]; persist(); renderTasks(); };
    const sh = li.querySelector('[data-a=show]');
    if (sh) sh.onclick = () => { const el = P.elements.find(e => e.id === x.elementId); if ((lods[el.layer] || 0) < el.lod) { lods[el.layer] = el.lod; viewer.set({ lods }); renderLayers(); } selectElement(x.elementId); viewer.focus([x.elementId]); };
    li.querySelector('[data-a=photo]').onchange = async e => { const f = e.target.files[0]; if (!f) return; (x.photos ||= []).push(await store.shrinkImage(f)); persist(); renderTasks(); };
    li.querySelector('[data-a=del]').onclick = () => { if (confirm('למחוק את המשימה?')) { P.tasks = P.tasks.filter(k => k !== x); persist(); renderTasks(); renderCard(); } };
    li.querySelectorAll('[data-big]').forEach(img => img.onclick = () => {
      $('#modalBody').innerHTML = `<div class="mhead"><h3>${esc(x.title)}</h3><button class="x" aria-label="סגירה">×</button></div><img class="big" src="${img.src}" alt="">`;
      $('#modalBody .x').onclick = () => $('#modal').close();
      $('#modal').showModal();
    });
  });
}

function taskForm(pre = {}) {
  const el = pre.elementId && P.elements.find(e => e.id === pre.elementId);
  const b = $('#modalBody');
  b.innerHTML = `
    <div class="mhead"><h3>${pre.kind === 'rfi' ? 'בקשת הבהרה או שינוי למתכנן' : 'משימה חדשה'}</h3><button class="x" aria-label="סגירה">×</button></div>
    <form id="tf" class="form">
      <label>סוג <select name="kind">${Object.entries(KINDS).map(([k, n]) => `<option value="${k}" ${k === (pre.kind || 'task') ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      <label>כותרת <input name="title" required value="${esc(pre.title || '')}"></label>
      <label>למי <select name="subId"><option value="">${pre.kind === 'rfi' ? 'מתכנן (לכתוב למטה)' : 'לבחור קבלן'}</option>${P.subs.map(s => `<option value="${s.id}">${esc(s.name)} (${esc(TRADE_BY_ID[s.tradeId]?.name || s.trade || '')})</option>`).join('')}</select></label>
      <label>או שם המתכנן או האחראי <input name="assignee" value="${esc(pre.assignee || '')}"></label>
      <label>תאריך יעד <input name="due" type="date"></label>
      <label>פירוט <textarea name="notes" rows="4">${esc(pre.notes || '')}</textarea></label>
      ${el ? `<p class="muted">מקושר לרכיב: ${esc(el.name)}</p>` : ''}
      <label>תמונות <input name="photos" type="file" accept="image/*" capture="environment" multiple></label>
      <div class="actions"><button type="submit">שמירה</button></div>
    </form>`;
  b.querySelector('.x').onclick = () => $('#modal').close();
  b.querySelector('#tf').onsubmit = async ev => {
    ev.preventDefault();
    const f = new FormData(ev.target);
    const photos = [];
    for (const file of ev.target.photos.files) photos.push(await store.shrinkImage(file));
    P.tasks.push({ id: store.uid('t'), kind: f.get('kind'), title: f.get('title'), subId: f.get('subId') || null, assignee: f.get('assignee'),
      due: f.get('due'), notes: f.get('notes'), elementId: pre.elementId || null, issueId: pre.issueId || null, photos,
      status: 'פתוח', created: new Date().toISOString() });
    persist(); $('#modal').close(); renderTasks(); renderCard();
    document.querySelector('[data-tab=tasks]').click();
  };
  $('#modal').showModal();
}

function subsForm() {
  const b = $('#modalBody');
  const draw = () => {
    b.innerHTML = `
      <div class="mhead"><h3>קבלני משנה</h3><button class="x" aria-label="סגירה">×</button></div>
      <p class="hint">הטלפונים משמשים לשליחה ב-WhatsApp, ונשמרים רק במכשיר הזה.</p>
      <label class="form">הטלפון שלך (לשם יחזרו הודעות "סיימתי" מהקבלנים) <input id="mgrPhone" value="${esc(P.managerPhone || '')}" inputmode="tel" dir="ltr" placeholder="050-0000000"></label>
      <ul class="subs">${P.subs.map(s => `<li><b>${esc(s.name)}</b>, ${esc(TRADE_BY_ID[s.tradeId]?.name || s.trade || 'בלי תחום')}
        <input class="phone" data-phone="${s.id}" value="${esc(s.phone || '')}" placeholder="טלפון" inputmode="tel" dir="ltr" aria-label="טלפון של ${esc(s.name)}">
        ${s.tradeId ? `<a class="btn ghost mini-btn" data-page="${s.id}" target="_blank" rel="noopener">דף לקבלן</a>` : ''}
        <button class="ghost danger" data-del="${s.id}">הסרה</button></li>`).join('')}</ul>
      <p class="hint">"דף לקבלן" פותח WhatsApp עם קישור לדף שלו: המשימות, הקומות, הגיליונות העדכניים וכפתור "סיימתי". הדף הוא תמונת מצב של היום: הוא לא מתעדכן לבד, ו"סיימתי" חוזר אליך כהודעת WhatsApp. כדי לעדכן, שולחים קישור חדש.</p>
      <form id="sf" class="form inline">
        <input name="name" placeholder="שם הקבלן" required>
        <select name="tradeId" required aria-label="תחום"><option value="">תחום</option>${activeTrades().map(t => `<option value="${t.id}">${esc(t.name)}</option>`).join('')}</select>
        <input name="phone" placeholder="טלפון" inputmode="tel" dir="ltr"><button type="submit">הוספה</button>
      </form>`;
    b.querySelector('.x').onclick = () => { $('#modal').close(); renderTasks(); renderTrades(); };
    b.querySelectorAll('[data-del]').forEach(x => x.onclick = () => { P.subs = P.subs.filter(s => s.id !== x.dataset.del); persist(); draw(); });
    b.querySelectorAll('[data-phone]').forEach(x => x.onchange = () => { P.subs.find(s => s.id === x.dataset.phone).phone = x.value.trim(); persist(); draw(); });
    b.querySelector('#mgrPhone').onchange = e => { P.managerPhone = e.target.value.trim(); persist(); draw(); };
    b.querySelectorAll('[data-page]').forEach(async a => {
      const sub = P.subs.find(s => s.id === a.dataset.page);
      const url = await contractorLink(sub);
      a.href = waLink(sub.phone, `שלום ${sub.name}, זה הדף שלך בפרויקט ${P.name} (מצב ליום ${new Date().toLocaleDateString('he-IL')}):
${url}`);
    });
    b.querySelector('#sf').onsubmit = e => {
      e.preventDefault(); const f = new FormData(e.target);
      const tradeId = f.get('tradeId');
      P.subs.push({ id: store.uid('s'), name: f.get('name'), tradeId, trade: TRADE_BY_ID[tradeId]?.name || '', phone: f.get('phone') });
      persist(); draw();
    };
  };
  draw();
  $('#modal').showModal();
}

// ---------------- plans ----------------
async function renderPlans() {
  const t = $('#tab-plans');
  const byNo = {};
  for (const s of P.sheets) (byNo[s.no || s.fileName] ||= []).push(s);
  t.innerHTML = `
    <div class="row"><label class="btn">העלאת תוכניות (PDF)<input type="file" id="pdfIn" accept="application/pdf" multiple hidden></label>
      <button id="trySamples" class="ghost">לנסות עם תוכניות לדוגמה</button></div>
    <p class="hint">התוכניות נשמרות ונקראות רק במכשיר הזה. התוכנה מזהה מספר גיליון, מקצוע וגרסה. "בניית מודל" קוראת את קווי השרטוט ומציעה קירות, עמודים, פתחים וצירים, ואתה מאשר לפני הבנייה. עובד על PDF שיוצא מתוכנת שרטוט, לא על סריקה.</p>
    <div id="pdfStatus"></div>
    <div id="pfile"></div>
    <div id="missing" class="missing"></div>
    <table class="sheets"><thead><tr><th>גיליון</th><th>שם</th><th>מקצוע</th><th>גרסה</th><th>מצב</th><th></th></tr></thead><tbody>
    ${Object.values(byNo).flatMap(group => group.map(s => {
      const latest = group.every(o => o === s || (o.date || '') <= (s.date || ''));
      const state = s.notApplied ? '<span class="tag warn">גרסה חדשה, לא במודל</span>' : s.uploaded ? (s.applied ? '<span class="tag">במודל</span>' : '<span class="tag">הועלה</span>') : latest ? '<span class="tag">במודל</span>' : '<span class="tag old">ישנה</span>';
      return `<tr data-sheet="${s.id}" class="${s.fileId ? 'clickable' : ''}"><td dir="ltr">${esc(s.no || '?')}</td><td>${esc(s.title || s.fileName)}${s.scanned ? ' <span class="tag warn">סרוק</span>' : ''}</td><td><select class="disc-sel" data-disc="${s.id}" aria-label="מקצוע של ${esc(s.no || s.title)}">${DISC_NAMES.map(d => `<option ${d === s.disc ? 'selected' : ''}>${d}</option>`).join('')}${s.disc && !DISC_NAMES.includes(s.disc) ? `<option selected>${esc(s.disc)}</option>` : ''}${!s.disc ? '<option selected value="">?</option>' : ''}</select></td><td>${esc(s.rev || '?')}</td><td>${state}${group.length > 1 && latest ? `<button class="ghost mini-btn notice" data-notice="${s.id}" title="הודעה לקבלנים שהגיליון שלהם עודכן">הודעה לקבלנים</button>` : ''}</td><td>${s.fileId && !s.scanned ? `<button class="ghost mini-btn" data-build="${s.id}">בניית מודל</button> <button class="ghost mini-btn" data-read="${s.id}" title="רשימת דלתות וחלונות, מפלסים, הערות כלליות">קריאת נתונים</button>${s.dataRead ? `<div class="mini">נקרא: ${esc(s.dataRead)}</div>` : ''}` : ''}</td></tr>`;
    })).join('')}</tbody></table>`;
  t.querySelector('#pdfIn').onchange = e => addPlanFiles([...e.target.files]);
  t.querySelector('#trySamples').onclick = async () => {
    if (P.demo) {
      const p = emptyProject('פרויקט לדוגמה מתוכניות PDF');
      await store.saveProject(p);
      await loadProject(p.id);
      document.querySelector('[data-tab=plans]').click();
    }
    const files = [];
    for (const n of ['G-001_sheet_index.pdf', 'L-001_site_levels.pdf', 'S-101_foundation.pdf', 'A-101_typical_floor.pdf', 'S-201_columns.pdf', 'A-501_door_window_schedule.pdf', 'A-301_section.pdf', 'S-001_general_notes.pdf', 'SP-01_specification.pdf']) {
      const blob = await (await fetch('samples/' + n)).blob();
      files.push(new File([blob], n, { type: 'application/pdf' }));
    }
    await addPlanFiles(files);
  };
  async function addPlanFiles(list) {
    const st = t.querySelector('#pdfStatus');
    for (const file of list) {
      st.textContent = `קורא את ${file.name}...`;
      try {
        const info = await readPlan(file);
        const fileId = store.uid('f');
        await store.saveFile({ id: fileId, projectId: P.id, name: file.name, blob: file });
        const prev = P.sheets.filter(s => s.no && s.no === info.no);
        const newer = prev.length && info.rev && !prev.some(s => s.rev === info.rev);
        P.sheets.push({ id: store.uid('sh'), no: info.no, title: file.name.replace(/\.pdf$/i, ''), fileName: file.name, disc: info.disc, rev: info.rev,
          date: new Date().toISOString().slice(0, 10), uploaded: true, fileId, pages: info.pages, scanned: !info.hasText, notApplied: !!newer });
      } catch (err) {
        st.textContent = `לא הצלחתי לקרוא את ${file.name}: ${err.message}`;
        continue;
      }
    }
    persist(); rerunChecks(); renderPlans();
  }
  t.querySelectorAll('tr.clickable').forEach(tr => tr.onclick = e => { if (!e.target.closest('button, select')) showSheet(P.sheets.find(s => s.id === tr.dataset.sheet)); });
  t.querySelectorAll('[data-disc]').forEach(sel => sel.onchange = () => {
    const sh = P.sheets.find(s => s.id === sel.dataset.disc);
    sh.disc = sel.value; sh.discByUser = true; persist(); renderPlans();
  });
  renderProjectFile(t.querySelector('#pfile'));
  t.querySelectorAll('[data-notice]').forEach(b => b.onclick = () => {
    const sh = P.sheets.find(x => x.id === b.dataset.notice);
    const prev = P.sheets.filter(x => x !== sh && x.no === sh.no).map(x => x.rev).filter(Boolean).pop();
    changeNotice(sh, prev);
  });
  t.querySelectorAll('[data-build]').forEach(b => b.onclick = () => reviewSheet(P.sheets.find(s => s.id === b.dataset.build)));
  t.querySelectorAll('[data-read]').forEach(b => b.onclick = () => readSheetData(P.sheets.find(s => s.id === b.dataset.read)));
  const miss = missingInfo(P);
  const mbox = t.querySelector('#missing');
  if (mbox) mbox.innerHTML = miss.length ? `<h4>מה חסר כדי לדעת</h4><ul>${miss.map(m => `<li><b>${esc(m.title)}</b>${m.count ? ` (${m.count} רכיבים)` : ''}<div>להעלות: ${esc(m.need)}</div><div class="muted">משפיע על: ${esc(m.impact)}</div></li>`).join('')}</ul>` : '';
}

const DISC_NAMES = ['כללי', 'אדריכלות', 'עיצוב פנים', 'קונסטרוקציה', 'חשמל', 'אינסטלציה', 'מיזוג אוויר', 'כיבוי אש', 'בטיחות', 'פיתוח', 'מפרט'];
const NEED_ORDER = { yes: 0, often: 1, maybe: 2 };

// The project file: what this type of project usually has, and what arrived (the architects' recommendation).
function renderProjectFile(box) {
  if (!box) return;
  const prof = profileOf(P);
  const fs = fileStatus(P, prof);
  const counts = TYPE_COUNTS[prof.id];
  const exp = fs.items.filter(i => i.need !== 'maybe');
  const here = exp.filter(i => i.status === 'uploaded').length;
  const idx = fs.index;
  const missIdx = idx.filter(r => !r.uploaded);
  const revDiff = idx.filter(r => r.revDiff);
  const groups = [...new Set(fs.items.map(i => i.group))];
  const mark = i => i.status === 'uploaded' ? '<span class="pf-st up" aria-label="הועלה">✓</span>' : i.status === 'listed' ? '<span class="pf-st listed" aria-label="ברשימה, לא הועלה">◐</span>' : `<span class="pf-st ${i.need === 'maybe' ? 'maybe' : 'miss'}" aria-label="${i.need === 'maybe' ? 'תלוי בפרויקט' : 'חסר'}">○</span>`;
  box.innerHTML = `<section class="pfile">
    <h4>תיק הפרויקט: ${esc(prof.name)}</h4>
    ${idx.length ? `<p>לפי <b>רשימת הגיליונות</b> (${esc(P.sheetIndex.source)}): ${idx.length} גיליונות, ${idx.length - missIdx.length} הועלו${missIdx.length ? `, <b>חסרים ${missIdx.length}</b>` : ''}.</p>
      ${missIdx.length ? `<ul class="pf-miss">${missIdx.map(r => `<li><span dir="ltr">${esc(r.no)}</span> ${esc(r.title)}${r.rev ? `, גרסה ${esc(r.rev)}` : ''}</li>`).join('')}</ul>` : ''}
      ${revDiff.length ? `<p class="warn-text">גרסה שונה מהרשימה: ${revDiff.map(r => `<span dir="ltr">${esc(r.no)}</span> (ברשימה ${esc(r.rev)}, הועלתה ${esc(r.revs.join(', '))})`).join('; ')}</p>` : ''}
      ${fs.extra.length ? `<p class="muted">הועלו ואינם ברשימה: ${fs.extra.map(s => `<span dir="ltr">${esc(s.no)}</span>`).join(', ')}. אולי הרשימה ישנה.</p>` : ''}`
    : `<p class="hint">כדאי להעלות קודם את <b>רשימת הגיליונות</b> (בדרך כלל בגיליון הראשון) וללחוץ עליה "קריאת נתונים". כך התוכנה יודעת מה אמור להגיע ומה חסר. עד אז ההשוואה היא לתבנית של ${esc(prof.name)}.</p>`}
    <details ${idx.length ? '' : 'open'}><summary>תוכניות ויועצים שבדרך כלל יש ב${esc(prof.name)}: ${here} מתוך ${exp.length} הגיעו</summary>
      <p class="muted">בדרך כלל ${counts?.[0] || '?'} יועצים ו-${counts?.[1] || '?'} קבלני משנה. זו הערכה של האדריכלים בקבוצת החשיבה, לא תקן, והיא משתנה לפי גודל הפרויקט.</p>
      ${groups.map(g => `<div class="pf-group"><b>${esc(g)}</b><ul>${fs.items.filter(i => i.group === g).sort((a, c) => NEED_ORDER[a.need] - NEED_ORDER[c.need]).map(i =>
        `<li>${mark(i)}<span>${esc(i.name)}${i.need !== 'yes' ? ` <small>(${NEED_NAME[i.need]})</small>` : ''}${i.have.length ? ` <small dir="ltr">${esc([...new Set(i.have.map(s => s.no || s.title))].slice(0, 3).join(', '))}</small>` : i.status === 'listed' ? ' <small>ברשימה, לא הועלה</small>' : ''}</span></li>`).join('')}</ul></div>`).join('')}
    </details>
  </section>`;
}

// ---------------- build a model from a plan ----------------
function emptyProject(name, buildingType = 'saturated') {
  return { id: store.uid('p'), name, buildingType, demo: false, created: new Date().toISOString(), axes: { x: [], z: [] },
    levels: [{ i: 0, name: 'קומת קרקע', elev: 0 }], notes: {}, sheets: [], elements: [], subs: [], tasks: [], dismissed: {}, checklists: {} };
}

async function reviewSheet(sheet) {
  const f = await store.getFile(sheet.fileId);
  if (!f) return;
  const b = $('#modalBody');
  const title = `בניית מודל מגיליון ${esc(sheet.no || sheet.title)}`;
  b.innerHTML = `<div class="mhead"><h3>${title}</h3><button class="x" aria-label="סגירה">×</button></div><p class="hint">קורא את קווי השרטוט...</p>`;
  b.querySelector('.x').onclick = () => $('#modal').close();
  $('#modal').showModal();
  const prof = profileOf(P);
  let page = sheet.buildPage || 1, v, found, scaleN, det, crop = sheet.crop || null, viewport;
  const existing = !P.demo && P.elements.length && P.axes?.x?.length ? P.axes : null;
  const isStruct = sheet.disc === 'קונסטרוקציה';
  const load = async () => {
    v = await extract(f.blob, page);
    found = findScale(v.texts);
    scaleN = found || 100;
  };
  const redetect = () => { const cv = cropTo(v, crop); cv.crop = crop; det = detect(cv, scaleN); };
  try { await load(); } catch (err) { b.querySelector('.hint').textContent = 'לא הצלחתי לקרוא את הקובץ: ' + err.message; return; }
  b.innerHTML = `
    <div class="mhead"><h3>${title}</h3><button class="x" aria-label="סגירה">×</button></div>
    <div class="build-grid">
      <label>עמוד <input id="bPage" type="number" min="1" max="${v.pages}" value="${page}"><small>מתוך ${v.pages}</small></label>
      <label>קנה מידה 1:<input id="bScale" type="number" min="10" max="1000" value="${scaleN}" inputmode="numeric"><small id="bScaleNote"></small></label>
      <label>מקצוע <select id="bDisc"><option ${isStruct ? '' : 'selected'}>אדריכלות</option><option ${isStruct ? 'selected' : ''}>קונסטרוקציה</option></select></label>
      <label>קומות זהות <input id="bFloors" type="number" min="1" max="60" value="${!P.demo && P.elements.length ? Math.max(1, P.levels.length - 1) : prof.floors}"></label>
      <label>גובה קומה (מ') <input id="bFh" type="number" step="0.05" min="2.2" max="12" value="${prof.fh.toFixed(2)}"></label>
      <label>עובי תקרה (מ') <input id="bSlab" type="number" step="0.01" min="0.1" max="0.6" value="0.20"></label>
    </div>
    <p id="bSum" class="summary"></p>
    <p class="hint">גרירה על התוכנית מסמנת את אזור התוכנית הראשית, כדי שפרטים, חזיתות וטבלת הכותרת לא ייקראו כקירות. לחיצה על פריט מבטלת אותו או מחזירה אותו. כחול: קירות. אדום: עמודים. צהוב: פתחים. מקווקו: צירים.${existing ? ' הגיליון ייושר למודל הקיים לפי שמות הצירים.' : ''}${P.demo ? ' הפרויקט הנוכחי הוא בניין לדוגמה, ולכן ייפתח פרויקט חדש מהגיליון.' : ''}</p>
    <div class="row"><button id="bClearCrop" class="ghost mini-btn">כל הגיליון</button></div>
    <div class="pdfwrap review"><canvas id="bPdf"></canvas><canvas id="bOver"></canvas></div>
    <div class="actions"><button id="bGo" class="accent">בנייה בתלת-ממד</button><button id="bCancel" class="ghost">ביטול</button></div>`;
  b.querySelector('.x').onclick = b.querySelector('#bCancel').onclick = () => $('#modal').close();
  const pdfC = b.querySelector('#bPdf'), over = b.querySelector('#bOver');
  const vpt = (x, y) => viewport.convertToViewportPoint(x, y);
  const box = (p, q) => [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.abs(q[0] - p[0]), Math.abs(q[1] - p[1])];
  const rectOf = (vertical, c, a, bb, th) => {
    const half = th / det.k / 2;
    return vertical ? box(vpt(c - half, a), vpt(c + half, bb)) : box(vpt(a, c - half), vpt(bb, c + half));
  };
  const items = () => [
    ...det.walls.map(w => ({ o: w, r: rectOf(w.vertical, w.c, w.a, w.b, w.th), color: '23,105,224' })),
    ...det.openings.map(o => ({ o, r: rectOf(o.vertical, o.c, o.a, o.b, Math.max(o.th, 0.25)), color: '230,150,0' })),
    ...det.columns.map(c => ({ o: c, r: box(vpt(c.x0, c.y0), vpt(c.x1, c.y1)), color: '217,45,32' })),
  ];
  let drag = null;
  const draw = () => {
    const g = over.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    g.clearRect(0, 0, over.width, over.height);
    if (crop) {
      const [x, y, w, h] = box(vpt(crop.x0, crop.y0), vpt(crop.x1, crop.y1));
      g.fillStyle = 'rgba(15,42,68,.35)';
      g.fillRect(0, 0, over.width, y); g.fillRect(0, y + h, over.width, over.height - y - h);
      g.fillRect(0, y, x, h); g.fillRect(x + w, y, over.width - x - w, h);
      g.strokeStyle = '#ffc21a'; g.lineWidth = 2 * dpr; g.strokeRect(x, y, w, h);
    }
    g.setLineDash([8 * dpr, 6 * dpr]); g.strokeStyle = 'rgba(15,42,68,.7)'; g.lineWidth = 1.5 * dpr;
    const ext = crop || { x0: 0, y0: 0, x1: v.size[0], y1: v.size[1] };
    for (const a of det.axes.x) { const p = vpt(a.pos, ext.y0), q = vpt(a.pos, ext.y1); g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); g.stroke(); }
    for (const a of det.axes.z) { const p = vpt(ext.x0, a.pos), q = vpt(ext.x1, a.pos); g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); g.stroke(); }
    g.setLineDash([]);
    for (const it of items()) {
      const [x, y, w, h] = it.r;
      g.fillStyle = `rgba(${it.color},${it.o.on ? 0.45 : 0.06})`;
      g.strokeStyle = `rgba(${it.color},${it.o.on ? 1 : 0.3})`;
      g.lineWidth = 1.2 * dpr;
      g.fillRect(x, y, Math.max(w, 2), Math.max(h, 2)); g.strokeRect(x, y, Math.max(w, 2), Math.max(h, 2));
    }
    if (drag?.now) {
      g.strokeStyle = '#ffc21a'; g.lineWidth = 2 * dpr; g.setLineDash([6 * dpr, 4 * dpr]);
      g.strokeRect(drag.x, drag.y, drag.now[0] - drag.x, drag.now[1] - drag.y); g.setLineDash([]);
    }
    const on = a => a.filter(x => x.on).length;
    const axTxt = det.axes.x.length || det.axes.z.length ? ` (${det.axes.x.map(a => a.name).join(', ')} / ${det.axes.z.map(a => a.name).join(', ')})` : '';
    b.querySelector('#bSum').innerHTML = `נמצאו <b>${on(det.walls)}</b> קירות, <b>${on(det.columns)}</b> עמודים, <b>${on(det.openings)}</b> פתחים ו-<b>${det.axes.x.length + det.axes.z.length}</b> צירים${axTxt}.`;
    const note = b.querySelector('#bScaleNote');
    note.textContent = found ? 'נמצא בגיליון' : 'לא נמצא בגיליון. חובה לבדוק';
    note.className = found ? '' : 'warn-text';
  };
  const showPage = async () => {
    ({ viewport } = await renderPage(f.blob, page, pdfC, Math.min(1400, innerWidth - 80)));
    over.width = pdfC.width; over.height = pdfC.height; over.style.width = pdfC.style.width;
    b.querySelector('#bScale').value = scaleN;
    redetect(); draw();
  };
  await showPage();
  const toPx = e => { const r = over.getBoundingClientRect(); return [(e.clientX - r.left) * over.width / r.width, (e.clientY - r.top) * over.height / r.height]; };
  over.onpointerdown = e => { const [x, y] = toPx(e); drag = { x, y }; over.setPointerCapture(e.pointerId); };
  over.onpointermove = e => { if (drag) { drag.now = toPx(e); draw(); } };
  over.onpointerup = e => {
    const [px, py] = toPx(e);
    const d = drag; drag = null;
    if (d && Math.hypot(px - d.x, py - d.y) > 12) {
      const p = viewport.convertToPdfPoint(d.x, d.y), q = viewport.convertToPdfPoint(px, py);
      crop = { x0: Math.min(p[0], q[0]), y0: Math.min(p[1], q[1]), x1: Math.max(p[0], q[0]), y1: Math.max(p[1], q[1]) };
      redetect(); draw(); return;
    }
    const pad = 4 * (window.devicePixelRatio || 1);
    const hitIt = items().reverse().find(({ r: [x, y, w, h] }) => px >= x - pad && px <= x + w + pad && py >= y - pad && py <= y + h + pad);
    if (hitIt) { hitIt.o.on = !hitIt.o.on; }
    draw();
  };
  b.querySelector('#bClearCrop').onclick = () => { crop = null; redetect(); draw(); };
  b.querySelector('#bPage').onchange = async e => {
    page = Math.min(v.pages, Math.max(1, +e.target.value || 1)); crop = null;
    b.querySelector('#bSum').textContent = 'קורא את העמוד...';
    await load(); await showPage();
  };
  b.querySelector('#bScale').onchange = e => { scaleN = +e.target.value || 100; redetect(); draw(); };
  b.querySelector('#bGo').onclick = async () => {
    const floors = Math.max(1, +b.querySelector('#bFloors').value || 1), fh = +b.querySelector('#bFh').value || 3, slab = +b.querySelector('#bSlab').value || 0.2;
    const disc = b.querySelector('#bDisc').value;
    if (P.demo) {
      const p = emptyProject(sheet.title || sheet.no || 'פרויקט מתוכנית', P.buildingType);
      const nf = store.uid('f');
      await store.saveFile({ id: nf, projectId: p.id, name: f.name, blob: f.blob });
      sheet = { ...sheet, id: store.uid('sh'), fileId: nf, notApplied: false };
      p.sheets.push(sheet);
      await store.saveProject(p);
      P = p;
    }
    const target = P.sheets.find(s => s.id === sheet.id) || sheet;
    const key = target.no || target.id;
    const cv = cropTo(v, crop);
    const labels = cv.texts.filter(t => ROOM_RE.test(t.str)).map(t => ({ name: roomNameOf(t.str), x: t.x + (t.w || 0) / 2, y: t.y }));
    Object.assign(target, { applied: true, disc, scale: scaleN, buildPage: page, crop, det: JSON.parse(JSON.stringify(det)), labels });
    const keepFh = P.data?.levelsSource && P.build;
    P.build = keepFh ? { ...P.build, slab } : { floors, fh, slab };
    rebuildModel();
    await store.saveProject(P);
    $('#modal').close();
    lods = { ...lods, walls: 2, aluminium: 1, doors: 1, metalwork: 1, structure: Math.max(lods.structure || 0, 1), site: 0, foundation: 0 };
    await loadProject(P.id);
    viewer.home();
  };
}


async function showSheet(s) {
  const f = await store.getFile(s.fileId);
  if (!f) return;
  const b = $('#modalBody');
  let page = 1;
  b.innerHTML = `<div class="mhead"><h3>${esc(s.no || '')} ${esc(s.title)}</h3><button class="x" aria-label="סגירה">×</button></div>
    <div class="row"><button id="pp" class="ghost">הקודם</button><span id="pn"></span><button id="pnx" class="ghost">הבא</button></div>
    <div class="pdfwrap"><canvas id="pdfc"></canvas></div>`;
  b.querySelector('.x').onclick = () => $('#modal').close();
  $('#modal').showModal();
  const draw = async () => { const { n } = await renderPage(f.blob, page, b.querySelector('#pdfc'), Math.min(1400, innerWidth - 60)); b.querySelector('#pn').textContent = `עמוד ${page} מתוך ${n}`; s.pages = n; };
  b.querySelector('#pp').onclick = () => { if (page > 1) { page--; draw(); } };
  b.querySelector('#pnx').onclick = () => { if (page < (s.pages || 1)) { page++; draw(); } };
  draw();
}

// ---------------- projects ----------------
$('#projSel').addEventListener('change', e => loadProject(e.target.value));
$('#newProj').addEventListener('click', () => {
  const b = $('#modalBody');
  b.innerHTML = `
    <div class="mhead"><h3>פרויקט חדש</h3><button class="x" aria-label="סגירה">×</button></div>
    <form id="pf" class="form">
      <label>שם הפרויקט <input name="name" required placeholder="למשל: מגדלי הים, בניין B"></label>
      <fieldset class="types"><legend>סוג המבנה</legend>${typeCards('saturated')}</fieldset>
      <fieldset class="choice"><legend>להתחיל מ:</legend>
        <label><input type="radio" name="start" value="empty" checked> פרויקט ריק: אעלה תוכניות PDF ואבנה מהן מודל</label>
        <label><input type="radio" name="start" value="demo"> בניין לדוגמה מהסוג שנבחר</label>
      </fieldset>
      <div class="actions"><button type="submit">יצירה</button></div>
    </form>
    ${P ? `<hr><button id="delProj" class="ghost danger">מחיקת הפרויקט הנוכחי (${esc(P.name)})</button>` : ''}`;
  b.querySelector('.x').onclick = () => $('#modal').close();
  b.querySelector('#pf').onsubmit = async e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const type = fd.get('btype') || 'saturated';
    const p = fd.get('start') === 'demo' ? buildDemoProject(type) : emptyProject(fd.get('name'), type);
    p.name = fd.get('name');
    await store.saveProject(p);
    $('#modal').close();
    await loadProject(p.id);
    if (!p.demo) document.querySelector('[data-tab=plans]').click();
  };
  const del = b.querySelector('#delProj');
  if (del) del.onclick = async () => {
    if (!confirm(`למחוק לצמיתות את "${P.name}" מהמכשיר הזה? אי אפשר לשחזר, אלא אם שמרת אותו לקובץ.`)) return;
    await store.deleteProject(P.id);
    $('#modal').close();
    P = null;
    await boot();
  };
  $('#modal').showModal();
});

$('#exportProj').addEventListener('click', async () => {
  const files = await store.filesOf(P.id);
  const packed = await Promise.all(files.map(f => new Promise(res => {
    const r = new FileReader(); r.onload = () => res({ id: f.id, name: f.name, data: r.result }); r.readAsDataURL(f.blob);
  })));
  const blob = new Blob([JSON.stringify({ format: 'building-atlas-1', project: P, files: packed })], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${P.name.replace(/[\\/:*?"<>|]/g, '_')}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
});

$('#importProj').addEventListener('change', async e => {
  const f = e.target.files[0];
  if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    if (data.format !== 'building-atlas-1') throw new Error('זה לא קובץ פרויקט של אטלס הבניין');
    const p = data.project;
    p.id = store.uid('p');
    for (const file of data.files || []) {
      const blob = await (await fetch(file.data)).blob();
      const id = store.uid('f');
      await store.saveFile({ id, projectId: p.id, name: file.name, blob });
      for (const s of p.sheets || []) if (s.fileId === file.id) s.fileId = id;
    }
    await store.saveProject(p);
    await loadProject(p.id);
  } catch (err) { alert('לא הצלחתי לפתוח את הקובץ: ' + err.message); }
  e.target.value = '';
});

$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') e.target.close(); });

function typeCards(current) {
  return `<div class="type-grid">${BUILDING_TYPES.map(t => `<label class="type-card"><input type="radio" name="btype" value="${t.id}" ${t.id === current ? 'checked' : ''}>
    <b>${esc(t.name)}</b><small>${esc(t.hint)}</small></label>`).join('')}</div>`;
}

function settingsForm() {
  const b = $('#modalBody');
  const th = thresholdsOf(P);
  b.innerHTML = `
    <div class="mhead"><h3>סוג המבנה והגדרות בדיקה</h3><button class="x" aria-label="סגירה">×</button></div>
    <form id="stf" class="form">
      <fieldset class="types"><legend>סוג המבנה</legend>${typeCards(profileOf(P).id)}</fieldset>
      <fieldset class="choice"><legend>ערכים לבדיקה בפרויקט הזה</legend>
        <p class="hint">אלה ערכי התחלה לבדיקה, לא ציטוט של תקן. היועצים של הפרויקט קובעים מה חל עליו. אפשר לשנות כל ערך, או להשאיר ריק כדי לא לבדוק.</p>
        ${Object.entries(THRESHOLD_LABELS).map(([k, [lab, unit]]) => `<label>${esc(lab)} (${unit})<input name="${k}" type="number" step="0.01" min="0" value="${th[k] ?? ''}"></label>`).join('')}
      </fieldset>
      <fieldset class="choice"><legend>ביסוס</legend>
        ${(() => { const F = foundationOf(P, profileOf(P)); return `<p class="hint">עכשיו במודל: <b>${esc(FOUNDATION_TYPES[F.type].short)}</b> (${esc(F.from)}). היועץ והקונסטרוקטור קובעים את הסוג. כאן אפשר לבחור אותו כשאין עדיין תוכנית ביסוס.</p>`; })()}
        <label>סוג הביסוס <select name="ftype"><option value="">לפי התוכניות (ואם אין, לפי סוג המבנה)</option>${['עמוק', 'משולב', 'רדוד'].map(g => `<optgroup label="${g === 'עמוק' ? 'כלונסאות' : g === 'משולב' ? 'משולב' : 'ביסוס רדוד'}">${Object.entries(FOUNDATION_TYPES).filter(([, t]) => t.group === g).map(([k, t]) => `<option value="${k}" ${P.foundationType === k ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</optgroup>`).join('')}</select></label>
        <label>רצפה תלויה על חלל (קרקע תופחת) <select name="susp"><option value="" ${P.suspendedFloor == null ? 'selected' : ''}>לפי התוכניות</option><option value="1" ${P.suspendedFloor === true ? 'selected' : ''}>כן</option><option value="0" ${P.suspendedFloor === false ? 'selected' : ''}>לא</option></select></label>
      </fieldset>
      ${P.demo ? '<p class="hint">בפרויקט לדוגמה, החלפת סוג המבנה בונה מחדש את הבניין לדוגמה. משימות והערות נשמרות.</p>' : ''}
      <div class="actions"><button type="submit">שמירה</button></div>
    </form>`;
  b.querySelector('.x').onclick = () => $('#modal').close();
  b.querySelector('#stf').onsubmit = async e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const type = fd.get('btype');
    const typeChanged = type !== profileOf(P).id;
    P.buildingType = type;
    P.foundationType = fd.get('ftype') || null;
    P.suspendedFloor = fd.get('susp') === '' ? null : fd.get('susp') === '1';
    const defaults = TYPE_BY_ID[type].th;
    P.thresholds = {};
    for (const k of Object.keys(THRESHOLD_LABELS)) {
      const raw = fd.get(k);
      const v = raw === '' ? null : +raw;
      if (typeChanged) continue; // a new type starts from its own values
      if (v !== defaults[k]) P.thresholds[k] = v;
    }
    if (P.demo && typeChanged) {
      const fresh = buildDemoProject(type);
      Object.assign(P, { elements: fresh.elements, levels: fresh.levels, notes: fresh.notes, axes: fresh.axes, name: fresh.name, site: fresh.site, progress: fresh.progress, inspections: fresh.inspections, subs: P.subs.some(s => s.phone) ? P.subs : fresh.subs,
        sheets: [...fresh.sheets, ...P.sheets.filter(s => s.uploaded)], demoVersion: DEMO_VERSION, hidden: [] });
    }
    await store.saveProject(P);
    $('#modal').close();
    await loadProject(P.id);
    viewer.home();
  };
  $('#modal').showModal();
}
$('#typeBtn').addEventListener('click', settingsForm);


// ---------------- rebuild the model from every plan sheet + the data read from other sheets ----------------
function rebuildModel() {
  const built = P.sheets.filter(s => s.applied && s.det);
  if (!built.length) return;
  const order = [...built.filter(s => s.disc !== 'קונסטרוקציה'), ...built.filter(s => s.disc === 'קונסטרוקציה')];
  const b = P.build || { floors: 1, fh: 3, slab: 0.2 };
  const keys = new Set(order.map(s => s.no || s.id));
  let els = P.elements.filter(e => !keys.has(e.src?.sheet));
  let axes = null;
  const roomSrc = [];
  for (const s of order) {
    const res = buildElements(s.det, { ...b, sheet: s.no || s.id, rev: s.rev, disc: s.disc, existingAxes: axes,
      schedule: P.data?.schedule, notes: P.notes, fhSource: P.data?.levelsSource, section: P.data?.section });
    els = els.concat(res.elements);
    axes ||= res.axes;
    if (s.disc !== 'קונסטרוקציה' && s.labels?.length) roomSrc.push({ s, labels: s.labels.map(l => { const [x, z] = res.map(l.x, l.y); return { name: l.name, x, z }; }) });
  }
  // rooms from the names on the plan, closed by the walls; the same plan repeats on every typical floor
  els = els.filter(e => e.layer !== 'rooms' && !(e.layer === 'interior' && e.suggested));
  for (const { s, labels } of roomSrc) for (let i = 0; i < b.floors; i++) {
    const height = (P.data?.section?.ceilingH) || b.fh - (P.data?.section?.slabTotal || b.slab || 0.2);
    const opt = { elev: i * b.fh, floorName: i === 0 ? 'קומת קרקע' : `קומה ${i}`, height, sheet: s.no || s.id, rev: s.rev, conf: 'בינונית: שם החדר מהתוכנית, הגבולות מהקירות' };
    const rooms = detectRooms(els, i, labels);
    roomElements(rooms, i, opt).forEach((e, k) => els.push({ id: `room-${s.no || s.id}-${i}-${k}`, ...e }));
    if (!els.some(e => e.layer === 'interior' && !e.suggested)) furnish(rooms, i, { ...opt, suggested: true, avoid: els.filter(e => e.level === i) }).forEach((e, k) => els.push({ id: `int-${s.no || s.id}-${i}-${k}`, ...e }));
  }
  P.elements = els;
  P.axes = axes || P.axes;
  P.levels = Array.from({ length: b.floors + 1 }, (_, i) => ({ i, name: i === 0 ? 'קומת קרקע' : i === b.floors ? 'גג' : `קומה ${i}`, elev: i * b.fh }));
}

async function readSheetData(sheet) {
  const f = await store.getFile(sheet.fileId);
  if (!f) return;
  const b = $('#modalBody');
  let page = 1, v;
  b.innerHTML = `<div class="mhead"><h3>קריאת נתונים מ${esc(sheet.no || sheet.title)}</h3><button class="x" aria-label="סגירה">×</button></div><p class="hint">קורא...</p>`;
  b.querySelector('.x').onclick = () => $('#modal').close();
  $('#modal').showModal();
  const show = async () => {
    v = await extract(f.blob, page);
    const sched = readSchedule(v.texts), lv = readLevels(v.texts), nt = readNotes(v.texts), sec = readSection(v), specHere = readSpecPage(v.texts), idx = readSheetIndex(v.texts), site = readSiteLevels(v.texts);
    // place the spot heights on the model through the building's axes, when the sheet shows them
    const fnd = readFoundationText(textLines(v.texts));
    const circles = /ביסוס|כלונס|foundation|pile/i.test(`${sheet.title} ${sheet.fileName} ${v.texts.map(t => t.str).join(' ')}`) ? findPileCircles(v) : [];
    let place = null;
    if (site.spots.length || circles.length) {
      const cv = cropTo(v, null); cv.crop = null;
      const det = detect(cv, findScale(v.texts) || sheet.scale || 100);
      if (det.axes.x.length && det.axes.z.length) {
        const ox = det.axes.x[0].pos, oy = det.axes.z[0].pos, k = det.k;
        let dx = 0, dz = 0;
        const ex = P.axes?.x?.find(a => det.axes.x.some(b => b.name === a[0])), ez = P.axes?.z?.find(a => det.axes.z.some(b => b.name === a[0]));
        if (ex) dx = ex[1] - (det.axes.x.find(b => b.name === ex[0]).pos - ox) * k;
        if (ez) dz = ez[1] - (det.axes.z.find(b => b.name === ez[0]).pos - oy) * k;
        place = { f: (x, y) => [(x - ox) * k + dx, (y - oy) * k + dz], k, byName: !!(ex && ez), axes: det.axes.x.length + det.axes.z.length };
      }
    }
    const fmtL = x => `${x >= 0 ? '+' : ''}${x.toFixed(2)}`;
    const marks = Object.values(sched);
    const fh = lv.steps.length ? lv.steps.slice().sort((a, c) => a - c)[Math.floor(lv.steps.length / 2)] : null;
    const floorsN = lv.floors.length >= 2 ? lv.floors.length - 1 : null;
    const fmt = x => `${x >= 0 ? '+' : ''}${x.toFixed(2)}`;
    b.innerHTML = `
      <div class="mhead"><h3>קריאת נתונים מ${esc(sheet.no || sheet.title)}</h3><button class="x" aria-label="סגירה">×</button></div>
      <p class="hint">התוכנה מחפשת בגיליון: רשימת גיליונות, מפלסי קרקע, רשימת דלתות וחלונות, מפלסים, חתך, מפרט והערות כלליות. כל מספר כאן נקרא ישירות מהטקסט שבגיליון.</p>
      <div class="row"><label>עמוד <input id="dPage" type="number" min="1" max="${v.pages}" value="${page}" style="width:80px"></label><span class="muted">מתוך ${v.pages}</span></div>
      <form id="df" class="form">
        ${idx.length ? `<fieldset class="choice"><legend>רשימת גיליונות</legend>
          <p>נמצאו ${idx.length} גיליונות ברשימה.</p>
          <table class="sheets"><thead><tr><th>גיליון</th><th>שם</th><th>גרסה</th></tr></thead><tbody>${idx.slice(0, 60).map(r => `<tr><td dir="ltr">${esc(r.no)}</td><td dir="auto">${esc(r.title)}</td><td>${esc(r.rev || '—')}</td></tr>`).join('')}</tbody></table>
          <label class="inline-check"><input type="checkbox" name="index" checked> להשתמש כרשימת הגיליונות של הפרויקט</label>
        </fieldset>` : ''}
        ${site.spots.length || site.zeroAbs != null ? `<fieldset class="choice"><legend>מפלסי קרקע ופיתוח</legend>
          ${site.zeroAbs != null ? `<p>±0.00 של הבניין = <b dir="ltr">+${site.zeroAbs.toFixed(2)}</b> (גובה מוחלט).</p>` : '<p class="warn-text">לא נמצאה הערה כמו "±0.00 = +48.60". בלעדיה אי אפשר להשוות גבהים מוחלטים לרצפה.</p>'}
          ${site.spots.length ? `<p>נמצאו ${site.spots.filter(x => x.kind === 'design').length} נקודות גובה של קרקע מתוכננת ו-${site.spots.filter(x => x.kind === 'existing').length} של קרקע קיימת: <span dir="ltr">${site.spots.slice(0, 14).map(x => x.rel != null ? fmtL(x.rel) : x.raw).join(', ')}${site.spots.length > 14 ? '…' : ''}</span></p>
            <p class="hint">${place ? `המיקום במודל נקבע לפי צירי הבניין שבגיליון${place.byName ? ', לפי שמות הצירים שכבר במודל' : ''}.` : 'לא נמצאו צירים בגיליון, לכן לנקודות לא יהיה מיקום במודל. הבדיקות ליד הבניין לא ירוצו.'} מספר בלי תווית (EGL, FGL, קרקע קיימת, פיתוח) לא נקרא, כי הוא יכול להיות מידה או גובה צינור.</p>` : ''}
          <label class="inline-check"><input type="checkbox" name="site" checked> להשתמש במפלסי הקרקע</label>
        </fieldset>` : ''}
        ${fnd.type || circles.length || fnd.suspended ? `<fieldset class="choice"><legend>ביסוס</legend>
          <p>${fnd.type ? `סוג: <b>${esc(FOUNDATION_TYPES[fnd.type].short)}</b>` : 'הסוג לא כתוב בגיליון'}${fnd.pileD ? `, קוטר ${Math.round(fnd.pileD * 100)} ס"מ` : ''}${fnd.pileL ? `, אורך ${fnd.pileL} מ'` : ''}${fnd.raftT ? `, עובי רפסודה ${Math.round(fnd.raftT * 100)} ס"מ` : ''}${fnd.suspended ? ', רצפה תלויה על חלל' : ''}.</p>
          ${circles.length ? `<p>נמצאו <b>${circles.length}</b> כלונסאות מצוירים${place ? '' : ', אבל בלי צירים בגיליון אין להם מיקום במודל'}.</p>` : ''}
          <label class="inline-check"><input type="checkbox" name="fnd" checked> לבנות את הביסוס לפי הגיליון</label>
        </fieldset>` : ''}
        <fieldset class="choice"><legend>רשימת דלתות וחלונות</legend>
          ${marks.length ? `<label class="inline-check"><input type="checkbox" name="sched" checked> להשתמש ב-${marks.length} שורות</label>
            <table class="sheets"><thead><tr><th>סימון</th><th>רוחב</th><th>גובה</th><th>אדן</th><th>סוג</th></tr></thead><tbody>
            ${marks.slice(0, 30).map(r => `<tr><td dir="ltr">${esc(r.mark)}</td><td>${r.width ? Math.round(r.width * 100) : '—'}</td><td>${r.height ? Math.round(r.height * 100) : '—'}</td><td>${r.sill != null ? Math.round(r.sill * 100) : '—'}</td><td>${esc(r.type || '')}</td></tr>`).join('')}</tbody></table>`
            : '<p class="muted">לא נמצאה טבלה עם כותרות כמו סימון / רוחב / גובה.</p>'}
        </fieldset>
        <fieldset class="choice"><legend>מפלסים</legend>
          ${lv.floors.length >= 2 ? `<p>נמצאו מפלסי קומות: <span dir="ltr">${lv.floors.map(fmt).join(', ')}</span>. גובה קומה: <b>${fh.toFixed(2)} מ'</b>, ${floorsN} קומות${lv.roof.length ? `, גג/מעקה ב-<span dir="ltr">${lv.roof.map(fmt).join(', ')}</span>` : ''}.</p>
            ${new Set(lv.steps).size > 1 ? `<p class="warn-text">גובה הקומות לא אחיד (${lv.steps.join(', ')}). המודל ישתמש בגובה האמצעי, ויש לבדוק.</p>` : ''}
            <label class="inline-check"><input type="checkbox" name="levels" checked> לעדכן גובה ומספר קומות</label>`
            : `<p class="muted">לא נמצאו לפחות שני מפלסי קומה (כמו ±0.00 ו-+3.20).${lv.raw.length ? ` נמצאו ${lv.raw.length} ערכים בודדים.` : ''}</p>`}
          ${lv.ceilings.length ? `<p>תקרות: <span dir="ltr">${lv.ceilings.map(fmt).join(', ')}</span></p>` : ''}
        </fieldset>
        <fieldset class="choice"><legend>חתך: תקרות, קורות ותקרה תלויה</legend>
          ${sec ? `<p>${[sec.slabTotal ? `תקרה + מילוי: <b>${Math.round(sec.slabTotal * 100)} ס"מ</b>` : '', sec.beamDepth ? `קורה (כולל התקרה): <b>${Math.round(sec.beamDepth * 100)} ס"מ</b>` : '', sec.ceilingH ? `תקרה תלויה בגובה <b>${sec.ceilingH.toFixed(2)} מ'</b> מהרצפה` : ''].filter(Boolean).join(' · ')}</p>
            <p class="hint">נמדד מקווי החתך, כשהגובה מכויל לפי המפלסים הכתובים בו. ${sec.per.length > 1 && new Set(sec.per.map(p => p.slabTotal)).size > 1 ? 'העובי שונה בין הקומות, והמודל משתמש בערך האמצעי.' : ''}</p>
            <label class="inline-check"><input type="checkbox" name="section" checked> לעדכן תקרות, קורות ותקרה תלויה</label>`
            : '<p class="muted">לא נמצאו תקרות בחתך (צריך לפחות שני מפלסים כתובים וקווי תקרה מתחתם).</p>'}
        </fieldset>
        <fieldset class="choice"><legend>מפרט טכני</legend>
          ${specHere.length >= 3 ? `<p>נמצאו ${specHere.length} סעיפים בעמוד הזה (${esc(specHere.slice(0, 3).map(c => c.num).join(', '))}...).</p>
            <label class="inline-check"><input type="checkbox" name="spec" checked> לקרוא את כל ${v.pages} העמודים כמפרט</label>`
            : '<p class="muted">לא נמצאו סעיפים ממוספרים (כמו 02.01).</p>'}
        </fieldset>
        <fieldset class="choice"><legend>הערות כלליות</legend>
          ${Object.keys(nt).length && specHere.length < 3 ? `<p>${Object.entries(nt).map(([k, x]) => `${esc(k)}: <b>${esc(x)}</b>`).join(' · ')}</p><label class="inline-check"><input type="checkbox" name="notes" checked> להשתמש</label>`
            : '<p class="muted">לא נמצאו סוג בטון או כיסוי.</p>'}
        </fieldset>
        <div class="actions"><button type="submit" class="accent" ${fnd.type || circles.length || site.spots.length || site.zeroAbs != null || idx.length || marks.length || lv.floors.length >= 2 || Object.keys(nt).length || sec || specHere.length >= 3 ? '' : 'disabled'}>עדכון המודל</button></div>
      </form>`;
    b.querySelector('.x').onclick = () => $('#modal').close();
    b.querySelector('#dPage').onchange = e => { page = Math.min(v.pages, Math.max(1, +e.target.value || 1)); show(); };
    b.querySelector('#df').onsubmit = async e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      P.data ||= {};
      const used = [];
      if (fd.get('fnd')) {
        const piles = circles.map(c => { const [x, z] = place ? place.f(c.x, c.y) : [null, null]; return { x, z, d: place ? Math.round(c.r * 2 * place.k * 100) / 100 : null }; });
        P.foundationRead = { ...fnd, type: fnd.type || (circles.length ? 'piles' : null), pileD: fnd.pileD || piles.find(p => p.d)?.d || null, source: sheet.no || sheet.title, piles };
        used.push(`ביסוס${circles.length ? ` (${circles.length} כלונסאות)` : ''}`);
      }
      if (fd.get('site')) {
        const zero = site.zeroAbs ?? P.site?.zeroAbs ?? null;
        const spots = site.spots.map((x, i) => {
          const rel = x.rel ?? (x.abs != null && zero != null ? Math.round((x.abs - zero) * 100) / 100 : null);
          const [mx, mz] = place ? place.f(x.x, x.y) : [null, null];
          return { id: `${(sheet.no || 'gs').replace(/\W/g, '')}-${i}`, kind: x.kind, abs: x.abs, rel, x: mx, z: mz, raw: x.raw };
        });
        P.site = { zeroAbs: zero, source: sheet.no || sheet.title, spots };
        used.push(`מפלסי קרקע (${spots.length})`);
      }
      if (fd.get('index')) { P.sheetIndex = { source: sheet.no || sheet.title, rows: idx }; used.push(`רשימת גיליונות (${idx.length})`); }
      if (fd.get('sched')) { P.data.schedule = { ...(P.data.schedule || {}), ...sched }; used.push('רשימה'); }
      if (fd.get('levels') && fh) { P.build = { ...(P.build || { slab: 0.2 }), fh, floors: floorsN }; P.data.levelsSource = sheet.no || sheet.title; used.push('מפלסים'); }
      if (fd.get('notes')) { P.notes = { ...(P.notes || {}), ...nt }; P.notesSheet = sheet.no || sheet.title; used.push('הערות'); }
      if (fd.get('section') && sec) {
        P.data.section = { slabTotal: sec.slabTotal, beamDepth: sec.beamDepth, ceilingH: sec.ceilingH, source: sheet.no || sheet.title };
        if (!P.data.levelsSource && sec.floors.length >= 2) {
          const st = sec.floors.slice(1).map((x, i) => x - sec.floors[i]).sort((a, c) => a - c);
          P.build = { ...(P.build || {}), fh: +st[Math.floor(st.length / 2)].toFixed(2), floors: sec.floors.length - 1 };
          P.data.levelsSource = sheet.no || sheet.title;
        }
        used.push('חתך');
      }
      if (fd.get('spec')) {
        const all = [];
        for (let pg = 1; pg <= v.pages; pg++) { const pv = pg === page ? v : await extract(f.blob, pg); all.push(...readSpecPage(pv.texts).map(c => ({ ...c, page: pg }))); }
        P.spec = all.map(c => ({ num: c.num, title: c.title, text: c.text.slice(0, 1500), page: c.page }));
        P.specSheet = sheet.no || sheet.title;
        P.specConcrete = specConcrete(P.spec);
        used.push(`מפרט (${all.length} סעיפים)`);
      }
      Object.assign(sheet, { dataRead: used.join(', '), dataPage: page });
      rebuildModel();
      await store.saveProject(P);
      $('#modal').close();
      await loadProject(P.id);
      document.querySelector('[data-tab=plans]').click();
    };
  };
  try { await show(); } catch (err) { b.querySelector('.hint').textContent = 'לא הצלחתי לקרוא: ' + err.message; }
}

boot();
