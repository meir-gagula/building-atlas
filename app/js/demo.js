// A sample building generated in code, one for every building type.
// It has every system, and a few mistakes planted on purpose so the checks have something to find.
// Units: metres. x = east, y = up, z = north.
import { TYPE_BY_ID } from './buildingTypes.js';
import { tradesFor, sampleProgress, matrixColumns } from './trades.js';
import { detectRooms, roomElements, furnish } from './rooms.js';
import { sampleInspections } from './workflow.js';
export const DEMO_VERSION = 18;

const ST = 0.22;   // slab thickness
const BD = 0.38;   // beam depth below slab
const BW = 0.30;   // beam width
const r2 = v => Math.round(v * 100) / 100;

const SHEET_LIST = [
  ['A-000', 'תוכנית הגשה וקווי בניין', 'אדריכלות', 'ב', '2026-03-02'],
  ['A-101', 'תוכנית קומת קרקע', 'אדריכלות', 'ד', '2026-09-14'],
  ['A-102', 'תוכנית קומה טיפוסית', 'אדריכלות', 'ד', '2026-09-14'],
  ['A-501', 'רשימת גמרים', 'אדריכלות', 'ב', '2026-08-01'],
  ['S-001', 'הערות כלליות לקונסטרוקציה', 'קונסטרוקציה', 'א', '2026-05-10'],
  ['S-101', 'תוכנית ביסוס', 'קונסטרוקציה', 'ג', '2026-07-20'],
  ['S-201', 'תוכנית תקרות וקורות', 'קונסטרוקציה', 'ג', '2026-08-15'],
  ['S-301', 'רשימות ברזל', 'קונסטרוקציה', 'ב', '2026-08-15'],
  ['E-101', 'תוכנית חשמל קומה טיפוסית', 'חשמל', 'ב', '2026-06-30'],
  ['E-101', 'תוכנית חשמל קומה טיפוסית', 'חשמל', 'ג', '2026-11-02', true],
  ['P-101', 'תוכנית אינסטלציה', 'אינסטלציה', 'ב', '2026-07-01'],
  ['M-201', 'תוכנית מיזוג אוויר', 'מיזוג אוויר', 'א', '2026-07-11'],
  ['F-101', 'תוכנית ספרינקלרים', 'כיבוי אש', 'א', '2026-07-25'],
  ['FS-001', 'תוכנית בטיחות אש', 'בטיחות', 'א', '2026-04-18'],
  ['L-001', 'תוכנית פיתוח', 'פיתוח', 'ב', '2026-06-12'],
  ['ID-101', 'תוכנית עיצוב פנים ומטבח', 'עיצוב פנים', 'א', '2026-10-20'],
];

const FACADE_MAT = { stone: 'stone', render: 'renderWhite', renderColor: 'renderColor', metal: 'metalPanel', curtain: 'spandrel', curtainSouth: 'stone' };

