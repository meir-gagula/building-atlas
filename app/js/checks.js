import { thresholdsOf, profileOf } from './buildingTypes.js';
import { normSheetNo } from './sheetdata.js';
import { groundIssues, groundMissing } from './ground.js';
import { INSPECTIONS, inspOf, INSP_STATUS } from './workflow.js';
import { interiorIssues } from './rooms.js';
import { foundationIssues, foundationOf, FOUNDATION_TYPES } from './foundation.js';
import { tradesFor, blockersOf, statusOf, TRADE_BY_ID, STATUS } from './trades.js';

// Checks engine. Every rule is plain code that explains what it checked.
// Nothing here "approves" anything: every finding is "for checking with ...".

export const SEVERITY = {
  critical: { label: 'קריטי לפני יציקה', rank: 0 },
  high: { label: 'גבוה', rank: 1 },
  medium: { label: 'בינוני', rank: 2 },
  info: { label: 'חסר מידע', rank: 3 },
};

const STRUCT = new Set(['column', 'beam', 'slab', 'core_wall', 'pile_cap', 'grade_beam', 'balcony']);
const MEP = new Set(['drain', 'riser_drain', 'riser_water', 'duct', 'sprinkler_main', 'sprinkler_head', 'indoor_unit']);
const SYS_NAME = { plumbing: 'אינסטלציה', hvac: 'מיזוג אוויר', fire: 'כיבוי אש', electric: 'חשמל' };
const CONCRETE_NOTE = { column: 'בטון עמודים', slab: 'בטון תקרות', beam: 'בטון תקרות', balcony: 'בטון תקרות', pile_cap: 'בטון ביסוס', pile: 'בטון ביסוס', grade_beam: 'בטון ביסוס', raft: 'בטון ביסוס', pad_footing: 'בטון ביסוס', strip_footing: 'בטון ביסוס', tie_beam: 'בטון ביסוס', basement_wall: 'בטון ביסוס' };

export function aabb(el) {
  if (el.shape === 'box') {
    const [x, y, z] = el.c, [w, h, d] = el.s;
    return { x0: x - w / 2, x1: x + w / 2, y0: y - h / 2, y1: y + h / 2, z0: z - d / 2, z1: z + d / 2 };
  }
  if (el.shape === 'cyl') {
    const [x, y, z] = el.c, r = el.r, L = el.len / 2;
    const ext = { x: [r, r, r], y: [r, r, r], z: [r, r, r] };
    if (el.axis === 'x') ext.x = [L, r, r]; else if (el.axis === 'y') ext.y = [r, L, r]; else ext.z = [r, r, L];
    const [ex, ey, ez] = ext[el.axis || 'y'];
    return { x0: x - ex, x1: x + ex, y0: y - ey, y1: y + ey, z0: z - ez, z1: z + ez };
  }
  if (el.shape === 'sphere') {
    const [x, y, z] = el.c, r = el.r;
    return { x0: x - r, x1: x + r, y0: y - r, y1: y + r, z0: z - r, z1: z + r };
  }
  return null;
}

const TOL = 0.005;
const hit = (a, b) => a && b && a.x0 < b.x1 - TOL && a.x1 > b.x0 + TOL && a.y0 < b.y1 - TOL && a.y1 > b.y0 + TOL && a.z0 < b.z1 - TOL && a.z1 > b.z0 + TOL;
const hitXZ = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.z0 < b.z1 && a.z1 > b.z0;
const r2 = v => Math.round(v * 100) / 100;

