// Ground levels around the building: existing ground (from the survey) and designed ground (from the site plan),
// both relative to the building's ±0.00. Used for the 3D terrain, spot-height markers and the ground checks.
// Between spot heights the ground is interpolated, so every surface between points is marked as estimated.

const fmt = v => `${v >= 0 ? '+' : ''}${v.toFixed(2)}`;

// inverse-distance interpolation between the located spots of one kind
export function groundAt(spots, x, z) {
  let sw = 0, sv = 0;
  for (const s of spots) {
    const d = Math.hypot(s.x - x, s.z - z);
    if (d < 0.05) return s.rel;
    const w = 1 / (d * d);
    sw += w; sv += w * s.rel;
  }
  return sw ? sv / sw : null;
}

const sid = s => `ground-${s.id}`;
const located = (site, kind) => (site?.spots || []).filter(s => s.kind === kind && s.x != null && s.rel != null);

// The building's footprint at ground level, from walls, columns and slabs of the ground floor.
export function footprint(els) {
  const g = els.filter(e => e.shape === 'box' && (e.level === 0) && ['wall', 'column', 'arch_column', 'slab', 'core_wall'].includes(e.type));
  if (!g.length) return null;
  const xs = g.flatMap(e => [e.c[0] - e.s[0] / 2, e.c[0] + e.s[0] / 2]), zs = g.flatMap(e => [e.c[2] - e.s[2] / 2, e.c[2] + e.s[2] / 2]);
  return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
}
const distOut = (f, x, z) => Math.hypot(Math.max(f.x0 - x, 0, x - f.x1), Math.max(f.z0 - z, 0, z - f.z1));

// Markers and surfaces for the model. Not stored: rebuilt from project.site on every load.
export function groundElements(project) {
  const site = project.site;
  if (!site?.spots?.length) return [];
  const out = [];
  const src = { sheet: site.source, rev: null, conf: 'גבוהה לנקודה עצמה (נקרא מהגיליון)' };
  let n = 0;
  for (const s of site.spots.filter(s => s.x != null && s.rel != null)) {
    const design = s.kind === 'design';
    out.push({ id: `ground-${s.id || ++n}`, shape: 'cyl', layer: 'site', lod: 1, level: null, type: design ? 'spot_design' : 'spot_existing',
      name: `${design ? 'גובה קרקע מתוכנן' : 'גובה קרקע קיים'} ${fmt(s.rel)}`, c: [s.x, s.rel + 0.35, s.z], r: 0.06, len: 0.7, axis: 'y',
      color: design ? '#2e7d32' : '#8d5a3b', noShadow: true,
      props: { 'גובה יחסי ל-±0.00': fmt(s.rel), ...(s.abs != null ? { 'גובה מוחלט': s.abs.toFixed(2) } : {}), 'סוג': design ? 'קרקע מתוכננת (פיתוח)' : 'קרקע קיימת (מדידה)' },
      src });
  }
  // surfaces: only where there are enough points, and over the area they cover
  for (const kind of ['existing', 'design']) {
    const pts = located(site, kind);
    if (pts.length < 3) continue;
    if (kind === 'design' && project.elements.some(e => e.layer === 'site' && /paving|parking|rubber|court/.test(e.type))) continue; // paving already shows it
    const x0 = Math.min(...pts.map(p => p.x)) - 2, x1 = Math.max(...pts.map(p => p.x)) + 2;
    const z0 = Math.min(...pts.map(p => p.z)) - 2, z1 = Math.max(...pts.map(p => p.z)) + 2;
    const nx = Math.min(60, Math.max(4, Math.round(x1 - x0))), nz = Math.min(60, Math.max(4, Math.round(z1 - z0)));
    const h = [];
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) h.push(groundAt(pts, x0 + (x1 - x0) * i / nx, z0 + (z1 - z0) * j / nz));
    const vals = pts.map(p => p.rel);
    out.push({ id: `ground-${kind}`, shape: 'terrain', layer: 'site', lod: kind === 'existing' ? 2 : 1, level: null, type: kind === 'existing' ? 'terrain_existing' : 'terrain_design',
      name: kind === 'existing' ? 'פני הקרקע הקיימת' : 'פני הקרקע המתוכננת', grid: { x0, x1, z0, z1, nx, nz, h },
      color: kind === 'existing' ? '#a0764f' : '#7fa35a', opacity: kind === 'existing' ? 0.45 : 1, wire: kind === 'existing', noShadow: kind === 'existing',
      props: { 'נקודות גובה': String(pts.length), 'טווח': `${fmt(Math.min(...vals))} עד ${fmt(Math.max(...vals))}` },
      est: { 'צורת השטח': `בין נקודות הגובה הקרקע הושלמה בחישוב (ממוצע משוקלל לפי מרחק). רק ${pts.length} הנקודות עצמן נקראו מהגיליון. כדי לדעת: מדידה עם יותר נקודות או קווי גובה` },
      src });
  }
  return out;
}

