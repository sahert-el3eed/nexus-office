/* ============================================================
   NEXUS OFFICE — المقر ثلاثي الأبعاد (three.js عبر CDN)
   الوضع: قراءة فقط للسجلات. لا حركة تعني نشاطًا.
   ============================================================ */
import * as THREE from 'three';

const NAVY = 0x0f1e3d, NAVY2 = 0x16294f, BLUE = 0x2f6fed, SOFT = 0x6aa8f7,
  WHITE = 0xf7fafd, GREY = 0xb9c4d4, CARPET = 0x22365c, CARPET2 = 0x1b2c4d;

const COL = {
  desk: 0xe8eef8, deskTop: 0xd6e2f3, metal: 0x8fa3bd, screen: 0x0e2a4d,
  accent: BLUE, green: 0x18a077, amber: 0xe0a53c, red: 0xe06055, violet: 0x7c5cd6
};

let THREE_OK = true;
const S = { scene: null, camera: null, renderer: null, raf: 0, opts: null, el: null,
  pickables: [], hovered: null, running: false, clock: null, cam: null, target: null,
  yaw: 0.6, pitch: 0.75, dist: 26, anim: null, sprites: [], isMobile: false,
  root: null, fitDist: 34, fitAspect: 0, roomLabels: [], tags: [] };

/* ---------------- أدوات بناء ---------------- */
function mat(color, opts) {
  const m = new THREE.MeshLambertMaterial(Object.assign({ color }, opts || {}));
  return m;
}
function box(w, h, d, color, x, y, z, opts) {
  const g = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color, opts));
  g.position.set(x || 0, y || 0, z || 0);
  return g;
}
function cyl(r1, r2, h, color, x, y, z, seg) {
  const g = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, seg || 14), mat(color));
  g.position.set(x || 0, y || 0, z || 0);
  return g;
}

/* لوحة نص على كانفس */
function plateTexture(lines, opts) {
  opts = opts || {};
  const w = opts.w || 512, h = opts.h || 256;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = opts.bg || '#0f1e3d';
  if (opts.radius) {
    const r = opts.radius;
    g.beginPath();
    g.moveTo(r, 0); g.lineTo(w - r, 0); g.quadraticCurveTo(w, 0, w, r);
    g.lineTo(w, h - r); g.quadraticCurveTo(w, h, w - r, h);
    g.lineTo(r, h); g.quadraticCurveTo(0, h, 0, h - r);
    g.lineTo(0, r); g.quadraticCurveTo(0, 0, r, 0);
    g.fill();
  } else g.fillRect(0, 0, w, h);
  if (opts.border) { g.strokeStyle = opts.border; g.lineWidth = 8; g.strokeRect(4, 4, w - 8, h - 8); }
  g.textAlign = 'center'; g.direction = 'rtl';
  (lines || []).forEach(function (ln) {
    g.fillStyle = ln.color || '#ffffff';
    g.font = (ln.bold ? '700 ' : '400 ') + (ln.size || 34) + 'px "Segoe UI",Tahoma,Arial,sans-serif';
    g.fillText(ln.text, w / 2, ln.y || h / 2);
  });
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4;
  if ('colorSpace' in t && THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function plate(lines, w, h, opts) {
  const t = plateTexture(lines, opts);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial({ map: t, transparent: true }));
  return m;
}

function sprite(lines, w, h, opts) {
  const t = plateTexture(lines, opts);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: true, alphaTest: 0.35 }));
  sp.scale.set(w, h, 1);
  return sp;
}

/* أرضية غرفة + جدار */
function floorRect(x1, z1, x2, z2, color, y) {
  const w = Math.abs(x2 - x1), d = Math.abs(z2 - z1);
  const f = box(w, 0.12, d, color, (x1 + x2) / 2, (y || 0) - 0.06, (z1 + z2) / 2);
  f.userData.static = true;
  return f;
}
function wall(x1, z1, x2, z2, h) {
  const len = Math.hypot(x2 - x1, z2 - z1);
  const ang = Math.atan2(z2 - z1, x2 - x1);
  const w = box(len, h || 3.2, 0.22, 0x2a4270, (x1 + x2) / 2, (h || 3.2) / 2, (z1 + z2) / 2);
  w.rotation.y = -ang;
  return w;
}

/* مكتب */
function desk(w, d, color) {
  const g = new THREE.Group();
  const top = box(w, 0.09, d, color || COL.desk, 0, 0.76, 0);
  g.add(top);
  const legH = 0.72;
  [[-w / 2 + 0.12, -d / 2 + 0.12], [w / 2 - 0.12, -d / 2 + 0.12], [-w / 2 + 0.12, d / 2 - 0.12], [w / 2 - 0.12, d / 2 - 0.12]]
    .forEach(function (p) { g.add(box(0.09, legH, 0.09, COL.metal, p[0], legH / 2, p[1])); });
  return g;
}

function chair(x, z, rot, color) {
  const g = new THREE.Group();
  g.add(box(0.52, 0.09, 0.52, color || 0x35507d, 0, 0.46, 0));
  g.add(box(0.52, 0.55, 0.09, color || 0x35507d, 0, 0.72, -0.22));
  g.add(cyl(0.05, 0.05, 0.42, COL.metal, 0, 0.24, 0, 8));
  g.add(cyl(0.26, 0.3, 0.05, 0x33445f, 0, 0.03, 0, 12));
  g.position.set(x, 0, z);
  g.rotation.y = rot || 0;
  return g;
}

