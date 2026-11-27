// Subcontractors (trades), as the site managers in the think tank listed them, in the order they enter the building.
// The model keeps every trade separate (own schedule, responsibility and payment).
// Packages only group them for viewing: "structure including rebar", "wet finishes" and so on.

export const PACKAGES = [
  { id: 'found', name: 'ביסוס' },
  { id: 'frame', name: 'שלד כולל ברזל' },
  { id: 'envelope', name: 'מעטפת' },
  { id: 'systems', name: 'מערכות' },
  { id: 'wet', name: 'גמרים רטובים' },
  { id: 'dry', name: 'גמרים יבשים' },
  { id: 'site', name: 'פיתוח' },
];

// scope: which columns of the floor matrix apply. found = foundation, floors = occupied floors, roof, site.
// after: who must be approved on the same floor before this trade enters (used for warnings, not blocking).
// only / not: building types where the trade exists (from the managers and architects).
export const TRADES = [
  { id: 'earth', name: 'עבודות עפר', pkg: 'found', scope: ['found'], after: [] },
  { id: 'piles', name: 'כלונסאות', pkg: 'found', scope: ['found'], after: ['earth'] },
  { id: 'frame', name: 'שלד (טפסנות ובטון)', pkg: 'frame', scope: ['found', 'floors', 'roof'], after: [] },
  { id: 'rebar', name: 'ברזלנים', pkg: 'frame', scope: ['found', 'floors', 'roof'], after: [] },
  { id: 'steel', name: 'קונסטרוקציית פלדה', pkg: 'frame', scope: ['floors', 'roof'], after: [], only: ['industrial'] },
  { id: 'masonry', name: 'בנאים (בלוקים)', pkg: 'envelope', scope: ['floors', 'roof'], after: ['frame'] },
  { id: 'waterproof', name: 'איטום', pkg: 'envelope', scope: ['found', 'floors', 'roof'], after: ['masonry'] },
  { id: 'insul', name: 'בידוד תרמי', pkg: 'envelope', scope: ['floors', 'roof'], after: ['masonry'] },
  { id: 'stone', name: 'אבן וחיפוי חוץ', pkg: 'envelope', scope: ['floors'], after: ['masonry', 'aluminium', 'insul'] },
  { id: 'aluminium', name: 'אלומיניום', pkg: 'envelope', scope: ['floors'], after: ['masonry'] },
  { id: 'electric', name: 'חשמל', pkg: 'systems', scope: ['floors', 'roof'], after: [] },
  { id: 'plumbing', name: 'אינסטלציה', pkg: 'systems', scope: ['found', 'floors', 'roof'], after: [] },
  { id: 'hvac', name: 'מיזוג אוויר', pkg: 'systems', scope: ['floors', 'roof'], after: ['masonry'] },
  { id: 'fire', name: 'כיבוי אש וגילוי', pkg: 'systems', scope: ['floors'], after: [], not: ['private', 'low'] },
  { id: 'lift', name: 'מעליות', pkg: 'systems', scope: ['floors'], after: ['frame'], needs: 'core' },
  { id: 'lowv', name: 'גז, תקשורת ואינטרקום', pkg: 'systems', scope: ['floors'], after: ['masonry'], not: ['industrial'] },
  { id: 'pa', name: 'כריזה ומערכות מיוחדות', pkg: 'systems', scope: ['floors'], after: ['electric'], only: ['school', 'public', 'office'] },
  { id: 'plaster', name: 'טייחים', pkg: 'wet', scope: ['floors'], after: ['electric', 'plumbing'] },
  { id: 'tiling', name: 'רצפים', pkg: 'wet', scope: ['floors'], after: ['plaster', 'waterproof'] },
  { id: 'drywall', name: 'גבס', pkg: 'dry', scope: ['floors'], after: ['hvac', 'electric', 'fire'] },
  { id: 'carpentry', name: 'נגרים (דלתות, מטבחים, ארונות)', pkg: 'dry', scope: ['floors'], after: ['tiling'], not: ['industrial'] },
  { id: 'kitchen', name: 'מטבח מוסדי', pkg: 'dry', scope: ['floors'], after: ['tiling'], only: ['kindergarten', 'school', 'public'] },
  { id: 'metal', name: 'מסגרים (מעקות, סורגים)', pkg: 'dry', scope: ['floors', 'roof'], after: ['tiling'] },
  { id: 'marble', name: 'שיש ומשטחים', pkg: 'dry', scope: ['floors'], after: ['carpentry'], only: ['saturated', 'low', 'private', 'office'] },
  { id: 'paint', name: 'צבעים', pkg: 'dry', scope: ['floors'], after: ['plaster', 'drywall'] },
  { id: 'landscape', name: 'פיתוח וגינון', pkg: 'site', scope: ['site'], after: [] },
  { id: 'shade', name: 'הצללות ומתקני משחק', pkg: 'site', scope: ['site'], after: ['landscape'], only: ['school', 'kindergarten'] },
  { id: 'pool', name: 'בריכה', pkg: 'site', scope: ['site'], after: [], only: ['private'] },
  { id: 'clean', name: 'ניקיון ומסירה', pkg: 'dry', scope: ['floors'], after: ['paint'] },
];
export const TRADE_BY_ID = Object.fromEntries(TRADES.map(t => [t.id, t]));

