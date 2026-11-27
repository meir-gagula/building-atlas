// From a vector PDF plan to a draft model.
// Reads the real lines and text of the sheet (not a picture of it), finds the scale,
// grid axes, walls, columns and openings. Everything found is a proposal the user confirms.
import { pdfjs } from './plans.js';
import { markTexts } from './sheetdata.js';

const PT_MM = 25.4 / 72; // one PDF point on paper, in mm

const mul = (a, b) => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3],
  a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]];
const ap = (m, x, y) => [x * m[0] + y * m[2] + m[4], x * m[1] + y * m[3] + m[5]];

export async function extract(blob, pageNo = 1) {
  const lib = await pdfjs();
  const { OPS } = lib;
  const doc = await lib.getDocument({ data: await blob.arrayBuffer() }).promise;
  const page = await doc.getPage(pageNo);
  const list = await page.getOperatorList();
  const segs = [], rects = [], curves = [];
  let ctm = [1, 0, 0, 1, 0, 0], dash = false, lw = 1;
  const stack = [];
  for (let i = 0; i < list.fnArray.length; i++) {
    const fn = list.fnArray[i], a = list.argsArray[i];
    if (fn === OPS.save) stack.push([ctm, dash, lw]);
    else if (fn === OPS.restore) { if (stack.length) [ctm, dash, lw] = stack.pop(); }
    else if (fn === OPS.transform) ctm = mul(a, ctm);
    else if (fn === OPS.paintFormXObjectBegin) { stack.push([ctm, dash, lw]); if (a?.[0]) ctm = mul(a[0], ctm); }
    else if (fn === OPS.paintFormXObjectEnd) { if (stack.length) [ctm, dash, lw] = stack.pop(); }
    else if (fn === OPS.setDash) dash = !!(a?.[0]?.length);
    else if (fn === OPS.setLineWidth) lw = a[0];
    else if (fn === OPS.constructPath) {
      const [ops, co] = a;
      let k = 0, cur = null, start = null;
      for (const op of ops) {
        if (op === OPS.moveTo) { cur = ap(ctm, co[k], co[k + 1]); start = cur; k += 2; }
        else if (op === OPS.lineTo) { const p = ap(ctm, co[k], co[k + 1]); k += 2; if (cur) segs.push({ x1: cur[0], y1: cur[1], x2: p[0], y2: p[1], dash, lw }); cur = p; }
        else if (op === OPS.curveTo) { const pts = [cur, ap(ctm, co[k], co[k + 1]), ap(ctm, co[k + 2], co[k + 3]), ap(ctm, co[k + 4], co[k + 5])]; k += 6; curves.push(bbox(pts)); cur = pts[3]; }
        else if (op === OPS.curveTo2 || op === OPS.curveTo3) { const pts = [cur, ap(ctm, co[k], co[k + 1]), ap(ctm, co[k + 2], co[k + 3])]; k += 4; curves.push(bbox(pts)); cur = pts[2]; }
        else if (op === OPS.closePath) { if (cur && start && (cur[0] !== start[0] || cur[1] !== start[1])) segs.push({ x1: cur[0], y1: cur[1], x2: start[0], y2: start[1], dash, lw }); cur = start; }
        else if (op === OPS.rectangle) {
          const [x, y, w, h] = [co[k], co[k + 1], co[k + 2], co[k + 3]]; k += 4;
          const pts = [ap(ctm, x, y), ap(ctm, x + w, y), ap(ctm, x + w, y + h), ap(ctm, x, y + h)];
          rects.push(bbox(pts));
          for (let j = 0; j < 4; j++) segs.push({ x1: pts[j][0], y1: pts[j][1], x2: pts[(j + 1) % 4][0], y2: pts[(j + 1) % 4][1], dash, lw, rect: rects.length - 1 });
        }
      }
    }
  }
  const tc = await page.getTextContent();
  const texts = tc.items.filter(t => t.str?.trim()).map(t => ({ str: t.str.trim(), x: t.transform[4] + (t.width || 0) / 2, y: t.transform[5] + (t.height || Math.abs(t.transform[3])) / 2 }));
  const vp = page.getViewport({ scale: 1 });
  return { segs, rects, curves: curves.filter(Boolean), texts, size: [vp.width, vp.height], pages: doc.numPages };
}