export function runChecks(project) {
  const els = project.elements;
  const box = new Map(els.map(e => [e.id, aabb(e)]));
  const byId = new Map(els.map(e => [e.id, e]));
  const issues = [];
  let k = 0;
  const lvElev = i => project.levels?.find(l => l.i === i)?.elev ?? 0;
  const push = (o) => issues.push({ id: `i${++k}`, ...o });

  const structs = els.filter(e => STRUCT.has(e.type));
  const meps = els.filter(e => MEP.has(e.type));
  const sleeves = els.filter(e => e.type === 'sleeve');

  // 1. MEP through structure without a sleeve
  for (const m of meps) {
    for (const s of structs) {
      if (!hit(box.get(m.id), box.get(s.id))) continue;
      const sleeved = sleeves.some(sl => hit(box.get(sl.id), box.get(m.id)) && hit(box.get(sl.id), box.get(s.id)));
      if (sleeved) continue;
      push({
        rule: 'mep_struct', severity: 'critical',
        title: `${m.name} עובר דרך ${s.name} בלי שרוול`,
        detail: `המערכת (${SYS_NAME[m.layer] || m.layer}) חוצה רכיב בטון, ולא מצאתי שרוול או פתח מתוכנן במקום. אם יוצקים כך, יצטרכו לקדוח בבטון אחר כך, וזה עלול לפגוע בזיון.`,
        action: 'לבדוק עם הקונסטרוקטור ויועץ האינסטלציה: להוסיף שרוול לפני יציקה, או להסיט את הצנרת.',
        who: 'קונסטרוקטור + יועץ ' + (SYS_NAME[m.layer] || ''),
        elements: [m.id, s.id], sheets: [m.src?.sheet, s.src?.sheet].filter(Boolean),
      });
    }
  }

  // 2. Opening (window/door) hitting a beam or column
  for (const o of els.filter(e => e.type === 'window' || e.type === 'door')) {
    for (const s of structs) {
      if (s.type === 'slab' || s.type === 'balcony') continue;
      if (!hit(box.get(o.id), box.get(s.id))) continue;
      const ob = box.get(o.id), sb = box.get(s.id);
      push({
        rule: 'opening_struct', severity: 'high',
        title: `${o.name} נכנס לתוך ${s.name}`,
        detail: `ראש הפתח בגובה ${r2(ob.y1 - lvElev(o.level))} מ' מהרצפה, ותחתית הקורה בגובה ${r2(sb.y0 - lvElev(o.level))} מ'. לפי התוכנית האדריכלית הפתח גבוה יותר ממה שהשלד מאפשר.`,
        action: 'לבקש הבהרה מהאדריכל ומהקונסטרוקטור: להנמיך את הפתח או לשנות את הקורה.',
        who: 'אדריכל + קונסטרוקטור',
        elements: [o.id, s.id], sheets: [o.src?.sheet, s.src?.sheet].filter(Boolean),
      });
    }
  }

  // 3. Column position: architecture vs structure
  const hasStructCols = structs.some(c => c.type === 'column');
  for (const a of hasStructCols ? els.filter(e => e.type === 'arch_column') : []) {
    const s = structs.find(c => c.type === 'column' && c.grid === a.grid && c.level === a.level);
    if (!s) {
      push({ rule: 'col_missing', severity: 'high', title: `עמוד ${a.grid} מופיע באדריכלות ולא בקונסטרוקציה`,
        detail: 'באחת התוכניות יש עמוד שאין לו מקבילה בשנייה.', action: 'לבדוק עם האדריכל והקונסטרוקטור.', who: 'אדריכל + קונסטרוקטור',
        elements: [a.id], sheets: [a.src?.sheet].filter(Boolean) });
      continue;
    }
    const d = Math.hypot(a.c[0] - s.c[0], a.c[2] - s.c[2]);
    if (d > 0.05) push({
      rule: 'col_offset', severity: 'high',
      title: `עמוד ${a.grid} ב${s.name.split(', ')[1] || ''}: הסטה של ${Math.round(d * 100)} ס"מ בין אדריכלות לקונסטרוקציה`,
      detail: `בתוכנית האדריכלית (${a.src?.sheet}) העמוד במקום אחר מאשר בתוכנית הקונסטרוקציה (${s.src?.sheet}). זה משפיע על מידות החדר, על הקירות ועל פתחים סמוכים.`,
      action: 'לבקש הבהרה: איזו תוכנית נכונה. בדרך כלל הקונסטרוקציה קובעת, והאדריכל מעדכן.',
      who: 'אדריכל + קונסטרוקטור', elements: [a.id, s.id], sheets: [a.src?.sheet, s.src?.sheet],
    });
  }

  // 4. MEP below a suspended ceiling
  for (const c of els.filter(e => e.type === 'ceiling')) {
    const cb = box.get(c.id);
    for (const m of meps) {
      if (m.type === 'sprinkler_head' || m.level !== c.level) continue;
      const mb = box.get(m.id);
      if (!hitXZ(mb, cb) || mb.y0 >= cb.y1 - TOL || mb.y1 < cb.y1 - 0.5) continue; // only things that belong in the ceiling space
      push({
        rule: 'below_ceiling', severity: 'high',
        title: `${m.name} יורדת מתחת לתקרת הגבס`,
        detail: `תחתית המערכת בגובה ${r2(mb.y0 - lvElev(c.level))} מ', והתקרה מתוכננת בגובה ${r2(cb.y1 - lvElev(c.level) - 0.01)} מ'. היא לא תיכנס מעל התקרה.`,
        action: 'לבקש הבהרה: להגביה את התעלה, לשנות את מסלולה, או להנמיך את התקרה (לבדוק גובה חדר מינימלי).',
        who: 'יועץ ' + (SYS_NAME[m.layer] || '') + ' + אדריכל', elements: [m.id, c.id], sheets: [m.src?.sheet, c.src?.sheet],
      });
    }
  }

  // 5. Electrical point inside the wet zone around a shower
  for (const t of els.filter(e => e.tray)) {
    const tb = box.get(t.id);
    for (const p of els.filter(e => e.type === 'socket' && e.level === t.level)) {
      const [x, , z] = p.c;
      const dx = Math.max(tb.x0 - x, 0, x - tb.x1), dz = Math.max(tb.z0 - z, 0, z - tb.z1);
      const d = Math.hypot(dx, dz);
      if (d < 0.6) push({
        rule: 'wet_zone', severity: 'high',
        title: `${p.name}: ${Math.round(d * 100)} ס"מ ממגש המקלחת`,
        detail: 'השקע נמצא בתוך האזור שסביב המקלחת, שבו תקנות החשמל מגבילות התקנת שקעים (מרחק של כ-60 ס"מ מהמקלחת). זו בדיקה גיאומטרית בלבד.',
        action: 'לבדוק עם מתכנן החשמל לפני השחלת צנרת: להזיז את השקע או להחליף לאביזר מתאים.',
        who: 'מתכנן חשמל', elements: [p.id, t.id], sheets: [p.src?.sheet, t.src?.sheet],
      });
    }
  }

  // 6. Concrete grade contradicts the general notes
  for (const s of els.filter(e => CONCRETE_NOTE[e.type] && e.props?.['בטון'])) {
    const note = project.notes?.[CONCRETE_NOTE[s.type]];
    if (note && note !== s.props['בטון']) push({
      rule: 'concrete', severity: 'critical',
      title: `${s.name}: סוג בטון ${s.props['בטון']}, בהערות הכלליות ${note}`,
      detail: `ההערות הכלליות (${project.notesSheet}) קובעות ${note}, אבל ברכיב הזה כתוב ${s.props['בטון']}. אסור להזמין בטון לפני שזה מתברר.`,
      action: 'לבקש הבהרה מהקונסטרוקטור לפני הזמנת הבטון.',
      who: 'קונסטרוקטור', elements: [s.id], sheets: [s.src?.sheet, project.notesSheet],
    });
  }

  // 7. Building line
  const bl = els.find(e => e.type === 'building_line');
  if (bl) {
    const r = bl.rect;
    const out = els.filter(e => (e.type === 'balcony' || e.type === 'column' || e.type === 'wall' || e.type === 'slab') && box.get(e.id))
      .filter(e => { const b = box.get(e.id); return b.x0 < r.x0 || b.x1 > r.x1 || b.z0 < r.z0 || b.z1 > r.z1; });
    if (out.length) {
      const worst = Math.max(...out.map(e => { const b = box.get(e.id); return Math.max(r.x0 - b.x0, b.x1 - r.x1, r.z0 - b.z0, b.z1 - r.z1); }));
      push({
        rule: 'building_line', severity: 'medium',
        title: `${out.length} רכיבים חורגים מקו הבניין (עד ${Math.round(worst * 100)} ס"מ)`,
        detail: 'חלק מהמבנה (בעיקר מרפסות) יוצא מעבר לקו הבניין שבתוכנית ההגשה. לפעמים זו בליטה מותרת לפי התקנות או הקלה שאושרה, ולפעמים לא.',
        action: 'לבדוק מול ההיתר: האם הבליטה מותרת או אושרה בהקלה.',
        who: 'אדריכל', elements: [bl.id, ...out.map(e => e.id)], sheets: ['A-000'],
      });
    }
  }

  // 8. Model built from an older revision than one already uploaded
  const newer = project.sheets.filter(s => s.notApplied);
  for (const s of newer) {
    const used = els.filter(e => e.src?.sheet === s.no && e.src?.rev !== s.rev);
    if (used.length) push({
      rule: 'revision', severity: 'high',
      title: `תוכנית ${s.no} עודכנה לגרסה ${s.rev}, והמודל בנוי על גרסה ${used[0].src.rev}`,
      detail: `${used.length} רכיבים במודל באים מהגרסה הקודמת. ייתכן שהשטח עובד לפי תוכנית ישנה.`,
      action: 'לוודא שבשטח עובדים לפי הגרסה החדשה, ולעדכן את המודל.',
      who: 'מנהל העבודה', elements: used.map(e => e.id), sheets: [s.no],
    });
  }

  // 8b. The sheet index lists a newer revision than the one uploaded
  for (const r of project.sheetIndex?.rows || []) {
    const k = normSheetNo(r.no);
    const have = project.sheets.filter(s => normSheetNo(s.no) === k);
    if (!r.rev || !have.length || have.some(s => String(s.rev || '').toUpperCase() === String(r.rev).toUpperCase())) continue;
    const used = els.filter(e => normSheetNo(e.src?.sheet) === k);
    push({
      rule: 'index_rev', severity: 'high',
      title: `ברשימת הגיליונות ${r.no} בגרסה ${r.rev}, ואצלך גרסה ${have.map(s => s.rev || '?').join(', ')}`,
      detail: `רשימת הגיליונות (${project.sheetIndex.source}) מציינת גרסה אחרת מזו שהועלתה.${used.length ? ` ${used.length} רכיבים במודל באים מהגיליון הזה.` : ''} ייתכן שיש גרסה חדשה שלא הגיעה אליך, או שהרשימה לא עודכנה.`,
      action: 'לבקש מהמתכנן את הגרסה העדכנית, או אישור שהגרסה שבידך היא האחרונה.',
      who: 'מנהל הפרויקט, המתכנן', elements: used.map(e => e.id), sheets: [r.no],
    });
  }

  // 8c. A trade entered a floor before the trades it depends on were approved there
  const active = tradesFor(project, profileOf(project));
  for (const t of active) {
    for (const [key, cell] of Object.entries(project.progress?.[t.id] || {})) {
      if (!cell?.s || cell.s === 'none') continue;
      const bl = blockersOf(project, t, key, active);
      if (!bl.length) continue;
      const lv = key === 'site' ? 'פיתוח' : project.levels?.find(l => String(l.i) === key)?.name || `קומה ${key}`;
      const names = bl.map(b => TRADE_BY_ID[b].name);
      push({
        rule: 'sequence', severity: bl.includes('waterproof') ? 'high' : 'medium',
        title: `${t.name}: התחילו ב${lv} לפני אישור ${names.join(' ו')}`,
        detail: `לפי סדר העבודה, ${t.name} נכנסים אחרי ${names.join(', ')}. ${bl.map(b => `${TRADE_BY_ID[b].name}: ${STATUS[statusOf(project, b, key)].name}`).join('. ')}.${bl.includes('waterproof') ? ' ריצוף לפני בדיקת הצפה עלול לחייב פירוק.' : ''}`,
        action: `לבדוק עם ${t.name} מה כבר בוצע, ולהשלים קבלת שטח מ${names.join(' ומ')} לפני שממשיכים.`,
        who: t.name, elements: els.filter(e => (e.trades || []).includes(t.id) && String(e.layer === 'site' ? 'site' : e.level) === key).map(e => e.id), sheets: [],
      });
    }
  }

  // 8e. A trade started (or a slab was poured) on a floor where the inspection before it has not passed
  const lvName = key => key === 'site' ? 'פיתוח' : project.levels?.find(l => String(l.i) === key)?.name || `קומה ${key}`;
  for (const ins of INSPECTIONS.filter(x => x.blocks && active.some(t => t.id === x.blocks) && active.some(t => t.id === x.trade))) {
    const late = Object.entries(project.progress?.[ins.blocks] || {}).filter(([key, c]) => c?.s && (ins.id === 'rebar' ? ['ok', 'check'].includes(c.s) : c.s !== 'none') && inspOf(project, ins.id, key)?.s !== 'passed'
      && !(ins.id === 'flood' && statusOf(project, 'waterproof', key) !== 'ok')); // when the waterproofing itself is not approved, 8c already says so
    if (!late.length) continue;
    const bn = TRADE_BY_ID[ins.blocks].name;
    push({
      rule: 'inspection', severity: ins.id === 'rebar' ? 'critical' : 'high',
      title: ins.id === 'rebar' ? `יציקה בלי בדיקת ברזל רשומה: ${late.map(([k]) => lvName(k)).join(', ')}` : `${bn} התחילו לפני ש${ins.name} עברה: ${late.map(([k]) => lvName(k)).join(', ')}`,
      detail: `${ins.name} (${ins.who}) ${late.map(([k]) => `ב${lvName(k)}: ${INSP_STATUS[inspOf(project, ins.id, k)?.s || 'pending'].name}`).join(', ')}. ${ins.id === 'rebar' ? 'אם הבדיקה נעשתה, צריך לרשום אותה עם תאריך ומי בדק. אם לא, זה עניין להנדסה.' : 'אם היא נעשתה, כדאי לרשום אותה עם תאריך ותמונה.'}`,
      action: `לרשום את ${ins.name} בלשונית "קבלנים", בדיקות, או לעצור את ${bn} עד שהיא עוברת.`,
      who: ins.who, elements: els.filter(e => (e.trades || []).includes(ins.blocks) && late.some(([k]) => String(e.level) === k)).map(e => e.id).slice(0, 200), sheets: [],
    });
  }

  // 8f. Working without a recorded handover from the previous trade
  const noHand = [];
  for (const t of active.filter(t => t.after?.length)) for (const [key, c] of Object.entries(project.progress?.[t.id] || {})) if (c?.s === 'work' && !c.handover?.signed) noHand.push(`${t.name} ב${lvName(key)}`);
  if (noHand.length) push({
    rule: 'handover', severity: 'info',
    title: `${noHand.length} קבלנים עובדים בלי קבלת שטח רשומה`,
    detail: `${noHand.join(', ')}. בלי קבלת שטח קשה לדעת אחר כך מי פגע במה, ומאיזה מצב הקבלן התחיל.`,
    action: 'במשבצת של הקבלן בלשונית "קבלנים": לעבור על רשימת קבלת השטח ולצלם.',
    who: 'מנהל העבודה', elements: [], sheets: [],
  });

  // 8h. Columns with no pile under them on the foundation plan
  for (const g of foundationIssues(project, els)) push(g);

  // 8g. Interior design against what is built
  for (const g of interiorIssues(els)) push(g);

  // 8d. Ground levels around the building
  for (const g of groundIssues(project, els, thresholdsOf(project))) push(g);

  // 9. Missing information
  for (const d of els.filter(e => e.type === 'drain' && !e.props?.['שיפוע'])) push({
    rule: 'missing', severity: 'info',
    title: `${d.name}: לא מצוין שיפוע`,
    detail: 'בתוכנית אין שיפוע לקו הזה. בלי שיפוע אי אפשר לבדוק אם הקו נכנס בגובה שיש לו.',
    action: 'לבקש מיועץ האינסטלציה שיפוע וגובה התחלה וסוף.',
    who: 'יועץ אינסטלציה', elements: [d.id], sheets: [d.src?.sheet],
  });

  // ---------- checks that depend on the building type ----------
  const th = thresholdsOf(project), prof = profileOf(project);
  const why = `ערך הבדיקה שנקבע לסוג "${prof.name}" בהגדרות הפרויקט`;

  // 10. room height, slab to slab minus floor build-up
  if (th.minCeiling) {
    const slabs = els.filter(e => e.type === 'slab');
    for (const s0 of slabs) {
      const s1 = slabs.find(t => t.level === s0.level + 1);
      if (!s1) continue;
      const clear = box.get(s1.id).y0 - (box.get(s0.id).y1 + 0.12);
      if (clear < th.minCeiling - 0.005) push({
        rule: 'room_height', severity: 'medium',
        title: `גובה חדר נטו ${r2(clear)} מ' ב${(project.levels.find(l => l.i === s0.level)?.name) || 'קומה'}, נמוך מ-${th.minCeiling} מ'`,
        detail: `מרצפה גמורה (בהנחה של 12 ס"מ מילוי וריצוף) ועד תחתית התקרה. ${why}.`,
        action: 'לבדוק עם האדריכל את הגובה הנדרש בהיתר ואת עובי המילוי בפועל.', who: 'אדריכל', elements: [s0.id, s1.id], sheets: [s0.src?.sheet],
      });
    }
  }
  // 11. door width (accessibility)
  if (th.minDoor) for (const d of els.filter(e => e.type === 'door')) {
    const w = d.w ?? Math.max(d.s?.[0] || 0, d.s?.[2] || 0);
    if (w < th.minDoor - 0.005) push({
      rule: 'door_width', severity: 'medium',
      title: `${d.name}: רוחב ${Math.round(w * 100)} ס"מ, פחות מ-${Math.round(th.minDoor * 100)} ס"מ`,
      detail: `רוחב הפתח קטן מ${why}. בדלת שנמצאת בדרך נגישה זה עלול לא לעמוד בדרישות הנגישות.`,
      action: 'לבדוק עם יועץ הנגישות אם הדלת בדרך נגישה, ולהזמין משקוף ברוחב הנכון לפני הבנייה.', who: 'אדריכל + יועץ נגישות', elements: [d.id], sheets: [d.src?.sheet],
    });
  }
  // 12. railing / parapet height
  if (th.minRailing) for (const r of els.filter(e => e.type === 'railing' || e.type === 'parapet')) {
    const h = r.s?.[1] || 0;
    if (h < th.minRailing - 0.005) push({
      rule: 'railing', severity: 'high',
      title: `${r.name}: גובה ${Math.round(h * 100)} ס"מ, פחות מ-${Math.round(th.minRailing * 100)} ס"מ`,
      detail: `מעקה נמוך מ${why}. סכנת נפילה.`, action: 'לבדוק עם האדריכל ויועץ הבטיחות לפני הזמנת המעקה.', who: 'אדריכל + יועץ בטיחות', elements: [r.id], sheets: [r.src?.sheet],
    });
  }
  // 13. low window sills above the ground floor (child safety)
  if (th.minSillUpper) for (const w of els.filter(e => e.type === 'window' && (e.level ?? 0) >= 1 && e.sill != null && e.sill > 0)) {
    if (w.sill < th.minSillUpper - 0.005) push({
      rule: 'low_sill', severity: 'medium',
      title: `${w.name}: אדן בגובה ${Math.round(w.sill * 100)} ס"מ בקומה עליונה`,
      detail: `במבנה מסוג "${prof.name}" חלון נמוך מ-${Math.round(th.minSillUpper * 100)} ס"מ בקומה עליונה הוא סכנת נפילה לילדים, אלא אם יש מעקה או מגביל פתיחה.`,
      action: 'לבדוק עם האדריכל: מגביל פתיחה, זכוכית קבועה בחלק התחתון, או מעקה.', who: 'אדריכל + יועץ בטיחות', elements: [w.id], sheets: [w.src?.sheet],
    });
  }
  // 14. sprinklers expected but none in the model
  if (prof.sprinklers && els.some(e => e.type === 'slab') && !els.some(e => e.type === 'sprinkler_main' || e.type === 'sprinkler_head')) push({
    rule: 'no_sprinklers', severity: 'info',
    title: 'לא נמצאה מערכת ספרינקלרים במודל',
    detail: `במבנה מסוג "${prof.name}" בדרך כלל נדרשת מערכת מתזים לפי תוכנית הבטיחות. אולי התוכנית עוד לא הועלתה.`,
    action: 'לוודא מול יועץ הבטיחות אם נדרשת מערכת, ולהעלות את תוכנית הספרינקלרים.', who: 'יועץ בטיחות אש', elements: [], sheets: [],
  });

  // 15. opening width on the plan vs the door/window schedule
  const byMark = {};
  for (const o of els.filter(e => (e.type === 'window' || e.type === 'door') && e.schedW)) {
    const w = o.w ?? Math.max(o.s[0], o.s[2]);
    if (Math.abs(w - o.schedW) <= 0.05) continue;
    const key = `${o.mark}:${Math.round(w * 100)}`;
    (byMark[key] ||= { o, w, ids: [] }).ids.push(o.id);
  }
  for (const { o, w, ids } of Object.values(byMark)) push({
    rule: 'schedule_width', severity: 'high',
    title: `${o.mark}: ${Math.round(w * 100)} ס"מ בתוכנית, ${Math.round(o.schedW * 100)} ס"מ ברשימת הדלתות והחלונות${ids.length > 1 ? ` (${ids.length} פתחים)` : ''}`,
    detail: 'התוכנית והרשימה סותרות זו את זו. ספק המסגרות יזמין לפי הרשימה, והבנאי ישאיר פתח לפי התוכנית.',
    action: 'לבקש הבהרה מהאדריכל לפני בניית הפתחים והזמנת המסגרות.', who: 'אדריכל', elements: ids, sheets: [o.src?.sheet, 'רשימת דלתות וחלונות'],
  });

  // 16. a beam that hangs below the suspended ceiling
  for (const c of els.filter(e => e.type === 'ceiling')) {
    const cb = box.get(c.id);
    const low = els.filter(e => e.type === 'beam' && e.level === c.level).filter(bm => { const bb = box.get(bm.id); return hitXZ(bb, cb) && bb.y0 < cb.y0 - TOL; });
    if (low.length) {
      const bb = box.get(low[0].id);
      push({
        rule: 'beam_below_ceiling', severity: 'medium',
        title: `${low.length} קורות יורדות מתחת לתקרה התלויה ב${project.levels?.find(l => l.i === c.level)?.name || 'קומה'}`,
        detail: `תחתית הקורה בגובה ${r2(bb.y0 - lvElev(c.level))} מ', והתקרה בגובה ${r2(cb.y0 - lvElev(c.level))} מ'. הקורה תבלוט מתחת לתקרה, או שצריך להנמיך את התקרה.`,
        action: 'לתאם בין האדריכל לקונסטרוקטור: להנמיך את התקרה, לשנות את הקורה, או לחפות אותה.', who: 'אדריכל + קונסטרוקטור',
        elements: [c.id, ...low.map(x => x.id)], sheets: [c.src?.sheet, low[0].src?.sheet],
      });
    }
  }
  // 17. the specification and the general notes name different concrete
  for (const [key, sp] of Object.entries(project.specConcrete || {})) {
    const note = project.notes?.[key];
    if (note && note !== sp.grade) push({
      rule: 'spec_vs_notes', severity: 'high',
      title: `${key}: ${note} בהערות הכלליות, ${sp.grade} במפרט (סעיף ${sp.num})`,
      detail: 'שני מסמכי חוזה סותרים זה את זה. ספק הבטון יספק לפי ההזמנה, ולכן חייבים להחליט לפני היציקה.',
      action: 'לבקש מהקונסטרוקטור הבהרה בכתב: איזה סוג בטון נכון.', who: 'קונסטרוקטור', elements: [], sheets: [project.notesSheet, project.specSheet],
    });
  }

  // Findings that rest on an estimated value are marked, so they are not taken as fact.
  const HEIGHT_RULES = new Set(['opening_struct', 'below_ceiling', 'room_height', 'low_sill', 'railing', 'mep_struct', 'beam_below_ceiling']);
  for (const i of issues) {
    if (!HEIGHT_RULES.has(i.rule)) continue;
    for (const id of i.elements) {
      const e = byId.get(id);
      const key = e?.est && Object.keys(e.est).find(k => /גובה|מפלס|אדן|עובי|מיקום|שטח/.test(k));
      if (key) { i.assumed = e.est[key]; break; }
    }
  }

  issues.sort((a, b) => SEVERITY[a.severity].rank - SEVERITY[b.severity].rank);
  return issues;
}


