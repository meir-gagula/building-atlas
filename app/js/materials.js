// Real-world looking materials, drawn in code (no image files, no cost).
// Each texture covers a known real size, so a 40 cm block looks 40 cm everywhere.
import * as THREE from 'three';

const cache = {};
function canvasTex(key, size, draw, metres) {
  if (cache[key]) return cache[key];
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  draw(g, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.userData.metres = metres;
  return (cache[key] = t);
}

let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
function noise(g, s, base, amp, count, size = 2) {
  g.fillStyle = base; g.fillRect(0, 0, s, s);
  for (let i = 0; i < count; i++) {
    const v = (rnd() - 0.5) * amp;
    g.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`;
    g.fillRect(rnd() * s, rnd() * s, size * (0.5 + rnd()), size * (0.5 + rnd()));
  }
}
const shade = (hex, k) => {
  const c = new THREE.Color(hex); c.offsetHSL(0, 0, k); return '#' + c.getHexString();
};

const TEX = {
  concrete: () => canvasTex('concrete', 512, (g, s) => {
    noise(g, s, '#b4b1aa', 0.16, 9000, 2);
    for (let i = 0; i < 60; i++) { g.fillStyle = 'rgba(60,55,50,.25)'; g.beginPath(); g.arc(rnd() * s, rnd() * s, rnd() * 2 + 0.5, 0, 7); g.fill(); }
    g.strokeStyle = 'rgba(80,75,70,.18)'; g.lineWidth = 1.5; // formwork panel joints
    g.strokeRect(1, 1, s - 2, s - 2);
  }, 2.4),
  block: () => canvasTex('block', 512, (g, s) => {
    g.fillStyle = '#8f8d88'; g.fillRect(0, 0, s, s); // mortar
    const rows = 6, bh = s / rows, bw = s / 3;
    for (let r = 0; r < rows; r++) for (let k = -1; k < 4; k++) {
      const x = k * bw + (r % 2 ? bw / 2 : 0);
      g.fillStyle = shade('#a9a8a3', (rnd() - 0.5) * 0.06);
      g.fillRect(x + 3, r * bh + 3, bw - 6, bh - 6);
    }
    const img = g.getImageData(0, 0, s, s);
    for (let i = 0; i < img.data.length; i += 4) { const v = (rnd() - 0.5) * 22; img.data[i] += v; img.data[i + 1] += v; img.data[i + 2] += v; }
    g.putImageData(img, 0, 0);
  }, 1.2),
  stone: () => canvasTex('stone', 512, (g, s) => {
    g.fillStyle = '#efe6d3'; g.fillRect(0, 0, s, s);
    const rows = 6, rh = s / rows;
    for (let r = 0; r < rows; r++) {
      let x = -rnd() * 80;
      while (x < s) {
        const w = 90 + rnd() * 110;
        g.fillStyle = shade('#d9c9a3', (rnd() - 0.5) * 0.07);
        g.fillRect(x + 2, r * rh + 2, w - 4, rh - 4);
        for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(120,95,60,${rnd() * 0.12})`; g.fillRect(x + rnd() * w, r * rh + rnd() * rh, 2, 2); }
        x += w;
      }
    }
  }, 1.8),
  porcelain: () => canvasTex('porcelain', 512, (g, s) => {
    noise(g, s, '#d8d4cc', 0.05, 3000, 3);
    g.strokeStyle = '#b9b3a8'; g.lineWidth = 2;
    for (const p of [0, s / 2]) { g.beginPath(); g.moveTo(p, 0); g.lineTo(p, s); g.moveTo(0, p); g.lineTo(s, p); g.stroke(); }
  }, 1.2),
  ceramicFloor: () => canvasTex('ceramicFloor', 512, (g, s) => {
    noise(g, s, '#c9c4ba', 0.05, 2000, 3);
    g.strokeStyle = '#9c968b'; g.lineWidth = 2;
    for (let k = 0; k < 4; k++) { const p = k * s / 4; g.beginPath(); g.moveTo(p, 0); g.lineTo(p, s); g.moveTo(0, p); g.lineTo(s, p); g.stroke(); }
  }, 1.2),
  ceramicWall: () => canvasTex('ceramicWall', 512, (g, s) => {
    noise(g, s, '#f1f2f0', 0.03, 1200, 3);
    g.strokeStyle = '#c9ccc9'; g.lineWidth = 2;
    for (let k = 0; k < 4; k++) { const y = k * s / 4; g.beginPath(); g.moveTo(0, y); g.lineTo(s, y); g.stroke(); }
    for (let k = 0; k < 2; k++) { const x = k * s / 2; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, s); g.stroke(); }
  }, 1.2),
  pavers: () => canvasTex('pavers', 512, (g, s) => {
    g.fillStyle = '#7e786f'; g.fillRect(0, 0, s, s);
    const n = 10, u = s / n;
    for (let r = 0; r < n; r++) for (let k = 0; k < n / 2 + 1; k++) {
      const x = k * 2 * u + (r % 2 ? u : 0);
      g.fillStyle = shade('#b3a998', (rnd() - 0.5) * 0.08);
      g.fillRect(x - 2 * u + 2, r * u + 2, 2 * u - 4, u - 4);
    }
  }, 1.0),
  asphalt: () => canvasTex('asphalt', 512, (g, s) => noise(g, s, '#4a4b4d', 0.2, 16000, 1.5), 3),
  grass: () => canvasTex('grass', 512, (g, s) => {
    noise(g, s, '#6c7b4e', 0.16, 14000, 2);
    for (let i = 0; i < 3000; i++) { g.fillStyle = rnd() > 0.5 ? 'rgba(150,160,95,.3)' : 'rgba(60,80,35,.3)'; g.fillRect(rnd() * s, rnd() * s, 1, 4); }
  }, 4),
  wood: () => canvasTex('wood', 256, (g, s) => {
    g.fillStyle = '#8a6440'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 70; i++) { g.strokeStyle = `rgba(${rnd() > 0.5 ? '60,40,20' : '170,130,90'},${0.15 + rnd() * 0.2})`; g.lineWidth = 1 + rnd() * 2; const x = rnd() * s; g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + 8, s / 3, x - 8, 2 * s / 3, x + 4, s); g.stroke(); }
  }, 1.0),
  plaster: () => canvasTex('plaster', 256, (g, s) => noise(g, s, '#f2f0ea', 0.05, 2500, 2), 2),
  render: () => canvasTex('render', 512, (g, s) => {
    noise(g, s, '#f1eee6', 0.07, 26000, 1.5);
    g.strokeStyle = 'rgba(120,110,95,.10)'; g.lineWidth = 1;
    for (let y = s / 3; y < s; y += s / 3) { g.beginPath(); g.moveTo(0, y); g.lineTo(s, y); g.stroke(); }
  }, 3),
  ribbed: () => canvasTex('ribbed', 256, (g, s) => {
    g.fillStyle = '#c9cdd1'; g.fillRect(0, 0, s, s);
    for (let x = 0; x < s; x += s / 8) {
      const gr = g.createLinearGradient(x, 0, x + s / 8, 0);
      gr.addColorStop(0, '#aeb3b8'); gr.addColorStop(0.3, '#e3e6e8'); gr.addColorStop(0.55, '#c3c8cc'); gr.addColorStop(1, '#a9aeb3');
      g.fillStyle = gr; g.fillRect(x, 0, s / 8, s);
    }
  }, 1.6),
  roofTiles: () => canvasTex('roofTiles', 512, (g, s) => {
    g.fillStyle = '#8a3b22'; g.fillRect(0, 0, s, s);
    const rows = 12, rh = s / rows, cols = 10, cw = s / cols;
    for (let r = 0; r < rows; r++) for (let c = -1; c <= cols; c++) {
      const x = c * cw + (r % 2 ? cw / 2 : 0), y = r * rh;
      const gr = g.createLinearGradient(x, 0, x + cw, 0);
      const base = shade('#b4522f', (rnd() - 0.5) * 0.08);
      gr.addColorStop(0, shade(base, -0.08)); gr.addColorStop(0.5, shade(base, 0.06)); gr.addColorStop(1, shade(base, -0.1));
      g.fillStyle = gr; g.fillRect(x + 1, y + 1, cw - 2, rh - 1);
      g.fillStyle = 'rgba(40,15,5,.35)'; g.fillRect(x, y + rh - 3, cw, 3);
    }
  }, 2.4),
  gravel: () => canvasTex('gravel', 512, (g, s) => noise(g, s, '#9a968e', 0.3, 30000, 2.5), 2),
  rubber: () => canvasTex('rubber', 256, (g, s) => {
    noise(g, s, '#a54b36', 0.12, 4000, 2);
    for (let i = 0; i < 700; i++) { g.fillStyle = ['#2e6f4e', '#e2b13c', '#2f5e9c'][i % 3]; g.fillRect(rnd() * s, rnd() * s, 2, 2); }
  }, 2),
  sand: () => canvasTex('sand', 256, (g, s) => noise(g, s, '#dcc79c', 0.18, 9000, 1.5), 2),
  bars: () => canvasTex('bars', 256, (g, s) => {
    g.clearRect(0, 0, s, s);
    g.fillStyle = '#2f3b35';
    for (let x = 0; x < s; x += s / 10) g.fillRect(x, 0, 5, s);
    g.fillRect(0, 6, s, 8); g.fillRect(0, s - 30, s, 8);
  }, 1.2),
};

