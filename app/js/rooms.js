// Rooms (spaces), like organs in an anatomy atlas: found from the walls that close them and the room names
// written on the plan. Then the interior design layer, and the checks that tie it to what is being built.
import { aabb } from './checks.js';

export const ROOM_RE = /(חדר שינה|חדר הורים|חדר ילדים|חדר עבודה|סלון|מטבח|מטבחון|פינת אוכל|שירותים|אמבטיה|מקלחת|ממ"ד|ממד|מרפסת|מבואה|מסדרון|כביסה|מחסן|כיתה|משרד|לובי|חדר מורים|ספרייה|אולם|חדר פעילות|חדר ישיבות|חדר מדרגות|BED ?ROOM|MASTER|LIVING|KITCHEN|DINING|BATH|\bWC\b|TOILET|SHOWER|SHELTER|BALCONY|ENTRY|HALL|CORRIDOR|LAUNDRY|STORAGE|CLASS ?ROOM|OFFICE|LOBBY|LIBRARY|MEETING|STAIR)/i;
const HE = { 'BEDROOM': 'חדר שינה', 'BED ROOM': 'חדר שינה', 'MASTER': 'חדר הורים', 'LIVING': 'סלון', 'KITCHEN': 'מטבח', 'DINING': 'פינת אוכל', 'BATH': 'אמבטיה', 'WC': 'שירותים', 'TOILET': 'שירותים', 'SHOWER': 'מקלחת', 'SHELTER': 'ממ"ד', 'BALCONY': 'מרפסת', 'ENTRY': 'מבואה', 'HALL': 'מבואה', 'CORRIDOR': 'מסדרון', 'LAUNDRY': 'כביסה', 'STORAGE': 'מחסן', 'CLASSROOM': 'כיתה', 'CLASS ROOM': 'כיתה', 'OFFICE': 'משרד', 'LOBBY': 'לובי', 'LIBRARY': 'ספרייה', 'MEETING': 'חדר ישיבות', 'STAIR': 'חדר מדרגות' };
export const roomNameOf = str => { const m = str.match(ROOM_RE); if (!m) return null; return HE[m[1].toUpperCase()] || m[1]; };
const WET = /(שירותים|אמבטיה|מקלחת|כביסה)/;

// Flood fill on a 10 cm grid, walled by the walls, columns and openings of one floor.
// A label whose fill reaches the edge of the grid is not in a closed room: it is skipped.
export function detectRooms(els, level, labels, opts = {}) {
  const blockers = els.filter(e => e.level === level && e.shape === 'box' && ['wall', 'column', 'arch_column', 'core_wall', 'door', 'window'].includes(e.type));
  if (!blockers.length || !labels.length) return [];
  const bs = blockers.map(aabb);
  const X0 = Math.min(...bs.map(b => b.x0)) - 0.3, X1 = Math.max(...bs.map(b => b.x1)) + 0.3;
  const Z0 = Math.min(...bs.map(b => b.z0)) - 0.3, Z1 = Math.max(...bs.map(b => b.z1)) + 0.3;
  const C = 0.1, nx = Math.ceil((X1 - X0) / C), nz = Math.ceil((Z1 - Z0) / C);
  if (nx * nz > 400000) return [];
  const grid = new Int32Array(nx * nz); // 0 free, -1 wall, >0 room id
  for (const b of bs) {
    const i0 = Math.max(0, Math.floor((b.x0 - X0) / C)), i1 = Math.min(nx - 1, Math.floor((b.x1 - X0) / C));
    const j0 = Math.max(0, Math.floor((b.z0 - Z0) / C)), j1 = Math.min(nz - 1, Math.floor((b.z1 - Z0) / C));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) grid[j * nx + i] = -1;
  }
  const rooms = [];
  for (const lb of labels) {
    const i = Math.floor((lb.x - X0) / C), j = Math.floor((lb.z - Z0) / C);
    if (i < 0 || j < 0 || i >= nx || j >= nz) continue;
    const start = j * nx + i;
    if (grid[start] !== 0) continue; // on a wall, or a room already found
    const id = rooms.length + 1;
    const stack = [start];
    grid[start] = id;
    let n = 0, open = false, ia = i, ib = i, ja = j, jb = j;
    while (stack.length) {
      const c = stack.pop(); n++;
      const ci = c % nx, cj = (c - ci) / nx;
      if (ci === 0 || cj === 0 || ci === nx - 1 || cj === nz - 1) open = true;
      if (ci < ia) ia = ci; if (ci > ib) ib = ci; if (cj < ja) ja = cj; if (cj > jb) jb = cj;
      for (const d of [c - 1, c + 1, c - nx, c + nx]) {
        if (d < 0 || d >= grid.length || grid[d] !== 0) continue;
        if ((d === c - 1 && ci === 0) || (d === c + 1 && ci === nx - 1)) continue;
        grid[d] = id; stack.push(d);
      }
    }
    rooms.push({ id, name: lb.name, open, area: Math.round(n * C * C * 10) / 10,
      x0: X0 + ia * C, x1: X0 + (ib + 1) * C, z0: Z0 + ja * C, z1: Z0 + (jb + 1) * C });
  }
  return rooms.filter(r => !r.open && r.area >= 1.2);
}

