// The project file: which plans and consultants a project of this type usually has (the architects' table),
// and which of them have arrived. When the sheet index was read, it is the reference instead of the template.
import { normSheetNo } from './sheetdata.js';

// kw: words in a sheet's title (Hebrew or English) that identify it. disc: a sheet of this discipline counts on its own.
// Every office names sheets differently, so the user can also fix a sheet's discipline in the plans table.
// need: 'yes' expected in this type, 'often' usually there, 'maybe' depends on the project.
const ITEMS = [
  { id: 'permit', group: 'אדריכלות', name: 'תוכנית הגשה וקווי בניין', kw: ['הגשה', 'היתר', 'קווי בניין', 'מדידה', 'site plan', 'building line', 'survey', 'permit'] },
  { id: 'plans', group: 'אדריכלות', name: 'תוכניות קומות', kw: ['תוכנית קומ', 'קומה', 'קומת', 'floor plan', 'floor', 'plan'], archOnly: true, not: ['ceiling', 'roof', 'site', 'landscape', 'foundation', 'slab', 'column', 'electric', 'plumb', 'hvac', 'fire', 'תקרות', 'גג', 'פיתוח'] },
  { id: 'sections', group: 'אדריכלות', name: 'חתכים', kw: ['חתך', 'section'] },
  { id: 'elev', group: 'אדריכלות', name: 'חזיתות', kw: ['חזית', 'elevation'] },
  { id: 'details', group: 'אדריכלות', name: 'פרטים (מעקות, איטום, אבן, חלונות)', kw: ['פרט', 'detail'] },
  { id: 'schedules', group: 'אדריכלות', name: 'רשימות דלתות, אלומיניום, נגרות ומסגרות', kw: ['רשימת דלתות', 'רשימת חלונות', 'אלומיניום', 'נגרות', 'מסגרות', 'door', 'window', 'schedule'] },
  { id: 'finishes', group: 'אדריכלות', name: 'רשימת גמרים', kw: ['גמרים', 'finish'] },
  { id: 'ceilings', group: 'אדריכלות', name: 'תוכנית תקרות', kw: ['תוכנית תקרות', 'תקרות אקוסטיות', 'תקרות תלויות', 'reflected ceiling', 'ceiling plan', 'rcp'], not: ['קורות', 'slab', 'beam'] },
  { id: 'flooring', group: 'אדריכלות', name: 'תוכנית ריצוף ופריסות חדרים רטובים', kw: ['ריצוף', 'פריסות', 'flooring', 'tiling', 'wall layout'], need: { private: 'often', industrial: 'maybe' } },
  { id: 'snotes', group: 'קונסטרוקציה', name: 'הערות כלליות לקונסטרוקציה', kw: ['הערות כלליות', 'general notes'] },
  { id: 'found', group: 'קונסטרוקציה', name: 'תוכנית ביסוס', kw: ['ביסוס', 'כלונס', 'יסודות', 'foundation', 'pile', 'footing'] },
  { id: 'frame', group: 'קונסטרוקציה', name: 'תקרות, קורות, עמודים וקירות', kw: ['תקרות וקורות', 'עמודים', 'קורות', 'טפסנות', 'framing', 'column', 'slab', 'beam'], not: ['notes', 'הערות', 'rebar', 'ברזל', 'foundation', 'ביסוס'] },
  { id: 'rebar', group: 'קונסטרוקציה', name: 'רשימות ברזל', kw: ['רשימות ברזל', 'רשימת ברזל', 'זיון', 'rebar', 'reinforcement'] },
  { id: 'soil', group: 'קונסטרוקציה', name: 'דוח יועץ קרקע', kw: ['יועץ קרקע', 'דוח קרקע', 'סקר קרקע', 'בדיקת קרקע', 'soil', 'geotech'] },
  { id: 'electric', group: 'מערכות', name: 'חשמל (כוח, תאורה, לוחות)', kw: ['חשמל', 'תאורה', 'electrical', 'lighting', 'power'], disc: 'חשמל' },
  { id: 'lowv', group: 'מערכות', name: 'מתח נמוך (תקשורת, אינטרקום, גילוי אש)', kw: ['תקשורת', 'אינטרקום', 'מתח נמוך', 'low voltage', 'communication'], need: { private: 'maybe', industrial: 'maybe' } },
  { id: 'plumbing', group: 'מערכות', name: 'אינסטלציה (ביוב, מים, ניקוז)', kw: ['אינסטלציה', 'ביוב', 'ניקוז', 'plumbing', 'drainage', 'sanitary'], disc: 'אינסטלציה' },
  { id: 'hvac', group: 'מערכות', name: 'מיזוג אוויר ואוורור', kw: ['מיזוג', 'אוורור', 'hvac', 'mechanical'], disc: 'מיזוג אוויר', need: { private: 'maybe', low: 'often' } },
  { id: 'sprinkler', group: 'מערכות', name: 'ספרינקלרים', kw: ['ספרינקלר', 'sprinkler'], disc: 'כיבוי אש', when: 'sprinklers' },
  { id: 'lift', group: 'מערכות', name: 'מעליות', kw: ['מעלית', 'elevator', 'lift'], when: 'core' },
  { id: 'gas', group: 'מערכות', name: 'גז', kw: ['גז', 'gas'], only: ['saturated', 'low', 'kindergarten'], need: { low: 'maybe', kindergarten: 'often' } },
  { id: 'firesafety', group: 'יועצים', name: 'תוכנית בטיחות אש', kw: ['בטיחות אש', 'בטיחות', 'fire safety', 'egress'], need: { private: 'maybe' } },
  { id: 'shelter', group: 'יועצים', name: 'ממ"ד או מקלט (פיקוד העורף)', kw: ['ממ"ד', 'ממד', 'מקלט', 'מרחב מוגן', 'shelter'], need: { industrial: 'maybe' } },
  { id: 'waterproofing', group: 'יועצים', name: 'יועץ איטום', kw: ['איטום', 'waterproof'], need: { private: 'maybe' } },
  { id: 'thermal', group: 'יועצים', name: 'יועץ תרמי (בידוד)', kw: ['תרמי', 'בידוד', 'thermal', 'insulation'], need: { private: 'maybe', industrial: 'maybe' } },
  { id: 'access', group: 'יועצים', name: 'נגישות', kw: ['נגישות', 'accessib'], need: { private: 'maybe', low: 'maybe' } },
  { id: 'acoustic', group: 'יועצים', name: 'אקוסטיקה', kw: ['אקוסטי', 'acoustic'], only: ['school', 'kindergarten', 'public', 'office', 'saturated'], need: { saturated: 'maybe', office: 'often' } },
  { id: 'parking', group: 'יועצים', name: 'תנועה וחניה', kw: ['חניה', 'חניון', 'תנועה', 'parking', 'traffic'], when: 'parking', need: { private: 'maybe', low: 'maybe' } },
  { id: 'site', group: 'פיתוח', name: 'פיתוח, גינון והשקיה', kw: ['פיתוח', 'גינון', 'השקיה', 'landscape', 'site development'], disc: 'פיתוח', need: { private: 'often', industrial: 'often' } },
  { id: 'spec', group: 'מסמכים', name: 'מפרט טכני', kw: ['מפרט טכני', 'specification'], disc: 'מפרט' },
  { id: 'salespec', group: 'מסמכים', name: 'מפרט מכר', kw: ['מפרט מכר'], only: ['saturated', 'low'] },
  { id: 'program', group: 'מסמכים', name: 'פרוגרמה של משרד החינוך', kw: ['פרוגרמה', 'program'], only: ['school', 'kindergarten'] },
  { id: 'kitchen', group: 'יועצים', name: 'מטבח (יועץ מטבחים)', kw: ['מטבח', 'kitchen'], only: ['kindergarten', 'school', 'public'], need: { school: 'maybe', public: 'maybe' } },
  { id: 'play', group: 'פיתוח', name: 'הצללות, מתקני משחק ומשטחי גומי', kw: ['הצללה', 'מתקני משחק', 'גומי', 'playground', 'shade'], only: ['school', 'kindergarten'] },
  { id: 'stage', group: 'יועצים', name: 'במה, אולם וכריזה', kw: ['במה', 'כריזה', 'אולם', 'stage', 'auditorium'], only: ['public'], need: { public: 'often' } },
  { id: 'curtain', group: 'יועצים', name: 'יועץ אלומיניום וקירות מסך', kw: ['קיר מסך', 'קירות מסך', 'curtain wall'], only: ['office', 'public'], need: { public: 'maybe' } },
  { id: 'bms', group: 'מערכות', name: 'מערכות בניין חכם (BMS)', kw: ['bms', 'בקרת מבנה'], only: ['office'], need: { office: 'often' } },
  { id: 'steel', group: 'קונסטרוקציה', name: 'קונסטרוקציית פלדה וגגות פח', kw: ['פלדה', 'steel', 'פח'], only: ['industrial'] },
  { id: 'process', group: 'יועצים', name: 'רציפים, עגורנים ותהליכי ייצור', kw: ['רציף', 'עגורן', 'תהליך', 'crane', 'dock', 'process'], only: ['industrial'], need: { industrial: 'often' } },
];