export function tradesFor(project, profile) {
  const type = profile.id;
  return TRADES.filter(t => (!t.only || t.only.includes(type)) && !(t.not || []).includes(type) && (!t.needs || profile[t.needs]));
}

// Which trades work on an element. The first one builds it; the rest finish it.
// A plastered, painted block wall belongs to three trades.
export function tradesOfElement(el) {
  const t = el.type, L = el.layer;
  if (L === 'site') {
    if (/^(spot_|terrain_existing)/.test(t)) return []; // measurements, not work
    if (['road', 'sidewalk', 'curb', 'marking'].includes(t) && el.c?.[2] < -6) return []; // the existing street
    if (t === 'sail' || t === 'play' || t === 'rubber' || t === 'sand') return ['shade'];
    if (t === 'pool_water') return ['pool'];
    return ['landscape'];
  }
  if (L === 'foundation') return t === 'pile' || t === 'shoring_wall' ? ['piles'] : t === 'blinding' ? ['earth'] : t === 'basement_wall' ? ['frame', 'waterproof'] : ['frame'];
  if (L === 'rebar') return ['rebar'];
  if (L === 'structure') return t === 'roof' ? ['frame', 'waterproof'] : ['frame'];
  if (L === 'electric') return ['electric'];
  if (L === 'plumbing') return t === 'sleeve' ? ['plumbing', 'frame'] : ['plumbing'];
  if (L === 'hvac') return ['hvac'];
  if (L === 'fire') return ['fire'];
  if (L === 'walls') {
    if (t === 'wall') return /מסך|זכוכית/.test(el.props?.['סוג'] || '') ? ['aluminium'] : ['masonry']; // plaster and paint are their own layers
    if (t === 'window') return ['aluminium'];
    if (t === 'door') return /אלומיניום|הזזה|ויטרינה|מסך/.test(el.props?.['סוג'] || '') ? ['aluminium'] : ['carpentry'];
    if (t === 'railing') return /זכוכית/.test(el.name) ? ['aluminium'] : ['metal'];
    if (t === 'arch_column') return ['frame'];
    return ['masonry'];
  }
  if (L === 'rooms' || L === 'siteworks') return [];
  if (L === 'earthworks') return ['earth'];
  if (L === 'insulation') return ['insul'];
  if (L === 'aluminium') return ['aluminium'];
  if (L === 'doors') return ['carpentry'];
  if (L === 'metalwork') return ['metal'];
  if (L === 'lift') return ['lift'];
  if (L === 'lowv') return ['lowv'];
  if (L === 'interior') {
    if (['kitchen_counter', 'wardrobe', 'cabinet', 'board'].includes(t)) return ['carpentry'];
    if (t === 'kitchen_sink') return ['marble'];
    if (t === 'deco_light') return ['electric'];
    return []; // loose furniture: supplied by the owner, not a subcontractor
  }
  if (L === 'waterproof') return ['waterproof'];
  if (L === 'plaster') return ['plaster'];
  if (L === 'paint') return ['paint'];
  if (L === 'tiling') return ['tiling'];
  if (L === 'drywall') return ['drywall'];
  if (L === 'facade') {
    const m = el.mat || '';
    return /render|plaster/i.test(m) ? ['plaster', 'paint'] : /spandrel|metal|glass/i.test(m) ? ['aluminium'] : ['stone'];
  }
  if (L === 'finishes') {
    if (t === 'flooring') return /רטוב/.test(el.name) ? ['waterproof', 'tiling'] : ['tiling'];
    if (t === 'cladding') return ['tiling'];
    if (t === 'ceiling') return ['drywall', 'paint'];
    if (t === 'roof_membrane') return ['waterproof'];
    if (t === 'facade' || t === 'parapet' || t === 'gable') {
      const m = el.mat || '';
      return /render|plaster/i.test(m) ? ['plaster', 'paint'] : /spandrel|metal|glass/i.test(m) ? ['aluminium'] : ['stone'];
    }
    return ['tiling'];
  }
  return [];
}

