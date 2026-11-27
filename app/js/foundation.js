// Foundations: every common option on Israeli sites.
// The type comes from (in order): the project setting, the foundation plan or general notes, the piles drawn
// on the foundation plan, or the usual type for the building type (then everything is marked estimated).
// Drawn under the columns of the ground floor, so it follows every model, sample or built from plans.

export const FOUNDATION_TYPES = {
  piles: { name: 'כלונסאות קדוחים ויצוקים באתר, עם ראשי כלונסאות וקורות יסוד', short: 'כלונסאות קדוחים', group: 'עמוק' },
  cfa: { name: 'כלונסאות CFA (בורג רציף), עם ראשים וקורות יסוד', short: 'כלונסאות CFA', group: 'עמוק' },
  driven: { name: 'כלונסאות טרומיים מונחתים, בקבוצות תחת ראש משותף', short: 'כלונסאות מונחתים', group: 'עמוק' },
  micro: { name: 'מיקרו-כלונסאות (תוספות, חיזוק, גישה מוגבלת)', short: 'מיקרו-כלונסאות', group: 'עמוק' },
  piledRaft: { name: 'רפסודה על כלונסאות', short: 'רפסודה על כלונסאות', group: 'משולב' },
  basement: { name: 'מרתף: רפסודה, קירות מרתף וקיר דיפון היקפי', short: 'מרתף עם דיפון', group: 'משולב' },
  raft: { name: 'רפסודה (לוח יסוד)', short: 'רפסודה', group: 'רדוד' },
  pads: { name: 'יסודות בודדים עם קורות קשר', short: 'יסודות בודדים', group: 'רדוד' },
  strips: { name: 'יסודות עוברים מתחת לקירות', short: 'יסודות עוברים', group: 'רדוד' },
};
// the usual choice per building type (an estimate of the group; the soil consultant decides)
const USUAL = { saturated: 'piles', office: 'basement', public: 'raft', school: 'piles', kindergarten: 'pads', low: 'strips', private: 'pads', industrial: 'pads' };

// Which type, where it came from, and whether it is estimated.
export function foundationOf(project, profile) {
  const read = project.foundationRead || {};
  const suspended = project.suspendedFloor ?? read.suspended ?? false;
  if (project.foundationType) return { type: project.foundationType, from: 'נבחר בהגדרות הפרויקט', est: null, read, suspended };
  if (read.type) return { type: read.type, from: `נקרא מ${read.source}`, est: null, read, suspended };
  if (read.piles?.length) return { type: 'piles', from: `כלונסאות שצוירו ב${read.source}`, est: null, read, suspended };
  const t = USUAL[profile.id] || 'piles';
  return { type: t, from: `הסוג המקובל ב${profile.name}`, read, suspended,
    est: `סוג הביסוס לא נקרא מהתוכניות, הונח ${FOUNDATION_TYPES[t].short} כמקובל ב${profile.name}. כדי לדעת: תוכנית ביסוס ודוח יועץ קרקע` };
}