export const NEED_NAME = { yes: 'צפוי', often: 'בדרך כלל', maybe: 'תלוי בפרויקט' };

// Consultant and subcontractor counts per type, from the architects. An estimate of the group, not a survey.
export const TYPE_COUNTS = {
  private: ['4-7', '12-18'], low: ['6-9', '15-20'], saturated: ['10-15', '20-30'], school: ['10-14', '25-35'],
  kindergarten: ['10-14', '25-35'], public: ['12-18', '25-40'], office: ['12-20', '30-40'], industrial: ['8-12', '12-20'],
};

export function templateFor(profile) {
  const type = profile.id;
  return ITEMS.filter(it => (!it.only || it.only.includes(type)) && (!it.when || profile[it.when]))
    .map(it => ({ ...it, need: it.need?.[type] || 'yes' }));
}

const low = s => String(s || '').toLowerCase().replace(/[_]/g, ' ');
function matches(it, title, disc) {
  const t = low(title);
  if (it.not?.some(w => t.includes(w.toLowerCase()))) return false;
  if (it.archOnly && disc && disc !== 'אדריכלות') return false;
  return it.kw.some(w => t.includes(w.toLowerCase()));
}

// For each expected item: uploaded (a sheet is here), listed (in the index but not uploaded), or missing.
export function fileStatus(project, profile) {
  const sheets = project.sheets || [];
  const index = project.sheetIndex?.rows || [];
  const up = new Set(sheets.map(s => normSheetNo(s.no)).filter(Boolean));
  const items = templateFor(profile).map(it => {
    const have = sheets.filter(s => matches(it, `${s.title || ''} ${s.fileName || ''}`, s.disc) || (it.disc && s.disc === it.disc));
    const listed = index.filter(r => matches(it, r.title, null));
    const status = have.length ? 'uploaded' : listed.length ? 'listed' : 'missing';
    return { ...it, have, listed, status };
  });
  // the index: every listed sheet, whether it arrived, and whether the revision matches
  const idx = index.map(r => {
    const k = normSheetNo(r.no);
    const same = sheets.filter(s => normSheetNo(s.no) === k);
    const revs = same.map(s => s.rev).filter(Boolean);
    const revDiff = r.rev && revs.length && !revs.some(x => String(x).toUpperCase() === String(r.rev).toUpperCase());
    return { ...r, uploaded: up.has(k), revs, revDiff };
  });
  const extra = index.length ? sheets.filter(s => s.no && !index.some(r => normSheetNo(r.no) === normSheetNo(s.no))) : [];
  return { items, index: idx, extra };
}
