// Finishes are not one layer: each one is built by another subcontractor, one on top of the other,
// like the layers of an anatomy atlas: block wall -> plaster -> paint, membrane -> screed -> tiles.
// Here every finish element gets its own layer, and the coats that plans do not draw as shapes
// (plaster, paint, wet-room membranes) are drawn from the walls and floors they cover.

// old single "finishes" layer -> the layer of the trade that builds it, and its level of detail there
const REMAP = {
  roof_membrane: ['waterproof', 1], membrane: ['waterproof', 2],
  flooring: ['tiling', 1], cladding: ['tiling', 2],
  ceiling: ['drywall', 1],
  facade: ['facade', 1], parapet: ['facade', 1], gable: ['facade', 1],
};
export function splitFinishes(els) {
  for (const e of els) {
    if (e.layer === 'walls') { // the openings and railings belong to their own trades
      const kind = `${e.props?.['סוג'] || ''} ${e.name}`;
      if (e.type === 'window') { e.layer = 'aluminium'; e.lod = 1; }
      else if (e.type === 'door') { if (/אלומיניום|הזזה|ויטרינה|מסך|כניסה ראשית/.test(kind)) { e.layer = 'aluminium'; e.lod = 1; } else if (/פלדה|תעשייתית|ממ"ד/.test(kind)) { e.layer = 'metalwork'; e.lod = 1; } else { e.layer = 'doors'; e.lod = 1; } }
      else if (e.type === 'railing') { if (/זכוכית/.test(kind)) { e.layer = 'aluminium'; e.lod = 2; } else { e.layer = 'metalwork'; e.lod = 1; } }
      else if (e.lod > 2) e.lod = 2;
      continue;
    }
    if (e.layer !== 'finishes') continue;
    const [layer, lod] = REMAP[e.type] || ['tiling', 1];
    e.layer = layer; e.lod = lod;
  }
}

// Coats drawn from what they cover. Not stored with the project: rebuilt on every load.
export function coatElements(els) {
  const out = [];
  const wet = w => /רטוב|צמנטי/.test(`${w.name} ${w.props?.['טיח'] || ''}`);
  for (const w of els) {
    if (w.type !== 'wall' || w.shape !== 'box' || !w.s) continue;
    if (/מסך|זכוכית/.test(w.props?.['סוג'] || '')) continue; // glass: nothing to plaster
    const alongX = w.s[0] >= w.s[2];
    const grow = (d, extra) => (alongX ? [w.s[0], w.s[1], w.s[2] + extra] : [w.s[0] + extra, w.s[1], w.s[2]]);
    const base = { shape: 'box', level: w.level, c: [...w.c], src: { ...(w.src || {}), conf: 'הוסק: כל קיר בלוקים מקבל טיח וצבע לפי הגמרים' }, noShadow: true };
    const plasterType = w.props?.['טיח'] || w.props?.['טיח פנים'] || (wet(w) ? 'טיח צמנטי' : 'טיח גבס');
    out.push({ ...base, id: `coat-p-${w.id}`, layer: 'plaster', lod: 1, type: 'plaster_coat', name: `טיח, ${w.name}`, s: grow(w.s, 0.02), mat: 'plaster',
      props: { 'סוג': plasterType, 'עובי': '1.5 ס"מ (משוער)' }, est: { 'עובי': 'עובי טיח מקובל. כדי לדעת: מפרט טכני, פרק טיח' } });
    if (!wet(w)) out.push({ ...base, id: `coat-c-${w.id}`, layer: 'paint', lod: 1, type: 'paint_coat', name: `צבע, ${w.name}`, s: grow(w.s, 0.026), mat: 'paint',
      props: { 'סוג': 'צבע אקרילי (משוער)', 'שכבות': 'יסוד + 2' }, est: { 'סוג': 'לא נקרא מהתוכניות. כדי לדעת: רשימת גמרים' } });
  }
  // thermal insulation on the outer face of every outer wall, under the cladding
  const ext = els.filter(w => w.type === 'wall' && w.shape === 'box' && w.s && w.level != null && w.level >= 0 && (/חוץ|בידוד/.test(`${w.name} ${w.props?.['סוג'] || ''}`) || Math.min(w.s[0], w.s[2]) >= 0.2) && !/מסך|זכוכית/.test(w.props?.['סוג'] || ''));
  if (ext.length) {
    const xs = ext.map(w => w.c[0]), zs = ext.map(w => w.c[2]);
    const mx = (Math.min(...xs) + Math.max(...xs)) / 2, mz = (Math.min(...zs) + Math.max(...zs)) / 2;
    for (const w of ext) {
      const alongX = w.s[0] >= w.s[2], t = 0.05, half = Math.min(w.s[0], w.s[2]) / 2;
      const sign = alongX ? Math.sign(w.c[2] - mz) || 1 : Math.sign(w.c[0] - mx) || 1;
      const c = [...w.c]; c[alongX ? 2 : 0] += sign * (half + t / 2 + 0.003);
      out.push({ id: `coat-i-${w.id}`, shape: 'box', layer: 'insulation', lod: 1, level: w.level, type: 'insulation', name: `בידוד תרמי, ${w.name}`, c,
        s: alongX ? [w.s[0], w.s[1], t] : [t, w.s[1], w.s[2]], color: '#e3c84a', noShadow: true,
        props: { 'סוג': 'לוחות בידוד 5 ס"מ (משוער)' }, est: { 'סוג': 'לפי מקובל. כדי לדעת: יועץ תרמי או מפרט טכני' },
        src: { ...(w.src || {}), conf: 'הוסק: קיר חוץ מבודד' } });
    }
  }
  // a membrane under every wet-room floor, before the tiles
  for (const f of els.filter(e => e.type === 'flooring' && /רטוב/.test(e.name) && e.s)) {
    out.push({ id: `coat-w-${f.id}`, shape: 'box', layer: 'waterproof', lod: 2, level: f.level, type: 'membrane', name: `איטום רצפה, ${f.name.replace(/^ריצוף /, '')}`,
      c: [f.c[0], f.c[1] - f.s[1] / 2 - 0.008, f.c[2]], s: [f.s[0] + 0.1, 0.01, f.s[2] + 0.1], color: '#2c3136', noShadow: true,
      props: { 'סוג': 'איטום צמנטי גמיש, עלייה 10 ס"מ על הקירות', 'בדיקה': 'הצפה 24 שעות לפני ריצוף' }, src: { ...(f.src || {}), conf: 'הוסק: בכל חדר רטוב יש איטום מתחת לריצוף' } });
  }
  return out;
}