// key -> material settings
const SPEC = {
  concrete: { tex: 'concrete', rough: 0.92, bump: 0.6 },
  block: { tex: 'block', rough: 0.95, bump: 1.2 },
  stone: { tex: 'stone', rough: 0.85, bump: 1.0 },
  porcelain: { tex: 'porcelain', rough: 0.35, bump: 0.3 },
  ceramicFloor: { tex: 'ceramicFloor', rough: 0.45, bump: 0.3 },
  ceramicWall: { tex: 'ceramicWall', rough: 0.2, bump: 0.3 },
  pavers: { tex: 'pavers', rough: 0.9, bump: 1.4 },
  asphalt: { tex: 'asphalt', rough: 0.95, bump: 0.6 },
  grass: { tex: 'grass', rough: 1, bump: 0.8 },
  wood: { tex: 'wood', rough: 0.6 },
  plaster: { tex: 'plaster', rough: 0.95 },
  gypsum: { color: '#f4f4f1', rough: 0.9 },
  rebar: { color: '#6e4a33', rough: 0.55, metal: 0.6 },
  steel: { color: '#9aa1a8', rough: 0.4, metal: 0.8 },
  galvanized: { color: '#b9c0c6', rough: 0.45, metal: 0.75 },
  aluminium: { color: '#5d6166', rough: 0.35, metal: 0.8 },
  redSteel: { color: '#b3261e', rough: 0.45, metal: 0.4 },
  brass: { color: '#c19a3c', rough: 0.3, metal: 0.9 },
  pvcDark: { color: '#3a3d40', rough: 0.55 },
  pvcGrey: { color: '#8d9298', rough: 0.55 },
  pexBlue: { color: '#2f6fc0', rough: 0.45 },
  ceramic: { color: '#f7f7f4', rough: 0.12 },
  whiteMetal: { color: '#eceeee', rough: 0.4, metal: 0.3 },
  plastic: { color: '#f3f3f0', rough: 0.5 },
  lamp: { color: '#fffbe8', rough: 0.3, emissive: '#fff3c4', emissiveI: 0.6 },
  glass: { color: '#a9c7d6', rough: 0.05, metal: 0.1, opacity: 0.32 },
  foliage: { color: '#4f7a37', rough: 0.95 },
  bark: { color: '#5b4332', rough: 1 },
  fenceStone: { tex: 'stone', rough: 0.85, bump: 1.0 },
  renderWhite: { tex: 'render', rough: 0.95, bump: 0.4 },
  renderColor: { tex: 'render', color: '#f0c873', rough: 0.95, bump: 0.4 },
  metalPanel: { tex: 'ribbed', rough: 0.45, metal: 0.5, bump: 0.6 },
  spandrel: { color: '#3b4148', rough: 0.3, metal: 0.7 },
  roofTiles: { tex: 'roofTiles', rough: 0.75, bump: 1.4 },
  membrane: { tex: 'gravel', rough: 1, bump: 1.2 },
  water: { color: '#3f9cc4', rough: 0.04, metal: 0.15, opacity: 0.88 },
  rubber: { tex: 'rubber', rough: 0.95 },
  sand: { tex: 'sand', rough: 1, bump: 0.6 },
  fabric: { color: '#f4f1e8', rough: 0.9, double: true },
  paint: { color: '#f4f4ef', rough: 0.6 },
  court: { color: '#4d7b62', rough: 0.9 },
  fenceMetal: { tex: 'bars', rough: 0.5, metal: 0.4, alpha: true },
  board: { color: '#f8f8f6', rough: 0.3 },
};

