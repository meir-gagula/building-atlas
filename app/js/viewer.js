import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { LAYER_BY_ID } from './layers.js';
import { aabb } from './checks.js';
import { materialKey, makeMaterial, worldBox, skyTexture, groundTexture } from './materials.js';

const SELECT = new THREE.Color('#1769e0');
const ISSUE = new THREE.Color('#e0412f');

export class Viewer {
  constructor(host, { onPick } = {}) {
    this.host = host;
    this.onPick = onPick || (() => {});
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    r.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    r.localClippingEnabled = true;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    host.appendChild(r.domElement);

    const s = this.scene = new THREE.Scene();
    s.background = skyTexture();
    s.fog = new THREE.Fog('#e6edf0', 70, 190);
    const pmrem = new THREE.PMREMGenerator(r);
    s.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    s.environmentIntensity = 0.45;

    this.camera = new THREE.PerspectiveCamera(45, 1, 0.1, 2000);
    this.camera.position.set(-22, 20, -26);
    this.controls = new OrbitControls(this.camera, r.domElement);
    this.controls.target.set(9, 4, 5);
    this.controls.maxPolarAngle = Math.PI * 0.495;
    this.controls.addEventListener('change', () => this.render());

    s.add(new THREE.HemisphereLight('#dbe8f5', '#8a8170', 0.55));
    const sun = this.sun = new THREE.DirectionalLight('#fff0d8', 2.4);
    sun.position.set(-26, 38, -18);
    sun.target.position.set(9, 0, 5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 120 });
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
    s.add(sun, sun.target);

    this.planes = [new THREE.Plane(new THREE.Vector3(0, -1, 0), 1e4), new THREE.Plane(new THREE.Vector3(-1, 0, 0), 1e4)];
    this.objects = new Map();
    this.state = { lods: {}, floor: { mode: 'all', n: 0 }, hidden: new Set(), isolate: null, highlight: null, selected: null, look: 'real' };