// What the model does not know yet, and which sheet would tell it.
export function missingInfo(project) {
  const els = project.elements || [];
  if (project.demo || !els.length) return [];
  const out = [];
  const count = (key) => els.filter(e => e.est && Object.keys(e.est).some(k => key.test(k))).length;
  const nH = count(/^גובה$|מפלס/);
  if (nH) out.push({ title: 'גובה הקומות משוער', count: nH, need: 'חתך או חזית עם מפלסים (למשל ‎+3.20)', impact: 'בדיקות גובה: קורות מול חלונות, תעלות מול תקרות, גובה חדר' });
  const nO = els.filter(e => (e.type === 'window' || e.type === 'door') && e.est && (e.est['גובה'] || e.est['גובה אדן'])).length;
  if (nO) out.push({ title: 'גובה פתחים ואדנים משוער', count: nO, need: 'רשימת דלתות וחלונות, וסימון הפתחים (W1, D3) בתוכנית', impact: 'פתח מול קורה, אדן נמוך בקומות עליונות, הזמנת מסגרות' });
  const nM = els.filter(e => (e.type === 'window' || e.type === 'door') && !e.mark).length;
  if (nM && nM === els.filter(e => e.type === 'window' || e.type === 'door').length) out.push({ title: 'אין סימוני פתחים בתוכנית', count: nM, need: 'תוכנית שבה כל פתח מסומן (W1, D3...)', impact: 'אי אפשר לקשר פתח לרשימת הדלתות והחלונות' });
  if (count(/^עובי$/)) out.push({ title: 'עובי תקרות משוער', count: count(/^עובי$/), need: 'חתך או תוכנית תקרות של הקונסטרוקטור', impact: 'מרווח למערכות מתחת לתקרה, גובה חדר' });
  if (!els.some(e => e.type === 'column') && els.some(e => e.type === 'arch_column')) out.push({ title: 'אין תוכנית קונסטרוקציה', count: null, need: 'תוכנית עמודים ותקרות (S-...)', impact: 'השוואת עמודים בין אדריכלות לקונסטרוקציה, קורות' });
  if (!project.notes || !project.notes['בטון עמודים']) out.push({ title: 'סוג הבטון לא ידוע', count: null, need: 'הערות כלליות לקונסטרוקציה', impact: 'בדיקת סוג בטון ורשימה לפני יציקה' });
  const sys = [['electric', 'חשמל'], ['plumbing', 'אינסטלציה'], ['hvac', 'מיזוג אוויר'], ['fire', 'כיבוי אש']].filter(([l]) => !els.some(e => e.layer === l)).map(([, n]) => n);
  if (sys.length) out.push({ title: `אין תוכניות ${sys.join(', ')}`, count: null, need: `תוכניות ${sys.join(', ')}`, impact: 'התנגשויות בין מערכות לשלד ולתקרות' });
  out.push(...groundMissing(project));
  const F = foundationOf(project, profileOf(project));
  if (F.est) out.push({ title: `סוג הביסוס משוער (${FOUNDATION_TYPES[F.type].short})`, count: null, need: 'תוכנית ביסוס והערות כלליות לקונסטרוקציה, ודוח יועץ קרקע', impact: 'עומק החפירה, ציוד קידוח, כמויות בטון וברזל, לוח הזמנים, בדיקת עמודים מול כלונסאות' });
  if (!project.spec?.length) out.push({ title: 'אין מפרט טכני', count: null, need: 'מפרט טכני (PDF עם טקסט, לא סריקה)', impact: 'כרטיס כל רכיב יציג את סעיפי המפרט שלו, ובדיקת סתירות בין המפרט להערות' });
  if (els.some(e => e.type === 'column') && !els.some(e => e.type === 'beam')) out.push({ title: 'אין קורות במודל', count: null, need: 'חתך שעובר דרך קורות, או תוכנית תקרות וקורות', impact: 'קורות מול חלונות, תעלות ותקרות תלויות' });
  if (count(/^מיקום$/)) out.push({ title: 'מיקום הקורות משוער', count: count(/^מיקום$/), need: 'תוכנית תקרות וקורות של הקונסטרוקטור', impact: 'כל בדיקה שמערבת קורות' });
  if (count(/^סוג$/)) out.push({ title: 'סוג הקירות נקבע לפי עובי בלבד', count: count(/^סוג$/), need: 'מקרא חומרים בתוכנית או מפרט טכני', impact: 'כרטיס הרכיב וכמויות' });
  return out;
}
