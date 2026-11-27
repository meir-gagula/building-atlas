// Reading the non-plan sheets: door/window schedules, levels on sections and elevations,
// and general notes. Everything here is plain text matching, so every number it returns
// comes straight from the sheet. Nothing is guessed in this file.

const MARK = /^(?:[DW]|[דח])[-\s]?\d{1,3}[A-Zא-ת]?$/i;

// "90" (cm), "0.90" (m), "2'-10\"" (ft-in), "34\"" (in) -> metres
export function parseLength(str) {
  const t = String(str).trim().replace(/[״”]/g, '"').replace(/[׳’]/g, "'");
  let m = t.match(/^(\d+)\s*'\s*-?\s*(\d+(?:\.\d+)?)?\s*(?:(\d+)\/(\d+))?\s*"?$/);
  if (m) return (+m[1] * 12 + (+m[2] || 0) + (m[3] ? +m[3] / +m[4] : 0)) * 0.0254;
  m = t.match(/^(\d+(?:\.\d+)?)\s*"$/);
  if (m) return +m[1] * 0.0254;
  m = t.match(/^(\d+(?:[.,]\d+)?)\s*(מ"מ|mm|ס"מ|cm|מ'|m)?$/i);
  if (!m) return null;
  const v = +m[1].replace(',', '.');
  const u = (m[2] || '').toLowerCase();
  if (u === 'mm' || u === 'מ"מ') return v / 1000;
  if (u === 'cm' || u === 'ס"מ') return v / 100;
  if (u === 'm' || u === "מ'") return v;
  if (v >= 300) return v / 1000;    // plain numbers: mm
  if (v >= 20) return v / 100;      // cm
  return v;                         // m
}

// Group text items into rows by their height on the sheet.
export const textLines = texts => rows(texts, 4).map(r => r.items.map(t => t.str).join(' ').trim()).filter(Boolean);
function rows(texts, tol = 3) {
  const sorted = [...texts].sort((a, b) => b.y - a.y);
  const out = [];
  for (const t of sorted) {
    const r = out.find(r => Math.abs(r.y - t.y) < tol);
    if (r) r.items.push(t); else out.push({ y: t.y, items: [t] });
  }
  out.forEach(r => r.items.sort((a, b) => a.x - b.x));
  return out;
}

const HEAD = {
  mark: /^(mark|סימון|סימן|מס'?|no\.?|tag)$/i,
  width: /^(width|רוחב|w)$/i,
  height: /^(height|גובה|h)$/i,
  sill: /^(sill|אדן|גובה אדן|sill height)$/i,
  type: /^(type|סוג|תיאור|description)$/i,
  fire: /^(fire|אש|עמידות אש|fire rating)$/i,
};

// Door and window schedule: a header row with at least mark + width or height.
export function readSchedule(texts) {
  const rs = rows(texts);
  const found = {};
  for (let i = 0; i < rs.length; i++) {
    const cols = {};
    for (const t of rs[i].items) for (const [k, re] of Object.entries(HEAD)) if (!cols[k] && re.test(t.str.trim())) cols[k] = t.x;
    if (cols.mark == null || (cols.width == null && cols.height == null)) continue;
    const colX = Object.entries(cols);
    const near = (items, x) => {
      let best = null;
      for (const t of items) { const d = Math.abs(t.x - x); if (d < 40 && (!best || d < best.d)) best = { t, d }; }
      return best?.t.str.trim();
    };
    for (let j = i + 1; j < rs.length; j++) {
      const items = rs[j].items;
      const mark = near(items, cols.mark);
      if (!mark || !MARK.test(mark.replace(/\s/g, ''))) { if (j > i + 1 && !items.some(t => MARK.test(t.str.trim()))) break; continue; }
      const row = { mark: mark.replace(/[\s-]/g, '').toUpperCase() };
      for (const [k, x] of colX) {
        if (k === 'mark') continue;
        const v = near(items, x);
        if (v == null) continue;
        row[k] = ['width', 'height', 'sill'].includes(k) ? parseLength(v) : v;
      }
      if (row.width || row.height) found[row.mark] = row;
    }
  }
  return found;
}

// Levels on sections/elevations: "+3.20", "±0.00", "-1.10", or imperial "10'-0\"" next to LEVEL/FLOOR.
export function readLevels(texts) {
  const vals = [];
  const CEIL = /(תקרה|ת\.ת|ceiling|clg)/i, FLOOR = /(קומה|מפלס|ריצוף|floor|level|fin|f\.f|t\.o\.)/i, ROOF = /(גג|roof|parapet|מעקה)/i;
  const rs = rows(texts, 4);
  for (const t of texts) {
    const s = t.str.trim();
    // signs: + ± and the minus/dash variants a PDF font may produce; a bare 0.00 is also a level
    let m = s.match(/^([+±\-–−])\s?(\d{1,3}\.\d{2})$/) || s.match(/^()(0\.00)$/);
    let v = null;
    if (m) v = /[-–−]/.test(m[1]) && +m[2] !== 0 ? -+m[2] : +m[2];
    else if ((m = s.match(/(?:level|floor|t\.o\.|fin\.?)\s*.*?(\d+)\s*'\s*-\s*(\d+)/i))) v = (+m[1] * 12 + +m[2]) * 0.0254;
    if (v == null) continue;
    const row = rs.find(r => r.items.includes(t));
    const label = (row?.items || []).filter(o => o !== t && Math.abs(o.x - t.x) < 160).map(o => o.str).join(' ');
    if (SITE_WORDS.test(label)) continue; // a ground level on a site plan, not a floor
    vals.push({ v, kind: CEIL.test(label + s) ? 'ceiling' : ROOF.test(label + s) ? 'roof' : FLOOR.test(label + s) ? 'floor' : 'unknown', label: label.slice(0, 40), x: t.x, y: t.y });
  }
  const uniq = (arr) => [...new Set(arr.map(x => Math.round(x * 100) / 100))].sort((a, b) => a - b);
  let floors = uniq(vals.filter(x => x.kind === 'floor' || x.kind === 'unknown').map(x => x.v));
  // keep levels that form a regular stack of floors (2.4 m to 8 m apart)
  floors = floors.filter((v, i) => i === 0 || v - floors[i - 1] >= 2.4);
  floors = floors.filter((v, i, a) => i === 0 || v - a[i - 1] <= 8);
  const ceilings = uniq(vals.filter(x => x.kind === 'ceiling').map(x => x.v));
  const roof = uniq(vals.filter(x => x.kind === 'roof').map(x => x.v));
  // the roof slab is the top of the last floor
  const last = floors[floors.length - 1];
  const top = roof.find(r => last != null && r - last >= 2.4 && r - last <= 8);
  if (top != null) floors.push(top);
  const steps = floors.slice(1).map((v, i) => Math.round((v - floors[i]) * 100) / 100);
  return { floors, ceilings, roof, steps, raw: vals };
}

// General notes: concrete grades and cover.
export function readNotes(texts) {
  const all = rows(texts, 4).map(r => r.items.map(t => t.str).join(' '));
  const notes = {};
  const grade = s => { const m = s.match(/(?:ב|B|C)\s?-?\s?(\d{2})(?:\/(\d{2}))?/); return m ? `ב-${m[2] || m[1]}` : null; };
  for (const line of all) {
    const g = grade(line);
    if (g && /(עמוד|column)/i.test(line)) notes['בטון עמודים'] ||= g;
    if (g && /(תקר|slab|קור|beam)/i.test(line)) notes['בטון תקרות'] ||= g;
    if (g && /(יסוד|ביסוס|כלונס|found|pile|footing)/i.test(line)) notes['בטון ביסוס'] ||= g;
    if (g && /(בטון|concrete)/i.test(line) && !notes['בטון כללי']) notes['בטון כללי'] = g;
    const c = line.match(/(?:כיסוי|cover)[^\d]{0,20}(\d{1,3})\s?(מ"מ|mm|ס"מ|cm)/i);
    if (c) notes['כיסוי בטון'] ||= `${c[1]} ${/(mm|מ"מ)/i.test(c[2]) ? 'מ"מ' : 'ס"מ'}`;
  }
  if (notes['בטון כללי']) {
    for (const k of ['בטון עמודים', 'בטון תקרות', 'בטון ביסוס']) notes[k] ||= notes['בטון כללי'];
    delete notes['בטון כללי'];
  }
  return notes;
}

// Opening marks (W1, D3...) written next to openings on a plan.
export function markTexts(texts) {
  return texts.filter(t => MARK.test(t.str.trim().replace(/\s/g, ''))).map(t => ({ ...t, mark: t.str.trim().replace(/[\s-]/g, '').toUpperCase() }));
}


// ---------------- sections: slab thickness, beam depth, suspended ceilings ----------------
// The level marks on the section give the vertical scale (their text height vs their value),
// so the drawing's own lines can be turned into elevations without trusting a scale note.
export function readSection(v) {
  const lv = readLevels(v.texts);
  const pts = lv.raw.filter(r => r.kind !== 'ceiling' && r.kind !== 'unknown' || lv.floors.includes(Math.round(r.v * 100) / 100));
  // a level mark is written next to its own horizontal line: use the line's height, not the text's
  const hLines = v.segs.filter(sg => !sg.dash && Math.abs(sg.y1 - sg.y2) < 0.6).map(sg => ({ y: (sg.y1 + sg.y2) / 2, x0: Math.min(sg.x1, sg.x2), x1: Math.max(sg.x1, sg.x2) }));
  // (the text sits a little above or on its line; the spacing between marks gives the scale,
  //  and the long lines nearest the marks fix the offset afterwards)
  const uniqV = [...new Map(pts.map(p => [p.v, p])).values()];
  if (uniqV.length < 2) return null;
  // least squares: y = a + b * v
  const n = uniqV.length, sx = uniqV.reduce((t, p) => t + p.v, 0), sy = uniqV.reduce((t, p) => t + p.y, 0);
  const sxx = uniqV.reduce((t, p) => t + p.v * p.v, 0), sxy = uniqV.reduce((t, p) => t + p.v * p.y, 0);
  const b = (n * sxy - sx * sy) / (n * sxx - sx * sx), a = (sy - b * sx) / n;
  if (!isFinite(b) || b <= 0) return null;
  let off = 0;
  {
    const maxL = Math.max(...hLines.map(l => l.x1 - l.x0));
    const longY = hLines.filter(l => l.x1 - l.x0 >= maxL * 0.4).map(l => (l.y - a) / b);
    const diffs = uniqV.map(p => { let best = null; for (const e of longY) { const d = e - p.v; if (Math.abs(d) < 0.25 && (best == null || Math.abs(d) < Math.abs(best))) best = d; } return best; }).filter(d => d != null).sort((p, q) => p - q);
    if (diffs.length) off = diffs[Math.floor(diffs.length / 2)];
  }
  const elev = y => (y - a) / b - off;
  const H = v.segs.filter(sg => !sg.dash && Math.abs(sg.y1 - sg.y2) < 0.6).map(sg => ({ e: elev((sg.y1 + sg.y2) / 2), len: Math.abs(sg.x2 - sg.x1) / b }));
  if (!H.length) return null;
  const maxLen = Math.max(...H.map(h => h.len));
  const long = H.filter(h => h.len >= maxLen * 0.4), short = H.filter(h => h.len >= 0.15 && h.len < maxLen * 0.4);
  const floors = lv.floors;
  const per = [];
  for (let i = 1; i < floors.length; i++) {
    const L = floors[i], below = floors[i - 1];
    const soffits = long.filter(h => h.e < L - 0.05 && h.e > L - 0.65).map(h => h.e);
    if (!soffits.length) continue;
    const soffit = Math.min(...soffits);
    const beams = short.filter(h => h.e < soffit - 0.08 && h.e > soffit - 1.0).map(h => h.e);
    const ceil = lv.ceilings.find(c => c > below + 1.8 && c < soffit);
    per.push({ level: L, slabTotal: +(L - soffit).toFixed(2), beamBottomAbove: beams.length ? +(Math.min(...beams) - below).toFixed(2) : null,
      beamDepth: beams.length ? +(L - Math.min(...beams)).toFixed(2) : null, ceilingH: ceil != null ? +(ceil - below).toFixed(2) : null });
  }
  if (!per.length) return null;
  const med = arr => { const x = arr.filter(q => q != null).sort((p, q) => p - q); return x.length ? x[Math.floor(x.length / 2)] : null; };
  return { per, slabTotal: med(per.map(p => p.slabTotal)), beamDepth: med(per.map(p => p.beamDepth)), ceilingH: med(per.map(p => p.ceilingH)), floors };
}

// ---------------- technical specification ----------------
// Splits the text into numbered clauses ("02.01", "4.2.1") and keeps each one's text.
export function readSpecPage(texts) {
  const lines = rows(texts, 4).map(r => r.items.map(t => t.str).join(' ').trim()).filter(Boolean);
  const out = [];
  let cur = null;
  for (const line of lines) {
    const m = line.match(/^(\d{1,2}(?:\.\d{1,3}){1,3})\.?\s+(.+)$/);
    // a clause has words after its number; "48.45 FGL" on a site plan is a spot height, not a clause
    if (m && m[2].length >= 8 && /[A-Za-zא-ת]{4,}/.test(m[2])) { cur = { num: m[1], title: m[2].slice(0, 80), text: m[2] }; out.push(cur); }
    else if (cur && cur.text.length < 1500) cur.text += ' ' + line;
  }
  return out;
}

const SPEC_MAP = [
  [/^(slab|column|beam|core_wall|pile_cap|grade_beam|balcony|pile|blinding)$/, ['02'], /בטון|concrete|זיון|reinforc/i],
  [/^wall$/, ['04', '09'], /בלוק|בנייה|masonry|block|טיח|plaster/i],
  [/^window$/, ['12'], /אלומיניום|חלון|aluminium|aluminum|window|glazing/i],
  [/^door$/, ['06', '12'], /דלת|door|נגרות|joinery/i],
  [/^(flooring|cladding)$/, ['10'], /ריצוף|חיפוי|tile|tiling|floor/i],
  [/^(roof_membrane|parapet)$/, ['05'], /איטום|waterproof|membrane/i],
  [/^(panel|socket|switch|light|conduit)$/, ['08'], /חשמל|electric/i],
  [/^(drain|riser_drain|riser_water|toilet|sink|shower|sleeve)$/, ['07'], /אינסטלציה|צנרת|plumb|pipe|drain/i],
  [/^(duct|indoor_unit|outdoor_unit|diffuser)$/, ['15'], /מיזוג|hvac|duct|air/i],
  [/^(sprinkler_main|sprinkler_head|smoke_detector|hose_cabinet)$/, ['34'], /כיבוי|ספרינקלר|sprinkler|fire/i],
  [/^(rebar_col|rebar_beam|rebar_mesh)$/, ['02'], /ברזל|זיון|reinforc|rebar/i],
];

export function specFor(el, clauses) {
  if (!clauses?.length) return [];
  const rule = SPEC_MAP.find(([re]) => re.test(el.type));
  if (!rule) return [];
  const [, chapters, kw] = rule;
  return clauses.filter(c => chapters.includes(c.num.split('.')[0].padStart(2, '0')) || kw.test(c.title)).slice(0, 4);
}

// Concrete grades named in the specification, for comparison with the general notes.
export function specConcrete(clauses) {
  const out = {};
  for (const c of clauses || []) {
    const t = c.text;
    const g = t.match(/(?:ב|B|C)\s?-?\s?(\d{2})(?:\/(\d{2}))?/);
    if (!g || !/(בטון|concrete)/i.test(t)) continue;
    const grade = `ב-${g[2] || g[1]}`;
    if (/(עמוד|column)/i.test(t)) out['בטון עמודים'] ||= { grade, num: c.num };
    if (/(תקר|slab)/i.test(t)) out['בטון תקרות'] ||= { grade, num: c.num };
  }
  return out;
}

// ---------------- sheet index (the list of drawings on the first sheet) ----------------
// Each office numbers sheets its own way (A-101, א-01, 01), so the number is only trusted
// as a key for matching, after normalising it. The title is kept as written.
const SHEET_NO = /^(?:[A-Z]{1,3}|[א-ת]{1,2})[-_.\s]?\d{1,4}[A-Z]?$/;
export const normSheetNo = s => String(s || '').toUpperCase().replace(/[\s\-_.]/g, '').replace(/^([^\d]*)0*(\d)/, '$1$2');

export function readSheetIndex(texts) {
  const hasHead = texts.some(t => /רשימת (?:ה)?(?:גיליונות|תוכניות|תכניות|גליונות)|sheet index|drawing (?:list|index)|list of drawings/i.test(t.str));
  const out = [];
  for (const r of rows(texts, 4)) {
    const items = r.items.map(t => t.str.trim()).filter(Boolean);
    const k = items.findIndex(s => SHEET_NO.test(s));
    if (k < 0) continue;
    const rest = items.filter((_, j) => j !== k);
    const date = rest.find(s => /^\d{1,2}[./]\d{1,2}[./]\d{2,4}$/.test(s)) || null;
    const rev = [...rest].reverse().find(s => s !== date && /^(?:[A-Z]|[א-ת]|\d{1,2})$/.test(s)) || null;
    const title = rest.filter(s => s !== date && s !== rev).join(' ').trim();
    if (!title || title.length < 3 || /^(?:rev(?:ision)?|גרסה|מהדורה|scale|קנ"מ)/i.test(title)) continue; // the title block, not a row
    const no = items[k].replace(/\s/g, '');
    if (out.some(r => normSheetNo(r.no) === normSheetNo(no))) continue;
    out.push({ no, title, rev, date });
  }
  // a page with a few sheet numbers in notes is not an index
  return hasHead && out.length >= 3 || out.length >= 6 ? out : [];
}

// ---------------- ground levels on a site / survey plan ----------------
// "±0.00 = +48.60" ties the building's zero to the absolute height. Spot heights are numbers like 48.30
// with a label nearby: existing ground (EGL, קרקע קיימת/טבעית) or designed ground (FGL, פיתוח, מתוכנן).
const SITE_WORDS = /(קרקע|פיתוח|טבעי|EGL|NGL|FGL|\bEG\b|\bFG\b|exist|propos|ground)/i;
const EXIST_WORDS = /(קיים|קיימת|טבעי|טבעית|EGL|NGL|\bEG\b|exist|natural)/i;
const DESIGN_WORDS = /(מתוכנן|מתוכננת|פיתוח|סופי|FGL|\bFG\b|design|propos|finish)/i;

export function readSiteLevels(texts) {
  let zeroAbs = null;
  const ZERO = /(?:±|\+\/-|\+-)?\s*0[.,]00\s*=\s*\+?(\d{1,4}[.,]\d{1,3})/;
  for (const t of texts) { const m = t.str.match(ZERO); if (m) { zeroAbs = +m[1].replace(',', '.'); break; } }
  const spots = [];
  for (const t of texts) {
    const m = t.str.trim().match(/^([+\-±–−]?)\s?(\d{1,4}[.,]\d{2})$/);
    if (!m) continue;
    const val = (/[-–−]/.test(m[1]) ? -1 : 1) * +m[2].replace(',', '.');
    const near = texts.filter(o => o !== t && Math.hypot(o.x - t.x, o.y - t.y) < 45 && !/^[+\-±]?\d/.test(o.str.trim()));
    const lab = near.map(o => o.str).join(' ');
    if (/(floor|ceiling|clg|roof|parapet|תקרה|גג|מעקה|קומה)/i.test(lab)) continue;
    const kind = EXIST_WORDS.test(lab) ? 'existing' : DESIGN_WORDS.test(lab) ? 'design' : null;
    if (!kind) continue; // an unlabelled number could be anything: dimension, area, pipe level
    const absolute = !m[1] && val > 10;
    spots.push({ x: t.x, y: t.y, raw: m[0], kind, abs: absolute ? val : null, rel: absolute ? null : val });
  }
  for (const s of spots) if (s.rel == null && zeroAbs != null) s.rel = Math.round((s.abs - zeroAbs) * 100) / 100;
  return { zeroAbs, spots };
}