// Elements under the ground floor. cols: [{x, z, grid}], fp: footprint {x0,x1,z0,z1}, top: underside of the ground slab.
export function foundationElements(project, profile, { cols, fp, top, sheet = 'S-101', rev = null }) {
  const F = foundationOf(project, profile);
  const R = F.read || {};
  const T = F.type;
  const dDef = { cfa: 0.5, micro: 0.2, driven: 0.4 }[T] || 0.6;
  const pileD = R.pileD || dDef, pileL = R.pileL || (T === 'micro' ? 10 : 12), raftT = R.raftT || 0.8;
  const concrete = project.notes?.['בטון ביסוס'] || 'ב-30';
  const out = [];
  let n = 0;
  const src = { sheet, rev, conf: F.est ? 'נמוכה: סוג הביסוס משוער' : 'בינונית: לפי מה שנקרא' };
  const est = F.est ? { 'סוג ביסוס': F.est } : null;
  const add = o => out.push({ id: `fnd-${++n}`, layer: 'foundation', level: -1, src, ...(est ? { est } : {}), ...o,
    props: { 'סוג ביסוס': FOUNDATION_TYPES[T].short, ...(o.props || {}) } });
  const box = o => add({ shape: 'box', ...o });
  const lenTxt = `${pileL} מ'${R.pileL ? '' : ' (משוער)'}`;
  const pile = (x, z, yTop, name, d = pileD, lod = 2) => add({ shape: 'cyl', lod, type: 'pile', name, c: [x, yTop - pileL / 2, z], r: d / 2, len: pileL, axis: 'y',
    props: { 'בטון': concrete, 'קוטר': `${Math.round(d * 100)} ס"מ`, 'אורך': lenTxt } });
  const ties = (y, h, w, type, label) => { // beams that tie neighbouring columns along the axes
    for (const a of cols) {
      const right = cols.filter(b => Math.abs(b.z - a.z) < 0.3 && b.x > a.x + 0.5 && b.x - a.x < 10).sort((p, q) => p.x - q.x)[0];
      const up = cols.filter(b => Math.abs(b.x - a.x) < 0.3 && b.z > a.z + 0.5 && b.z - a.z < 10).sort((p, q) => p.z - q.z)[0];
      const p = { 'בטון': concrete, 'חתך': `${Math.round(w * 100)}/${Math.round(h * 100)}` };
      if (right) box({ lod: 1, type, name: `${label} ${a.grid || ''}-${right.grid || ''}`.trim(), c: [(a.x + right.x) / 2, y, a.z], s: [right.x - a.x - 1, h, w], props: p });
      if (up) box({ lod: 1, type, name: `${label} ${a.grid || ''}-${up.grid || ''}`.trim(), c: [a.x, y, (a.z + up.z) / 2], s: [w, h, up.z - a.z - 1], props: p });
    }
  };
  const blinding = y => fp && box({ lod: 3, type: 'blinding', name: 'בטון רזה', c: [(fp.x0 + fp.x1) / 2, y, (fp.z0 + fp.z1) / 2], s: [fp.x1 - fp.x0 + 1.4, 0.05, fp.z1 - fp.z0 + 1.4], props: { 'עובי': '5 ס"מ', 'בטון': 'ב-15' } });
  const drawn = R.piles?.filter(p => p.x != null) || [];
  const gridAt = p => p.grid || cols.find(c => Math.hypot(c.x - p.x, c.z - p.z) < 1)?.grid || '';
  const raft = (y, name = 'רפסודה') => fp && box({ lod: 1, type: 'raft', name, c: [(fp.x0 + fp.x1) / 2, y - raftT / 2, (fp.z0 + fp.z1) / 2], s: [fp.x1 - fp.x0 + 1.0, raftT, fp.z1 - fp.z0 + 1.0],
    props: { 'בטון': concrete, 'עובי': `${Math.round(raftT * 100)} ס"מ${R.raftT ? '' : ' (משוער)'}` } });

  if (T === 'piles' || T === 'cfa') {
    const capH = 0.9;
    const pts = drawn.length ? drawn : cols;
    for (const p of pts) {
      const d = p.d || pileD, g = gridAt(p);
      box({ lod: 1, type: 'pile_cap', name: `ראש כלונס ${g}`.trim(), c: [p.x, top - capH / 2, p.z], s: [Math.max(1.2, d * 2), capH, Math.max(1.2, d * 2)], props: { 'בטון': concrete, 'עובי': '90 ס"מ' } });
      pile(p.x, p.z, top - capH, `${T === 'cfa' ? 'כלונס CFA' : 'כלונס'} ${g}`.trim(), d);
      if (drawn.length) out[out.length - 1].src = { sheet: R.source, rev: null, conf: 'גבוהה למיקום (נקרא מתוכנית הביסוס)' };
    }
    ties(top - 0.3, 0.6, 0.4, 'grade_beam', 'קורת יסוד');
    blinding(top - capH - 0.03);
  } else if (T === 'driven' || T === 'micro') {
    // a group of 4 under a shared cap
    const capH = T === 'driven' ? 1.0 : 0.7, off = T === 'driven' ? 0.55 : 0.35, capS = T === 'driven' ? 1.7 : 1.1;
    for (const c of cols) {
      box({ lod: 1, type: 'pile_cap', name: `ראש משותף ${c.grid || ''}`.trim(), c: [c.x, top - capH / 2, c.z], s: [capS, capH, capS], props: { 'בטון': concrete, 'כלונסאות': '4' } });
      for (const [dx, dz] of [[-off, -off], [off, -off], [-off, off], [off, off]]) {
        if (T === 'driven') box({ lod: 2, type: 'pile', name: `כלונס טרומי ${c.grid || ''}`.trim(), c: [c.x + dx, top - capH - pileL / 2, c.z + dz], s: [pileD, pileL, pileD],
          props: { 'סוג': 'טרומי מונחת, חתך ריבועי', 'חתך': `${Math.round(pileD * 100)}/${Math.round(pileD * 100)} ס"מ`, 'אורך': lenTxt } });
        else pile(c.x + dx, c.z + dz, top - capH, `מיקרו-כלונס ${c.grid || ''}`.trim(), pileD);
      }
    }
    ties(top - 0.3, 0.6, 0.4, 'grade_beam', 'קורת יסוד');
    blinding(top - capH - 0.03);
  } else if (T === 'raft' || T === 'piledRaft') {
    raft(top);
    if (T === 'piledRaft') (drawn.length ? drawn : cols).forEach(c => pile(c.x, c.z, top - raftT, `כלונס מתחת לרפסודה ${gridAt(c)}`.trim(), c.d || pileD));
    blinding(top - raftT - 0.03);
  } else if (T === 'basement') {
    const depth = R.basementDepth || 3.2; // one parking level
    const bot = top - depth;
    raft(bot, 'רפסודת מרתף');
    if (fp) {
      const t = 0.3, h = depth - 0.05, y = bot + h / 2, cx = (fp.x0 + fp.x1) / 2, cz = (fp.z0 + fp.z1) / 2, W = fp.x1 - fp.x0, D = fp.z1 - fp.z0;
      for (const [nm, c, s] of [['דרומי', [cx, y, fp.z0], [W, h, t]], ['צפוני', [cx, y, fp.z1], [W, h, t]], ['מערבי', [fp.x0, y, cz], [t, h, D]], ['מזרחי', [fp.x1, y, cz], [t, h, D]]])
        box({ lod: 1, type: 'basement_wall', name: `קיר מרתף ${nm}`, c, s, props: { 'בטון': concrete, 'עובי': '30 ס"מ (משוער)', 'איטום': 'חיצוני, עד פני הקרקע' } });
      const g = 0.6, sh = depth + 6, sy = top - sh / 2 + 0.3, o = 0.9;
      for (const [nm, c, s] of [['דרומי', [cx, sy, fp.z0 - o], [W + 2 * o, sh, g]], ['צפוני', [cx, sy, fp.z1 + o], [W + 2 * o, sh, g]], ['מערבי', [fp.x0 - o, sy, cz], [g, sh, D + 2 * o]], ['מזרחי', [fp.x1 + o, sy, cz], [g, sh, D + 2 * o]]])
        box({ lod: 2, type: 'shoring_wall', name: `קיר דיפון ${nm}`, c, s, opacity: 0.75, props: { 'סוג': 'כלונסאות דיפון צמודים (או קיר סלארי), לפי יועץ הקרקע', 'עומק': `${sh.toFixed(1)} מ' (משוער)` } });
      for (const c of cols) box({ lod: 1, type: 'column', name: `עמוד מרתף ${c.grid || ''}`.trim(), c: [c.x, bot + h / 2, c.z], s: [0.4, h, 0.4], props: { 'בטון': project.notes?.['בטון עמודים'] || concrete } });
    }
    blinding(bot - raftT - 0.03);
  } else if (T === 'pads') {
    for (const c of cols) box({ lod: 1, type: 'pad_footing', name: `יסוד בודד ${c.grid || ''}`.trim(), c: [c.x, top - 1.15, c.z], s: [1.8, 0.5, 1.8], props: { 'בטון': concrete, 'מידות': '180/180/50 ס"מ (משוער)' } });
    for (const c of cols) box({ lod: 2, type: 'pedestal', name: `צוואר עמוד ${c.grid || ''}`.trim(), c: [c.x, top - 0.45, c.z], s: [0.5, 0.9, 0.5], props: { 'בטון': concrete } });
    ties(top - 0.25, 0.5, 0.3, 'tie_beam', 'קורת קשר');
    blinding(top - 1.43);
  } else if (fp) { // strips under the outer walls, pads under the inner columns
    const w = 0.7, h = 0.5, y = top - 0.6 - h / 2, cx = (fp.x0 + fp.x1) / 2, cz = (fp.z0 + fp.z1) / 2;
    for (const [nm, c, s] of [['דרומי', [cx, y, fp.z0], [fp.x1 - fp.x0 + w, h, w]], ['צפוני', [cx, y, fp.z1], [fp.x1 - fp.x0 + w, h, w]], ['מערבי', [fp.x0, y, cz], [w, h, fp.z1 - fp.z0 - w]], ['מזרחי', [fp.x1, y, cz], [w, h, fp.z1 - fp.z0 - w]]])
      box({ lod: 1, type: 'strip_footing', name: `יסוד עובר ${nm}`, c, s, props: { 'בטון': concrete, 'רוחב': '70 ס"מ (משוער)' } });
    for (const c of cols.filter(c => c.x > fp.x0 + 1 && c.x < fp.x1 - 1 && c.z > fp.z0 + 1 && c.z < fp.z1 - 1))
      box({ lod: 1, type: 'pad_footing', name: `יסוד בודד ${c.grid || ''}`.trim(), c: [c.x, y, c.z], s: [1.4, h, 1.4], props: { 'בטון': concrete } });
    box({ lod: 2, type: 'grade_beam', name: 'קיר יסוד היקפי', c: [cx, top - 0.3, fp.z0], s: [fp.x1 - fp.x0, 0.6, 0.25], props: { 'בטון': concrete } });
    blinding(y - h / 2 - 0.03);
  }
  // a floor hung over a void, on swelling clay: the ground slab does not touch the soil
  if (F.suspended && fp) box({ lod: 2, type: 'void_former', name: 'חלל מתחת לרצפה (תבניות קרטון)', c: [(fp.x0 + fp.x1) / 2, top - 0.1, (fp.z0 + fp.z1) / 2], s: [fp.x1 - fp.x0 - 0.4, 0.2, fp.z1 - fp.z0 - 0.4],
    color: '#b48a5a', opacity: 0.8, props: { 'סוג': 'רצפה תלויה: תבניות קרטון או קלקר מתחת לרצפת הקרקע', 'סיבה': 'קרקע תופחת (חרסית)' } });
  return { elements: out, F };
}