export function materialKey(el) {
  if (el.mat) return el.mat;
  const t = el.type, p = el.props || {};
  const SITE = { road: 'asphalt', sidewalk: 'pavers', curb: 'concrete', marking: 'paint', lamp_pole: 'steel', lamp_head: 'lamp', board: 'board',
    court: 'court', rubber: 'rubber', sand: 'sand', sail: 'fabric', pool_water: 'water', hedge: 'foliage', roof_membrane: 'membrane', parapet: 'stone' };
  if (SITE[t]) return SITE[t];
  if (['slab', 'column', 'beam', 'core_wall', 'pile_cap', 'grade_beam', 'balcony', 'pile', 'blinding', 'raft', 'pad_footing', 'strip_footing', 'tie_beam', 'pedestal', 'basement_wall', 'shoring_wall'].includes(t)) return 'concrete';
  if (t === 'wall') return 'block';
  if (t === 'facade' || t === 'fence') return 'stone';
  if (t === 'flooring') return (p['ריצוף'] || '').includes('קרמיקה') ? 'ceramicFloor' : 'porcelain';
  if (t === 'cladding') return 'ceramicWall';
  if (t === 'ceiling') return 'gypsum';
  if (t === 'paving') return 'pavers';
  if (t === 'parking') return 'asphalt';
  if (t.startsWith('rebar')) return 'rebar';
  if (t === 'riser_drain' || t === 'drain') return 'pvcDark';
  if (t === 'riser_water') return 'pexBlue';
  if (t === 'sleeve') return 'pvcGrey';
  if (t === 'duct') return 'galvanized';
  if (['outdoor_unit', 'indoor_unit', 'diffuser', 'panel'].includes(t)) return 'whiteMetal';
  if (t === 'sprinkler_main' || t === 'hose_cabinet') return 'redSteel';
  if (t === 'sprinkler_head') return 'brass';
  if (['shower', 'toilet', 'sink'].includes(t)) return 'ceramic';
  if (['socket', 'switch', 'smoke_detector'].includes(t)) return 'plastic';
  if (t === 'light') return 'lamp';
  if (t === 'railing') return 'glass';
  return null;
}