// Room elements: the floor of the room (level of detail 1) and its volume (2).
export function roomElements(rooms, level, { elev, floorName, height, sheet, rev, conf }) {
  const out = [];
  for (const r of rooms) {
    const w = r.x1 - r.x0, d = r.z1 - r.z0, cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
    const wet = WET.test(r.name);
    const props = { 'שטח': `${r.area} מ"ר`, 'גובה נטו (משוער מגובה הקומה)': `${height.toFixed(2)} מ'`, ...(wet ? { 'חדר רטוב': 'כן' } : {}) };
    const base = { layer: 'rooms', level, room: { ...r }, src: { sheet, rev, conf }, noShadow: true };
    out.push({ ...base, shape: 'box', lod: 1, type: 'room', name: `${r.name}, ${floorName}`, c: [cx, elev + 0.135, cz], s: [w - 0.02, 0.012, d - 0.02],
      color: wet ? '#4f8fc0' : '#7d9cbf', opacity: 0.55, props });
    out.push({ ...base, shape: 'box', lod: 2, type: 'room_volume', name: `חלל ${r.name}, ${floorName}`, c: [cx, elev + 0.14 + height / 2, cz], s: [w - 0.04, height, d - 0.04],
      color: wet ? '#4f8fc0' : '#7d9cbf', opacity: 0.14, props });
  }
  return out;
}

// What is inside a room: everything on that floor whose footprint touches the room's.
export function insideRoom(els, room) {
  const r = room.room, lv = room.level;
  return els.filter(e => e.level === lv && e.layer !== 'rooms').filter(e => {
    const b = aabb(e);
    if (!b) return false;
    return b.x1 > r.x0 - 0.25 && b.x0 < r.x1 + 0.25 && b.z1 > r.z0 - 0.25 && b.z0 < r.z1 + 0.25;
  });
}