// ---------------- checks ----------------
// Thresholds are starting values for checking, editable per project, not quotes from a standard.
export function groundIssues(project, els, th) {
  const site = project.site;
  const out = [];
  if (!site?.spots?.length) return out;
  const f = footprint(els);
  const design = located(site, 'design'), exist = located(site, 'existing');
  const sheets = [site.source];
  const gap = th.minGroundGap;

  // 1. designed ground next to the building too close to (or above) the ground floor
  if (f && gap != null) {
    const near = design.filter(s => distOut(f, s.x, s.z) <= 3);
    const bad = near.filter(s => s.rel > -gap);
    if (bad.length) {
      const worst = bad.reduce((a, b) => (b.rel > a.rel ? b : a));
      const above = worst.rel >= 0;
      out.push({
        rule: 'ground_gap', severity: 'high',
        title: above ? `הקרקע המתוכננת ליד הבניין גבוהה מרצפת קומת הקרקע (${fmt(worst.rel)})` : `הקרקע המתוכננת ליד הבניין רק ${Math.round(-worst.rel * 100)} ס"מ מתחת לרצפה`,
        detail: `${bad.length} נקודות גובה בפיתוח, עד 3 מ' מהבניין, גבוהות מ-${fmt(-gap)}: ${bad.map(s => fmt(s.rel)).join(', ')}. מים מהחצר עלולים להיכנס לבניין או להרטיב את הקירות, ואין מקום לאיטום ולשיפוע.`,
        action: 'לבדוק עם האדריכל ויועץ האיטום את מפלסי הפיתוח ליד הבניין, ניקוז (תעלה, אבן שפה) ואיטום הקירות.',
        who: 'אדריכל, יועץ איטום, מתכנן הפיתוח', elements: bad.map(sid), sheets,
      });
    }
    // 2. an entrance: a step between the floor and the ground outside
    const doors = els.filter(e => e.type === 'door' && e.level === 0 && e.c && distOut(f, e.c[0], e.c[2]) < 0.6);
    for (const d of doors) {
      const s = design.filter(p => Math.hypot(p.x - d.c[0], p.z - d.c[2]) <= 3).sort((a, b) => Math.hypot(a.x - d.c[0], a.z - d.c[2]) - Math.hypot(b.x - d.c[0], b.z - d.c[2]))[0];
      if (!s || th.maxEntranceStep == null || -s.rel <= th.maxEntranceStep || s.rel > -gap) continue;
      out.push({
        rule: 'entrance_step', severity: 'medium',
        title: `${d.name}: מדרגה של ${Math.round(-s.rel * 100)} ס"מ בין הרצפה לפיתוח`,
        detail: `הרצפה ב-±0.00 והקרקע המתוכננת מול הדלת ב-${fmt(s.rel)}. בכניסה נגישה צריך מעבר כמעט מפולס או רמפה.`,
        action: 'לבדוק עם יועץ הנגישות והאדריכל: רמפה, מדרגה או שינוי מפלס הפיתוח.',
        who: 'אדריכל, יועץ נגישות', elements: [d.id, sid(s)], sheets,
      });
    }
    // 3. designed ground sloping toward the building
    const toward = [];
    const cx = (f.x0 + f.x1) / 2, cz = (f.z0 + f.z1) / 2;
    for (const a of design.filter(s => distOut(f, s.x, s.z) <= 3)) {
      const da = [a.x - cx, a.z - cz], la = Math.hypot(...da);
      for (const b of design) {
        const db = [b.x - cx, b.z - cz], lb = Math.hypot(...db);
        if (lb < la + 2 || lb > la + 12) continue;
        if ((da[0] * db[0] + da[1] * db[1]) / (la * lb) < 0.85) continue;
        if (b.rel - a.rel > 0.03) toward.push([a, b]);
      }
    }
    if (toward.length) {
      const [a, b] = toward[0];
      out.push({
        rule: 'slope_toward', severity: 'medium',
        title: `שיפוע הפיתוח לכיוון הבניין (${fmt(b.rel)} רחוק, ${fmt(a.rel)} צמוד)`,
        detail: `הקרקע המתוכננת רחוק מהבניין גבוהה מזו שצמודה אליו${toward.length > 1 ? `, ב-${toward.length} מקומות` : ''}. מי גשם יזרמו אל הקיר.`,
        action: 'לוודא ניקוז (קולטנים, תעלה) מול הקיר, או לתקן את מפלסי הפיתוח.',
        who: 'מתכנן הפיתוח, אדריכל', elements: [...new Set(toward.flatMap(x => x).map(sid))], sheets,
      });
    }
  }

  // 4. cut and fill: designed ground far from the existing ground
  if (exist.length >= 2 && design.length && th.maxCutFill != null) {
    const diffs = design.map(s => ({ s, d: s.rel - groundAt(exist, s.x, s.z) }));
    const cut = diffs.filter(x => x.d < -th.maxCutFill), fill = diffs.filter(x => x.d > th.maxCutFill);
    if (cut.length || fill.length) {
      const hasWall = els.some(e => /retaining|תמך/.test(e.type + e.name));
      const maxCut = cut.length ? Math.max(...cut.map(x => -x.d)) : 0, maxFill = fill.length ? Math.max(...fill.map(x => x.d)) : 0;
      out.push({
        rule: 'cut_fill', severity: hasWall ? 'info' : 'medium', assumed: 'הקרקע הקיימת בין נקודות המדידה הושלמה בחישוב',
        title: `פער של עד ${Math.max(maxCut, maxFill).toFixed(1)} מ' בין הקרקע הקיימת למתוכננת${hasWall ? '' : ', ואין קיר תמך במודל'}`,
        detail: `${cut.length ? `חפירה עד ${maxCut.toFixed(2)} מ' ב-${cut.length} נקודות. ` : ''}${fill.length ? `מילוי עד ${maxFill.toFixed(2)} מ' ב-${fill.length} נקודות. ` : ''}פער כזה מחייב בדרך כלל קיר תמך או מדרון, עבודות עפר ותיאום עם השכנים.`,
        action: 'לבקש תוכנית קירות תמך ותוכנית עפר, ולוודא גבול חפירה ודיפון ליד גבול המגרש.',
        who: 'מתכנן הפיתוח, קונסטרוקטור, יועץ קרקע', elements: [...cut, ...fill].map(x => sid(x.s)).concat(els.some(e => e.id === 'ground-existing') ? ['ground-existing'] : []), sheets,
      });
    }
  }
  return out;
}