// ---------------- status of a trade on a floor ----------------
export const STATUS = {
  none: { name: 'לא התחיל', color: '#d6dde3' },
  work: { name: 'בעבודה', color: '#f2b705' },
  check: { name: 'ממתין לבדיקה', color: '#3d7fd9' },
  ok: { name: 'אושר', color: '#2e9a52' },
  defect: { name: 'יש ליקוי', color: '#d92d20' },
};

// The columns of the matrix: foundation, each floor, roof, site. Keys are strings for storage.
export function matrixColumns(project) {
  const lv = [...(project.levels || [])].sort((a, b) => a.i - b.i);
  const top = Math.max(...lv.map(l => l.i));
  const cols = lv.map(l => ({ key: String(l.i), level: l.i, name: l.name, kind: l.i < 0 ? 'found' : l.i === top && top > 0 ? 'roof' : 'floors' }));
  if (!cols.some(c => c.kind === 'found')) cols.unshift({ key: '-1', level: -1, name: 'ביסוס', kind: 'found' });
  cols.push({ key: 'site', level: null, name: 'פיתוח', kind: 'site' });
  return cols;
}
export const shortName = c => c.kind === 'site' ? 'פית' : c.kind === 'found' ? 'בסס' : c.kind === 'roof' ? 'גג' : c.level === 0 ? 'ק' : String(c.level);

export const cellOf = (project, tradeId, key) => project.progress?.[tradeId]?.[key] || null;
export const statusOf = (project, tradeId, key) => cellOf(project, tradeId, key)?.s || 'none';

// Who is not approved yet on this floor, among the trades this one comes after.
// A trade that does not work on this kind of floor (no masonry in the foundation) does not block.
export function blockersOf(project, trade, key, active) {
  const kind = matrixColumns(project).find(c => c.key === key)?.kind;
  return (trade.after || []).filter(a => active.some(t => t.id === a) && TRADE_BY_ID[a].scope.includes(kind) && statusOf(project, a, key) !== 'ok');
}

// Colour of an element from the status of its trades on its floor.
// Defect wins; all approved is green; nothing started is grey; anything in between is "in progress".
export function elementStatus(project, el, cols, onlyTrades) {
  let ts = el.trades || [];
  if (onlyTrades) ts = ts.filter(t => onlyTrades.has(t));
  if (!ts.length) return null;
  const key = el.layer === 'site' ? 'site' : el.level == null ? null : String(el.level);
  if (key == null) return null;
  const ss = ts.map(t => statusOf(project, t, key));
  if (ss.includes('defect')) return 'defect';
  if (ss.every(s => s === 'ok')) return 'ok';
  if (ss.every(s => s === 'none')) return 'none';
  if (ss.includes('work')) return 'work';
  if (ss.includes('check')) return 'check';
  return 'work';
}

// A believable state of progress for the sample buildings: the frame is a few floors ahead,
// envelope and systems follow, finishes only on the lowest floors. One planted problem:
// tiling started on the ground floor before the waterproofing there was approved.
export function sampleProgress(project, active) {
  const cols = matrixColumns(project);
  const floors = cols.filter(c => c.kind === 'floors').map(c => c.key);
  const n = floors.length;
  const P = {};
  const set = (t, k, s, note) => { if (active.some(x => x.id === t)) (P[t] ||= {})[k] = { s, d: '2026-11-' + String(10 + Object.keys(P[t]).length).padStart(2, '0'), ...(note ? { note } : {}) }; };
  const upto = (t, m, then, k2) => floors.forEach((k, i) => { if (i < m) set(t, k, 'ok'); else if (i === m && then) set(t, k, then); else if (i === m + 1 && k2) set(t, k, k2); });
  for (const t of ['earth', 'piles']) set(t, '-1', 'ok');
  set('frame', '-1', 'ok'); set('rebar', '-1', 'ok'); set('plumbing', '-1', 'ok'); set('waterproof', '-1', 'ok');
  const fr = Math.max(1, Math.min(n, Math.ceil(n * 0.7)));
  upto('frame', fr, 'work'); upto('rebar', fr, 'check');
  const ms = Math.max(0, fr - 1);
  upto('masonry', ms, 'work');
  upto('electric', Math.max(0, ms - 1), 'work'); upto('plumbing', Math.max(0, ms - 1), 'work');
  upto('aluminium', Math.max(0, ms - 2), 'work');
  if (n >= 2) { upto('plaster', 0, 'work'); set('plaster', floors[0], 'ok'); set('plaster', floors[1], 'work'); }
  set('waterproof', floors[0], 'check');
  set('tiling', floors[0], 'work', 'נכנסו לחדרים הרטובים');
  if (n >= 3) set('masonry', floors[1], 'defect', 'קיר בלוקים לא בקו, לפרק ולבנות מחדש');
  return P;
}