function monitor(x, y, z, rot, w, h, screenColor) {
  const g = new THREE.Group();
  g.add(box(0.06, 0.3, 0.06, COL.metal, 0, 0.15, 0));
  g.add(box(0.4, 0.05, 0.28, COL.metal, 0, 0.03, 0.02));
  const scr = box(w || 0.9, h || 0.54, 0.05, screenColor || COL.screen, 0, 0.55, 0);
  g.add(scr);
  const glow = new THREE.Mesh(new THREE.PlaneGeometry((w || 0.9) * 0.88, (h || 0.54) * 0.82),
    new THREE.MeshBasicMaterial({ color: 0x3f7fd6, transparent: true, opacity: 0.55 }));
  glow.position.set(0, 0.55, 0.032);
  g.add(glow);
  g.position.set(x, y, z);
  g.rotation.y = rot || 0;
  return g;
}

/* شخص: رأس + جسم بلون القسم، وحلقة حالة */
function person(color, statusColor) {
  const g = new THREE.Group();
  const body = cyl(0.26, 0.3, 0.86, color, 0, 0.86, 0, 12);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 12), mat(0xf0d3b8));
  head.position.set(0, 1.52, 0);
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.25, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2), mat(0x2b241f));
  hair.position.set(0, 1.56, 0);
  g.add(body); g.add(head); g.add(hair);
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.05, 20),
    new THREE.MeshBasicMaterial({ color: statusColor || COL.grey }));
  ring.position.set(0, 0.03, 0);
  g.add(ring);
  g.userData.ring = ring;
  return g;
}

const DEPT_COLOR = {
  'الاستوديو الإبداعي': 0x7c5cd6,
  'غرفة البحث': 0x2f6fed,
  'غرفة الإنتاج الإعلامي': 0x0f8f74,
  'مكتب المدير': 0x9a6207
};

function statusColor(busy) { return busy ? COL.amber : COL.green; }

/* ---------------- الغرف ---------------- */
const ROOM_RECT = {
  director: [-22, -16, -10, -5],
  hr: [-10, -16, -1, -5],
  meeting: [-1, -16, 10, -5],
  archive: [10, -16, 22, -5],
  creative: [-22, 0, -11, 16],
  research: [-11, 0, 0, 16],
  media: [0, 0, 11, 16],
  lobby: [11, 0, 22, 16]
};

function buildShell(root) {
  const shell = new THREE.Group();
  // أرضية المبنى
  shell.add(floorRect(-23, -17, 23, 17, 0x101d33, -0.02));
  // الممر
  shell.add(floorRect(-22, -5, 22, 0, 0x1b2b49, 0));
  Object.keys(ROOM_RECT).forEach(function (k) {
    const r = ROOM_RECT[k];
    const c = (k === 'lobby' || k === 'director') ? CARPET2 : CARPET;
    shell.add(floorRect(r[0], r[1], r[2], r[3], c, 0.01));
  });
  // الجدران الخارجية
  const H = 3.2;
  shell.add(wall(-22, -16, 22, -16, H));
  shell.add(wall(-22, 16, 22, 16, H));
  shell.add(wall(-22, -16, -22, 16, H));
  shell.add(wall(22, -16, 22, 16, H));
  // فواصل الغرف
  [[-10, -16, -10, -5], [-1, -16, -1, -5], [10, -16, 10, -5],
   [-11, 0, -11, 16], [0, 0, 0, 16], [11, 0, 11, 16],
   [-22, -5, -10, -5], [-1, -5, 22, -5]].forEach(function (s) {
    shell.add(wall(s[0], s[1], s[2], s[3], H));
  });
  // فواصل جزئية للممر
  shell.add(wall(-11, 0, -11, 3, H));
  // سقف مضيء (شرائح)
  for (let x = -18; x <= 18; x += 9) {
    for (let z = -12; z <= 12; z += 12) {
      const l = new THREE.Mesh(new THREE.PlaneGeometry(4, 0.7),
        new THREE.MeshBasicMaterial({ color: 0xdfeaff, transparent: true, opacity: 0.35 }));
      l.rotation.x = Math.PI / 2;
      l.position.set(x, 3.15, z);
      shell.add(l);
    }
  }
  root.add(shell);
}

/* اسم الغرفة فوق مدخلها */
function roomLabels(root, opts) {
  // أسماء قصيرة داخل المشهد (الاسم الكامل في شرائح الغرف)
  const labels = {
    director: ['مكتب المدير', -16, -10.5],
    hr: ['الموارد البشرية', -5.5, -10.5],
    meeting: ['الاجتماعات', 4.5, -10.5],
    archive: ['الأرشيف', 16, -10.5],
    creative: ['الاستوديو', -16.5, 8],
    research: ['البحث', -5.5, 8],
    media: ['الإنتاج', 5.5, 8],
    lobby: ['البهو', 16.5, 8]
  };
  Object.keys(labels).forEach(function (k) {
    const l = labels[k];
    const sp = sprite([{ text: l[0], size: 78, bold: true, y: 108, color: '#eaf2ff' }],
      3.4, 0.95, { bg: '#12294b', w: 512, h: 148, radius: 0, border: '#3f6fae' });
    sp.position.set(l[1], 4.3, l[2]);
    root.add(sp);
    S.roomLabels.push({ sp: sp, w: 3.4, h: 0.95 });
  });
}