export function buildDemoProject(typeId = 'saturated') {
  const T = TYPE_BY_ID[typeId] || TYPE_BY_ID.saturated;
  typeId = T.id;
  const X = T.X, Z = T.Z, NF = T.floors, FH = T.fh;
  const nx = X.length, nz = Z.length, W = X[nx - 1], D = Z[nz - 1], z1 = Z[1];
  const XN = 'ABCDEFGHJK'.split('').slice(0, nx), ZN = ['1', '2', '3', '4'].slice(0, nz);
  const COL = W > 30 ? 0.5 : 0.4;
  const FLOORS = Array.from({ length: NF }, (_, i) => i);
  const e = i => i * FH;
  const hc = FH - ST - BD;                         // ceiling / beam bottom above the floor
  const pf = Math.min(1, NF - 1), pf2 = Math.min(2, NF - 1);
  const xl = X[nx - 2];                            // start of the last bay
  const mBay = Math.floor((nx - 1) / 2), xc = (X[mBay] + X[mBay + 1]) / 2;
  const hasCore = T.core && W >= 15 && D - z1 >= 4;
  const wet = D - z1 >= 2.5;
  const floorName = i => (i === 0 ? 'קומת קרקע' : i === NF ? 'גג' : `קומה ${i}`);
  const facadeMat = i => (T.facade === 'renderStoneBase' ? (i === 0 ? 'stone' : 'renderWhite') : FACADE_MAT[T.facade] || 'stone');
  const curtainOn = side => T.facade === 'curtain' || (T.facade === 'curtainSouth' && side === 'south');

  const SHEETS = SHEET_LIST.filter(s => T.sprinklers || s[0] !== 'F-101').map(([no, title, disc, rev, date, notApplied], k) =>
    ({ id: `sh${k + 1}`, no, title, disc, rev, date, notApplied: !!notApplied, demo: true }));
  const USED = {};
  for (const s of SHEETS) if (!s.notApplied) USED[s.no] = s.rev;

  const els = [];
  let n = 0;
  const add = (o) => { o.id = `${o.layer}-${++n}`; els.push(o); return o; };
  const src = (sheet, conf = 'גבוהה (נקרא מהשרטוט)') => ({ sheet, rev: USED[sheet], conf });
  const box = (o) => add({ shape: 'box', ...o });
  const cyl = (o) => add({ shape: 'cyl', ...o });
  const site = (o) => add({ shape: 'box', layer: 'site', level: null, src: src('L-001'), props: {}, ...o });

  // ---------------- site ----------------
  const yard = T.site.includes('schoolyard') ? 20 : T.site.includes('playground') ? 11 : T.site.includes('pool') ? 9 : 7;
  const P0 = { x0: -6, x1: W + (T.parking ? 9 : 6), z0: -6, z1: D + yard };
  add({ shape: 'line', layer: 'site', lod: 1, level: null, type: 'plot', name: 'גבול מגרש',
    pts: [[P0.x0, 0.03, P0.z0], [P0.x1, 0.03, P0.z0], [P0.x1, 0.03, P0.z1], [P0.x0, 0.03, P0.z1], [P0.x0, 0.03, P0.z0]],
    props: { 'שטח': `${Math.round((P0.x1 - P0.x0) * (P0.z1 - P0.z0))} מ"ר` }, src: src('A-000') });
  const blRear = T.balconies ? D + 1.5 : D + 4;
  add({ shape: 'line', layer: 'site', lod: 1, level: null, type: 'building_line', name: 'קווי בניין', dashed: true, color: '#c0392b',
    rect: { x0: -3, x1: W + 3, z0: -3, z1: blRear },
    pts: [[-3, 0.05, -3], [W + 3, 0.05, -3], [W + 3, 0.05, blRear], [-3, 0.05, blRear], [-3, 0.05, -3]],
    props: { 'קדמי (דרום)': "3 מ'", 'צדדיים': "3 מ'", 'אחורי (צפון)': `${r2(blRear - D)} מ'` }, src: src('A-000') });
  // the street in front: road, curb, sidewalk, markings, street lights
  const sx0 = P0.x0 - 14, sx1 = P0.x1 + 14, sw = sx1 - sx0, smid = (sx0 + sx1) / 2;
  site({ lod: 1, type: 'road', name: 'כביש', c: [smid, -0.1, -13.5], s: [sw, 0.06, 8], props: { 'סוג': 'אספלט, רחוב עירוני' } });
  site({ lod: 1, type: 'sidewalk', name: 'מדרכה', c: [smid, -0.02, -7.75], s: [sw, 0.16, 3.5], props: { 'ריצוף': 'אבנים משתלבות' } });
  site({ lod: 1, type: 'curb', name: 'אבן שפה', c: [smid, 0, -9.55], s: [sw, 0.2, 0.15], props: { 'סוג': 'אבן שפה מבטון' } });
  for (let x = sx0 + 2; x < sx1 - 3; x += 6) site({ lod: 2, type: 'marking', name: 'סימון כביש', c: [x + 1.5, -0.065, -13.5], s: [3, 0.01, 0.12], noShadow: true });
  for (let x = sx0 + 6; x < sx1; x += 16) {
    add({ shape: 'cyl', layer: 'site', lod: 3, level: null, type: 'lamp_pole', name: 'עמוד תאורת רחוב', c: [x, 3, -9.2], r: 0.07, len: 6, axis: 'y', props: { 'גובה': "6 מ'" }, src: src('L-001') });
    site({ lod: 3, type: 'lamp_head', name: 'גוף תאורה', c: [x, 6, -9.9], s: [0.35, 0.12, 0.7], props: { 'סוג': 'LED' } });
  }
  site({ lod: 2, type: 'paving', name: 'שביל כניסה', c: [W / 2, -0.06, -3.2], s: [3.5, 0.1, 5.6], props: { 'ריצוף': 'אבן משתלבת 6 ס"מ' } });
  site({ lod: 2, type: 'paving', name: 'מדרכה היקפית', c: [W / 2, -0.07, -0.9], s: [W + 2, 0.1, 1.2], props: { 'ריצוף': 'אבן משתלבת' } });
  if (T.parking) {
    site({ lod: 2, type: 'parking', name: 'חניה', c: [W + 4.5, -0.08, D / 2], s: [5.4, 0.08, D + 2], props: { 'מקומות': `${Math.floor((D + 2) / 2.5)}`, 'ריצוף': 'אספלט' } });
    for (let z = -1; z <= D + 1.01; z += 2.5) site({ lod: 2, type: 'marking', name: 'סימון חניה', c: [W + 4.7, -0.035, z], s: [5, 0.01, 0.1], noShadow: true });
  }
  if (T.site.includes('plaza')) site({ lod: 2, type: 'paving', name: 'רחבת כניסה', c: [W / 2, -0.065, -3.2], s: [W + 6, 0.1, 5.6], props: { 'ריצוף': 'אבן גרניט פורצלן 40/80' } });
  if (T.site.includes('yard')) site({ lod: 2, type: 'parking', name: 'חצר תפעולית', c: [W / 2, -0.075, -3.2], s: [W + 6, 0.08, 5.6], props: { 'ריצוף': 'אספלט לרכב כבד' } });
  if (T.site.includes('schoolyard')) {
    const cx = Math.min(W / 2, 16), cz = D + 10;
    site({ lod: 2, type: 'court', name: 'מגרש ספורט', c: [cx, -0.06, cz], s: [28, 0.08, 15], props: { 'משטח': 'אספלט צבוע' } });
    for (const [c, s] of [[[cx, -0.015, cz - 7.3], [28, 0.01, 0.08]], [[cx, -0.015, cz + 7.3], [28, 0.01, 0.08]], [[cx - 13.9, -0.015, cz], [0.08, 0.01, 15]], [[cx + 13.9, -0.015, cz], [0.08, 0.01, 15]], [[cx, -0.015, cz], [0.08, 0.01, 15]]]) {
      site({ lod: 2, type: 'marking', name: 'סימון מגרש', c, s, noShadow: true });
    }
    for (const dx of [-12.6, 12.6]) {
      add({ shape: 'cyl', layer: 'site', lod: 3, level: null, type: 'lamp_pole', name: 'עמוד סל', c: [cx + dx * 1.07, 1.6, cz], r: 0.06, len: 3.2, axis: 'y', props: {}, src: src('L-001') });
      site({ lod: 3, type: 'board', name: 'לוח סל', c: [cx + dx, 3.05, cz], s: [0.04, 1.05, 1.8] });
    }
    for (const x of [2, 8, 14]) add({ shape: 'cyl', layer: 'site', lod: 3, level: null, type: 'lamp_pole', name: 'עמוד הצללה', c: [x, 1.75, D + 2.4], r: 0.08, len: 3.5, axis: 'y', props: {}, src: src('L-001') });
    site({ lod: 3, type: 'sail', name: 'הצללה', c: [8, 3.5, D + 2.4], s: [13, 0.04, 3.4], props: { 'סוג': 'בד הצללה' } });
  }
  if (T.site.includes('playground')) {
    site({ lod: 2, type: 'rubber', name: 'משטח גומי', c: [W / 2, -0.06, D + 5.5], s: [W - 2, 0.08, 7], props: { 'משטח': 'גומי יצוק בולם זעזועים' } });
    site({ lod: 2, type: 'sand', name: 'ארגז חול', c: [W - 3, 0.05, D + 3.3], s: [3, 0.2, 2.4] });
    for (const [x, z] of [[1.5, D + 2.3], [W - 1.5, D + 2.3], [1.5, D + 8.7], [W - 1.5, D + 8.7]]) add({ shape: 'cyl', layer: 'site', lod: 3, level: null, type: 'lamp_pole', name: 'עמוד מפרש הצללה', c: [x, 1.8, z], r: 0.07, len: 3.6, axis: 'y', props: {}, src: src('L-001') });
    site({ lod: 3, type: 'sail', name: 'מפרש הצללה', c: [W / 2, 3.4, D + 5.5], s: [W - 3, 0.04, 6.4], rot: [0.05, 0, 0.03], props: { 'סוג': 'בד הצללה HDPE' } });
    site({ lod: 3, type: 'play', name: 'מגלשה', c: [4, 0.75, D + 6], s: [0.6, 0.05, 3], rot: [0.5, 0, 0], color: '#e0a100', props: { 'סוג': 'מגלשה' } });
    site({ lod: 3, type: 'play', name: 'במת מגלשה', c: [4, 0.7, D + 7.7], s: [1.2, 1.4, 1.2], color: '#2f7fc1' });
  }
  if (T.site.includes('pool')) {
    site({ lod: 2, type: 'paving', name: 'דק סביב בריכה', c: [W / 2, -0.06, D + 4.3], s: [10, 0.1, 6], mat: 'wood', props: { 'ריצוף': 'דק עץ' } });
    site({ lod: 2, type: 'pool_water', name: 'בריכה', c: [W / 2, -0.03, D + 4.3], s: [7, 0.06, 3.2], props: { 'מידות': "7×3.2 מ'" } });
  }
  const metalFence = T.site.includes('fenceMetal');
  const fenceH = metalFence ? 1.8 : 1.5;
  for (const [c, s, nm] of [[[(P0.x0 + P0.x1) / 2, fenceH / 2, P0.z1], [P0.x1 - P0.x0, fenceH, 0.2], 'צפון'],
    [[P0.x0, fenceH / 2, (P0.z0 + P0.z1) / 2], [0.2, fenceH, P0.z1 - P0.z0], 'מערב'], [[P0.x1, fenceH / 2, (P0.z0 + P0.z1) / 2], [0.2, fenceH, P0.z1 - P0.z0], 'מזרח'],
    [[(P0.x0 + W / 2 - 2) / 2, fenceH / 2, P0.z0], [W / 2 - 2 - P0.x0, fenceH, 0.2], 'דרום'], [[(W / 2 + 2 + P0.x1) / 2, fenceH / 2, P0.z0], [P0.x1 - W / 2 - 2, fenceH, 0.2], 'דרום']]) {
    site({ lod: 3, type: 'fence', name: `גדר ${nm}`, c, s, mat: metalFence ? 'fenceMetal' : 'stone', noShadow: metalFence,
      props: { 'סוג': metalFence ? 'גדר מוטות פלדה' : 'גדר בנויה + חיפוי אבן', 'גובה': `${fenceH} מ'` } });
  }
  if (T.site.includes('hedges')) site({ lod: 3, type: 'hedge', name: 'גדר חיה', c: [P0.x0 + 0.6, 0.6, (P0.z0 + P0.z1) / 2], s: [0.8, 1.2, P0.z1 - P0.z0 - 1] });
  for (const [x, z] of [[P0.x0 + 2, P0.z1 - 2], [P0.x1 - 2, P0.z1 - 2], [P0.x0 + 2, -3.5], [P0.x1 - 2.5, -4], [W * 0.3, P0.z1 - 1.8], [sx0 + 8, -7.8], [sx1 - 8, -7.8], [smid, -7.8]]) {
    add({ shape: 'sphere', layer: 'site', lod: 3, level: null, type: 'tree', name: 'עץ', c: [x, 3, z], r: 1.4, props: { 'מין': 'זית (לדוגמה)' }, src: src('L-001') });
  }

  // the foundation is drawn when the project opens (foundation.js), from the columns and the foundation type

  // ---------------- structure ----------------
  for (let i = 0; i <= NF; i++) box({ layer: 'structure', lod: 1, level: i, type: 'slab', name: i === 0 ? 'רצפת קרקע' : i === NF ? 'תקרת גג' : `תקרה מעל ${floorName(i - 1)}`,
    c: [W / 2, e(i) - ST / 2, D / 2], s: [W + 0.4, ST, D + 0.4], props: { 'בטון': 'ב-30', 'עובי': '22 ס"מ' }, src: src('S-201') });
  for (const i of FLOORS) X.forEach((x, a) => Z.forEach((z, b) => {
    const planted = i === pf2 && a === nx - 1 && b === nz - 1;
    box({ layer: 'structure', lod: 1, level: i, type: 'column', grid: `${XN[a]}${ZN[b]}`, name: `עמוד ${XN[a]}${ZN[b]}, ${floorName(i)}`,
      c: [x, e(i) + (FH - ST) / 2, z], s: [COL, FH - ST, COL],
      props: { 'בטון': planted ? 'ב-25' : 'ב-30', 'חתך': `${COL * 100}/${COL * 100} ס"מ`, 'זיון': '4Ø20, חישוקים Ø8 כל 15' }, src: src('S-201') });
  }));
  if (T.balconies) for (let i = 1; i < NF; i++) for (const [a, b] of [[X[0] + 1, X[1] - 1], [xl + 1, W - 1]]) {
    box({ layer: 'structure', lod: 1, level: i, type: 'balcony', name: `מרפסת ${floorName(i)} ${a < W / 2 ? 'מערב' : 'מזרח'}`,
      c: [(a + b) / 2, e(i) - ST / 2, D + 1.2], s: [b - a, ST, 2.0], props: { 'בטון': 'ב-30', 'בליטה': "2.0 מ'" }, src: src('S-201') });
    box({ layer: 'walls', lod: 3, level: i, type: 'railing', name: `מעקה זכוכית מרפסת, ${floorName(i)}`, c: [(a + b) / 2, e(i) + 0.55, D + 2.15], s: [b - a, 1.1, 0.03],
      props: { 'סוג': 'זכוכית מחוסמת רבודה', 'גובה': "1.10 מ'" }, src: src('A-102') });
  }
  for (let i = 1; i <= NF; i++) {
    const yb = e(i) - ST - BD / 2;
    Z.forEach((z, b) => { for (let k = 0; k < nx - 1; k++) box({ layer: 'structure', lod: 2, level: i - 1, type: 'beam', name: `קורה ציר ${ZN[b]} (${XN[k]}-${XN[k + 1]}), ${floorName(i - 1)}`,
      c: [(X[k] + X[k + 1]) / 2, yb, z], s: [X[k + 1] - X[k] - COL, BD, BW], props: { 'בטון': 'ב-30', 'חתך': '30/60 ס"מ' }, src: src('S-201') }); });
    X.forEach((x, a) => { for (let k = 0; k < nz - 1; k++) box({ layer: 'structure', lod: 2, level: i - 1, type: 'beam', name: `קורה ציר ${XN[a]} (${ZN[k]}-${ZN[k + 1]}), ${floorName(i - 1)}`,
      c: [x, yb, (Z[k] + Z[k + 1]) / 2], s: [BW, BD, Z[k + 1] - Z[k] - COL], props: { 'בטון': 'ב-30', 'חתך': '30/60 ס"מ' }, src: src('S-201') }); });
  }
  if (hasCore) for (const i of FLOORS) {
    const h = FH - ST, y = e(i) + h / 2, p = { 'בטון': 'ב-30', 'עובי': '20 ס"מ' };
    box({ layer: 'structure', lod: 3, level: i, type: 'core_wall', name: `קיר גרעין מערבי, ${floorName(i)}`, c: [xc - 1.5, y, D - 1.65], s: [0.2, h, 2.7], props: p, src: src('S-201') });
    box({ layer: 'structure', lod: 3, level: i, type: 'core_wall', name: `קיר גרעין מזרחי, ${floorName(i)}`, c: [xc + 1.5, y, D - 1.65], s: [0.2, h, 2.7], props: p, src: src('S-201') });
    box({ layer: 'structure', lod: 3, level: i, type: 'core_wall', name: `קיר גרעין דרומי, ${floorName(i)}`, c: [xc - 1.05, y, D - 2.9], s: [0.9, h, 0.2], props: p, src: src('S-201') });
    box({ layer: 'structure', lod: 3, level: i, type: 'core_wall', name: `קיר גרעין דרומי, ${floorName(i)}`, c: [xc + 1.05, y, D - 2.9], s: [0.9, h, 0.2], props: p, src: src('S-201') });
  }

  // ---------------- rebar ----------------
  const rb = { layer: 'rebar', shape: 'cyl', r: 0.012 };
  for (const i of FLOORS) X.forEach((x, a) => Z.forEach((z, b) => {
    const o = COL / 2 - 0.06;
    for (const [dx, dz] of [[-o, -o], [o, -o], [-o, o], [o, o]]) add({ ...rb, lod: 1, level: i, type: 'rebar_col', name: `ברזל עמוד ${XN[a]}${ZN[b]}, ${floorName(i)}`,
      c: [x + dx, e(i) + (FH - ST) / 2, z + dz], len: FH - ST, axis: 'y', props: { 'קוטר': 'Ø20', 'כמות בעמוד': '4', 'חפייה': '50 קוטרים' }, src: src('S-301') });
  }));
  for (let i = 1; i <= NF; i++) {
    const yBot = e(i) - ST - BD + 0.05, yTop = e(i) - 0.05;
    const bars = (c0, len, axis, name) => {
      for (const [dy, off] of [[yBot, -0.09], [yBot, 0.09], [yTop, -0.09], [yTop, 0.09]]) {
        const c = axis === 'x' ? [c0[0], dy, c0[2] + off] : [c0[0] + off, dy, c0[2]];
        add({ ...rb, r: 0.01, lod: 2, level: i - 1, type: 'rebar_beam', name, c, len, axis, props: { 'קוטר': 'Ø16', 'תחתון': '2Ø16', 'עליון': '2Ø16', 'חישוקים': 'Ø8 כל 15' }, src: src('S-301') });
      }
    };
    Z.forEach((z, b) => { for (let k = 0; k < nx - 1; k++) bars([(X[k] + X[k + 1]) / 2, 0, z], X[k + 1] - X[k], 'x', `ברזל קורה ציר ${ZN[b]}, ${floorName(i - 1)}`); });
    X.forEach((x, a) => { for (let k = 0; k < nz - 1; k++) bars([x, 0, (Z[k] + Z[k + 1]) / 2], Z[k + 1] - Z[k], 'z', `ברזל קורה ציר ${XN[a]}, ${floorName(i - 1)}`); });
    add({ shape: 'grid', layer: 'rebar', lod: 3, level: i - 1, type: 'rebar_mesh', name: `רשת ברזל ${i === NF ? 'תקרת גג' : `תקרה מעל ${floorName(i - 1)}`}`,
      x0: -0.15, x1: W + 0.15, z0: -0.15, z1: D + 0.15, y: e(i) - 0.04, step: 0.5, props: { 'רשת': 'Ø10 כל 20, עליון ותחתון', 'כיסוי': '2.5 ס"מ' }, src: src('S-301') });
  }

  // ---------------- walls, openings, cladding ----------------
  function wallRun({ axis, at, from, to, base, h, t, level, lod, name, props, sheet, openings = [] }) {
    const mk = (a, b, y0, y1) => {
      if (b - a < 0.01 || y1 - y0 < 0.01) return;
      box({ layer: 'walls', lod, level, type: 'wall', name, props, src: src(sheet),
        c: axis === 'x' ? [(a + b) / 2, (y0 + y1) / 2, at] : [at, (y0 + y1) / 2, (a + b) / 2], s: axis === 'x' ? [b - a, y1 - y0, t] : [t, y1 - y0, b - a] });
    };
    let cur = from;
    for (const o of [...openings].sort((p, q) => p.at - q.at)) {
      const a = o.at - o.w / 2, b = o.at + o.w / 2;
      mk(cur, a, base, base + h); mk(a, b, base, base + o.sill); mk(a, b, base + o.sill + o.h, base + h);
      cur = b;
      const cy = base + o.sill + o.h / 2;
      box({ layer: 'walls', lod: 3, level, type: o.kind, w: o.w, sill: o.sill, oh: o.h, name: `${o.kind === 'door' ? 'דלת' : 'חלון'} ${o.label || ''}`.trim(),
        c: axis === 'x' ? [o.at, cy, at] : [at, cy, o.at], s: axis === 'x' ? [o.w, o.h, 0.06] : [0.06, o.h, o.w],
        props: { 'סוג': o.type || (o.kind === 'door' ? 'דלת עץ' : 'חלון אלומיניום'), 'רוחב/גובה': `${Math.round(o.w * 100)}/${Math.round(o.h * 100)} ס"מ`,
          ...(o.sill ? { 'גובה אדן': `${Math.round(o.sill * 100)} ס"מ` } : {}) }, src: src(sheet) });
    }
    mk(cur, to, base, base + h);
  }
  const CLAD_NAME = { stone: 'אבן נסורה 3 ס"מ', renderWhite: 'טיח חוץ לבן', renderColor: 'טיח חוץ צבעוני', metalPanel: 'פנלי פח מבודדים', spandrel: 'פנל אלומיניום (ספנדרל)' };
  function cladRun({ axis, at, out, from, to, level, openings, mat }) {
    const y0 = level === 0 ? -0.1 : e(level) - ST, y1 = e(level + 1) - ST, pos = at + out * (COL / 2 + 0.025);
    const mk = (a, b, ya, yb) => {
      if (b - a < 0.01 || yb - ya < 0.01) return;
      box({ layer: 'finishes', lod: 3, level, type: 'facade', mat, name: `חיפוי חוץ, ${floorName(level)}`, props: { 'חיפוי': CLAD_NAME[mat] || mat }, src: src('A-501'),
        c: axis === 'x' ? [(a + b) / 2, (ya + yb) / 2, pos] : [pos, (ya + yb) / 2, (a + b) / 2], s: axis === 'x' ? [b - a, yb - ya, 0.04] : [0.04, yb - ya, b - a] });
    };
    let cur = from;
    for (const o of [...openings].sort((p, q) => p.at - q.at)) {
      const a = o.at - o.w / 2, b = o.at + o.w / 2, base = e(level);
      mk(cur, a, y0, y1); mk(a, b, y0, base + o.sill); mk(a, b, base + o.sill + o.h, y1); cur = b;
    }
    mk(cur, to, y0, y1);
  }
  const extProps = { 'סוג': 'בלוק 22 + בידוד תרמי', 'טיח פנים': 'טיח גבס', 'מקדם בידוד': 'לפי ת"י 1045' };
  const intProps = { 'סוג': 'בלוק 10', 'טיח': 'טיח גבס' };
  const wetProps = { 'סוג': 'בלוק 10', 'טיח': 'טיח צמנטי (חדר רטוב)', 'איטום': 'עד גובה 2.10' };
  const bayOpenings = (a0, a1, side, i, k) => {
    const bay = a1 - a0, mid = (a0 + a1) / 2;
    if (curtainOn(side)) return [{ kind: 'window', at: mid, w: bay - COL - 0.1, sill: 0.1, h: hc - 0.15, type: 'קיר מסך זכוכית', label: `CW ${floorName(i)}` }];
    if (typeId === 'industrial') {
      return side === 'south' ? [{ kind: 'door', at: mid, w: 4, sill: 0, h: 4.5, type: 'דלת תעשייתית מתרוממת', label: `משאיות ${k + 1}` }]
        : [{ kind: 'window', at: mid, w: bay - 3, sill: hc - 1.6, h: 1.2, label: 'חלון סרט עליון' }];
    }
    if (bay >= 7) return [{ kind: 'window', at: a0 + bay / 3, w: 2.0, sill: 0.9, h: 1.5, label: `W1 ${floorName(i)}` }, { kind: 'window', at: a0 + 2 * bay / 3, w: 2.0, sill: 0.9, h: 1.5, label: `W1 ${floorName(i)}` }];
    return [{ kind: 'window', at: mid, w: Math.min(1.6, bay - 2), sill: 0.9, h: 1.5, label: `W1 ${floorName(i)}` }];
  };
  for (const i of FLOORS) {
    const sheet = i === 0 ? 'A-101' : 'A-102', base = e(i);
    for (let k = 0; k < nx - 1; k++) {
      const a = X[k] + COL / 2, b = X[k + 1] - COL / 2, mid = (X[k] + X[k + 1]) / 2;
      const ends = [X[k] - (k === 0 ? COL / 2 + 0.045 : 0), X[k + 1] + (k === nx - 2 ? COL / 2 + 0.045 : 0)];
      let south = bayOpenings(X[k], X[k + 1], 'south', i, k);
      if (i === 1 && k === 0 && T.th.minSillUpper && !curtainOn('south')) south = south.map((o, j) => (j === 0 ? { ...o, sill: 0.6, h: 1.8, label: `W1א ${floorName(i)}` } : o));
      if (i === 0 && k === mBay && typeId !== 'industrial') south = [{ kind: 'door', at: mid, w: curtainOn('south') ? 2.0 : 1.4, sill: 0, h: 2.3, type: 'דלת כניסה ראשית', label: 'כניסה' }];
      wallRun({ axis: 'x', at: 0, from: a, to: b, base, h: hc, t: 0.25, level: i, lod: 1, name: `קיר חוץ דרומי, ${floorName(i)}`, props: extProps, sheet, openings: south });
      cladRun({ axis: 'x', at: 0, out: -1, from: ends[0], to: ends[1], level: i, openings: south, mat: curtainOn('south') ? 'spandrel' : facadeMat(i) });
      let north;
      if (curtainOn('north') || typeId === 'industrial') north = bayOpenings(X[k], X[k + 1], 'north', i, k);
      else if (k === mBay) north = [{ kind: 'window', at: mid, w: 1.2, sill: 0.9, h: i === pf ? hc - 0.7 : 1.5, label: `W3 ${floorName(i)}` }];
      else if (T.balconies && i > 0 && (k === 0 || k === nx - 2)) north = [{ kind: 'window', at: mid, w: 2.4, sill: 0, h: 2.3, type: 'דלת הזזה אלומיניום', label: `מרפסת ${floorName(i)}` }];
      else north = bayOpenings(X[k], X[k + 1], 'north', i, k);
      wallRun({ axis: 'x', at: D, from: a, to: b, base, h: hc, t: 0.25, level: i, lod: 1, name: `קיר חוץ צפוני, ${floorName(i)}`, props: extProps, sheet, openings: north });
      cladRun({ axis: 'x', at: D, out: 1, from: ends[0], to: ends[1], level: i, openings: north, mat: curtainOn('north') ? 'spandrel' : facadeMat(i) });
    }
    for (const x of [0, W]) for (let k = 0; k < nz - 1; k++) {
      const a = Z[k] + COL / 2, b = Z[k + 1] - COL / 2, side = x ? 'east' : 'west';
      const ops = curtainOn(side) ? bayOpenings(Z[k], Z[k + 1], side, i, k)
        : k === nz - 2 && wet ? [{ kind: 'window', at: z1 + 1.3, w: 0.6, sill: 1.6, h: 0.6, label: `W4 שירותים ${floorName(i)}` }]
          : typeId === 'industrial' ? bayOpenings(Z[k], Z[k + 1], side, i, k)
            : [{ kind: 'window', at: (Z[k] + Z[k + 1]) / 2, w: 1.2, sill: 0.9, h: 1.5, label: `W2 ${floorName(i)}` }];
      wallRun({ axis: 'z', at: x, from: a, to: b, base, h: hc, t: 0.25, level: i, lod: 1, name: `קיר חוץ ${x ? 'מזרחי' : 'מערבי'}, ${floorName(i)}`, props: extProps, sheet, openings: ops });
      cladRun({ axis: 'z', at: x, out: x ? 1 : -1, from: Z[k] - (k === 0 ? COL / 2 + 0.045 : 0), to: Z[k + 1] + (k === nz - 2 ? COL / 2 + 0.045 : 0), level: i, openings: ops, mat: curtainOn(side) ? 'spandrel' : facadeMat(i) });
    }
    for (let k = 0; k < nx - 1; k++) wallRun({ axis: 'x', at: z1, from: X[k] + COL / 2, to: X[k + 1] - COL / 2, base, h: hc, t: 0.1, level: i, lod: 2, name: `קיר פנים ציר 2, ${floorName(i)}`, props: intProps, sheet,
      openings: [{ kind: 'door', at: (X[k] + X[k + 1]) / 2 + 0.6, w: 0.9, sill: 0, h: 2.1, label: `פנים ${floorName(i)}` }] });
    // partitions between the bays: each bay is a room (apartments, classrooms, offices)
    if (typeId !== 'industrial') for (let k = 1; k < nx - 1; k++) {
      const x = X[k];
      wallRun({ axis: 'z', at: x, from: COL / 2, to: z1 - COL / 2, base, h: hc, t: 0.1, level: i, lod: 2, name: `מחיצה ציר ${XN[k]}, ${floorName(i)}`, props: intProps, sheet,
        openings: [{ kind: 'door', at: z1 - 0.9, w: 0.9, sill: 0, h: 2.1, label: `פנים ${floorName(i)}` }] });
      const inCore = hasCore && Math.abs(x - xc) < 2;
      if (!inCore) wallRun({ axis: 'z', at: x, from: z1 + COL / 2, to: D - COL / 2, base, h: hc, t: 0.1, level: i, lod: 2, name: `מחיצה ציר ${XN[k]}, ${floorName(i)}`, props: intProps, sheet,
        openings: [{ kind: 'door', at: z1 + 0.9, w: 0.9, sill: 0, h: 2.1, label: `פנים ${floorName(i)}` }] });
    }
    if (wet) for (const [x0, x1, xw] of [[0.15, 2.6, 2.6], [W - 2.6, W - 0.15, W - 2.6]]) {
      wallRun({ axis: 'x', at: z1 + 2.4, from: x0, to: x1, base, h: FH - ST, t: 0.1, level: i, lod: 2, name: `קיר חדר רטוב, ${floorName(i)}`, props: wetProps, sheet });
      wallRun({ axis: 'z', at: xw, from: z1 + 0.05, to: z1 + 2.4, base, h: FH - ST, t: 0.1, level: i, lod: 2, name: `קיר חדר רטוב, ${floorName(i)}`, props: wetProps, sheet,
        openings: [{ kind: 'door', at: z1 + 1.6, w: i === 0 && xw === 2.6 ? r2(T.th.minDoor - 0.1) : T.th.minDoor, sill: 0, h: 2.1, label: `שירותים ${floorName(i)}` }] });
    }
    X.forEach((x, a) => Z.forEach((z, b) => {
      const off = i === pf && a === Math.min(2, nx - 2) && b === 1 ? 0.35 : 0;
      box({ layer: 'walls', lod: 1, level: i, type: 'arch_column', grid: `${XN[a]}${ZN[b]}`, wire: true, name: `עמוד ${XN[a]}${ZN[b]} לפי אדריכלות, ${floorName(i)}`,
        c: [x + off, e(i) + (FH - ST) / 2, z], s: [COL + 0.02, FH - ST, COL + 0.02], props: { 'מיקום לפי האדריכל': `x=${r2(x + off)}, z=${z}` }, src: src(sheet) });
    }));
  }
  // roof
  if (T.roof === 'gable') {
    const a = 25 * Math.PI / 180, half = D / 2 + 0.5, run = half / Math.cos(a), rise = half * Math.tan(a), y0 = e(NF);
    for (const sgn of [-1, 1]) box({ layer: 'structure', lod: 1, level: NF, type: 'roof', name: 'גג רעפים', mat: 'roofTiles',
      c: [W / 2, y0 + rise / 2 + 0.05, D / 2 + sgn * half / 2], s: [W + 1.0, 0.18, run], rot: [sgn * a, 0, 0], props: { 'כיסוי': 'רעפי חרס', 'שיפוע': '25°' }, src: src('A-102') });
    for (const x of [-0.12, W + 0.12]) add({ shape: 'gable', layer: 'finishes', lod: 1, level: NF, type: 'gable', mat: facadeMat(NF - 1), name: 'קיר גמלון',
      x, y0, z0: -0.25, z1: D + 0.25, rise: (D / 2 + 0.25) * Math.tan(a), t: 0.25, props: { 'גמר': 'טיח חוץ' }, src: src('A-102') });
  } else {
    const y = e(NF) + 0.55, p = { 'סוג': 'מעקה בנוי + חיפוי', 'גובה': "1.10 מ' מעל הגג" }, pm = facadeMat(NF - 1);
    for (const [c, s] of [[[W / 2, y, -0.25], [W + 0.9, 1.1, 0.2]], [[W / 2, y, D + 0.25], [W + 0.9, 1.1, 0.2]], [[-0.35, y, D / 2], [0.2, 1.1, D + 0.3]], [[W + 0.35, y, D / 2], [0.2, 1.1, D + 0.3]]]) {
      box({ layer: 'finishes', lod: 1, level: NF, type: 'parapet', mat: pm, name: 'מעקה גג', c, s, props: p, src: src('A-102') });
    }
    box({ layer: 'finishes', lod: 1, level: NF, type: 'roof_membrane', name: 'איטום גג', c: [W / 2, e(NF) + 0.04, D / 2], s: [W + 0.4, 0.08, D + 0.4], noShadow: true,
      props: { 'איטום': 'יריעות ביטומניות 2 שכבות', 'שיפוע': '1.5%' }, src: src('A-102') });
  }

  // ---------------- electrical ----------------
  for (const i of FLOORS) {
    const b = e(i), ceil = e(i) + FH - ST - 0.03;
    const panel = hasCore ? [xc + 1.66, b + 1.6, D - 1.4] : [W / 2 + 1.5, b + 1.6, z1 - 0.12];
    box({ layer: 'electric', lod: 1, level: i, type: 'panel', name: `לוח חשמל, ${floorName(i)}`, c: panel, s: hasCore ? [0.12, 0.9, 0.6] : [0.6, 0.9, 0.12], props: { 'חיבור': '3X25A', 'מעגלים': '18' }, src: src('E-101') });
    const pts = [];
    for (let k = 0; k < nx - 1; k++) {
      const m = (X[k] + X[k + 1]) / 2;
      pts.push(['socket', [m - 1, b + 0.3, 0.2], 'שקע כפול 16A', '30 ס"מ'], ['socket', [m + 1, b + 0.3, 0.2], 'שקע כפול 16A', '30 ס"מ'],
        ['switch', [m + 1.2, b + 1.1, z1 - 0.08], 'מפסק תאורה', '110 ס"מ'], ['light', [m, ceil, z1 / 2], 'נקודת מאור תקרה', 'תקרה'], ['light', [m, ceil, (z1 + D) / 2], 'נקודת מאור תקרה', 'תקרה']);
    }
    if (wet) {
      pts.push(['socket', [2.45, b + 1.2, z1 + 0.3], 'שקע מוגן מים IP44', '120 ס"מ']);
      if (i === pf2) pts.push(['socket', [0.25, b + 1.1, z1 + 1.0], 'שקע כפול 16A', '110 ס"מ']); // planted: inside the shower zone
    }
    for (const [kind, c, type, hgt] of pts) {
      box({ layer: 'electric', lod: 2, level: i, type: kind, name: `${type}, ${floorName(i)}`, c, s: kind === 'light' ? [0.25, 0.05, 0.25] : [0.16, 0.16, 0.06], props: { 'סוג': type, 'גובה': hgt }, src: src('E-101') });
      const y0 = b + 0.05;
      add({ shape: 'line', layer: 'electric', lod: 3, level: i, type: 'conduit', name: `צנרת חשמל (משוערת), ${floorName(i)}`, dashed: true,
        pts: [[panel[0], panel[1], panel[2]], [panel[0], y0, panel[2]], [c[0], y0, panel[2]], [c[0], y0, c[2]], c], props: { 'צינור': 'שרשורי 20 מ"מ' }, src: src('E-101', 'נמוכה: מסלול משוער, התוכנית מראה נקודות בלבד') });
    }
  }

  // ---------------- lift and low voltage ----------------
  if (hasCore) {
    const lx = xc + 0.75, lz = D - 1.6, topY = e(NF) + 1.2;
    box({ layer: 'lift', lod: 1, level: 0, type: 'lift_car', name: 'תא מעלית', c: [lx, 0.15 + 1.1, lz], s: [1.0, 2.2, 1.25], color: '#aab4bd', props: { 'עומס': '630 ק"ג, 8 נוסעים', 'מהירות': "1 מ'/שנייה" }, src: src('A-102') });
    for (const dx of [-0.6, 0.6]) cyl({ layer: 'lift', lod: 2, level: null, type: 'lift_rail', name: 'מסילת מעלית', c: [lx + dx, (topY - 1.5) / 2, lz], r: 0.04, len: topY + 1.5, axis: 'y', color: '#4d5560', props: { 'סוג': 'מסילת T' }, src: src('A-102') });
    for (const i of FLOORS) box({ layer: 'lift', lod: 2, level: i, type: 'lift_door', name: `דלת מעלית, ${floorName(i)}`, c: [lx, e(i) + 1.05, D - 2.9], s: [0.9, 2.1, 0.06], color: '#8a96a3', props: { 'סוג': 'דלת נירוסטה טלסקופית' }, src: src('A-102') });
  }
  for (const i of FLOORS) {
    const b = e(i);
    const cab = hasCore ? [xc + 1.66, b + 1.6, D - 0.6] : [W / 2 + 2.3, b + 1.6, z1 - 0.12];
    box({ layer: 'lowv', lod: 1, level: i, type: 'comm_cabinet', name: `ארון תקשורת, ${floorName(i)}`, c: cab, s: hasCore ? [0.12, 0.6, 0.4] : [0.4, 0.6, 0.12], props: { 'תוכן': 'סיבים, טלוויזיה, אינטרקום' }, src: src('E-101') });
    for (let k = 0; k < nx - 1; k++) box({ layer: 'lowv', lod: 2, level: i, type: 'data_point', name: `נקודת תקשורת, ${floorName(i)}`, c: [(X[k] + X[k + 1]) / 2 + 0.3, b + 0.3, 0.2], s: [0.12, 0.12, 0.05], color: '#8e5cc4', props: { 'סוג': 'RJ45 כפול' }, src: src('E-101') });
  }
  box({ layer: 'lowv', lod: 1, level: 0, type: 'intercom', name: 'אינטרקום בכניסה', c: [W / 2 + 1.0, 1.45, -0.16], s: [0.15, 0.25, 0.05], color: '#2b2f33', props: { 'סוג': 'אינטרקום וידאו' }, src: src('E-101') });

  // ---------------- plumbing ----------------
  if (wet) {
    for (const [x, r, nm, p] of [[0.6, 0.055, 'קולטן ביוב 110 מערב', 'ביוב'], [0.85, 0.02, 'צנרת מים קרים מערב', 'מים'], [W - 0.6, 0.055, 'קולטן ביוב 110 מזרח', 'ביוב'], [W - 0.85, 0.02, 'צנרת מים קרים מזרח', 'מים']]) {
      const top = NF * FH + 0.6, bot = -0.2, z = z1 + 0.45;
      cyl({ layer: 'plumbing', lod: 1, level: null, type: p === 'ביוב' ? 'riser_drain' : 'riser_water', name: nm, c: [x, (top + bot) / 2, z], r, len: top - bot, axis: 'y',
        props: { 'קוטר': p === 'ביוב' ? '110 מ"מ' : '25 מ"מ', 'חומר': p === 'ביוב' ? 'פוליאתילן HDPE' : 'פקסגול' }, src: src('P-101') });
      for (let i = 0; i <= NF; i++) cyl({ layer: 'plumbing', lod: 3, level: i, type: 'sleeve', name: `שרוול במעבר תקרה, ${floorName(i)}`, c: [x, e(i) - ST / 2, z], r: r + 0.04, len: ST + 0.06, axis: 'y', props: { 'מטרה': nm }, src: src('P-101') });
    }
    for (const i of FLOORS) {
      const b = e(i);
      for (const side of [0, 1]) {
        const fx = v => (side ? W - v : v);
        box({ layer: 'plumbing', lod: 2, level: i, type: 'shower', name: `מגש מקלחת, ${floorName(i)}`, tray: true, c: [fx(0.75), b + 0.14, z1 + 1.85], s: [0.9, 0.04, 0.9], props: { 'מידות': '90/90' }, src: src('P-101') });
        cyl({ layer: 'plumbing', lod: 2, level: i, type: 'drain', name: `צנרת ניקוז מקלחת, ${floorName(i)}`, c: [fx(0.75), b + 0.06, z1 + 1.15], r: 0.025, len: 1.3, axis: 'z', props: { 'קוטר': '50 מ"מ', 'שיפוע': '2%' }, src: src('P-101') });
        box({ layer: 'plumbing', lod: 2, level: i, type: 'toilet', name: `אסלה, ${floorName(i)}`, c: [fx(2.0), b + 0.45, z1 + 2.0], s: [0.4, 0.4, 0.65], props: { 'סוג': 'אסלה תלויה' }, src: src('P-101') });
        cyl({ layer: 'plumbing', lod: 2, level: i, type: 'drain', name: `צנרת ניקוז אסלה, ${floorName(i)}`, c: [fx(1.3), b + 0.06, z1 + 2.0], r: 0.055, len: 1.3, axis: 'x', props: { 'קוטר': '110 מ"מ', 'שיפוע': '2%' }, src: src('P-101') });
        box({ layer: 'plumbing', lod: 2, level: i, type: 'sink', name: `כיור, ${floorName(i)}`, c: [fx(1.6), b + 0.85, z1 + 0.35], s: [0.5, 0.15, 0.4], props: { 'סוג': 'כיור רחצה' }, src: src('P-101') });
      }
    }
  }
  cyl({ layer: 'plumbing', lod: 2, level: pf, type: 'drain', name: `צנרת ניקוז מזגנים תלויה, ${floorName(pf)}`,
    c: [X[0] + 0.66 * (X[1] - X[0]), e(pf + 1) - ST - 0.2, z1 - 2 + (2 + Math.min(2.5, D - z1 - 0.6)) / 2], r: 0.025, len: 2 + Math.min(2.5, D - z1 - 0.6), axis: 'z', props: { 'קוטר': '40 מ"מ' }, src: src('P-101') });

  // ---------------- HVAC ----------------
  for (const x of [3, W - 3]) box({ layer: 'hvac', lod: 1, level: NF, type: 'outdoor_unit', name: 'מעבה על הגג', c: [x, NF * FH + 0.4, D - 2], s: [0.9, 0.7, 0.4], props: { 'הספק': '3.5 כ"ס' }, src: src('M-201') });
  const dz = D - 0.9;
  for (const i of FLOORS) {
    const b = e(i), bot = i === pf ? hc - 0.12 : hc + 0.08;
    box({ layer: 'hvac', lod: 1, level: i, type: 'indoor_unit', name: `מזגן מיני-מרכזי, ${floorName(i)}`, c: [W - 1.0, b + hc + 0.18, dz], s: [1.0, 0.3, 0.6], props: { 'הספק': '3.5 כ"ס' }, src: src('M-201') });
    box({ layer: 'hvac', lod: 2, level: i, type: 'duct', name: `תעלת מיזוג, ${floorName(i)}`, c: [(xl + 0.5 + W - 1.5) / 2, b + bot + 0.12, dz], s: [W - 2 - xl, 0.24, 0.5],
      props: { 'מידות': '50/24 ס"מ', 'גובה תחתית': `${bot.toFixed(2)} מ'` }, src: src('M-201') });
    for (const x of [xl + 1.5, W - 2.5]) box({ layer: 'hvac', lod: 3, level: i, type: 'diffuser', name: `מפזר אוויר, ${floorName(i)}`, c: [x, b + hc, dz], s: [0.4, 0.04, 0.4], props: { 'סוג': 'מפזר תקרה 4 כיוונים' }, src: src('M-201') });
  }

  // ---------------- fire ----------------
  const xm = (xl + W) / 2;
  for (const i of FLOORS) {
    const b = e(i), y = b + hc + 0.12, za = z1 - 2, zb = Math.min(z1 + 2.5, D - 1.5);
    if (T.sprinklers) {
      cyl({ layer: 'fire', lod: 1, level: i, type: 'sprinkler_main', name: `צנרת ספרינקלרים ראשית, ${floorName(i)}`, c: [xm, y, (za + zb) / 2], r: 0.04, len: zb - za, axis: 'z', props: { 'קוטר': '2"', 'חומר': 'פלדה מגולוונת' }, src: src('F-101') });
      cyl({ layer: 'plumbing', lod: 3, level: i, type: 'sleeve', name: `שרוול לצנרת ספרינקלרים בקורה, ${floorName(i)}`, c: [xm, y, z1], r: 0.07, len: BW + 0.06, axis: 'z', props: { 'מטרה': 'מעבר צנרת ספרינקלרים דרך קורה' }, src: src('S-201') });
      for (const [x, z] of [[xm, z1 - 1.5], [xm, z1 + 1.5], [xl + 1.5, D - 0.4], [W - 2.5, D - 0.4]]) cyl({ layer: 'fire', lod: 2, level: i, type: 'sprinkler_head', name: `ראש ספרינקלר, ${floorName(i)}`, c: [x, b + hc - 0.02, z], r: 0.035, len: 0.08, axis: 'y', props: { 'סוג': 'ראש תלוי 68°' }, src: src('F-101') });
    }
    for (const [x, z] of [[xc, D - 1.5], [X[0] + 3, z1 / 2], [W - 3, z1 / 2]]) cyl({ layer: 'fire', lod: 3, level: i, type: 'smoke_detector', name: `גלאי עשן, ${floorName(i)}`, c: [x, b + FH - ST - 0.03, z], r: 0.06, len: 0.05, axis: 'y', props: { 'סוג': 'גלאי אופטי' }, src: src('FS-001') });
    box({ layer: 'fire', lod: 3, level: i, type: 'hose_cabinet', name: `עמדת כיבוי, ${floorName(i)}`, c: hasCore ? [xc - 1.28, b + 1.2, D - 1.5] : [0.25, b + 1.2, z1 / 2], s: [0.25, 0.8, 0.6], props: { 'סוג': 'גלגלון + מטף' }, src: src('FS-001') });
  }

  // ---------------- finishes ----------------
  const floorFinish = { school: 'טרצו 40/40', kindergarten: 'PVC רציף', industrial: 'בטון מוחלק אפוקסי', office: 'פורצלן 60/120', public: 'פורצלן 60/60' }[typeId] || 'פורצלן 60/60';
  for (const i of FLOORS) {
    const b = e(i);
    box({ layer: 'finishes', lod: 1, level: i, type: 'flooring', name: `ריצוף, ${floorName(i)}`, c: [W / 2, b + 0.11, D / 2], s: [W - 0.3, 0.02, D - 0.3], props: { 'ריצוף': floorFinish, 'החלקה': 'R10' }, src: src('A-501') });
    if (wet) for (const x of [1.375, W - 1.375]) {
      box({ layer: 'finishes', lod: 1, level: i, type: 'flooring', name: `ריצוף חדר רטוב, ${floorName(i)}`, c: [x, b + 0.125, z1 + 1.225], s: [2.35, 0.02, 2.25], props: { 'ריצוף': 'קרמיקה 30/30', 'החלקה': 'R11' }, src: src('A-501') });
      box({ layer: 'finishes', lod: 2, level: i, type: 'cladding', name: `חיפוי קרמיקה, ${floorName(i)}`, c: [x, b + 1.25, z1 + 2.33], s: [2.35, 2.2, 0.02], props: { 'חיפוי': 'קרמיקה 30/60 עד 2.20' }, src: src('A-501') });
    }
    box({ layer: 'finishes', lod: 3, level: i, type: 'ceiling', name: `תקרת גבס, ${floorName(i)}`, c: [(xl + 0.2 + W - 0.15) / 2, b + hc, (z1 + D) / 2], s: [W - 0.35 - xl, 0.02, D - 0.3 - z1], opacity: 0.85,
      props: { 'סוג': 'תקרת גבס', 'גובה': `${hc.toFixed(2)} מ'` }, src: src('A-501') });
  }

  // ---------------- rooms and interior design ----------------
  // room names placed like on an architect's plan; the walls decide each room's real outline
  const ROOMS = {
    saturated: [['סלון', 'מטבח', 'פינת אוכל'], ['חדר שינה', 'חדר הורים', 'ממ"ד']], low: [['סלון', 'מטבח', 'פינת אוכל', 'חדר עבודה'], ['חדר שינה', 'חדר הורים', 'ממ"ד', 'חדר ילדים']],
    private: [['סלון', 'מטבח'], ['חדר שינה', 'חדר הורים']], school: [['כיתה'], ['מסדרון']], kindergarten: [['חדר פעילות', 'חדר פעילות'], ['מבואה']],
    public: [['אולם', 'משרד', 'חדר ישיבות'], ['לובי', 'משרד', 'ספרייה']], office: [['משרד', 'משרד', 'חדר ישיבות', 'משרד'], ['משרד', 'לובי', 'משרד']], industrial: [['אולם'], ['מחסן']],
  }[typeId] || [['חדר'], ['חדר']];
  const labelsFor = () => {
    const L = [];
    for (let k = 0; k < nx - 1; k++) {
      const m = (X[k] + X[k + 1]) / 2;
      L.push({ name: ROOMS[0][k % ROOMS[0].length], x: m, z: z1 / 2 });
      L.push({ name: ROOMS[1][k % ROOMS[1].length], x: m + (wet && (k === 0 || k === nx - 2) ? (k === 0 ? 1.4 : -1.4) : 0), z: wet && (k === 0 || k === nx - 2) ? z1 + (D - z1) * 0.7 : z1 + (D - z1) * 0.3 }); // in front of the stair core
    }
    if (wet) L.push({ name: 'שירותים ומקלחת', x: 1.375, z: z1 + 1.2 }, { name: 'שירותים ומקלחת', x: W - 1.375, z: z1 + 1.2 });
    return L;
  };
  for (const i of FLOORS) {
    const rooms = detectRooms(els, i, labelsFor());
    const opt = { elev: e(i), floorName: floorName(i), height: hc, sheet: 'A-102', rev: USED['A-102'], conf: 'בינונית: גבולות החדר מהקירות' };
    for (const r of roomElements(rooms, i, opt)) add(r);
    // the designer avoided doors and sockets everywhere except one planted case: on floor 1 the kitchen was drawn over the sockets
    const avoid = els.filter(x => x.level === i && (['door', 'wall', 'column', 'arch_column', 'core_wall'].includes(x.type) || ((x.type === 'socket' || x.type === 'switch') && i !== Math.min(1, NF - 1))));
    for (const f of furnish(rooms, i, { ...opt, sheet: 'ID-101', rev: USED['ID-101'], avoid })) add(f);
  }

  const project = {
    id: 'demo-' + Date.now().toString(36),
    name: `${T.name} לדוגמה`,
    buildingType: typeId,
    demo: true,
    demoVersion: DEMO_VERSION,
    created: new Date().toISOString(),
    axes: { x: X.map((v, k) => [XN[k], v]), z: Z.map((v, k) => [ZN[k], v]) },
    levels: [{ i: -1, name: 'ביסוס' }, ...Array.from({ length: NF + 1 }, (_, i) => ({ i, name: floorName(i), elev: e(i) }))],
    notes: { 'בטון עמודים': 'ב-30', 'בטון תקרות': 'ב-30', 'בטון ביסוס': 'ב-30', 'כיסוי בטון': '3 ס"מ' },
    notesSheet: 'S-001',
    sheets: SHEETS,
    elements: els,
    tasks: [],
  };
  // ground levels: the plot rises toward the back (existing), the yard is cut level (designed).
  // Planted: ground at the entrance only 2 cm below the floor, yard sloping toward the rear wall, a 1.3 m cut with no retaining wall.
  const Z0 = 48.6, sp = (kind, x, z, rel) => ({ kind, x: r2(x), z: r2(z), rel, abs: r2(Z0 + rel) });
  project.site = { zeroAbs: Z0, source: 'L-001', spots: [
    sp('design', W / 2, -1.0, -0.02), sp('design', -1.2, D / 2, -0.30), sp('design', W + 1.2, D / 2, -0.30),
    sp('design', W / 2, D + 1.2, -0.35), sp('design', W / 2, D + Math.min(6, yard - 1), -0.15), sp('design', W / 2, -5, -0.45),
    sp('existing', P0.x0 + 1, P0.z0 + 1, -0.70), sp('existing', P0.x1 - 1, P0.z0 + 1, -0.65), sp('existing', P0.x0 + 1, P0.z1 - 1, 1.30),
    sp('existing', P0.x1 - 1, P0.z1 - 1, 1.40), sp('existing', W / 2, D / 2, 0.30), sp('existing', W / 2, P0.z1 - 0.5, 1.35),
  ].map((x, i) => ({ id: 'd' + i, ...x })) };
  const active = tradesFor(project, T);
  project.subs = active.filter(t => SUB_NAMES[t.id]).map(t => ({ id: 's-' + t.id, name: SUB_NAMES[t.id], tradeId: t.id, trade: t.name, phone: '' }));
  project.progress = sampleProgress(project, active);
  project.inspections = sampleInspections(project, matrixColumns(project));
  return project;
}

// invented names for the sample building's subcontractors
const SUB_NAMES = {
  earth: 'עפר וחפירות', piles: 'כלונסאות הדרום', frame: 'שלד ובטון בע"מ', rebar: 'ברזל השרון', steel: 'פלדה ומבנים',
  masonry: 'בנייה וגימור', waterproof: 'איטום פלוס', insul: 'בידוד וחיסכון', stone: 'אבן וחיפוי', aluminium: 'אלומיניום הצפון',
  electric: 'א.ב. חשמל', plumbing: 'צנרת הצפון', hvac: 'קור-אוויר', fire: 'מערכות כיבוי', lift: 'מעליות המרכז',
  lowv: 'תקשורת ואינטרקום', pa: 'מערכות שמע', plaster: 'טיח ושפכטל', tiling: 'ריצוף ואריחים', drywall: 'גבס ותקרות',
  carpentry: 'נגריית העמק', kitchen: 'מטבחים מוסדיים', metal: 'מסגריית הגליל', marble: 'שיש ומשטחים', paint: 'צבע וגמר',
  landscape: 'גן ונוף', shade: 'הצללות ומשחק', pool: 'בריכות', clean: 'ניקיון ומסירה',
};
