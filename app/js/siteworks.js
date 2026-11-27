// What the site manager sees first every morning: the crane, the site fence, the site office and the scaffolding.
// And the excavation pit under the foundation. None of it is on the architect's plans, so it is drawn
// from the building's size and marked as a suggestion until a site layout plan (תוכנית התארגנות) is uploaded.

const EST = { 'מיקום': 'הצעה לפי גודל הבניין. כדי לדעת: תוכנית התארגנות אתר של הקבלן הראשי' };

export function siteworksElements(els, fp) {
  if (!fp) return [];
  const out = [];
  let n = 0;
  const top = Math.max(...els.filter(e => (e.layer === 'structure' || e.layer === 'facade') && e.c && e.s).map(e => e.c[1] + e.s[1] / 2), 3);
  const plot = els.find(e => e.type === 'plot' && e.pts);
  const xs = plot ? plot.pts.map(p => p[0]) : [fp.x0 - 5, fp.x1 + 5], zs = plot ? plot.pts.map(p => p[2]) : [fp.z0 - 5, fp.z1 + 5];
  const P = { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
  const src = { sheet: null, rev: null, conf: 'הצעה בלבד' };
  const add = o => out.push({ id: `sw-${++n}`, layer: 'siteworks', level: null, shape: 'box', src, est: EST, noShadow: false, ...o });
  // tower crane beside the building, high enough to clear the roof
  const cx = fp.x1 + 3.5, cz = (fp.z0 + fp.z1) / 2, H = top + 10, jib = Math.max(30, (fp.x1 - fp.x0) + 15);
  add({ lod: 1, type: 'crane', name: 'עגורן צריח', c: [cx, H / 2, cz], s: [1.6, H, 1.6], wire: true, color: '#f2b705', props: { 'גובה וו': `${Math.round(H - 2)} מ' (משוער)`, 'זרוע': `${Math.round(jib)} מ' (משוער)` } });
  add({ lod: 1, type: 'crane', name: 'זרוע העגורן', c: [cx - jib / 2 + 6, H + 0.6, cz], s: [jib, 1.2, 1.2], wire: true, color: '#f2b705' });
  add({ lod: 1, type: 'crane', name: 'משקל נגד', c: [cx + 7, H + 0.2, cz], s: [3, 2, 2], color: '#7d8590' });
  add({ lod: 1, type: 'crane', name: 'בסיס העגורן', c: [cx, 0.5, cz], s: [5, 1, 5], color: '#a9a49b' });
  // site fence along the plot
  const fh = 2, cxp = (P.x0 + P.x1) / 2, czp = (P.z0 + P.z1) / 2;
  for (const [nm, c, s] of [['דרום', [cxp, fh / 2, P.z0], [P.x1 - P.x0, fh, 0.06]], ['צפון', [cxp, fh / 2, P.z1], [P.x1 - P.x0, fh, 0.06]],
    ['מערב', [P.x0, fh / 2, czp], [0.06, fh, P.z1 - P.z0]], ['מזרח', [P.x1, fh / 2, czp], [0.06, fh, P.z1 - P.z0]]])
    add({ lod: 1, type: 'site_fence', name: `גדר אתר ${nm}`, c, s, color: '#2f5d46', props: { 'סוג': 'גדר איסכורית 2 מ\'' } });
  // site office and storage containers by the gate
  add({ lod: 1, type: 'container', name: 'מכולת משרד אתר', c: [P.x0 + 4, 1.3, P.z0 + 2], s: [6, 2.6, 2.4], color: '#e6e1d6', props: { 'שימוש': 'משרד מנהל העבודה' } });
  add({ lod: 1, type: 'container', name: 'מכולת כלים', c: [P.x0 + 10.5, 1.3, P.z0 + 2], s: [6, 2.6, 2.4], color: '#2b6ca3', props: { 'שימוש': 'אחסון כלים' } });
  add({ lod: 3, type: 'storage', name: 'שטח אחסון חומרים', c: [P.x1 - 5, 0.02, P.z1 - 4], s: [8, 0.04, 6], color: '#c9b79c', props: { 'שימוש': 'ברזל, בלוקים, טפסות' } });
  // scaffolding: one frame per storey on every facade
  const sh = 3.0, o = 0.9;
  for (let y = 0; y < top - 0.5; y += sh) {
    const h = Math.min(sh, top - y + 1), yc = y + h / 2;
    for (const [c, s] of [[[(fp.x0 + fp.x1) / 2, yc, fp.z0 - o], [fp.x1 - fp.x0 + 2 * o, h, 0.8]], [[(fp.x0 + fp.x1) / 2, yc, fp.z1 + o], [fp.x1 - fp.x0 + 2 * o, h, 0.8]],
      [[fp.x0 - o, yc, (fp.z0 + fp.z1) / 2], [0.8, h, fp.z1 - fp.z0]], [[fp.x1 + o, yc, (fp.z0 + fp.z1) / 2], [0.8, h, fp.z1 - fp.z0]]])
      add({ lod: 2, type: 'scaffold', name: 'פיגום', c, s, wire: true, color: '#c46a1b', props: { 'סוג': 'פיגום תקני, בדיקת בודק מוסמך לפני שימוש' } });
  }
  return out;
}

// The pit dug for the foundation: from the bottom of the foundation up to the ground.
export function excavation(fnd, fp) {
  if (!fp || !fnd.length) return [];
  const bottoms = fnd.filter(e => e.type !== 'pile' && e.type !== 'shoring_wall' && e.c && e.s).map(e => e.c[1] - e.s[1] / 2);
  if (!bottoms.length) return [];
  const bot = Math.min(...bottoms) - 0.1, m = fnd.some(e => e.type === 'shoring_wall') ? 0.6 : 1.0;
  const w = fp.x1 - fp.x0 + 2 * m, d = fp.z1 - fp.z0 + 2 * m, h = -0.05 - bot;
  return [{ id: 'sw-pit', layer: 'earthworks', lod: 1, level: -1, shape: 'box', type: 'excavation', name: 'בור החפירה', c: [(fp.x0 + fp.x1) / 2, bot + h / 2, (fp.z0 + fp.z1) / 2], s: [w, h, d],
    color: '#9b7a55', opacity: 0.35, noShadow: true,
    props: { 'עומק': `${h.toFixed(2)} מ'`, 'נפח (בערך)': `${Math.round(w * d * h)} מ"ק`, 'הערה': 'עומק לפי תחתית הביסוס. שיפועי חפירה ודיפון לפי יועץ הקרקע' },
    src: { sheet: null, rev: null, conf: 'הוסק מהביסוס' } }];
}