/* ---------------- محطة عمل موظف ---------------- */
function buildWorkstation(root, emp, x, z, rotY, opts) {
  opts = opts || {};
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = rotY || 0;

  const d = desk(1.7, 0.85);
  g.add(d);
  g.add(monitor(0, 0.8, -0.12, 0, 0.78, 0.46));
  g.add(chair(0, 0.95, Math.PI, 0x35507d));

  const busy = opts.busy;
  const color = DEPT_COLOR[emp.department] || BLUE;

  // لوحة الاسم: شريحة صغيرة على المكتب + بطاقة عائمة فوق الموظف
  const lv = opts.level || { level: 1, name: 'مبتدئ' };
  const openCount = opts.openCount || 0;

  // الشخص
  const p = person(color, statusColor(busy));
  p.position.set(0.15, 0, 1.05);
  p.rotation.y = Math.PI;
  g.add(p);

  // اسم عائم فوق الشخص
  const tag = sprite([
    { text: emp.name, size: 40, bold: true, y: 62, color: '#ffffff' },
    { text: emp.position, size: 22, y: 112, color: '#a9c2e6' },
    { text: 'L' + lv.level + ' · ' + (opts.xp || 0) + ' XP', size: 22, y: 158, color: '#6aa8f7' },
    { text: busy ? ('مشغول · ' + openCount + ' مهمة') : 'متاح', size: 26, bold: true, y: 206, color: busy ? '#f0b445' : '#4fd6a8' }
  ], 1.85, 0.92, { bg: '#0f1e3d', w: 448, h: 256, radius: 0, border: '#2f6fed' });
  tag.position.set(0.15, 2.32, 1.05);
  g.add(tag);
  S.tags.push({ sp: tag, room: opts.roomKey || null });

  // كرسي إضافي / درج
  g.add(box(1.6, 0.5, 0.3, 0x1d3157, 0, 0.25, 0.62));

  g.traverse(function (o) { if (o.isMesh) { o.userData.employeeId = emp.id; o.userData.pickable = true; } });
  root.add(g);
  return g;
}

/* ---------------- مكتب المدير ---------------- */
function buildDirectorOffice(root, opts) {
  const g = new THREE.Group();
  const cx = -16, cz = -10.5;
  // مكتب تنفيذي
  const d = desk(3.4, 1.5, 0xe4ecf8);
  d.position.set(cx, 0, cz - 1.2);
  g.add(d);
  g.add(monitor(-0.9, 0.8, cz - 1.4, 0, 1.0, 0.6, 0x0b2038));
  g.add(monitor(0.1, 0.8, cz - 1.45, 0, 1.0, 0.6, 0x0b2038));
  g.add(monitor(1.1, 0.8, cz - 1.4, 0, 1.0, 0.6, 0x0b2038));
  g.add(chair(cx, cz - 0.1, 0, 0x1b2f52));

  // لوحة أداء الشركة على الحائط
  const c = opts.counts || {};
  const board = plate([
    { text: 'لوحة أداء الشركة', size: 40, bold: true, y: 62, color: '#ffffff' },
    { text: 'الموظفون ' + (c.employees || 0) + '   ·   مهام نشطة ' + (c.activeTasks || 0) + '   ·   مكتملة ' + (c.completedTasks || 0), size: 26, y: 122, color: '#cfe0ff' },
    { text: 'متأخرة ' + (c.overdueTasks || 0) + '   ·   مشاريع ' + (c.activeProjects || 0) + '   ·   مشكلات ' + (c.openProblems || 0), size: 26, y: 170, color: '#f0b445' },
    { text: 'موافقات معلّقة ' + (c.pendingApprovals || 0), size: 26, y: 214, color: '#4fd6a8' }
  ], 4.6, 2.3, { bg: '#0b1b36', w: 768, h: 384, radius: 26, border: 'rgba(106,168,247,0.6)' });
  board.position.set(cx, 2.15, cz - 5.35);
  g.add(board);

  // طاولة اجتماعات صغيرة + كراسي
  const t = cyl(1.1, 1.1, 0.12, 0xd8e3f5, cx + 0.2, 0.74, cz + 3.2, 24);
  g.add(t);
  g.add(cyl(0.14, 0.18, 0.72, COL.metal, cx + 0.2, 0.36, cz + 3.2, 10));
  [[-1.5, 3.2], [1.9, 3.2], [0.2, 4.6]].forEach(function (p) { g.add(chair(cx + p[0], cz + p[1], 0, 0x2b4470)); });

  // مكتبة
  for (let i = 0; i < 3; i++) {
    g.add(box(2.2, 0.1, 0.5, 0x2b4470, cx + 4.2, 0.6 + i * 0.75, cz - 3.6));
    for (let j = 0; j < 6; j++) {
      g.add(box(0.18, 0.5, 0.34, [0x2f6fed, 0x7c5cd6, 0x0f8f74, 0xe0a53c][j % 4], cx + 3.3 + j * 0.3, 0.9 + i * 0.75, cz - 3.6));
    }
  }
  // نافذة
  const win = new THREE.Mesh(new THREE.PlaneGeometry(5, 2.2),
    new THREE.MeshBasicMaterial({ color: 0x9fc6ff, transparent: true, opacity: 0.5 }));
  win.position.set(cx, 2.0, cz - 5.45);
  g.add(win);

  // المدير نفسه + لوحة إجراءات — الحالة من السجلات لا من الشكل
  const c0 = opts.counts || {};
  const dirBusy = (c0.pendingApprovals || 0) > 0 || (c0.overdueTasks || 0) > 0;
  const dir = person(0x1b2f52, statusColor(dirBusy));
  dir.position.set(cx + 0.2, 0, cz + 0.4);
  dir.rotation.y = Math.PI;
  g.add(dir);
  const dtag = sprite([
    { text: opts.director.name, size: 40, bold: true, y: 62, color: '#ffffff' },
    { text: 'المدير الإداري التنفيذي', size: 22, y: 112, color: '#a9c2e6' },
    { text: dirBusy ? ('بانتظار قراره · ' + (c0.pendingApprovals || 0) + ' موافقة · ' + (c0.overdueTasks || 0) + ' متأخرة') : 'لا شيء بانتظاره',
      size: 22, bold: true, y: 176, color: dirBusy ? '#f0b445' : '#4fd6a8' }
  ], 2.1, 1.05, { bg: '#0f1e3d', w: 512, h: 256, radius: 0, border: '#2f6fed' });
  dtag.position.set(cx + 0.2, 2.4, cz + 0.4);
  g.add(dtag);

  const actBoard = plate([
    { text: 'أدوات الإدارة', size: 40, bold: true, y: 96, color: '#ffffff' },
    { text: 'اضغط لفتح: مهام · خبرة · ترقية · تقرير · اجتماع', size: 22, y: 160, color: '#6aa8f7' }
  ], 2.4, 1.2, { bg: '#16305a', w: 640, h: 320, radius: 22, border: 'rgba(106,168,247,0.7)' });
  actBoard.position.set(cx + 3.1, 1.6, cz + 0.9);
  actBoard.rotation.y = -0.5;
  actBoard.userData.pickable = true;
  actBoard.userData.action = 'directorActions';
  g.add(actBoard);

  dir.traverse(function (o) { if (o.isMesh) { o.userData.employeeId = opts.director.id; o.userData.pickable = true; } });
  root.add(g);
}