    this.raycaster = new THREE.Raycaster();
    this.raycaster.params.Line.threshold = 0.08;
    let down = null, last = null;
    r.domElement.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; last = down; });
    r.domElement.addEventListener('pointermove', e => {
      if (!this.walk || !last || !e.buttons) return;
      // walking: dragging turns the head
      this.walk.yaw -= (e.clientX - last[0]) * 0.005;
      this.walk.pitch = Math.max(-1.2, Math.min(1.2, this.walk.pitch - (e.clientY - last[1]) * 0.004));
      last = [e.clientX, e.clientY];
      this.updateWalk();
    });
    r.domElement.addEventListener('pointerup', e => {
      const moved = !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6;
      down = last = null;
      if (moved) return;
      this.pick(e);
    });
    // walking: a double click or double tap walks to that point
    r.domElement.addEventListener('dblclick', e => { if (this.walk) this.walkTo(e); });
    const keyMap = { ArrowUp: 'f', KeyW: 'f', ArrowDown: 'b', KeyS: 'b', ArrowLeft: 'l', KeyA: 'l', ArrowRight: 'r', KeyD: 'r' };
    addEventListener('keydown', e => { if (this.walk && keyMap[e.code] && !/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) { this.walk.keys.add(keyMap[e.code]); e.preventDefault(); } });
    addEventListener('keyup', e => { if (this.walk && keyMap[e.code]) this.walk.keys.delete(keyMap[e.code]); });
    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
  }

  resize() {
    const w = this.host.clientWidth || 1, h = this.host.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    if (this.pad) this.camera.setViewOffset(w, h, this.pad, 0, w, h); else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
    this.render();
  }

  setPad(px) {
    if ((this.pad || 0) === px) return;
    this.pad = px;
    this.resize();
  }

  render() {
    if (this._raf) return;
    this._raf = requestAnimationFrame(() => { this._raf = null; this.renderer.render(this.scene, this.camera); });
  }

  clear() {
    for (const o of this.objects.values()) {
      this.scene.remove(o);
      o.traverse(m => { m.geometry?.dispose(); if (m.material && !m.material.userData.shared) m.material.dispose(); });
    }
    this.objects.clear();
    if (this.helpers) this.scene.remove(this.helpers);
  }

  load(project) {
    this.clear();
    this.project = project;
    this.byId = new Map(project.elements.map(e => [e.id, e]));
    for (const el of project.elements) {
      const o = this.makeObject(el);
      if (!o) continue;
      o.userData.id = el.id;
      o.traverse(m => {
        if (!m.material) return;
        const mat = m.material;
        mat.userData.base = mat.color.clone();
        mat.userData.op = mat.opacity;
        mat.userData.map = mat.map || null;
        mat.userData.bump = mat.bumpMap || null;
        mat.userData.emis = mat.emissive ? mat.emissive.clone() : null;
        mat.userData.flat = new THREE.Color(el.color || LAYER_BY_ID[el.layer]?.color || '#999');
        if (m.isMesh) { m.castShadow = mat.opacity > 0.9 && !el.noShadow; m.receiveShadow = true; }
      });
      this.objects.set(el.id, o);
      this.scene.add(o);
    }
    this.addHelpers(project);
    this.fitLight();
    this.apply();
  }

  // sun, shadows, fog and ground sized to the building (a kindergarten and a tower differ a lot)
  fitLight() {
    const { c, r } = this.homeBox();
    const R = Math.max(r * 1.5, 30);
    this.sun.target.position.set(c.x, 0, c.z);
    this.sun.position.set(c.x - R * 0.8, R * 1.3, c.z - R * 0.6);
    Object.assign(this.sun.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 1, far: R * 4 });
    this.sun.shadow.camera.updateProjectionMatrix();
    this.scene.fog.near = R * 2.2; this.scene.fog.far = R * 6;
    const ground = this.helpers?.children[0];
    if (ground) { ground.position.set(c.x, -0.12, c.z); const k = Math.max(1, R / 40); ground.scale.set(k, k, 1); ground.material.map.repeat.set(40 * k, 40 * k); }
  }

  mat(el, key) {
    const common = { clippingPlanes: this.planes, clipShadows: true, side: THREE.FrontSide };
    const k = key || materialKey(el);
    const m = k && makeMaterial(k, common);
    if (m) return m;
    const op = el.opacity ?? 1;
    return new THREE.MeshStandardMaterial({ color: el.color || LAYER_BY_ID[el.layer]?.color || '#999', roughness: 0.8,
      transparent: op < 1, opacity: op, ...common });
  }

  makeObject(el) {
    const common = { clippingPlanes: this.planes };
    if (el.type === 'window' || el.type === 'door') return this.makeOpening(el);
    if (el.type === 'tree') return this.makeTree(el);
    let o;
    if (el.shape === 'box') {
      if (el.wire) {
        const g = new THREE.BoxGeometry(...el.s);
        o = new THREE.LineSegments(new THREE.EdgesGeometry(g), new THREE.LineBasicMaterial({ color: el.color || '#7b5ea7', ...common }));
        g.dispose();
      } else {
        const m = this.mat(el);
        o = new THREE.Mesh(worldBox(...el.s, m.userData.metres), m);
      }
      o.position.set(...el.c);
      if (el.rot) o.rotation.set(...el.rot);
    } else if (el.shape === 'gable') {
      const sh = new THREE.Shape();
      sh.moveTo(el.z0, 0); sh.lineTo(el.z1, 0); sh.lineTo((el.z0 + el.z1) / 2, el.rise); sh.closePath();
      const g = new THREE.ExtrudeGeometry(sh, { depth: el.t, bevelEnabled: false });
      const m = this.mat(el);
      if (m.userData.metres) { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / m.userData.metres, uv.getY(i) / m.userData.metres); }
      o = new THREE.Mesh(g, m);
      o.rotation.y = -Math.PI / 2;
      o.position.set(el.x - el.t / 2, el.y0, 0);
    } else if (el.shape === 'cyl') {
      const g = new THREE.CylinderGeometry(el.r, el.r, el.len, el.r < 0.03 ? 8 : 20);
      if (el.axis === 'x') g.rotateZ(Math.PI / 2);
      if (el.axis === 'z') g.rotateX(Math.PI / 2);
      o = new THREE.Mesh(g, this.mat(el));
      o.position.set(...el.c);
    } else if (el.shape === 'sphere') {
      o = new THREE.Mesh(new THREE.SphereGeometry(el.r, 20, 14), this.mat(el));
      o.position.set(...el.c);
    } else if (el.shape === 'line') {
      const g = new THREE.BufferGeometry().setFromPoints(el.pts.map(p => new THREE.Vector3(...p)));
      const color = el.color || LAYER_BY_ID[el.layer]?.color;
      const m = el.dashed ? new THREE.LineDashedMaterial({ color, dashSize: 0.25, gapSize: 0.15, ...common })
        : new THREE.LineBasicMaterial({ color, ...common });
      o = new THREE.Line(g, m);
      if (el.dashed) o.computeLineDistances();
    } else if (el.shape === 'terrain') {
      // ground surface from a height grid (x along columns, z along rows)
      const { x0, x1, z0, z1, nx, nz, h } = el.grid;
      const pos = [], idx = [];
      for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) pos.push(x0 + (x1 - x0) * i / nx, h[j * (nx + 1) + i] - 0.02, z0 + (z1 - z0) * j / nz);
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
        const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx); g.computeVertexNormals();
      const op = el.opacity ?? 1;
      o = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: el.color, roughness: 1, side: THREE.DoubleSide, wireframe: !!el.wire,
        transparent: op < 1, opacity: op, ...common }));
    } else if (el.shape === 'grid') {
      const v = [];
      for (let x = el.x0; x <= el.x1 + 1e-6; x += el.step) v.push(x, el.y, el.z0, x, el.y, el.z1);
      for (let z = el.z0; z <= el.z1 + 1e-6; z += el.step) v.push(el.x0, el.y, z, el.x1, el.y, z);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
      o = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#6e4a33', ...common }));
    }
    return o;
  }

  // Window or door: real frame, glass or leaf, handle.
  makeOpening(el) {
    const g = new THREE.Group();
    const alongX = el.s[0] >= el.s[2];
    const w = alongX ? el.s[0] : el.s[2], h = el.s[1];
    const add = (geo, m, x, y, z) => { const mesh = new THREE.Mesh(geo, m); mesh.position.set(x, y, z); g.add(mesh); return mesh; };
    const isDoor = el.type === 'door';
    const kind = el.props?.['סוג'] || '';
    const industrial = kind.includes('מתרוממת'), curtain = kind.includes('קיר מסך'), entrance = kind.includes('כניסה');
    const frameMat = this.mat(el, isDoor && !industrial && !entrance ? 'wood' : 'aluminium');
    const f = 0.05, dpt = 0.08;
    add(new THREE.BoxGeometry(w, f, dpt), frameMat, 0, h / 2 - f / 2, 0);
    if (!isDoor) add(new THREE.BoxGeometry(w, f, dpt), frameMat, 0, -h / 2 + f / 2, 0);
    add(new THREE.BoxGeometry(f, h, dpt), frameMat, -w / 2 + f / 2, 0, 0);
    add(new THREE.BoxGeometry(f, h, dpt), frameMat, w / 2 - f / 2, 0, 0);
    if (industrial) {
      add(worldBox(w - 2 * f, h - f, 0.06, 1.6), this.mat(el, 'metalPanel'), 0, -f / 2, 0);
    } else if (entrance) {
      add(new THREE.BoxGeometry(w - 2 * f, h - f, 0.02), this.mat(el, 'glass'), 0, -f / 2, 0);
      add(new THREE.BoxGeometry(0.05, h - f, dpt), frameMat, 0, -f / 2, 0);
      for (const sx of [-1, 1]) { const hb = add(new THREE.CylinderGeometry(0.015, 0.015, 1.0, 8), this.mat(el, 'steel'), sx * 0.12, -h / 2 + 1.05, 0.06); }
    } else if (isDoor) {
      add(worldBox(w - 2 * f, h - f, 0.045, 1), this.mat(el, 'wood'), 0, -f / 2, 0);
      const handle = add(new THREE.CylinderGeometry(0.012, 0.012, 0.13, 8), this.mat(el, 'brass'), w / 2 - 0.12, -h / 2 + 1.0, 0.04);
      handle.rotation.z = Math.PI / 2;
    } else {
      add(new THREE.BoxGeometry(w - 2 * f, h - 2 * f, 0.012), this.mat(el, 'glass'), 0, 0, 0);
      const parts = curtain ? Math.max(2, Math.round(w / 1.5)) : w > 1.3 ? 2 : 1;
      for (let j = 1; j < parts; j++) add(new THREE.BoxGeometry(curtain ? 0.06 : 0.04, h - 2 * f, dpt * (curtain ? 1.6 : 0.9)), frameMat, -w / 2 + j * w / parts, 0, 0.005);
      if (curtain && h > 2.2) add(new THREE.BoxGeometry(w - 2 * f, 0.06, dpt * 1.6), frameMat, 0, -h / 2 + 1.1, 0.005);
      if (el.props?.['סוג']?.includes('הזזה')) add(new THREE.BoxGeometry(w - 2 * f, 0.03, 0.03), frameMat, 0, -h / 2 + 0.02, 0.05);
    }
    if (!alongX) g.rotation.y = Math.PI / 2;
    g.position.set(...el.c);
    return g;
  }

  makeTree(el) {
    const g = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.2, el.c[1], 10), this.mat(el, 'bark'));
    trunk.position.y = -el.c[1] / 2;
    g.add(trunk);
    const leaves = this.mat(el, 'foliage');
    for (const [x, y, z, r] of [[0, 0, 0, 1], [0.6, 0.35, 0.2, 0.75], [-0.5, 0.3, -0.3, 0.8], [0.1, 0.8, -0.2, 0.7], [-0.2, -0.3, 0.6, 0.7]]) {
      const geo = new THREE.IcosahedronGeometry(el.r * r, 1);
      const p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) * (0.9 + Math.random() * 0.2), p.getY(i) * (0.85 + Math.random() * 0.2), p.getZ(i) * (0.9 + Math.random() * 0.2));
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, leaves);
      m.position.set(x * el.r, y * el.r, z * el.r);
      g.add(m);
    }
    g.position.set(...el.c);
    return g;
  }

  addHelpers(project) {
    const g = new THREE.Group();
    const gt = groundTexture().clone();
    gt.needsUpdate = true;
    gt.repeat.set(160 / 4, 160 / 4);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(160, 160), new THREE.MeshStandardMaterial({ map: gt, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(9, -0.12, 5);
    ground.receiveShadow = true;
    g.add(ground);
    const mat = new THREE.LineDashedMaterial({ color: '#40566b', dashSize: 0.4, gapSize: 0.25 });
    const label = (text, pos) => {
      const c = document.createElement('canvas'); c.width = c.height = 64;
      const x = c.getContext('2d');
      x.fillStyle = '#ffffff'; x.strokeStyle = '#0f2a44'; x.lineWidth = 4;
      x.beginPath(); x.arc(32, 32, 27, 0, Math.PI * 2); x.fill(); x.stroke();
      x.fillStyle = '#0f2a44'; x.font = 'bold 30px "IBM Plex Sans Hebrew", Arial'; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillText(text, 32, 34);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, toneMapped: false }));
      s.position.copy(pos); s.scale.set(1.1, 1.1, 1.1); s.renderOrder = 10;
      return s;
    };
    const ax = project.axes || { x: [], z: [] };
    const xs = ax.x.map(a => a[1]), zs = ax.z.map(a => a[1]);
    const [x0, x1] = xs.length ? [Math.min(...xs) - 3, Math.max(...xs) + 3] : [0, 0];
    const [z0, z1] = zs.length ? [Math.min(...zs) - 3, Math.max(...zs) + 3] : [0, 0];
    for (const [nm, x] of ax.x) {
      const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(x, 0.03, z0), new THREE.Vector3(x, 0.03, z1)]), mat);
      l.computeLineDistances(); g.add(l); g.add(label(nm, new THREE.Vector3(x, 0.3, z0 - 0.8)));
    }
    for (const [nm, z] of ax.z) {
      const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(x0, 0.03, z), new THREE.Vector3(x1, 0.03, z)]), mat);
      l.computeLineDistances(); g.add(l); g.add(label(nm, new THREE.Vector3(x0 - 0.8, 0.3, z)));
    }
    this.helpers = g;
    this.scene.add(g);
  }

  // ---------- state ----------
  set(partial) { Object.assign(this.state, partial); this.apply(); }

  setCut({ y = null, x = null }) {
    this.planes[0].constant = y == null ? 1e4 : y;
    this.planes[1].constant = x == null ? 1e4 : x;
    this.render();
  }

  levelVisible(el) {
    const { mode, n } = this.state.floor;
    if (mode === 'all') return true;
    if (mode === 'walk') return el.level === n || (el.level === n + 1 && el.type === 'slab');
    if (el.level == null) return mode === 'upto';
    return mode === 'upto' ? el.level <= n : el.level === n;
  }

  apply() {
    const { lods, hidden, isolate, highlight, selected, look } = this.state;
    // the ground turns see-through when the foundation is shown, so you can look underground
    const ground = this.helpers?.children[0];
    if (ground?.material) {
      const under = (lods.foundation || 0) > 0 && !this.walk;
      ground.material.transparent = under; ground.material.opacity = under ? 0.28 : 1; ground.material.depthWrite = !under;
      ground.material.needsUpdate = true;
    }
    for (const [id, o] of this.objects) {
      const el = this.byId.get(id);
      let vis = isolate ? isolate.has(id) : (lods[el.layer] || 0) >= el.lod && this.levelVisible(el) && !hidden.has(id);
      // a work package: only elements that one of its trades builds or finishes
      if (vis && !isolate && this.state.trades) vis = (el.trades || []).some(t => this.state.trades.has(t));
      if (!isolate && highlight && highlight.has(id)) vis = !hidden.has(id);
      o.visible = vis;
      if (!vis) continue;
      o.traverse(m => {
        const mat = m.material;
        if (!mat) return;
        const u = mat.userData;
        const flat = look === 'disc';
        if (mat.isMeshStandardMaterial && u.curFlat !== flat) {
          mat.map = flat ? null : u.map;
          mat.bumpMap = flat ? null : u.bump;
          u.curFlat = flat;
          mat.needsUpdate = true;
        }
        mat.color.copy(flat ? u.flat : u.base);
        if (mat.emissive) mat.emissive.copy(u.emis);
        let op = u.op;
        // progress colours: flat paint, like the coloured systems in an anatomy atlas
        const sc = this.state.statusColors;
        if (sc && sc.has(id) && !u.alpha && !(highlight && highlight.has(id))) {
          mat.map = null; mat.bumpMap = null; u.curFlat = 'status'; mat.needsUpdate = true;
          mat.color.set(sc.get(id)); if (mat.emissive) mat.emissive.set(sc.get(id)).multiplyScalar(0.12);
          op = Math.max(op, 0.92);
        }
        if (highlight && !isolate) {
          if (highlight.has(id)) { const hc = this.state.hlColor ? new THREE.Color(this.state.hlColor) : ISSUE; mat.color.copy(hc); if (mat.emissive) mat.emissive.copy(hc).multiplyScalar(0.35); op = 1; mat.map = null; u.curFlat = 'hl'; }
          else op = Math.min(op, 0.12);
        }
        if (selected === id) { mat.color.copy(SELECT); if (mat.emissive) mat.emissive.copy(SELECT).multiplyScalar(0.3); op = 1; }
        const tr = op < 1;
        if (mat.transparent !== tr) { mat.transparent = tr; mat.needsUpdate = true; }
        mat.opacity = op;
        mat.depthWrite = op >= 0.5;
        if (m.isMesh) m.castShadow = op > 0.9 && !el.noShadow;
      });
    }
    this.render();
  }

  pick(e) {
    const r = this.renderer.domElement.getBoundingClientRect();
    const p = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(p, this.camera);
    const cand = [...this.objects.values()].filter(o => o.visible);
    const hits = this.raycaster.intersectObjects(cand, true)
      .filter(h => h.object.material?.opacity > 0.3 || h.object.material?.userData?.op < 0.5)
      .filter(h => !(this.state.highlight && h.object.material.opacity < 0.3))
      .filter(h => h.point.y <= this.planes[0].constant + 1e-3 && h.point.x <= this.planes[1].constant + 1e-3);
    let o = hits[0]?.object;
    while (o && !o.userData.id) o = o.parent;
    this.onPick(o ? o.userData.id : null);
  }

  focus(ids) {
    const b = new THREE.Box3();
    for (const id of ids) {
      const el = this.byId.get(id);
      const a = el && aabb(el);
      if (a) b.union(new THREE.Box3(new THREE.Vector3(a.x0, a.y0, a.z0), new THREE.Vector3(a.x1, a.y1, a.z1)));
      else if (el?.pts) el.pts.forEach(p => b.expandByPoint(new THREE.Vector3(...p)));
    }
    if (b.isEmpty()) return;
    const c = b.getCenter(new THREE.Vector3());
    const size = Math.max(b.getSize(new THREE.Vector3()).length(), 3);
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    this.controls.target.copy(c);
    this.camera.position.copy(c.clone().add(dir.multiplyScalar(size * 2.2)));
    this.controls.update();
    this.render();
  }

  home() {
    const b = this.homeBox();
    this.controls.target.copy(b.c);
    this.camera.position.set(b.c.x - b.r * 1.1, b.c.y + b.r * 0.9, b.c.z - b.r * 1.3);
    this.controls.update();
    this.render();
  }

  homeBox() {
    const b = new THREE.Box3();
    for (const el of this.project?.elements || []) {
      if (el.layer === 'site' || el.layer === 'foundation') continue;
      const a = aabb(el);
      if (a) b.union(new THREE.Box3(new THREE.Vector3(a.x0, a.y0, a.z0), new THREE.Vector3(a.x1, a.y1, a.z1)));
    }
    if (b.isEmpty()) return { c: new THREE.Vector3(9, 4, 5), r: 18 };
    return { c: b.getCenter(new THREE.Vector3()), r: Math.max(b.getSize(new THREE.Vector3()).length() * 0.75, 8) };
  }

  // ---------- walking inside, at eye level ----------
  enterWalk({ x, y, z, yaw = 0 }) {
    if (!this.walk) this.saved = { pos: this.camera.position.clone(), target: this.controls.target.clone() };
    this.walk = { x, y, z, yaw, pitch: -0.05, keys: new Set(), t: performance.now() };
    this.controls.enabled = false;
    this.helpers?.children.forEach((c, i) => { if (i > 0) c.visible = false; }); // axis bubbles: not in the real world
    this.camera.fov = 68; this.camera.near = 0.05; this.camera.updateProjectionMatrix();
    this.updateWalk();
    const loop = () => {
      if (!this.walk) return;
      const now = performance.now(), dt = Math.min(0.1, (now - this.walk.t) / 1000);
      this.walk.t = now;
      const k = this.walk.keys, v = 1.4 * dt;
      if (k.size) this.walkStep((k.has('f') ? v : 0) - (k.has('b') ? v : 0), (k.has('r') ? v : 0) - (k.has('l') ? v : 0));
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  exitWalk() {
    if (!this.walk) return;
    this.walk = null;
    this.controls.enabled = true;
    this.helpers?.children.forEach(c => { c.visible = true; });
    this.camera.fov = 45; this.camera.near = 0.1; this.camera.updateProjectionMatrix();
    if (this.saved) { this.camera.position.copy(this.saved.pos); this.controls.target.copy(this.saved.target); }
    this.controls.update();
    this.render();
  }

  updateWalk() {
    const w = this.walk;
    this.camera.position.set(w.x, w.y, w.z);
    this.camera.lookAt(w.x + Math.sin(w.yaw) * Math.cos(w.pitch), w.y + Math.sin(w.pitch), w.z + Math.cos(w.yaw) * Math.cos(w.pitch));
    this.render();
  }

  // a step forward/sideways; walls stop you (anything solid within 25 cm in that direction)
  walkStep(fwd, side) {
    const w = this.walk;
    const dx = Math.sin(w.yaw) * fwd - Math.cos(w.yaw) * side, dz = Math.cos(w.yaw) * fwd + Math.sin(w.yaw) * side;
    const len = Math.hypot(dx, dz);
    if (!len) return;
    const dir = new THREE.Vector3(dx / len, 0, dz / len);
    this.raycaster.set(new THREE.Vector3(w.x, w.y - 0.7, w.z), dir);
    this.raycaster.far = len + 0.25;
    const solid = this.raycaster.intersectObjects([...this.objects.values()].filter(o => o.visible), true)
      .some(h => (h.object.material?.opacity ?? 1) > 0.5 && h.object.isMesh);
    this.raycaster.far = Infinity;
    if (solid) return;
    w.x += dx; w.z += dz;
    this.updateWalk();
  }

  walkTo(e) {
    const r = this.renderer.domElement.getBoundingClientRect();
    const p = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(p, this.camera);
    const hit = this.raycaster.intersectObjects([...this.objects.values()].filter(o => o.visible), true).find(h => (h.object.material?.opacity ?? 1) > 0.3);
    if (!hit) return;
    const w = this.walk, d = Math.hypot(hit.point.x - w.x, hit.point.z - w.z);
    if (d < 0.3) return;
    w.yaw = Math.atan2(hit.point.x - w.x, hit.point.z - w.z);
    const steps = Math.ceil((d - 0.4) / 0.1);
    for (let i = 0; i < steps; i++) { const bx = w.x, bz = w.z; this.walkStep(0.1, 0); if (bx === w.x && bz === w.z) break; }
    this.updateWalk();
  }

  view(name) {
    const t = this.controls.target.clone();
    const d = this.camera.position.distanceTo(t);
    const dirs = { top: [0, 1, 0.001], south: [0, 0.15, -1], east: [1, 0.15, 0], north: [0, 0.15, 1], west: [-1, 0.15, 0] };
    const v = new THREE.Vector3(...dirs[name]).normalize().multiplyScalar(d);
    this.camera.position.copy(t.add(v));
    this.controls.update();
    this.render();
  }
}