// Columns standing on nothing, when the foundation plan was read.
export function foundationIssues(project, els) {
  const R = project.foundationRead;
  const drawn = R?.piles?.filter(p => p.x != null) || [];
  if (!drawn.length) return [];
  const cols = els.filter(e => e.type === 'column' && e.level === 0 && e.c);
  const bare = cols.filter(c => !drawn.some(p => Math.hypot(p.x - c.c[0], p.z - c.c[2]) < 0.4));
  if (!bare.length) return [];
  return [{
    rule: 'foundation_missing', severity: 'critical',
    title: bare.length === 1 ? `${bare[0].name.split(',')[0]}: אין כלונס מתחתיו בתוכנית הביסוס` : `${bare.length} עמודים בלי כלונס מתחתיהם בתוכנית הביסוס`,
    detail: `בתוכנית הביסוס (${R.source}) אין כלונס במרחק 40 ס"מ ממרכז העמוד: ${bare.map(c => c.name.split(',')[0]).join(', ')}. ייתכן שהכלונס מוסט, חסר, או שהעמוד זז בתוכנית אחרת.`,
    action: 'לבדוק עם הקונסטרוקטור לפני הקידוח. אם הכלונס מוסט בכוונה, לבקש פרט של ראש כלונס אקסצנטרי.',
    who: 'קונסטרוקטור', elements: bare.map(c => c.id), sheets: [R.source],
  }];
}