// ---------------- interior design ----------------
// Built from an interior plan in the sample buildings. For uploaded plans the app only suggests a layout,
// and marks every piece "a suggestion, not a plan".
export function furnish(rooms, level, { elev, floorName, height, sheet, rev, suggested, avoid = [] }) {
  const out = [];
  const why = 'הצעה של התוכנה לפי שם החדר, לא תוכנית עיצוב פנים. כדי לדעת: תוכנית עיצוב פנים או מטבח';
  const add = (o) => out.push({ shape: 'box', layer: 'interior', level, src: { sheet, rev, conf: suggested ? 'הצעה בלבד' : 'בינונית (מתוכנית עיצוב פנים)' },
    ...(suggested ? { suggested: true, est: { 'מיקום': why } } : {}), ...o, props: { ...(o.props || {}), ...(suggested ? { 'מיקום': 'הצעה' } : {}) } });
  const fl = elev + 0.14;
  // fixed pieces go against a wall with no door in front and no socket behind (as a designer would)
  const doors = avoid.filter(e => e.type === 'door' && e.c), points = avoid.filter(e => (e.type === 'socket' || e.type === 'switch') && e.c);
  const hd = (b, x, z) => Math.hypot(Math.max(b.x0 - x, 0, x - b.x1), Math.max(b.z0 - z, 0, z - b.z1));
  const walls = avoid.filter(e => ['wall', 'column', 'arch_column', 'core_wall'].includes(e.type)).map(aabb).filter(Boolean);
  const free = (b, top) => !doors.some(d => hd(b, d.c[0], d.c[2]) < 0.55) && !points.some(p => hd(b, p.c[0], p.c[2]) < 0.2 && p.c[1] < top)
    && !walls.some(w => w.x0 < b.x1 - 0.03 && w.x1 > b.x0 + 0.03 && w.z0 < b.z1 - 0.03 && w.z1 > b.z0 + 0.03);
  const along = (r, side, L, dp, off = 0.25) => {
    if (side === 'z0' || side === 'z1') { const z = side === 'z0' ? r.z0 + dp / 2 + 0.02 : r.z1 - dp / 2 - 0.02, x0 = r.x0 + off; return { x0, x1: x0 + L, z0: z - dp / 2, z1: z + dp / 2, ax: 'x' }; }
    const x = side === 'x0' ? r.x0 + dp / 2 + 0.02 : r.x1 - dp / 2 - 0.02, z0 = r.z0 + off; return { x0: x - dp / 2, x1: x + dp / 2, z0, z1: z0 + L, ax: 'z' };
  };
  const pick = (r, sides, L, dp, top) => {
    for (const sd of sides) { const sp = (sd[0] === 'z' ? r.x1 - r.x0 : r.z1 - r.z0); if (sp < L + 0.4) continue; for (const off of [0.25, sp - L - 0.25, (sp - L) / 2]) { const b = along(r, sd, L, dp, off); if (free(b, fl + top)) return b; } }
    return null;
  };
  const boxOf = (b, y0, h) => ({ c: [(b.x0 + b.x1) / 2, y0 + h / 2, (b.z0 + b.z1) / 2], s: [b.x1 - b.x0, h, b.z1 - b.z0] });
  for (const r of rooms) {
    const w = r.x1 - r.x0, d = r.z1 - r.z0, cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
    const n = `, ${r.name} ${floorName}`;
    if (/מטבח|מטבחון/.test(r.name) || /חדר פעילות/.test(r.name)) {
      const kit = /מטבחון|חדר פעילות/.test(r.name);
      let L = Math.min(kit ? 2.2 : 3.4, Math.max(w, d) - 1.4);
      let run = pick(r, ['z0', 'z1', 'x1', 'x0'], L + (kit ? 0 : 0.8), 0.62, 1.9);
      if (!run && L > 2) { L = 2; run = pick(r, ['z0', 'z1', 'x1', 'x0'], L + (kit ? 0 : 0.8), 0.62, 1.9); } // a shorter kitchen fits more walls
      if (run) {
        const cnt = run.ax === 'x' ? { ...run, x1: run.x0 + L } : { ...run, z1: run.z0 + L };
        add({ lod: 1, type: 'kitchen_counter', name: (kit ? 'מטבחון' : 'ארונות מטבח תחתונים') + n, ...boxOf(cnt, fl, 0.9), color: '#e9e4da', props: { 'חזית': 'פורמייקה לבנה', 'משטח': 'אבן קיסר' } });
        const sc = boxOf(cnt, fl + 0.9, 0.03);
        sc.c[run.ax === 'x' ? 0 : 2] = run.ax === 'x' ? cnt.x0 + L * 0.35 : cnt.z0 + L * 0.35;
        sc.s = run.ax === 'x' ? [0.7, 0.03, 0.42] : [0.42, 0.03, 0.7];
        add({ lod: 1, type: 'kitchen_sink', name: (kit ? 'כיור מטבחון' : 'כיור מטבח') + n, ...sc, color: '#9aa3ab', props: { 'סוג': 'כיור 70 ס"מ' } });
        if (!kit) {
          const fr = run.ax === 'x' ? { ...run, x0: run.x0 + L + 0.05, x1: run.x0 + L + 0.77 } : { ...run, z0: run.z0 + L + 0.05, z1: run.z0 + L + 0.77 };
          add({ lod: 1, type: 'fridge', name: 'מקרר' + n, ...boxOf(fr, fl, 1.84), color: '#c9cdd1', props: { 'מידה': '72/70/184' } });
        }
      }
      if (kit) for (let i = 0; i < 3; i++) add({ lod: 2, type: 'desk', name: 'שולחן נמוך' + n, c: [r.x0 + 1.6 + i * 1.8, fl + 0.27, cz], s: [1.2, 0.54, 0.7], color: '#e0a100' });
      else add({ lod: 2, type: 'table', name: 'שולחן אוכל' + n, c: [cx, fl + 0.38, cz], s: [1.6, 0.05, 0.9], color: '#a77b52', mat: 'wood' });
      add({ lod: 3, type: 'deco_light', shape: 'sphere', name: 'מנורה תלויה' + n, c: [cx, elev + height - 0.4, cz], r: 0.18, color: '#f3e7c4', props: { 'סוג': 'מנורה דקורטיבית' } });
    } else if (/סלון|פינת אוכל|LIVING/.test(r.name)) {
      const tv = pick(r, ['x0', 'x1', 'z0', 'z1'], Math.min(2.0, Math.min(w, d) - 1.2), 0.42, 0.5);
      if (tv) add({ lod: 1, type: 'cabinet', name: 'מזנון טלוויזיה' + n, ...boxOf(tv, fl, 0.5), color: '#d8d2c6', props: { 'סוג': 'נגרות קבועה' } });
      add({ lod: 2, type: 'sofa', name: 'ספה' + n, c: [cx, fl + 0.42, r.z1 - 0.6], s: [Math.min(2.4, w - 1.2), 0.84, 0.92], color: '#8b8f86', props: { 'מידות': '240/92' } });
      add({ lod: 2, type: 'table', name: 'שולחן' + n, c: [cx, fl + 0.38, cz], s: [1.2, 0.05, 0.6], color: '#a77b52', mat: 'wood' });
      add({ lod: 3, type: 'deco_light', shape: 'sphere', name: 'מנורה תלויה' + n, c: [cx, elev + height - 0.45, cz], r: 0.22, color: '#f3e7c4' });
    } else if (/חדר שינה|חדר הורים|חדר ילדים|ממ"ד|ממד|BEDROOM/.test(r.name)) {
      const wd = pick(r, ['x0', 'x1', 'z1', 'z0'], Math.min(2.4, Math.min(w, d) - 1.0), 0.6, 2.4);
      if (wd) add({ lod: 1, type: 'wardrobe', name: 'ארון קיר' + n, ...boxOf(wd, fl, 2.4), color: '#e4ddd0', props: { 'סוג': 'ארון הזזה, נגרות קבועה' } });
      add({ lod: 2, type: 'bed', name: 'מיטה' + n, c: [cx, fl + 0.25, cz], s: [/ילדים|ממ/.test(r.name) ? 0.9 : 1.6, 0.5, 2.0], color: '#cfc6b8' });
      add({ lod: 3, type: 'deco_light', shape: 'sphere', name: 'מנורת תקרה' + n, c: [cx, elev + height - 0.2, cz], r: 0.16, color: '#f3e7c4' });
    } else if (/כיתה|CLASS/.test(r.name)) {
      add({ lod: 1, type: 'board', name: 'לוח כיתה' + n, c: [r.x0 + 0.04, fl + 1.4, cz], s: [0.04, 1.2, Math.min(4, d - 1)], color: '#2f4a3a' });
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) add({ lod: 2, type: 'desk', name: 'שולחן תלמיד' + n, c: [r.x0 + 2.2 + i * 1.6, fl + 0.36, r.z0 + 1.4 + j * 1.6], s: [1.2, 0.72, 0.5], color: '#b48a5a' });
    } else if (/משרד|ישיבות|חדר מורים|OFFICE|MEETING/.test(r.name)) {
      const k = Math.max(1, Math.min(6, Math.floor((w - 1) / 2)));
      for (let i = 0; i < k; i++) add({ lod: 2, type: 'desk', name: 'שולחן עבודה' + n, c: [r.x0 + 1.2 + i * 2, fl + 0.37, cz], s: [1.6, 0.74, 0.8], color: '#c9b79c' });
    }
  }
  return out;
}