function bbox(pts) {
  if (pts.some(p => !p)) return null;
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
}

// Drawing scale from the sheet's text: metric "1:50" or imperial '1/4" = 1'-0"'.
// When a sheet has several views, the most frequent scale wins.
export function findScale(texts) {
  const votes = {};
  for (const t of texts) {
    let n = null;
    const m = t.str.match(/(?:^|[^\d.])1\s*:\s*(\d{2,4})\b/);
    const im = t.str.match(/(\d+)\s*\/\s*(\d+)\s*(?:"|''|”|in)\s*=\s*1\s*(?:'|’|ft)/i) || t.str.match(/(\d+)\s*(?:"|”)\s*=\s*1\s*(?:'|’)/);
    if (m) n = +m[1];
    else if (im) n = im[2] ? Math.round(12 * (+im[2]) / (+im[1])) : Math.round(12 / (+im[1]));
    if (n && n >= 10 && n <= 1000) votes[n] = (votes[n] || 0) + 1;
  }
  const best = Object.entries(votes).sort((a, b) => b[1] - a[1])[0];
  return best ? +best[0] : null;
}

// Keep only what is inside the chosen area of the sheet (the main plan, not details or title block).
export function cropTo(v, c) {
  if (!c) return v;
  const inP = (x, y) => x >= c.x0 && x <= c.x1 && y >= c.y0 && y <= c.y1;
  const inB = b => b && b.x0 >= c.x0 && b.x1 <= c.x1 && b.y0 >= c.y0 && b.y1 <= c.y1;
  const keepRects = new Map();
  const rects = [];
  v.rects.forEach((r, i) => { if (inB(r)) { keepRects.set(i, rects.length); rects.push(r); } });
  return {
    ...v,
    rects,
    segs: v.segs.filter(s => inP(s.x1, s.y1) && inP(s.x2, s.y2)).map(s => (s.rect != null ? { ...s, rect: keepRects.has(s.rect) ? keepRects.get(s.rect) : null } : s)),
    curves: v.curves.filter(inB),
    texts: v.texts.filter(t => inP(t.x, t.y)),
  };
}

// metres per PDF point at a drawing scale of 1:N
export const metresPerPoint = n => (PT_MM * n) / 1000;

export function detect(v, scaleN) {
  const k = metresPerPoint(scaleN);
  const tol = 0.6; // pt
  const lenM = s => Math.hypot(s.x2 - s.x1, s.y2 - s.y1) * k;
  const H = [], V = [];
  const colRect = new Set();

  // columns: small closed rectangles of column size
  const columns = [];
  v.rects.forEach((r, i) => {
    const w = (r.x1 - r.x0) * k, d = (r.y1 - r.y0) * k;
    if (w >= 0.18 && w <= 1.2 && d >= 0.18 && d <= 1.2) {
      colRect.add(i);
      if (!columns.some(c => Math.abs(c.x0 - r.x0) < tol && Math.abs(c.y0 - r.y0) < tol)) columns.push({ ...r, id: 'c' + columns.length, on: true });
    }
  });

  for (const s of v.segs) {
    if (s.rect != null && colRect.has(s.rect)) continue;
    if (lenM(s) < 0.15) continue;
    if (Math.abs(s.y1 - s.y2) < tol) H.push({ y: (s.y1 + s.y2) / 2, a: Math.min(s.x1, s.x2), b: Math.max(s.x1, s.x2), dash: s.dash, lw: s.lw });
    else if (Math.abs(s.x1 - s.x2) < tol) V.push({ y: (s.x1 + s.x2) / 2, a: Math.min(s.y1, s.y2), b: Math.max(s.y1, s.y2), dash: s.dash, lw: s.lw });
  }

  // grid axes: long lines (dashed, or drawn as many short dashes) with a short label near an end
  const labels = v.texts.filter(t => /^([A-Z]|[א-ת]|\d{1,2}(\.\d)?)$/.test(t.str));
  const axes = { x: [], z: [] };
  const span = Math.max(...(v.crop ? [v.crop.x1 - v.crop.x0, v.crop.y1 - v.crop.y0] : v.size));
  const merged = list => {
    const out = [];
    const byPos = {};
    for (const s of list) (byPos[Math.round(s.y / tol)] ||= []).push(s);
    for (const g of Object.values(byPos)) {
      g.sort((p, q) => p.a - q.a);
      let cur = null;
      for (const s of g) {
        if (cur && s.a - cur.b < 14) { cur.b = Math.max(cur.b, s.b); cur.n++; cur.dash ||= s.dash; }
        else { if (cur) out.push(cur); cur = { ...s, n: 1 }; }
      }
      if (cur) out.push(cur);
    }
    return out.map(m => ({ ...m, dash: m.dash || m.n >= 4 }));
  };
  const pushAxis = (list, s, vertical) => {
    if (s.b - s.a < span * 0.25) return;
    const ends = vertical ? [[s.y, s.a], [s.y, s.b]] : [[s.a, s.y], [s.b, s.y]];
    const lab = labels.find(t => ends.some(([ex, ey]) => Math.hypot(t.x - ex, t.y - ey) < (s.dash ? 40 : 28)));
    if (!lab || list.some(a => Math.abs(a.pos - s.y) < tol * 2)) return;
    list.push({ name: lab.str, pos: s.y });
  };
  merged(V).forEach(s => pushAxis(axes.x, s, true));
  merged(H).forEach(s => pushAxis(axes.z, s, false));
  axes.x.sort((p, q) => p.pos - q.pos);
  axes.z.sort((p, q) => p.pos - q.pos);

  // walls: two parallel solid lines 7-45 cm apart that run together for at least 30 cm
  const walls = [];
  const pair = (list, vertical) => {
    const solid = list.filter(s => !s.dash).sort((p, q) => p.y - q.y);
    for (let i = 0; i < solid.length; i++) {
      const s = solid[i];
      let best = null;
      for (let j = i + 1; j < solid.length; j++) {
        const t = solid[j];
        const gap = (t.y - s.y) * k;
        if (gap < 0.07) continue;
        if (gap > 0.45) break;
        const a = Math.max(s.a, t.a), b = Math.min(s.b, t.b);
        if ((b - a) * k < 0.3) continue;
        if (!best || t.y - s.y < best.t.y - s.y) best = { t, a, b };
      }
      if (!best) continue;
      const c = (s.y + best.t.y) / 2, th = (best.t.y - s.y) * k;
      const dup = walls.find(w => w.vertical === vertical && Math.abs(w.c - c) < tol && best.a < w.b + tol && best.b > w.a - tol);
      if (dup) { dup.a = Math.min(dup.a, best.a); dup.b = Math.max(dup.b, best.b); continue; }
      walls.push({ id: 'w' + walls.length, vertical, c, a: best.a, b: best.b, th, on: true, lw: Math.min(s.lw ?? 1, best.t.lw ?? 1) });
    }
  };
  pair(H, false);
  pair(V, true);
  cleanWalls(walls, v.texts, k);

  // openings: gaps of 60-300 cm between two pieces of the same wall line
  const openings = [];
  const lines = {};
  for (const w of walls.filter(x => x.on)) (lines[`${w.vertical}:${Math.round(w.c * k / 0.08)}`] ||= []).push(w);
  for (const group of Object.values(lines)) {
    group.sort((p, q) => p.a - q.a);
    for (let i = 0; i + 1 < group.length; i++) {
      const g0 = group[i].b, g1 = group[i + 1].a, gm = (g1 - g0) * k;
      if (gm < 0.6 || gm > 3.0) continue;
      const blocked = columns.some(c => (group[i].vertical
        ? c.y0 < g1 && c.y1 > g0 && c.x0 < group[i].c && c.x1 > group[i].c
        : c.x0 < g1 && c.x1 > g0 && c.y0 < group[i].c && c.y1 > group[i].c));
      if (blocked) continue;
      const mid = (g0 + g1) / 2, c = group[i].c;
      // a door swing: an arc about as big as the opening, starting at one side of it
      const near = v.curves.some(b => {
        const size = Math.max(b.x1 - b.x0, b.y1 - b.y0) * k;
        if (size < gm * 0.35 || size > gm * 1.15) return false;
        const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
        const [px, py] = group[i].vertical ? [c, mid] : [mid, c];
        return Math.hypot(cx - px, cy - py) * k < gm * 1.1;
      });
      openings.push({ id: 'o' + openings.length, vertical: group[i].vertical, c, a: g0, b: g1, th: group[i].th,
        kind: near ? 'door' : group[i].th >= 0.2 ? 'window' : 'door', on: true });
    }
  }
  const marks = markTexts(v.texts);
  for (const o of openings) {
    const mid = (o.a + o.b) / 2;
    const [px, py] = o.vertical ? [o.c, mid] : [mid, o.c];
    let best = null;
    for (const t of marks) { const d = Math.hypot(t.x - px, t.y - py) * k; if (d < 2.0 && (!best || d < best.d)) best = { d, t }; }
    if (best) o.mark = best.t.mark;
  }
  return { k, axes, walls, columns, openings };
}

// Real plans draw a wall with several lines (finish layers, studs, insulation) and put
// room tags and labels in small boxes. This merges the layers of one wall into a single
// wall of full thickness, and drops "walls" that are really text boxes.
function cleanWalls(walls, texts, k) {
  const overlap = (p, q) => Math.min(p.b, q.b) - Math.max(p.a, q.a);
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i < walls.length && !changed; i++) for (let j = i + 1; j < walls.length; j++) {
      const p = walls[i], q = walls[j];
      if (p.vertical !== q.vertical) continue;
      const p0 = p.c - p.th / k / 2, p1 = p.c + p.th / k / 2, q0 = q.c - q.th / k / 2, q1 = q.c + q.th / k / 2;
      const gap = Math.max(p0, q0) - Math.min(p1, q1); // negative = bands overlap
      const ov = overlap(p, q);
      if (gap * k > 0.03 || ov * k < 0.25) continue;
      const lo = Math.min(p0, q0), hi = Math.max(p1, q1);
      if ((hi - lo) * k > 0.5) continue;
      // keep the longer extent, union of thickness
      Object.assign(p, { c: (lo + hi) / 2, th: (hi - lo) * k, a: Math.min(p.a, q.a), b: Math.max(p.b, q.b), lw: Math.max(p.lw ?? 1, q.lw ?? 1) });
      walls.splice(j, 1);
      changed = true;
      break;
    }
  }
  for (let i = walls.length - 1; i >= 0; i--) {
    const w = walls[i], half = w.th / k / 2;
    const hasText = texts.some(t => (w.vertical
      ? Math.abs(t.x - w.c) < half && t.y > w.a && t.y < w.b
      : Math.abs(t.y - w.c) < half && t.x > w.a && t.x < w.b));
    if (hasText || (w.b - w.a) * k < 0.3) walls.splice(i, 1);
  }
  walls.forEach((w, i) => { w.id = 'w' + i; });
  // Walls cut by the plan are drawn with the heaviest pen. Thin pairs (dimension lines,
  // furniture, stairs) start switched off when the sheet clearly uses two pen weights.
  const byLw = [...walls].sort((p, q) => (p.lw ?? 1) - (q.lw ?? 1));
  const total = byLw.reduce((t, w) => t + (w.b - w.a), 0);
  let acc = 0, p80 = 1;
  for (const w of byLw) { acc += w.b - w.a; if (acc >= total * 0.8) { p80 = w.lw ?? 1; break; } }
  const minLw = byLw[0]?.lw ?? 1;
  if (p80 >= minLw * 2) walls.forEach(w => { if ((w.lw ?? 1) < p80 * 0.6) w.on = false; });
  // The building is the largest group of walls that touch each other.
  // Stray pieces (dimension lines, details) far from it start switched off.
  const pad = 0.6 / k;
  const bb = w => (w.vertical
    ? { x0: w.c - w.th / k / 2 - pad, x1: w.c + w.th / k / 2 + pad, y0: w.a - pad, y1: w.b + pad }
    : { x0: w.a - pad, x1: w.b + pad, y0: w.c - w.th / k / 2 - pad, y1: w.c + w.th / k / 2 + pad });
  const boxes = walls.map(bb);
  const group = walls.map((_, i) => i);
  const root = i => (group[i] === i ? i : (group[i] = root(group[i])));
  for (let i = 0; i < walls.length; i++) for (let j = i + 1; j < walls.length; j++) {
    if (!walls[i].on || !walls[j].on) continue;
    const p = boxes[i], q = boxes[j];
    if (p.x0 < q.x1 && p.x1 > q.x0 && p.y0 < q.y1 && p.y1 > q.y0) { group[root(i)] = root(j); continue; }
    // two pieces of the same wall line with an opening between them (up to 3.2 m) belong together
    const a = walls[i], b = walls[j];
    if (a.vertical === b.vertical && Math.abs(a.c - b.c) * k < 0.1 && (Math.max(a.a, b.a) - Math.min(a.b, b.b)) * k <= 3.2) group[root(i)] = root(j);
  }
  const len = {};
  walls.forEach((w, i) => { if (w.on) len[root(i)] = (len[root(i)] || 0) + (w.b - w.a); });
  const main = Object.entries(len).sort((p, q) => q[1] - p[1])[0]?.[0];
  walls.forEach((w, i) => { if (String(root(i)) !== main) w.on = false; });
}

