// How the work moves between subcontractors on site: handing a floor over to the next trade,
// inspections that must pass, the contractor's page sent by WhatsApp, and the daily log.
// From the trade representatives in round 4 of the think tank.

// What the entering trade checks before it accepts the area (from the representatives' table).
const HANDOVER = {
  masonry: ['השלד בקומה נוצק ופורק, והמפלסים נמדדו', 'סימון הקירות על הרצפה לפי התוכנית', 'שרוולים ופתחים בתקרה במקומם'],
  waterproof: ['המשטחים נקיים ויבשים', 'רולקות (פינות מעוגלות) בחדרים הרטובים', 'הצנרת שעוברת ברצפה הותקנה'],
  aluminium: ['הפתחים לפי מידות הרשימה (נמדד בשטח)', 'משקופים עיוורים הותקנו', 'האדנים והספים במפלס הנכון'],
  insul: ['קירות החוץ בנויים ונקיים', 'משקופים עיוורים הותקנו, כדי לסגור סביבם'],
  stone: ['חלונות האלומיניום הסופיים במקומם', 'הפיגום תקין ונבדק', 'הבידוד התרמי הותקן'],
  electric: ['הקירות בנויים', 'סימון הנקודות לפי תוכנית החשמל ועיצוב הפנים'],
  plumbing: ['הקירות בנויים', 'סימון נקודות המים והניקוז לפי התוכנית ועיצוב הפנים'],
  hvac: ['יש מקום מעל התקרה (קורות ותעלות של אחרים לא חוסמים)', 'פתחים בקירות לצנרת גז וניקוז'],
  fire: ['תוכנית התקרות סופית', 'הצנרת הראשית הותקנה'],
  lift: ['הפיר במידות ואנכי (נמדד)', 'בדיקת הפיר עברה'],
  lowv: ['הצנרת בקירות הותקנה', 'ארונות תקשורת במקומם'],
  plaster: ['כל הצנרת בקירות של הקומה הותקנה', 'קופסאות החשמל במקומן', 'השרוולים הותקנו'],
  tiling: ['בדיקת ההצפה בחדרים הרטובים עברה', 'הרצפה מפולסת והמילוי הושלם', 'הטיח הסתיים'],
  drywall: ['כל המערכות מעל התקרה סגורות ונבדקו', 'בדיקת הלחץ בצנרת עברה'],
  carpentry: ['המידות הסופיות של החדרים נמדדו', 'הריצוף הסתיים', 'הנקודות לפי פריסת עיצוב הפנים'],
  kitchen: ['הריצוף הסתיים', 'נקודות מים, ניקוז, גז וחשמל לפי תוכנית המטבח'],
  metal: ['גובה הריצוף הסופי ידוע', 'עיגונים ופלטות במקומם'],
  marble: ['ארונות המטבח הותקנו', 'נקודות המים והחשמל במקומן'],
  paint: ['הגבס והטיח הסתיימו', 'רשימת הליקויים מהקבלנים הקודמים נסגרה'],
  clean: ['כל הקבלנים סיימו בקומה', 'הליקויים נסגרו'],
};
export const handoverItems = tradeId => ['השטח נקי ופנוי', ...(HANDOVER[tradeId] || ['העבודה של הקבלן הקודם אושרה'])];

// Inspections that close a stage. trade: who is inspected. blocks: which trade should not start before it passes.
export const INSPECTIONS = [
  { id: 'rebar', name: 'בדיקת ברזל לפני יציקה', trade: 'rebar', blocks: 'frame', who: 'מהנדס הקונסטרוקציה', scope: ['found', 'floors', 'roof'] },
  { id: 'cubes', name: 'קוביות בטון (בדיקת חוזק)', trade: 'frame', who: 'מעבדה מוסמכת', scope: ['found', 'floors', 'roof'] },
  { id: 'flood', name: 'בדיקת הצפה', trade: 'waterproof', blocks: 'tiling', who: 'יועץ האיטום או המפקח', scope: ['floors', 'roof'] },
  { id: 'pressure', name: 'בדיקת לחץ בצנרת', trade: 'plumbing', blocks: 'drywall', who: 'המפקח', scope: ['floors'] },
  { id: 'elec', name: 'בדיקת חשמלאי בודק', trade: 'electric', who: 'חשמלאי בודק', scope: ['floors'] },
  { id: 'shaft', name: 'בדיקת פיר מעלית', trade: 'lift', who: 'יועץ המעליות', scope: ['floors'] },
];
export const INSP_STATUS = { pending: { name: 'לא נבדק', color: '#d6dde3' }, passed: { name: 'עבר', color: '#2e9a52' }, failed: { name: 'לא עבר', color: '#d92d20' } };
export const inspOf = (p, id, key) => p.inspections?.[id]?.[key] || null;

// ---------------- the contractor's page: a snapshot packed into the link (no server) ----------------
const b64url = u8 => btoa(String.fromCharCode(...u8)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export async function packData(obj) {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  if (typeof CompressionStream === 'undefined') return 'j' + b64url(bytes);
  const cs = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return 'z' + b64url(new Uint8Array(await new Response(cs).arrayBuffer()));
}
export async function unpackData(s) {
  const raw = Uint8Array.from(atob(s.slice(1).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  if (s[0] === 'j') return JSON.parse(new TextDecoder().decode(raw));
  const ds = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return JSON.parse(await new Response(ds).text());
}

// A few believable inspections for the sample buildings. Planted: the slab of the highest finished floor
// was poured without a recorded rebar inspection, and the ground-floor flood test is still pending.
export function sampleInspections(project, cols) {
  const floors = cols.filter(c => c.kind === 'floors').map(c => c.key);
  const I = { rebar: {}, cubes: {}, flood: {}, pressure: {} };
  const ok = (id, k, d, by) => { I[id][k] = { s: 'passed', d, by }; };
  ok('rebar', '-1', '2026-06-02', 'מהנדס הקונסטרוקציה'); ok('cubes', '-1', '2026-06-30', 'מעבדה');
  const fr = Math.max(1, Math.min(floors.length, Math.ceil(floors.length * 0.7)));
  floors.slice(0, Math.max(0, fr - 1)).forEach((k, i) => { ok('rebar', k, `2026-0${7 + Math.min(i, 2)}-1${i}`, 'מהנדס הקונסטרוקציה'); ok('cubes', k, `2026-0${7 + Math.min(i, 2)}-2${i}`, 'מעבדה'); });
  if (floors[0]) I.flood[floors[0]] = { s: 'pending' };
  if (floors[0]) ok('pressure', floors[0], '2026-11-05', 'המפקח');
  return I;
}