/* ---------------- الموارد البشرية ---------------- */
function buildHR(root, opts) {
  const g = new THREE.Group();
  const cx = -5.5, cz = -10.5;
  const p1 = plate([
    { text: 'تقييمات الأداء', size: 36, bold: true, y: 60, color: '#ffffff' },
    { text: '100 نقطة · جودة 25 · إنتاجية 20 · موثوقية 20', size: 20, y: 112, color: '#cfe0ff' },
    { text: 'تواصل 15 · حل مشكلات 10 · تطوير 10', size: 20, y: 152, color: '#cfe0ff' },
    { text: 'عدد التقييمات: ' + (opts.evalCount || 0), size: 22, y: 210, color: '#4fd6a8' }
  ], 3.4, 1.7, { bg: '#0b1b36', w: 640, h: 320, radius: 22, border: 'rgba(106,168,247,0.5)' });
  p1.position.set(cx - 1.2, 2.1, cz - 5.4);
  g.add(p1);

  const p2 = plate([
    { text: 'لوحة الترقيات', size: 34, bold: true, y: 58, color: '#ffffff' },
    { text: 'معلّقة: ' + (opts.pendingPromos || 0), size: 24, y: 120, color: '#f0b445' },
    { text: 'كل ترقية تحتاج موافقة المالك', size: 20, y: 176, color: '#a9c2e6' }
  ], 2.6, 1.3, { bg: '#0b1b36', w: 512, h: 256, radius: 20, border: 'rgba(240,180,69,0.45)' });
  p2.position.set(cx + 2.4, 2.1, cz - 5.4);
  g.add(p2);

  // طاولة مراجعة
  g.add(cyl(0.95, 0.95, 0.1, 0xd8e3f5, cx, 0.74, cz + 2.2, 20));
  g.add(cyl(0.12, 0.16, 0.72, COL.metal, cx, 0.36, cz + 2.2, 8));
  [[-1.3, 2.2], [1.3, 2.2]].forEach(function (p) { g.add(chair(cx + p[0], cz + p[1], 0, 0x2b4470)); });
  // خزائن ملفات
  for (let i = 0; i < 3; i++) g.add(box(0.7, 1.5, 0.5, 0x24395f, cx - 3.6, 0.75, cz - 2 + i * 0.9));
  root.add(g);
}

/* ---------------- قاعة الاجتماعات ---------------- */
function buildMeeting(root) {
  const g = new THREE.Group();
  const cx = 4.5, cz = -10.5;
  g.add(box(5.2, 0.14, 1.8, 0xd8e3f5, cx, 0.76, cz));
  g.add(box(0.4, 0.72, 1.0, COL.metal, cx, 0.36, cz));
  for (let i = -2; i <= 2; i++) {
    g.add(chair(cx + i * 1.1, cz - 1.35, 0, 0x2b4470));
    g.add(chair(cx + i * 1.1, cz + 1.35, Math.PI, 0x2b4470));
  }
  const scr = plate([
    { text: 'اجتماع الفريق', size: 34, bold: true, y: 100, color: '#ffffff' },
    { text: 'القرارات ومهام المتابعة تُسجَّل في مكتب المدير', size: 20, y: 160, color: '#a9c2e6' }
  ], 3.6, 1.8, { bg: '#0b1b36', w: 640, h: 320, radius: 20, border: 'rgba(106,168,247,0.5)' });
  scr.position.set(cx, 2.1, cz - 5.35);
  g.add(scr);
  root.add(g);
}