// Turn the confirmed detection into model elements.
export function buildElements(det, opts) {
  const { k } = det;
  const { floors, fh, sheet, rev, disc, existingAxes } = opts;
  const sec = opts.section || null;
  const slab = sec?.slabTotal || opts.slab;
  const schedule = opts.schedule || {}, notes = opts.notes || {};
  const fhKnown = opts.fhSource || null; // e.g. 'חתך A-301' when floor heights were read from a section
  // Every value is either read (no mark), inferred (how), or estimated (why + what is needed to know).
  const estH = fhKnown ? null : `גובה הקומה לא נמצא בגיליונות שהועלו, לכן הונח ${fh.toFixed(2)} מ'. כדי לדעת: חתך או חזית עם מפלסים`;
  const infH = fhKnown ? `לפי מפלסים ב${fhKnown}` : null;
  // origin: first axes if any, else the walls' corner
  let ox, oy;
  if (det.axes.x.length && det.axes.z.length) { ox = det.axes.x[0].pos; oy = det.axes.z[0].pos; }
  else {
    const xs = det.walls.flatMap(w => (w.vertical ? [w.c] : [w.a, w.b])), ys = det.walls.flatMap(w => (w.vertical ? [w.a, w.b] : [w.c]));
    ox = Math.min(...xs, 0); oy = Math.min(...ys, 0);
  }
  let dx = 0, dz = 0;
  if (existingAxes) { // align to axes already in the model, by name
    const ex = existingAxes.x.find(a => det.axes.x.some(b => b.name === a[0]));
    const ez = existingAxes.z.find(a => det.axes.z.some(b => b.name === a[0]));
    if (ex) dx = ex[1] - (det.axes.x.find(b => b.name === ex[0]).pos - ox) * k;
    if (ez) dz = ez[1] - (det.axes.z.find(b => b.name === ez[0]).pos - oy) * k;
  }
  const X = x => (x - ox) * k + dx, Z = y => (y - oy) * k + dz;
  const conf = 'נמוכה: זוהה אוטומטית מקווי השרטוט, לבדוק';
  const src = { sheet, rev, conf };
  const arch = disc !== 'קונסטרוקציה';
  const els = [];
  let n = 0;
  const id = () => `${sheet || 'pdf'}-${++n}`;
  const lvName = i => (i === 0 ? 'קומת קרקע' : `קומה ${i}`);
  const gridOf = (x, z, axes) => {
    const ax = axes.x.find(a => Math.abs(X(a.pos) - x) < 0.3), az = axes.z.find(a => Math.abs(Z(a.pos) - z) < 0.3);
    return ax && az ? `${ax.name}${az.name}` : null;
  };
  let bx0 = Infinity, bx1 = -Infinity, bz0 = Infinity, bz1 = -Infinity;
  for (let i = 0; i < floors; i++) {
    const base = i * fh, h = fh - slab;
    for (const w of det.walls.filter(w => w.on)) {
      const a = (w.vertical ? Z : X)(w.a), b = (w.vertical ? Z : X)(w.b), c = (w.vertical ? X : Z)(w.c);
      const len = b - a, ext = w.th >= 0.2;
      els.push({ id: id(), shape: 'box', layer: arch ? 'walls' : 'structure', lod: arch ? (ext ? 1 : 2) : 3, level: i, type: arch ? 'wall' : 'core_wall',
        name: `${arch ? (ext ? 'קיר חוץ' : 'קיר פנים') : 'קיר בטון'} ${Math.round(len * 100) / 100} מ', ${lvName(i)}`,
        c: w.vertical ? [c, base + h / 2, (a + b) / 2] : [(a + b) / 2, base + h / 2, c], s: w.vertical ? [w.th, h, len] : [len, h, w.th],
        props: { 'עובי': `${Math.round(w.th * 100)} ס"מ`, 'אורך': `${Math.round(len * 100) / 100} מ'`, 'גובה': `${h.toFixed(2)} מ'`, 'סוג': arch ? (ext ? 'בלוק 20-25' : 'בלוק 10') : 'בטון' }, src,
        est: { ...(estH ? { 'גובה': estH } : {}), ...(arch ? { 'סוג': 'סוג הבלוק נקבע לפי עובי הקיר בלבד. כדי לדעת: מקרא חומרים או מפרט' } : {}) },
        inferred: infH ? { 'גובה': infH } : {} });
      if (w.vertical) { bx0 = Math.min(bx0, c); bx1 = Math.max(bx1, c); bz0 = Math.min(bz0, a); bz1 = Math.max(bz1, b); }
      else { bx0 = Math.min(bx0, a); bx1 = Math.max(bx1, b); bz0 = Math.min(bz0, c); bz1 = Math.max(bz1, c); }
    }
    for (const c of det.columns.filter(c => c.on)) {
      const x = X((c.x0 + c.x1) / 2), z = Z((c.y0 + c.y1) / 2), w = (c.x1 - c.x0) * k, d = (c.y1 - c.y0) * k;
      const grid = gridOf(x, z, det.axes);
      els.push({ id: id(), shape: 'box', layer: arch ? 'walls' : 'structure', lod: 1, level: i, type: arch ? 'arch_column' : 'column', wire: arch || undefined, grid,
        name: `עמוד ${grid || ''}${arch ? ' לפי אדריכלות' : ''}, ${lvName(i)}`.replace('  ', ' '),
        c: [x, base + h / 2, z], s: [w, h, d], src,
        props: { 'חתך': `${Math.round(w * 100)}/${Math.round(d * 100)} ס"מ`, 'מיקום': `x=${x.toFixed(2)}, z=${z.toFixed(2)}`, ...(!arch ? { 'בטון': notes['בטון עמודים'] || 'לא ידוע' } : {}) },
        est: { ...(estH ? { 'גובה': estH } : {}), ...(!arch && !notes['בטון עמודים'] ? { 'בטון': 'סוג הבטון לא נמצא. כדי לדעת: הערות כלליות לקונסטרוקציה' } : {}) },
        inferred: { ...(infH ? { 'גובה': infH } : {}), ...(!arch && notes['בטון עמודים'] ? { 'בטון': 'לפי ההערות הכלליות' } : {}) } });
      bx0 = Math.min(bx0, x - w / 2); bx1 = Math.max(bx1, x + w / 2); bz0 = Math.min(bz0, z - d / 2); bz1 = Math.max(bz1, z + d / 2);
    }
    for (const o of det.openings.filter(o => o.on)) {
      const a = (o.vertical ? Z : X)(o.a), b = (o.vertical ? Z : X)(o.b), c = (o.vertical ? X : Z)(o.c), w = b - a;
      const row = o.mark && schedule[o.mark];
      const door = row ? /^[Dד]/i.test(o.mark) : o.kind === 'door';
      const sill = row?.sill != null ? row.sill : door ? 0 : 0.9;
      const oh = Math.min(row?.height || (door ? 2.1 : 1.4), fh - slab - sill - 0.05);
      const cy = base + sill + oh / 2;
      const why = o.mark ? `הסימון ${o.mark} לא נמצא ברשימת הדלתות והחלונות שהועלתה` : 'לא נמצא סימון (כמו W1 או D3) ליד הפתח, ולכן אי אפשר לקשר אותו לרשימה';
      const need = 'כדי לדעת: רשימת דלתות וחלונות, וסימון הפתח בתוכנית';
      const est = {}, inferred = {};
      if (!row?.height) est['גובה'] = `${why}. הונח ${Math.round(oh * 100)} ס"מ. ${need}`; else inferred['גובה'] = `מרשימת הדלתות והחלונות (${o.mark})`;
      if (!door) { if (row?.sill == null) est['גובה אדן'] = `${why}. הונח ${Math.round(sill * 100)} ס"מ. ${need}`; else inferred['גובה אדן'] = `מרשימת הדלתות והחלונות (${o.mark})`; }
      els.push({ id: id(), shape: 'box', layer: 'walls', lod: 3, level: i, type: door ? 'door' : 'window', w, sill, oh, mark: o.mark, schedW: row?.width || null,
        name: `${door ? 'דלת' : 'חלון'} ${o.mark ? o.mark + ' ' : ''}${Math.round(w * 100)} ס"מ, ${lvName(i)}`,
        c: o.vertical ? [c, cy, (a + b) / 2] : [(a + b) / 2, cy, c], s: o.vertical ? [0.06, oh, w] : [w, oh, 0.06],
        props: { 'רוחב': `${Math.round(w * 100)} ס"מ`, 'גובה': `${Math.round(oh * 100)} ס"מ`, ...(door ? {} : { 'גובה אדן': `${Math.round(sill * 100)} ס"מ` }),
          ...(row?.type ? { 'סוג': row.type } : {}), ...(row?.fire ? { 'עמידות אש': row.fire } : {}), ...(o.mark ? { 'סימון': o.mark } : {}) },
        est, inferred, src: { ...src, conf: row ? 'בינונית: רוחב מהתוכנית, גובה מהרשימה' : 'נמוכה: הפתח זוהה, הגובה משוער' } });
      // wall above and below the opening, so the wall is closed around it
      const hh = (fh - slab);
      const wallBit = (y0, y1, nm) => els.push({ id: id(), shape: 'box', layer: 'walls', lod: o.th >= 0.2 ? 1 : 2, level: i, type: 'wall', name: `${nm}, ${lvName(i)}`,
        c: o.vertical ? [c, (y0 + y1) / 2, (a + b) / 2] : [(a + b) / 2, (y0 + y1) / 2, c], s: o.vertical ? [o.th, y1 - y0, w] : [w, y1 - y0, o.th],
        props: { 'עובי': `${Math.round(o.th * 100)} ס"מ` }, src });
      if (sill > 0) wallBit(base, base + sill, 'קיר מתחת לחלון');
      wallBit(base + sill + oh, base + hh, door ? 'משקוף/קיר מעל דלת' : 'קיר מעל חלון');
    }
  }
  if (arch && isFinite(bx0)) {
    for (let i = 0; i <= floors; i++) {
      els.push({ id: id(), shape: 'box', layer: 'structure', lod: 1, level: i, type: 'slab', name: i === 0 ? 'רצפה' : i === floors ? 'תקרת גג' : `תקרה מעל ${lvName(i - 1)}`,
        c: [(bx0 + bx1) / 2, i * fh - slab / 2, (bz0 + bz1) / 2], s: [bx1 - bx0 + 0.1, slab, bz1 - bz0 + 0.1],
        props: { 'עובי': `${Math.round(slab * 100)} ס"מ`, 'גבולות': 'לפי קווי החוץ של הקירות', 'בטון': notes['בטון תקרות'] || 'לא ידוע' },
        est: { ...(sec?.slabTotal ? {} : { 'עובי': `עובי התקרה לא נקרא מהגיליונות, הונח ${Math.round(slab * 100)} ס"מ. כדי לדעת: חתך או תוכנית תקרות` }), ...(notes['בטון תקרות'] ? {} : { 'בטון': 'כדי לדעת: הערות כלליות לקונסטרוקציה' }), ...(estH && i > 0 ? { 'מפלס': estH } : {}) },
        inferred: { 'גבולות': 'מהיקף הקירות שזוהו', ...(sec?.slabTotal ? { 'עובי': `מחתך ${sec.source}: מרצפה גמורה עד תחתית התקרה (כולל מילוי וריצוף)` } : {}), ...(notes['בטון תקרות'] ? { 'בטון': 'לפי ההערות הכלליות' } : {}), ...(infH && i > 0 ? { 'מפלס': infH } : {}) },
        src: { ...src, conf: 'נמוכה: הוסק מהיקף הקירות' } });
    }
  }
  if (sec && isFinite(bx0)) {
    const cols = det.columns.filter(c => c.on).map(c => ({ x: X((c.x0 + c.x1) / 2), z: Z((c.y0 + c.y1) / 2), w: Math.min((c.x1 - c.x0) * k, (c.y1 - c.y0) * k) }));
    for (let i = 0; i < floors; i++) {
      const base = i * fh, soffit = base + fh - slab;
      if (!arch && sec.beamDepth && cols.length > 1) {
        const bh = sec.beamDepth - slab, bw = Math.min(...cols.map(c => c.w), 0.4);
        const lines = (key, other) => {
          const g = {};
          for (const c of cols) (g[Math.round(c[key] * 4)] ||= []).push(c);
          for (const list of Object.values(g)) {
            list.sort((p, q) => p[other] - q[other]);
            for (let j = 0; j + 1 < list.length; j++) {
              const p = list[j], q = list[j + 1], a = p[other] + p.w / 2, b2 = q[other] - q.w / 2, mid = (a + b2) / 2;
              if (b2 - a < 0.5) continue;
              const pos = key === 'x' ? [p.x, soffit - bh / 2, mid] : [mid, soffit - bh / 2, p.z];
              els.push({ id: id(), shape: 'box', layer: 'structure', lod: 2, level: i, type: 'beam', name: `קורה (משוערת לפי צירים), ${lvName(i)}`,
                c: pos, s: key === 'x' ? [bw, bh, b2 - a] : [b2 - a, bh, bw],
                props: { 'עומק מתחת לתקרה': `${Math.round(bh * 100)} ס"מ`, 'רוחב': `${Math.round(bw * 100)} ס"מ`, 'בטון': notes['בטון תקרות'] || 'לא ידוע' },
                inferred: { 'עומק מתחת לתקרה': `מחתך ${sec.source}`, ...(notes['בטון תקרות'] ? { 'בטון': 'לפי ההערות הכלליות' } : {}) },
                est: { 'מיקום': 'הקורה נראית בחתך במקום אחד. הונח שיש קורה בין כל שני עמודים סמוכים. כדי לדעת: תוכנית תקרות וקורות של הקונסטרוקטור',
                  'רוחב': 'הונח כרוחב העמוד. כדי לדעת: תוכנית תקרות', ...(notes['בטון תקרות'] ? {} : { 'בטון': 'כדי לדעת: הערות כלליות' }) },
                src: { ...src, conf: 'נמוכה: עומק מהחתך, מיקום משוער' } });
            }
          }
        };
        lines('x', 'z');
        lines('z', 'x');
      }
      if (arch && sec.ceilingH && sec.ceilingH < fh - slab) {
        els.push({ id: id(), shape: 'box', layer: 'finishes', lod: 3, level: i, type: 'ceiling', name: `תקרה תלויה, ${lvName(i)}`, opacity: 0.85,
          c: [(bx0 + bx1) / 2, base + sec.ceilingH, (bz0 + bz1) / 2], s: [bx1 - bx0 - 0.3, 0.02, bz1 - bz0 - 0.3],
          props: { 'גובה': `${sec.ceilingH.toFixed(2)} מ'`, 'שטח': 'כל הקומה' },
          inferred: { 'גובה': `מחתך ${sec.source}` },
          est: { 'שטח': 'החתך מראה תקרה תלויה רק במקום שבו הוא עובר. הונח שהיא בכל הקומה. כדי לדעת: תוכנית תקרות של האדריכל' },
          src: { ...src, conf: 'בינונית: גובה מהחתך, היקף משוער' } });
      }
    }
  }
  const axesOut = existingAxes || { x: det.axes.x.map(a => [a.name, X(a.pos)]), z: det.axes.z.map(a => [a.name, Z(a.pos)]) };
  return { elements: els, axes: axesOut, map: (x, y) => [X(x), Z(y)] };
}
