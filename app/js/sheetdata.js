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
    vals.push({ v, kind: CEIL.test(label + s) ? 'ceiling' : ROOF.test(label + s) ? 'roof' : FLOOR.test(label + s) ? 'floor' : 'unknown', label: label.slice(0, 40) });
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