// ---------------- checks: interior design against what is built ----------------
const FIXED = new Set(['kitchen_counter', 'wardrobe', 'cabinet', 'fridge']);
export function interiorIssues(els) {
  const fixed = els.filter(e => FIXED.has(e.type) && !e.suggested);
  if (!fixed.length) return [];
  const out = [];
  const box = new Map(fixed.map(f => [f.id, aabb(f)]));
  const hd = (b, x, z) => Math.hypot(Math.max(b.x0 - x, 0, x - b.x1), Math.max(b.z0 - z, 0, z - b.z1));
  // 1. a socket or switch behind a cabinet, wardrobe or fridge
  const behind = [];
  for (const p of els.filter(e => (e.type === 'socket' || e.type === 'switch') && e.c)) {
    const f = fixed.find(f => f.level === p.level && hd(box.get(f.id), p.c[0], p.c[2]) < 0.12 && p.c[1] < box.get(f.id).y1 - 0.02);
    if (f) behind.push([p, f]);
  }
  if (behind.length) out.push({
    rule: 'interior_socket', severity: 'medium',
    title: behind.length === 1 ? 'נקודת חשמל מאחורי ארון או מקרר' : `${behind.length} נקודות חשמל מאחורי ארונות או מקרר`,
    detail: `לפי תוכנית עיצוב הפנים יש ארון או מכשיר מול נקודת החשמל: ${behind.slice(0, 5).map(([p, f]) => `${p.name.split(',')[0]} מאחורי ${f.name.split(',')[0]}`).join('; ')}${behind.length > 5 ? '…' : ''}. אחרי שהצנרת בקיר, הזזה היא פירוק.`,
    action: 'לתאם עם החשמלאי והמעצבת: להזיז את הנקודות לפי פריסת הריהוט לפני הטיח.',
    who: 'מעצב/ת הפנים, חשמלאי', elements: behind.flatMap(([p, f]) => [p.id, f.id]), sheets: [...new Set(behind.flatMap(([p, f]) => [p.src?.sheet, f.src?.sheet]).filter(Boolean))],
  });
  // 2. a kitchen sink with no water point near it
  const WATER = /^(sink|riser_water|riser_drain|drain|toilet|shower|water_point)$/;
  const dry = els.filter(e => e.type === 'kitchen_sink' && !e.suggested).filter(k => !els.some(w => w.level === k.level && WATER.test(w.type) && w.c && Math.hypot(w.c[0] - k.c[0], w.c[2] - k.c[2]) < 1.5));
  if (dry.length) out.push({
    rule: 'interior_water', severity: 'medium',
    title: dry.length === 1 ? 'כיור מטבח בלי נקודת מים וניקוז קרובה' : `${dry.length} כיורי מטבח בלי נקודת מים וניקוז קרובה`,
    detail: `בתוכנית האינסטלציה אין נקודת מים או ניקוז במרחק 1.5 מ' מכיור המטבח שבתוכנית עיצוב הפנים: ${dry.slice(0, 4).map(k => k.name).join('; ')}${dry.length > 4 ? '…' : ''}.`,
    action: 'לבקש מיועץ האינסטלציה נקודות לפי תוכנית המטבח, או לתקן את מיקום המטבח.',
    who: 'יועץ אינסטלציה, מעצב/ת הפנים', elements: dry.map(k => k.id), sheets: [...new Set(dry.map(k => k.src?.sheet).filter(Boolean))],
  });
  // 3. a door that opens into a cabinet
  const blocked = [];
  for (const dr of els.filter(e => e.type === 'door' && e.c)) {
    const f = fixed.find(f => f.level === dr.level && hd(box.get(f.id), dr.c[0], dr.c[2]) < 0.45);
    if (f) blocked.push([dr, f]);
  }
  if (blocked.length) out.push({
    rule: 'interior_door', severity: 'medium',
    title: blocked.length === 1 ? `${blocked[0][0].name} צמודה לארון או למקרר` : `${blocked.length} דלתות צמודות לארון או למקרר`,
    detail: `${blocked.slice(0, 4).map(([d, f]) => `${d.name} ליד ${f.name.split(',')[0]}`).join('; ')}. כנף הדלת עלולה להיתקע בארון, או שהארון יחסום את המעבר.`,
    action: 'לבדוק את כיוון הפתיחה ואת מידות הארון מול תוכנית הדלתות.',
    who: 'מעצב/ת הפנים, אדריכל', elements: blocked.flatMap(([d, f]) => [d.id, f.id]), sheets: [],
  });
  return out;
}