/* ---------------- الأرشيف ---------------- */
function buildArchive(root) {
  const g = new THREE.Group();
  const cx = 16, cz = -10.5;
  for (let r = 0; r < 3; r++) {
    for (let s = 0; s < 4; s++) {
      const x = cx - 3.6 + s * 2.2;
      g.add(box(2.0, 0.1, 0.6, 0x2b4470, x, 0.7 + r * 0.8, cz - 3.4));
      for (let b = 0; b < 5; b++) {
        g.add(box(0.3, 0.55, 0.4, [0x2f6fed, 0x0f8f74, 0x7c5cd6, 0xb9c4d4][b % 4], x - 0.8 + b * 0.4, 1.0 + r * 0.8, cz - 3.4));
      }
    }
  }
  const p = plate([
    { text: 'ذكاء الشركة', size: 34, bold: true, y: 90, color: '#ffffff' },
    { text: 'كل بحث وكل درس مستفاد محفوظ هنا', size: 20, y: 150, color: '#a9c2e6' }
  ], 3.0, 1.5, { bg: '#0b1b36', w: 640, h: 320, radius: 20, border: 'rgba(106,168,247,0.5)' });
  p.position.set(cx, 2.4, cz - 5.4);
  g.add(p);
  root.add(g);
}

/* ---------------- تفاصيل إضافية للغرف ---------------- */
function buildRoomProps(root, key, x, z, color) {
  const g = new THREE.Group();
  // نبات
  g.add(cyl(0.22, 0.28, 0.34, 0x8a5a3c, x, 0.17, z, 10));
  const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.42, 10, 8), mat(0x2f7d5b));
  leaf.position.set(x, 0.72, z);
  g.add(leaf);
  // لوح أبيض
  const wb = plate([
    { text: key === 'creative' ? 'أفكار قيد التطوير' : key === 'research' ? 'مراجع وأدوات' : 'مخرجات قيد المراجعة', size: 30, bold: true, y: 110, color: '#ffffff' },
    { text: 'كل ما يُكتب هنا يُسجَّل في ذكاء الشركة', size: 18, y: 170, color: '#a9c2e6' }
  ], 2.6, 1.3, { bg: '#123055', w: 640, h: 320, radius: 18, border: 'rgba(106,168,247,0.4)' });
  wb.position.set(x + 1.8, 2.0, z - 0.2);
  wb.rotation.y = Math.PI * 0.5;
  g.add(wb);
  root.add(g);
}

/* ---------------- الإضاءة ---------------- */
function setupLights(scene) {
  scene.add(new THREE.HemisphereLight(0xdfeaff, 0x1a2740, 0.95));
  const d1 = new THREE.DirectionalLight(0xffffff, 0.85);
  d1.position.set(14, 26, 18);
  scene.add(d1);
  const d2 = new THREE.DirectionalLight(0x9fc6ff, 0.35);
  d2.position.set(-16, 18, -20);
  scene.add(d2);
  scene.add(new THREE.AmbientLight(0x2b4470, 0.5));
}

/* ---------------- توزيع الموظفين على الغرف ---------------- */
function roomFor(emp) {
  if (emp.department === 'الاستوديو الإبداعي') return 'creative';
  if (emp.department === 'غرفة البحث') return 'research';
  if (emp.department === 'غرفة الإنتاج الإعلامي') return 'media';
  if (emp.department === 'مكتب المدير') return 'lobby';
  return 'lobby';
}

function buildAll(root, opts) {
  buildShell(root);
  roomLabels(root);
  buildDirectorOffice(root, opts);
  buildHR(root, {
    evalCount: (opts.evalCount || 0),
    pendingPromos: (opts.pendingPromos || 0)
  });
  buildMeeting(root);
  buildArchive(root);

  const byRoom = {};
  opts.employees.forEach(function (e) {
    const r = roomFor(e);
    (byRoom[r] = byRoom[r] || []).push(e);
  });

  const busy = opts.isBusy, openTasks = opts.openTasks;
  Object.keys(byRoom).forEach(function (rk) {
    const rect = ROOM_RECT[rk] || ROOM_RECT.lobby;
    const list = byRoom[rk];
    list.forEach(function (emp, i) {
      const col = i % 2, row = Math.floor(i / 2);
      const x = rect[0] + 3.2 + col * 4.4;
      const z = rect[1] + 4.6 + row * 4.6;
      const lv = opts.levelInfo(opts.xpOf(emp.id));
      buildWorkstation(root, emp, x, z, 0, {
        busy: busy(emp.id),
        openCount: openTasks(emp.id).length,
        level: lv,
        xp: opts.xpOf(emp.id),
        roomKey: rk
      });
    });
    if (rk !== 'lobby') {
      buildRoomProps(root, rk, rect[0] + 1.2, rect[3] - 1.6);
    }
  });
}

/* ---------------- الكاميرا والتحكم ---------------- */
const CAM = { target: new THREE.Vector3(0, 1.2, 1), yaw: 0.0, pitch: 0.62, dist: 34 };
const CAM_DEFAULT = { target: [0, 1.2, 1], yaw: 0.0, pitch: 0.62, dist: 34 };
let tween = null;

function camDir(yaw, pitch) {
  return new THREE.Vector3(Math.cos(pitch) * Math.sin(yaw), Math.sin(pitch), Math.cos(pitch) * Math.cos(yaw));
}

function placeTmp(cam, target, yaw, pitch, dist) {
  cam.position.copy(target).addScaledVector(camDir(yaw, pitch), dist);
  cam.lookAt(target);
  cam.updateMatrixWorld();
  cam.updateProjectionMatrix();
}

function ndcBounds(cam, corners) {
  let xmin = 9, xmax = -9, ymin = 9, ymax = -9;
  corners.forEach(function (c) {
    const p = c.clone().project(cam);
    if (!isFinite(p.x) || !isFinite(p.y)) return;
    xmin = Math.min(xmin, p.x); xmax = Math.max(xmax, p.x);
    ymin = Math.min(ymin, p.y); ymax = Math.max(ymax, p.y);
  });
  return { xmin: xmin, xmax: xmax, ymin: ymin, ymax: ymax };
}