// Reading the type from general notes or a foundation plan.
export function readFoundationText(lines) {
  const all = lines.join(' \n ');
  const has = re => re.test(all);
  let type = null;
  if (has(/(רפסודה על כלונס|piled raft)/i)) type = 'piledRaft';
  else if (has(/(מרתף|דיפון|basement|diaphragm|secant|סלארי|slurry)/i)) type = 'basement';
  else if (has(/(מיקרו.?כלונס|micro.?pile)/i)) type = 'micro';
  else if (has(/(מונחת|טרומי|driven|precast pile)/i)) type = 'driven';
  else if (has(/(\bCFA\b|בורג רציף|continuous flight)/i)) type = 'cfa';
  else if (has(/(כלונס|pile|bored)/i)) type = 'piles';
  else if (has(/(רפסודה|\braft\b|mat foundation)/i)) type = 'raft';
  else if (has(/(יסוד(?:ות)? בודד|isolated footing|pad footing)/i)) type = 'pads';
  else if (has(/(יסוד(?:ות)? עובר|strip footing)/i)) type = 'strips';
  const num = re => { const m = all.match(re); return m ? +m[1].replace(',', '.') : null; };
  const d = num(/(?:קוטר|\bD\b|Ø|DIA\.?|diameter)\s*=?\s*(\d{2,3})\s*(?:ס"מ|cm)?/i);
  const L = num(/(?:אורך|עומק|\bL\b|length|depth)\s*=?\s*(\d{1,2}(?:[.,]\d)?)\s*(?:מ'|m\b)/i);
  const t = num(/(?:רפסודה|raft)[^\n]{0,30}?(\d{2,3})\s*(?:ס"מ|cm)/i);
  const suspended = has(/(רצפה תלויה|תבניות קרטון|void former|suspended (?:ground )?slab|cardboard)/i);
  return { type, pileD: d ? d / 100 : null, pileL: L, raftT: t ? t / 100 : null, suspended };
}

// Pile symbols on a foundation plan: circles made of 4 curve segments, with no text inside (unlike axis bubbles).
export function findPileCircles(v) {
  const C = v.curves;
  const found = [];
  const used = new Set();
  for (let i = 0; i < C.length; i++) {
    if (used.has(i)) continue;
    const a = C[i], w = a.x1 - a.x0, h = a.y1 - a.y0;
    if (w < 1 || Math.abs(w - h) > w * 0.25) continue;
    // the 3 other quarters share a corner of this one: the circle's centre
    for (const [cx, cy] of [[a.x0, a.y0], [a.x1, a.y0], [a.x0, a.y1], [a.x1, a.y1]]) {
      const q = C.map((b, j) => [b, j]).filter(([b, j]) => j !== i && !used.has(j) && Math.abs((b.x1 - b.x0) - w) < w * 0.25
        && [[b.x0, b.y0], [b.x1, b.y0], [b.x0, b.y1], [b.x1, b.y1]].some(([x, y]) => Math.hypot(x - cx, y - cy) < w * 0.15));
      if (q.length >= 3) {
        const r = w;
        const inside = v.texts.some(t => Math.hypot(t.x - cx, t.y - cy) < r * 0.9);
        if (!inside) { found.push({ x: cx, y: cy, r }); used.add(i); q.slice(0, 3).forEach(([, j]) => used.add(j)); }
        break;
      }
    }
  }
  return found;
}
