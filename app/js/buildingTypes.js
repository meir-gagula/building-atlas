// Building types. Each one changes the sample building, the defaults and which checks apply.
// The threshold numbers are starting values for checking, editable per project.
// They are NOT quotes from a standard: the project's consultants decide what applies.
export const BUILDING_TYPES = [
  {
    id: 'saturated', name: 'בנייה רוויה', hint: 'בניין מגורים משותף, כמה דירות בקומה',
    floors: 6, fh: 3.2, X: [0, 6, 12, 18], Z: [0, 5, 10],
    facade: 'stone', roof: 'flat', balconies: true, core: true, sprinklers: true, parking: true,
    site: ['garden'], th: { minCeiling: 2.5, minDoor: 0.8, minRailing: 1.05, minSillUpper: null },
  },
  {
    id: 'low', name: 'בנייה לא רוויה', hint: 'צמודי קרקע, דו-משפחתי, טורי',
    floors: 2, fh: 3.1, X: [0, 5, 10, 15, 20], Z: [0, 5, 9.5],
    facade: 'renderStoneBase', roof: 'flat', balconies: false, core: false, sprinklers: false, parking: true,
    site: ['garden', 'hedges'], th: { minCeiling: 2.5, minDoor: 0.8, minRailing: 1.05, minSillUpper: null },
  },
  {
    id: 'private', name: 'בית פרטי', hint: 'בית צמוד קרקע אחד, בנייה עצמית',
    floors: 2, fh: 3.1, X: [0, 5, 10], Z: [0, 4.5, 9],
    facade: 'render', roof: 'gable', balconies: false, core: false, sprinklers: false, parking: true,
    site: ['garden', 'pool'], th: { minCeiling: 2.5, minDoor: 0.8, minRailing: 1.05, minSillUpper: null },
  },
  {
    id: 'school', name: 'בית ספר', hint: 'כיתות לאורך מסדרון, חצר וספורט',
    floors: 3, fh: 3.6, X: [0, 7.2, 14.4, 21.6, 28.8, 36], Z: [0, 7.5, 10.5],
    facade: 'stone', roof: 'flat', balconies: false, core: true, sprinklers: true, parking: false,
    site: ['schoolyard', 'fenceMetal'], th: { minCeiling: 2.7, minDoor: 0.9, minRailing: 1.05, minSillUpper: 0.9 },
  },
  {
    id: 'kindergarten', name: 'גן ילדים', hint: 'קומה אחת, חצר משחקים מוצלת',
    floors: 1, fh: 3.4, X: [0, 7, 14], Z: [0, 6, 10],
    facade: 'renderColor', roof: 'flat', balconies: false, core: false, sprinklers: false, parking: false,
    site: ['playground', 'fenceMetal'], th: { minCeiling: 2.7, minDoor: 0.9, minRailing: 1.05, minSillUpper: 0.9 },
  },
  {
    id: 'public', name: 'מבנה ציבור', hint: 'מתנ"ס, מרפאה, ספרייה, מבנה עירייה',
    floors: 2, fh: 4.0, X: [0, 8, 16, 24], Z: [0, 8, 16],
    facade: 'curtainSouth', roof: 'flat', balconies: false, core: true, sprinklers: true, parking: true,
    site: ['plaza'], th: { minCeiling: 2.7, minDoor: 0.9, minRailing: 1.05, minSillUpper: null },
  },
  {
    id: 'office', name: 'משרדים ומסחר', hint: 'קומות משרדים, חזית זכוכית',
    floors: 5, fh: 3.8, X: [0, 8, 16, 24, 32], Z: [0, 8, 16],
    facade: 'curtain', roof: 'flat', balconies: false, core: true, sprinklers: true, parking: true,
    site: ['plaza'], th: { minCeiling: 2.6, minDoor: 0.9, minRailing: 1.05, minSillUpper: null },
  },
  {
    id: 'industrial', name: 'תעשייה ואחסנה', hint: 'אולם גבוה, דלתות משאיות, חצר תפעולית',
    floors: 1, fh: 8.0, X: [0, 10, 20, 30, 40], Z: [0, 12, 24],
    facade: 'metal', roof: 'flat', balconies: false, core: false, sprinklers: true, parking: true,
    site: ['yard'], th: { minCeiling: 4.0, minDoor: 0.9, minRailing: 1.05, minSillUpper: null },
  },
];

// ground thresholds, the same starting values for every type
for (const t of BUILDING_TYPES) Object.assign(t.th, { minGroundGap: 0.15, maxEntranceStep: 0.02, maxCutFill: 1.0 });

export const TYPE_BY_ID = Object.fromEntries(BUILDING_TYPES.map(t => [t.id, t]));
export const THRESHOLD_LABELS = {
  minCeiling: ['גובה חדר נטו מינימלי', "מ'"],
  minDoor: ['רוחב דלת מינימלי (נגישות)', "מ'"],
  minRailing: ['גובה מעקה מינימלי', "מ'"],
  minSillUpper: ['גובה אדן מינימלי בקומות עליונות (בטיחות ילדים)', "מ'"],
  minGroundGap: ['מרווח מינימלי בין קרקע מתוכננת ליד הבניין לרצפת קומת הקרקע', "מ'"],
  maxEntranceStep: ['מדרגה מקסימלית בכניסה בלי רמפה', "מ'"],
  maxCutFill: ['פער בין קרקע קיימת למתוכננת שמחייב קיר תמך או מדרון', "מ'"],
};
export const profileOf = p => TYPE_BY_ID[p?.buildingType] || TYPE_BY_ID.saturated;
export const thresholdsOf = p => ({ ...profileOf(p).th, ...(p?.thresholds || {}) });