/* حلّ الإطار لاتجاه وزاوية معيّنة: مسافة تجعل الغرفة كلها داخل المسرح ثم توسيط */
function solveFraming(cam, corners, yaw, pitch, aspect, box) {
  const vTan = Math.tan((cam.fov * Math.PI / 180) / 2), hTan = vTan * aspect;
  const target = box.getCenter(new THREE.Vector3());
  const diag = box.getSize(new THREE.Vector3()).length();
  const right = new THREE.Vector3(), up = new THREE.Vector3();
  let dist = Math.max(diag, 10), b = null;
  for (let pass = 0; pass < 3; pass++) {
    for (let it = 0; it < 22; it++) {
      placeTmp(cam, target, yaw, pitch, dist);
      b = ndcBounds(cam, corners);
      const m = Math.max(Math.abs(b.xmin), Math.abs(b.xmax), Math.abs(b.ymin), Math.abs(b.ymax));
      if (!isFinite(m) || m <= 0) break;
      dist *= m * 1.02;
      if (Math.abs(m - 0.95) < 0.015) break;
    }
    const mx = (b.xmin + b.xmax) / 2, my = (b.ymin + b.ymax) / 2;
    if (Math.abs(mx) < 0.008 && Math.abs(my) < 0.008) break;
    right.setFromMatrixColumn(cam.matrixWorld, 0);
    up.setFromMatrixColumn(cam.matrixWorld, 1);
    target.addScaledVector(right, mx * dist * hTan).addScaledVector(up, my * dist * vTan);
  }
  placeTmp(cam, target, yaw, pitch, dist);
  b = ndcBounds(cam, corners);
  return { dist: dist, target: target, w: b.xmax - b.xmin, h: b.ymax - b.ymin };
}

/* اختيار اتجاه وزاوية يملآن المسرح بأكبر قدر ممكن من الغرفة، بلا قطع */
function fitView(aspect, forceYaw, forcePitch) {
  if (!S.root || !S.camera) return;
  aspect = aspect || S.camera.aspect || 1.6;
  const box = new THREE.Box3().setFromObject(S.root);
  const corners = [];
  for (let i = 0; i < 8; i++) {
    corners.push(new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z));
  }
  const cam = new THREE.PerspectiveCamera(S.camera.fov, aspect, 0.5, 500);
  let best = null;
  (forceYaw === undefined || forceYaw === null ? [0, Math.PI / 2] : [forceYaw]).forEach(function (yaw) {
    const p0 = (forcePitch === undefined || forcePitch === null) ? 0.44 : forcePitch;
    const p1 = (forcePitch === undefined || forcePitch === null) ? 0.82 : forcePitch;
    for (let p = p0; p <= p1 + 0.001; p += 0.04) {
      const r = solveFraming(cam, corners, yaw, p, aspect, box);
      const fill = Math.min(r.w, r.h);
      if (!best || fill > best.fill) best = { fill: fill, yaw: yaw, pitch: p, r: r };
    }
  });
  if (!best) return;
  CAM.yaw = best.yaw; CAM.pitch = best.pitch;
  CAM.dist = best.r.dist;
  CAM.target.copy(best.r.target);
  S.fitDist = CAM.dist;
  S.fitAspect = aspect;
  applyCamera();
}

/* المستويات: أسماء الغرف في النظرة العامة، أسماء الموظفين عند التقريب فقط.
   كل لوحة تُقاس على الشاشة وتُخفى إن تعارضت مع لوحة أقرب — لا نصوص متراكبة. */
function declutter(list, cam, hh, hw, margin) {
  const items = [];
  list.forEach(function (o) {
    const p = o.sp.position.clone().project(cam);
    if (p.z > 1 || p.z < -1) return;
    if (Math.abs(p.x) > 1.15 || Math.abs(p.y) > 1.15) return;
    const d = Math.max(1, cam.position.distanceTo(o.sp.position));
    const hx = (o.w / 2) / (d * hw), hy = (o.h / 2) / (d * hh);
    items.push({ o: o, x: p.x, y: p.y, hx: hx, hy: hy, d: d });
  });
  items.sort(function (a, b) { return a.d - b.d; });
  const kept = [];
  items.forEach(function (it) {
    const hit = kept.some(function (k2) {
      return Math.abs(k2.x - it.x) < (k2.hx + it.hx + margin) && Math.abs(k2.y - it.y) < (k2.hy + it.hy + margin);
    });
    if (!hit) kept.push(it);
  });
  const keep = new Set(kept.map(function (k2) { return k2.o; }));
  list.forEach(function (o) { o.sp.visible = keep.has(o); });
}

function updateLabels() {
  if (!S.camera) return;
  const near = S.fitDist ? CAM.dist < S.fitDist * 0.72 : CAM.dist < 24;
  const k = Math.min(2.4, Math.max(1, CAM.dist / 24));
  const hh = Math.tan(S.camera.fov * Math.PI / 360), hw = hh * S.camera.aspect;
  S.roomLabels.forEach(function (o) {
    o.sp.scale.set(o.w * k, o.h * k, 1);
    o.sp.visible = !near;
  });
  S.tags.forEach(function (o) { o.sp.visible = near; });
  if (near) declutter(S.tags, S.camera, hh, hw, 0.02);
  else declutter(S.roomLabels, S.camera, hh, hw, 0.02);
}

function applyCamera() {
  const t = CAM.target;
  const x = t.x + CAM.dist * Math.cos(CAM.pitch) * Math.sin(CAM.yaw);
  const y = t.y + CAM.dist * Math.sin(CAM.pitch);
  const z = t.z + CAM.dist * Math.cos(CAM.pitch) * Math.cos(CAM.yaw);
  S.camera.position.set(x, y, z);
  S.camera.lookAt(t);
}

