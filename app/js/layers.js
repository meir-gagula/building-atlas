// Layers of the building, like the systems in an anatomy atlas.
// One layer for every subcontractor who builds something you can see on site (think tank, round 5).
// Each layer has up to 3 levels of detail. Level 0 = hidden. Groups only head the list.
export const LAYERS = [
  { id: 'siteworks', name: 'התארגנות אתר', color: '#e07b00', group: 'האתר',
    lods: ['עגורן, גדר אתר ומכולות', '+ פיגומים', '+ שטחי אחסון'] },
  { id: 'site', name: 'פיתוח וקווי בניין', color: '#6f8f55', group: 'האתר',
    lods: ['מגרש וקווי בניין', '+ ריצוף וחניה', '+ גדר וצמחייה'] },
  { id: 'earthworks', name: 'עבודות עפר ודיפון', color: '#9b7a55', group: 'האתר', maxLod: 1,
    lods: ['בור החפירה'] },
  { id: 'foundation', name: 'ביסוס', color: '#8a7f72', group: 'שלד',
    lods: ['ראשי כלונסאות, רפסודה, יסודות וקורות', '+ כלונסאות ודיפון', '+ בטון רזה'] },
  { id: 'structure', name: 'שלד (בטון)', color: '#a9a49b', group: 'שלד',
    lods: ['עמודים, תקרות ומרפסות', '+ קורות', '+ גרעין מדרגות'] },
  { id: 'rebar', name: 'ברזל זיון', color: '#b4532a', group: 'שלד',
    lods: ['ברזל עמודים', '+ ברזל קורות', '+ רשתות תקרה'] },
  { id: 'walls', name: 'קירות בנויים', color: '#d8cfc0', group: 'מעטפת', maxLod: 2,
    lods: ['קירות חוץ ועמודים לפי אדריכלות', '+ קירות פנים'] },
  { id: 'insulation', name: 'בידוד תרמי', color: '#e3c84a', group: 'מעטפת', maxLod: 1,
    lods: ['בידוד קירות חוץ'] },
  { id: 'aluminium', name: 'אלומיניום', color: '#7f9db3', group: 'מעטפת', maxLod: 2,
    lods: ['חלונות, ויטרינות ודלתות הזזה', '+ מעקות זכוכית'] },
  { id: 'facade', name: 'חיפוי חוץ', color: '#a89276', group: 'מעטפת', maxLod: 1,
    lods: ['אבן, טיח חוץ, חיפוי ומעקות גג'] },
  { id: 'electric', name: 'חשמל', color: '#e0a100', group: 'מערכות',
    lods: ['לוחות', '+ נקודות', '+ צנרת (משוערת)'] },
  { id: 'lowv', name: 'מתח נמוך ותקשורת', color: '#8e5cc4', group: 'מערכות', maxLod: 2,
    lods: ['ארונות תקשורת ואינטרקום', '+ נקודות תקשורת'] },
  { id: 'plumbing', name: 'אינסטלציה', color: '#2f7fc1', group: 'מערכות',
    lods: ['צנרת אנכית', '+ כלים סניטריים וצנרת', '+ שרוולים'] },
  { id: 'hvac', name: 'מיזוג אוויר', color: '#3aa39a', group: 'מערכות',
    lods: ['יחידות', '+ תעלות', '+ מפזרים'] },
  { id: 'fire', name: 'כיבוי אש', color: '#d23c3c', group: 'מערכות',
    lods: ['צנרת ראשית', '+ ראשי ספרינקלרים', '+ גלאים וארונות כיבוי'] },
  { id: 'lift', name: 'מעליות', color: '#5b6b7a', group: 'מערכות', maxLod: 2,
    lods: ['תא המעלית', '+ מסילות ודלתות קומה'] },
  // finishes: one layer per trade, in the order they are built
  { id: 'waterproof', name: 'איטום', color: '#3b4148', group: 'גמרים', maxLod: 2,
    lods: ['גג', '+ רצפות חדרים רטובים'] },
  { id: 'plaster', name: 'טיח', color: '#cfc8bb', group: 'גמרים', maxLod: 1,
    lods: ['טיח על כל קירות הבלוקים'] },
  { id: 'tiling', name: 'ריצוף וחיפוי', color: '#b9a586', group: 'גמרים', maxLod: 2,
    lods: ['ריצוף', '+ חיפוי קירות בחדרים רטובים'] },
  { id: 'drywall', name: 'גבס ותקרות', color: '#9fb0bf', group: 'גמרים', maxLod: 1,
    lods: ['תקרות גבס ותקרות תלויות'] },
  { id: 'doors', name: 'דלתות ונגרות', color: '#8a5a3c', group: 'גמרים', maxLod: 1,
    lods: ['דלתות'] },
  { id: 'metalwork', name: 'מסגרות ומעקות', color: '#4d5560', group: 'גמרים', maxLod: 1,
    lods: ['מעקות, סורגים ודלתות פלדה'] },
  { id: 'paint', name: 'צבע', color: '#e8e1cf', group: 'גמרים', maxLod: 1,
    lods: ['צבע פנים'] },
  { id: 'interior', name: 'עיצוב פנים', color: '#a8744f', group: 'פנים',
    lods: ['מטבח וארונות קבועים', '+ ריהוט', '+ תאורה דקורטיבית'] },
  { id: 'rooms', name: 'חדרים וחללים', color: '#6a8caf', group: 'פנים', maxLod: 2,
    lods: ['רצפת כל חדר', '+ נפח החלל'] },
];

export const LAYER_BY_ID = Object.fromEntries(LAYERS.map(l => [l.id, l]));

// Default view: the "skeleton" first, like starting with bones.
export const DEFAULT_LODS = Object.fromEntries(LAYERS.map(l => [l.id, 0]));
Object.assign(DEFAULT_LODS, { site: 1, foundation: 1, structure: 2, walls: 1 });