// What is missing to know the ground.
export function groundMissing(project) {
  const site = project.site;
  if (!site?.spots?.length) return [{ title: 'אין מפלסי קרקע', count: null, need: 'תוכנית פיתוח או מדידה עם גבהים (קרקע קיימת ומתוכננת), והערה כמו ±0.00 = +48.60', impact: 'כניסת מים לבניין, מדרגות בכניסות, קירות תמך ועבודות עפר' }];
  const out = [];
  const unrel = site.spots.filter(s => s.rel == null).length;
  if (unrel) out.push({ title: 'לא ידוע כמה זה ±0.00 בגובה מוחלט', count: unrel, need: 'הערה בתוכנית כמו "±0.00 = +48.60" (בדרך כלל בתוכנית ההגשה או בחתך)', impact: 'אי אפשר להשוות את נקודות הגובה לרצפת הבניין' });
  const unloc = site.spots.filter(s => s.x == null).length;
  if (unloc) out.push({ title: 'לנקודות הגובה אין מיקום במודל', count: unloc, need: 'תוכנית פיתוח שבה מסומנים צירי הבניין (A, B, 1, 2...)', impact: 'בדיקות ליד הבניין ושיפועים' });
  if (!site.spots.some(s => s.kind === 'existing')) out.push({ title: 'אין גובה קרקע קיימת', count: null, need: 'מדידה (תוכנית מודד) עם גבהים', impact: 'חפירה, מילוי וקירות תמך' });
  return out;
}