function presetFrom(pos, look) {
  const p = new THREE.Vector3(pos[0], pos[1], pos[2]);
  const l = new THREE.Vector3(look[0], look[1], look[2]);
  const dir = p.clone().sub(l);
  const dist = Math.max(6, dir.length());
  const pitch = Math.asin(Math.max(-0.99, Math.min(0.99, dir.y / dist)));
  const yaw = Math.atan2(dir.x, dir.z);
  return { target: l, yaw: yaw, pitch: pitch, dist: dist };
}

function goRoom(key, instant) {
  const rooms = (S.opts && S.opts.rooms) || [];
  const r = rooms.filter(function (x) { return x.key === key; })[0];
  if (!r) return;
  const p = presetFrom(r.pos, r.look);
  const aspect = (S.camera && S.camera.aspect) || 1.6;
  if (aspect < 1.2) p.dist = p.dist * Math.max(1, Math.min(2.1, 1.5 / aspect));
  if (instant) {
    CAM.target.copy(p.target); CAM.yaw = p.yaw; CAM.pitch = p.pitch; CAM.dist = p.dist;
    applyCamera(); tween = null;
    return;
  }
  tween = {
    from: { target: CAM.target.clone(), yaw: CAM.yaw, pitch: CAM.pitch, dist: CAM.dist },
    to: p, t0: performance.now(), dur: 760
  };
  if (S.opts && S.opts.onRoom) S.opts.onRoom(key);
}

function stepTween(now) {
  if (!tween) return;
  let k = (now - tween.t0) / tween.dur;
  if (k >= 1) k = 1;
  const e = k < 0.5 ? 2 * k * k : -1 + (4 - 2 * k) * k;
  CAM.target.lerpVectors(tween.from.target, tween.to.target, e);
  CAM.yaw = tween.from.yaw + (tween.to.yaw - tween.from.yaw) * e;
  CAM.pitch = tween.from.pitch + (tween.to.pitch - tween.from.pitch) * e;
  CAM.dist = tween.from.dist + (tween.to.dist - tween.from.dist) * e;
  applyCamera();
  if (k === 1) tween = null;
}

/* ---------------- الفأرة واللمس ---------------- */
function bindControls(canvas, opts) {
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const pointers = new Map();
  let dragging = false, moved = 0, lastX = 0, lastY = 0, downAt = 0, pinchStart = 0, pinchDist = 0;

  function toNdc(ev) {
    const r = canvas.getBoundingClientRect();
    ndc.x = ((ev.clientX - r.left) / r.width) * 2 - 1;
    ndc.y = -((ev.clientY - r.top) / r.height) * 2 + 1;
    return r;
  }

  function pick(ev) {
    const r = toNdc(ev);
    ray.setFromCamera(ndc, S.camera);
    const hits = ray.intersectObjects(S.pickables, false);
    for (let i = 0; i < hits.length; i++) {
      const o = hits[i].object;
      if (o.userData && o.userData.employeeId) return { type: 'employee', id: o.userData.employeeId };
      if (o.userData && o.userData.action) return { type: 'action', action: o.userData.action };
    }
    return null;
  }

  function showTip(ev, hit) {
    const tip = document.getElementById('hqTip');
    if (!tip) return;
    if (!hit || hit.type !== 'employee') { tip.hidden = true; return; }
    const emp = opts.employees.filter(function (e) { return e.id === hit.id; })[0];
    if (!emp) { tip.hidden = true; return; }
    const busy = opts.isBusy(emp.id);
    const open = opts.openTasks(emp.id);
    const lv = opts.levelInfo(opts.xpOf(emp.id));
    const esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]; }); };
    tip.innerHTML = '<div class="t-n">' + esc(emp.name) + '</div>' +
      '<div class="t-p">' + esc(emp.position) + '</div>' +
      '<div class="t-p">L' + lv.level + ' · ' + opts.xpOf(emp.id) + ' XP · ' + (busy ? 'مشغول (' + open.length + ')' : 'متاح') + '</div>' +
      '<div class="t-p">اضغط لفتح الملف</div>';
    tip.hidden = false;
    const stage = canvas.parentElement.getBoundingClientRect();
    let x = ev.clientX - stage.left + 14;
    let y = ev.clientY - stage.top + 12;
    if (x + 230 > stage.width) x = stage.width - 240;
    if (y + 90 > stage.height) y = stage.height - 96;
    tip.style.left = x + 'px';
    tip.style.top = y + 'px';
  }

  function onDown(ev) {
    pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (pointers.size === 1) {
      dragging = true; moved = 0; lastX = ev.clientX; lastY = ev.clientY; downAt = performance.now();
    } else if (pointers.size === 2) {
      const pts = Array.from(pointers.values());
      pinchStart = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      pinchDist = CAM.dist;
      dragging = false;
    }
    canvas.setPointerCapture && canvas.setPointerCapture(ev.pointerId);
  }

  function onMove(ev) {
    if (pointers.has(ev.pointerId)) pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (pointers.size === 2) {
      const pts = Array.from(pointers.values());
      const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (pinchStart > 0) CAM.dist = Math.max(8, Math.min(70, pinchDist * (pinchStart / Math.max(1, d))));
      applyCamera();
      return;
    }
    if (dragging) {
      const dx = ev.clientX - lastX, dy = ev.clientY - lastY;
      moved += Math.abs(dx) + Math.abs(dy);
      lastX = ev.clientX; lastY = ev.clientY;
      CAM.yaw -= dx * 0.006;
      CAM.pitch = Math.max(0.14, Math.min(1.42, CAM.pitch + dy * 0.005));
      applyCamera();
      const tip = document.getElementById('hqTip');
      if (tip) tip.hidden = true;
      return;
    }
    showTip(ev, pick(ev));
  }

  function onUp(ev) {
    pointers.delete(ev.pointerId);
    if (dragging && moved < 8 && performance.now() - downAt < 600) {
      const hit = pick(ev);
      const tip = document.getElementById('hqTip');
      if (tip) tip.hidden = true;
      if (hit && hit.type === 'employee') opts.onPick(hit.id);
      else if (hit && hit.type === 'action' && opts.onActions) opts.onActions();
    }
    dragging = false;
  }

  function onWheel(ev) {
    ev.preventDefault();
    CAM.dist = Math.max(8, Math.min(70, CAM.dist * (1 + (ev.deltaY > 0 ? 0.12 : -0.12))));
    applyCamera();
  }

  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('pointerleave', function () { const t = document.getElementById('hqTip'); if (t) t.hidden = true; });
  canvas.addEventListener('wheel', onWheel, { passive: false });

  return function unbind() {
    canvas.removeEventListener('pointerdown', onDown);
    canvas.removeEventListener('pointermove', onMove);
    canvas.removeEventListener('pointerup', onUp);
    canvas.removeEventListener('pointercancel', onUp);
    canvas.removeEventListener('wheel', onWheel);
  };
}