const matCache = {};
export function makeMaterial(key, common) {
  const s = SPEC[key];
  if (!s) return null;
  const m = new THREE.MeshStandardMaterial({
    color: s.color || '#ffffff', roughness: s.rough ?? 0.8, metalness: s.metal ?? 0,
    transparent: (s.opacity ?? 1) < 1, opacity: s.opacity ?? 1, ...common,
  });
  if (s.alpha) { m.alphaTest = 0.5; m.side = THREE.DoubleSide; m.userData.alpha = true; }
  if (s.double) m.side = THREE.DoubleSide;
  if (s.emissive) { m.emissive = new THREE.Color(s.emissive); m.emissiveIntensity = s.emissiveI; }
  if (s.tex) {
    const t = TEX[s.tex]();
    m.map = t;
    if (s.bump) { m.bumpMap = t; m.bumpScale = s.bump; }
  }
  m.userData.metres = s.tex ? TEX[s.tex]().userData.metres : null;
  return m;
}

// Box with UVs in real metres, so textures keep their real size on every face.
export function worldBox(w, h, d, metres) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (!metres) return g;
  const uv = g.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]]; // +x -x +y -y +z -z
  for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) {
    const i = f * 4 + v;
    uv.setXY(i, uv.getX(i) * dims[f][0] / metres, uv.getY(i) * dims[f][1] / metres);
  }
  return g;
}

// Sky: soft gradient, like a clear Israeli morning.
export function skyTexture() {
  const c = document.createElement('canvas'); c.width = 4; c.height = 256;
  const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, '#7fa9d3'); gr.addColorStop(0.55, '#cfe0ee'); gr.addColorStop(1, '#eef1ee');
  g.fillStyle = gr; g.fillRect(0, 0, 4, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export const groundTexture = () => TEX.grass();
