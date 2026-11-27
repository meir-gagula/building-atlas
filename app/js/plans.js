// Reading uploaded plan PDFs in the browser (pdf.js). The file never leaves the device.
// Today: sheet number, discipline and revision from the sheet's own text.
// Not yet: turning the drawing itself into 3D elements.
const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.7.76/build/';
let lib;
export async function pdfjs() {
  if (!lib) {
    lib = await import(PDFJS + 'pdf.min.mjs');
    lib.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.mjs';
  }
  return lib;
}

const DISC = [
  ['כללי', ['רשימת גיליונות', 'רשימת תוכניות', 'sheet index', 'drawing list', 'list of drawings'], 'G'],
  ['מפרט', ['מפרט טכני', 'specification', 'מפרט'], 'SP'],
  ['קונסטרוקציה', ['קונסטרוקציה', 'זיון', 'ברזל', 'כלונס', 'structural', 'reinforcement'], 'S'],
  ['חשמל', ['חשמל', 'תאורה', 'לוח חשמל', 'electrical', 'lighting'], 'E'],
  ['אינסטלציה', ['אינסטלציה', 'ביוב', 'ניקוז', 'מים', 'plumbing', 'drainage'], 'P'],
  ['מיזוג אוויר', ['מיזוג', 'אוורור', 'hvac', 'mechanical'], 'M'],
  ['כיבוי אש', ['ספרינקלר', 'כיבוי', 'sprinkler'], 'F'],
  ['בטיחות', ['בטיחות אש', 'fire safety', 'מילוט'], 'FS'],
  ['פיתוח', ['פיתוח', 'גינון', 'landscape'], 'L'],
  ['עיצוב פנים', ['עיצוב פנים', 'interior design', 'furniture', 'ריהוט', 'תוכנית מטבח'], 'ID'],
  ['אדריכלות', ['אדריכל', 'תוכנית קומה', 'חזית', 'חתך', 'architect', 'floor plan'], 'A'],
];

export async function readPlan(file) {
  const { getDocument } = await pdfjs();
  const doc = await getDocument({ data: await file.arrayBuffer() }).promise;
  const page = await doc.getPage(1);
  const tc = await page.getTextContent();
  const text = tc.items.map(i => i.str).join(' ');
  const low = (text + ' ' + file.name).toLowerCase();
  const noMatch = (file.name.replace(/[_.]/g, ' ') + ' ' + text).match(/\b([A-Z]{1,2})[-_ ]?(\d{2,4})\b/);
  let disc = null, best = 0;
  for (const [name, words, prefix] of DISC) {
    let score = words.reduce((s, w) => s + (low.includes(w.toLowerCase()) ? 1 : 0), 0);
    if (noMatch && noMatch[1] === prefix) score += 2;
    if (score > best) { best = score; disc = name; }
  }
  const rev = (text.match(/(?:גרסה|מהדורה|עדכון|rev(?:ision)?\.?)\s*[:\-]?\s*([א-ת]|[A-Z]|\d{1,2})(?![א-תA-Za-z0-9-])/i) || [])[1] || null;
  const date = (text.match(/\b(\d{1,2})[./](\d{1,2})[./](20\d{2}|\d{2})\b/) || [])[0] || null;
  return {
    pages: doc.numPages,
    no: noMatch ? `${noMatch[1]}-${noMatch[2]}` : null,
    disc, rev, date,
    hasText: text.trim().length > 20, // false usually means a scanned sheet
  };
}

export async function renderPage(blob, pageNo, canvas, maxW) {
  const { getDocument } = await pdfjs();
  const doc = await getDocument({ data: await blob.arrayBuffer() }).promise;
  const page = await doc.getPage(Math.min(Math.max(1, pageNo), doc.numPages));
  const v1 = page.getViewport({ scale: 1 });
  const scale = Math.min(3, (maxW || 1200) / v1.width) * (window.devicePixelRatio || 1);
  const v = page.getViewport({ scale });
  canvas.width = v.width; canvas.height = v.height;
  canvas.style.width = (v.width / (window.devicePixelRatio || 1)) + 'px';
  await page.render({ canvasContext: canvas.getContext('2d'), viewport: v }).promise;
  return { n: doc.numPages, viewport: v };
}