/* ---------------- التركيب ---------------- */
function mount(el, opts) {
  const canvasHost = el;
  S.opts = opts; S.el = canvasHost;
  S.isMobile = window.matchMedia('(max-width: 860px)').matches;
  const w = Math.max(320, canvasHost.clientWidth), h = Math.max(280, canvasHost.clientHeight);

  const renderer = new THREE.WebGLRenderer({ antialias: !S.isMobile, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, S.isMobile ? 1.3 : 1.8));
  renderer.setSize(w, h, false);
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  canvasHost.innerHTML = '';
  canvasHost.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = null; // خلفية المسرح المتدرجة تظهر من خلال المشهد
  scene.fog = new THREE.Fog(0x0b1730, 60, 130);

  const camera = new THREE.PerspectiveCamera(48, w / h, 0.5, 220);
  S.scene = scene; S.camera = camera; S.renderer = renderer;

  setupLights(scene);
  const root = new THREE.Group();
  scene.add(root);
  S.root = root;
  S.roomLabels = []; S.tags = [];
  buildAll(root, opts);

  root.traverse(function (o) {
    if (o.isMesh && o.userData.pickable) S.pickables.push(o);
  });

  fitView(w / h);

  const unbind = bindControls(renderer.domElement, opts);

  const onResize = function () {
    const w2 = Math.max(320, canvasHost.clientWidth), h2 = Math.max(280, canvasHost.clientHeight);
    renderer.setSize(w2, h2, false);
    const a2 = w2 / h2;
    camera.aspect = a2;
    camera.updateProjectionMatrix();
    // أعد ضبط الإطار فقط عند تغير واضح في الأبعاد (تدوير الجهاز)، لا مع كل ظهور لشريط العنوان
    if (!S.fitAspect || Math.abs(a2 - S.fitAspect) > 0.12) fitView(a2);
  };
  window.addEventListener('resize', onResize);
  let ro = null;
  if (window.ResizeObserver) { ro = new ResizeObserver(onResize); ro.observe(canvasHost); }

  S.running = true;
  const frame = function (now) {
    if (!S.running) return;
    S.raf = requestAnimationFrame(frame);
    stepTween(now || performance.now());
    updateLabels();
    renderer.render(scene, camera);
  };
  S.raf = requestAnimationFrame(frame);

  const onVis = function () {
    if (document.hidden) { S.running = false; cancelAnimationFrame(S.raf); }
    else if (!S.running) { S.running = true; S.raf = requestAnimationFrame(frame); }
  };
  document.addEventListener('visibilitychange', onVis);

  return function dispose() {
    S.running = false;
    cancelAnimationFrame(S.raf);
    document.removeEventListener('visibilitychange', onVis);
    window.removeEventListener('resize', onResize);
    if (ro) ro.disconnect();
    unbind();
    try {
      scene.traverse(function (o) {
        if (o.geometry) o.geometry.dispose();
        if (o.material) {
          const ms = Array.isArray(o.material) ? o.material : [o.material];
          ms.forEach(function (m) { if (m.map) m.map.dispose(); m.dispose(); });
        }
      });
      renderer.dispose();
    } catch (e) { console.warn(e); }
    canvasHost.innerHTML = '';
    S.pickables = [];
    tween = null;
  };
}

window.NXHQ3D = {
  mount: mount,
  goRoom: function (key) { goRoom(key); },
  reset: function () {
    if (S.camera) fitView(S.camera.aspect);
  },
  fit: function (yaw, pitch) { fitView(S.camera ? S.camera.aspect : 1.6, yaw, pitch); },
  hitAt: function (nx, ny) {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(nx, ny), S.camera);
    const hits = ray.intersectObjects(S.pickables, false);
    return { pickables: S.pickables.length, hits: hits.length,
      id: hits.length ? (hits[0].object.userData.employeeId || null) : null };
  },
  debug: function () {
    return { dist: CAM.dist, fit: S.fitDist, yaw: CAM.yaw, pitch: CAM.pitch,
      target: CAM.target.toArray(), aspect: S.camera ? S.camera.aspect : 0 };
  },
  version: '1.3.0'
};
