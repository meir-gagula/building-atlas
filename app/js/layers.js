// Layers of the building, like the systems in an anatomy atlas.
// Each layer has 3 levels of detail. Level 0 = hidden.
export const LAYERS = [
  { id: 'site', name: 'פיתוח וקווי בניין', color: '#6f8f55',
    lods: ['מגרש וקווי בניין', '+ ריצוף וחניה', '+ גדר וצמחייה'] },
  { id: 'foundation', name: 'ביסוס', color: '#8a7f72',
    lods: ['ראשי כלונסאות וקורות יסוד', '+ כלונסאות', '+ בטון רזה'] },
  { id: 'structure', name: 'שלד (בטון)', color: '#a9a49b',
    lods: ['עמודים, תקרות ומרפסות', '+ קורות', '+ גרעין מדרגות'] },
  { id: 'rebar', name: 'ברזל זיון', color: '#b4532a',
    lods: ['ברזל עמודים', '+ ברזל קורות', '+ רשתות תקרה'] },
  { id: 'walls', name: 'קירות ופתחים', color: '#d8cfc0',
    lods: ['קירות חוץ ועמודים לפי אדריכלות', '+ קירות פנים', '+ דלתות וחלונות'] },
  { id: 'electric', name: 'חשמל', color: '#e0a100',
    lods: ['לוחות', '+ נקודות', '+ צנרת (משוערת)'] },
  { id: 'plumbing', name: 'אינסטלציה', color: '#2f7fc1',
    lods: ['צנרת אנכית', '+ כלים סניטריים וצנרת', '+ שרוולים'] },
  { id: 'hvac', name: 'מיזוג אוויר', color: '#3aa39a',
    lods: ['יחידות', '+ תעלות', '+ מפזרים'] },
  { id: 'fire', name: 'כיבוי אש', color: '#d23c3c',
    lods: ['צנרת ראשית', '+ ראשי ספרינקלרים', '+ גלאים וארונות כיבוי'] },
  // finishes: one layer per trade, in the order they are built
  { id: 'waterproof', name: 'איטום', color: '#3b4148', group: 'גמרים', maxLod: 2,
    lods: ['גג', '+ רצפות חדרים רטובים'] },
  { id: 'plaster', name: 'טיח', color: '#cfc8bb', group: 'גמרים', maxLod: 1,
    lods: ['טיח על כל קירות הבלוקים'] },
  { id: 'tiling', name: 'ריצוף וחיפוי', color: '#b9a586', group: 'גמרים', maxLod: 2,
    lods: ['ריצוף', '+ חיפוי קירות בחדרים רטובים'] },
  { id: 'drywall', name: 'גבס ותקרות', color: '#9fb0bf', group: 'גמרים', maxLod: 1,
    lods: ['תקרות גבס ותקרות תלויות'] },
  { id: 'paint', name: 'צבע', color: '#e8e1cf', group: 'גמרים', maxLod: 1,
    lods: ['צבע פנים'] },
  { id: 'facade', name: 'חיפוי חוץ', color: '#a89276', group: 'גמרים', maxLod: 1,
    lods: ['אבן, טיח חוץ, חיפוי ומעקות גג'] },
  { id: 'interior', name: 'עיצוב פנים', color: '#a8744f',
    lods: ['מטבח וארונות קבועים', '+ ריהוט', '+ תאורה דקורטיבית'] },
  { id: 'rooms', name: 'חדרים וחללים', color: '#6a8caf', maxLod: 2,
    lods: ['רצפת כל חדר', '+ נפח החלל'] },
];

export const LAYER_BY_ID = Object.fromEntries(LAYERS.map(l => [l.id, l]));

// Default view: the "skeleton" first, like starting with bones.
export const DEFAULT_LODS = {
  site: 1, foundation: 1, structure: 2, rebar: 0, walls: 1,
  electric: 0, plumbing: 0, hvac: 0, fire: 0,
  waterproof: 0, plaster: 0, tiling: 0, drywall: 0, paint: 0, facade: 0, interior: 0, rooms: 0,
};
