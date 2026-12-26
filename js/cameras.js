// Camera rig: seven independent views, free look with mouse or right stick, zoom, and an automatic film director.
// The rig only reads the car. It never touches the driving inputs, so every view can be changed or turned while driving.
import { THREE, clamp, lerp, damp, smooth, load, save } from './core.js';
import { FreeCam } from './freecam.js';
const V = THREE.Vector3, PI = Math.PI, wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), UP = new V(0, 1, 0), TURN = new THREE.Quaternion();
export const CAMS = [['cockpit', 'Cockpit'], ['chase', 'Poursuite'], ['hood', 'Capot'], ['front', 'Pare-chocs avant'], ['rear', 'Pare-chocs arrière'], ['orbit', 'Inspection'], ['cine', 'Cinéma'], ['free', 'Caméra libre']];
const CYCLE = CAMS.map((c) => c[0]).filter((id) => id !== 'cine' && id !== 'free');
/** How much of the body's jolts each mount passes on: the head moves on a neck, a bumper camera is bolted down, a chase camera trails behind. */
const FELT = { cockpit: [1, 1, 1], hood: [.30, .5, .55], front: [.35, .6, .6], rear: [.35, .6, -.6], chase: [2.6, .55, .12] };
export const VIEW0 = { seatY: 0, seatZ: 0, fov: 0, dist: 1, high: 0, sens: 1, invert: false, lock: true };
/** Chase and mounted camera positions, metres, car space (x left, y up, z forward). */
const RIG = { rs6: { d: 5.7, h: 1.72, t: 1.02, front: [0, .50, 2.62], rear: [0, .78, -2.62] }, svj: { d: 5.2, h: 1.42, t: .80, front: [0, .40, 2.62], rear: [0, .72, -2.62] } };
/** Film shots. at(k, side): camera position and target in car space, k from 0 to 1 over the shot. body: fixed to the car body. */
const SHOTS = [
  { id: 'arriere', T: 6, fov: 36, at: (k, s) => [[s * lerp(1.5, .5, k), .72, lerp(-6.6, -5.4, k)], [0, .72, 2.5]] },
  { id: 'cote', T: 6, fov: 40, at: (k, s) => [[s * 4.3, .85, lerp(1.9, -1.1, k)], [0, .62, lerp(.5, -.2, k)]] },
  { id: 'roue', T: 4.5, fov: 44, body: 1, at: (k, s, c) => [[s * 1.62, .47, c.f.z + lerp(1.35, .75, k)], [s * .86, .33, c.f.z - .1]] },
  { id: 'avant', T: 6, fov: 34, at: (k, s) => [[-s * lerp(1.7, .3, k), .66, lerp(8.2, 6.4, k)], [0, .62, 0]] },
  { id: 'habitacle', T: 6, fov: 62, body: 1, at: (k, s, c) => [[-.27, c.eye[1] + .03, lerp(-.10, .02, k)], [.36, c.look[1] - .06, .74]] },
  { id: 'contre-plongee', T: 5, fov: 48, at: (k, s) => [[s * 1.9, .24, lerp(4.4, 3.3, k)], [0, .58, .2]] },
  { id: 'bord', T: 7, road: 1 },
  { id: 'orbite', T: 9, fov: 42, at: (k, s) => { const a = s * lerp(-.6, 2.7, k); return [[Math.sin(a) * 6.2, lerp(1.1, 2.1, k), Math.cos(a) * 6.2], [0, .62, 0]]; } },
  { id: 'roue-arriere', T: 4.5, fov: 46, body: 1, at: (k, s, c) => [[s * 1.72, .42, c.r.z - lerp(1.5, .9, k)], [s * .9, .36, c.r.z + .3]] },
  { id: 'grue', T: 7, fov: 44, at: (k, s) => [[s * lerp(3.2, 1.2, k), lerp(3.4, 1.2, k), lerp(-7.4, -5.6, k)], [0, .7, 1.5]] },
];
export class Rig {
  constructor(drive) {
    this.d = drive; let id = load('cam', 'chase'); if (id === 'free' || !CAMS.some((c) => c[0] === id)) id = 'chase'; this.id = id; this.back = id === 'cine' ? 'chase' : id; this.set = { ...VIEW0, ...load('view', {}) };
    this.m = { yaw: 0, pit: 0, idle: 9 }; this.s = { x: 0, y: 0 }; this.head = { x: 0, y: 0, z: 0, yaw: 0, pit: 0 }; this.o = { az: 2.5, el: .22, r: 6.2 }; this.cor = new V(); this.p = new V(); this.l = new V(); this.t0 = new V(); this.w = new V(); this.up = new V(); this.q = {}; this.shot = -1; this.k = 0; this.side = 1; this.zoom = 1; this.snap = true; this.shake = 0; this.free = new FreeCam(this);
  }
  get name() { return CAMS.find((c) => c[0] === this.id)[1]; }
  get shots() { return this.list || SHOTS; }
  get inside() { return this.id === 'cockpit' || (this.id === 'cine' && this.shots[this.shot]?.id === 'habitacle'); }
  get shotName() { return this.shots[this.shot]?.id; }
  /** A written sequence instead of the endless one: plays its shots in order, then stays on the last. The player's own view is kept for afterwards. */
  play(list) { this.list = list; this.id = 'cine'; this.shot = -1; this.k = 0; this.zoom = 1; this.snap = true; this.m.yaw = this.m.pit = 0; }
  use(id) { const was = this.id; this.mix = this.last && id !== was && id !== 'cine' && id !== 'free' && was !== 'cine' && was !== 'free' ? { t: 0, kind: id === 'cockpit' ? 'in' : was === 'cockpit' ? 'out' : 'arc', from: this.last } : null; if (this.mix) this.last = null; this.list = null; if (id === 'free') { if (this.id !== 'free') this.free.enter(); } else if (id !== 'cine') this.back = id; this.id = id; this.snap = true; this.m.yaw = this.m.pit = 0; this.shot = -1; this.zoom = 1; if (id !== 'free') save('cam', id); }
  next() { this.use(this.id === 'cine' || this.id === 'free' ? this.back : CYCLE[(CYCLE.indexOf(this.id) + 1) % CYCLE.length]); }
  /** The car waits while the free camera looks around. */
  get frozen() { return this.id === 'free' && this.free.frozen; }
  toggleFree() { this.use(this.id === 'free' ? this.back : 'free'); }
  cinema() { this.use(this.id === 'cine' ? this.back : 'cine'); }
  option(k, v) { this.set[k] = v; save('view', this.set); }
  /** Mouse adds up and drifts back to straight ahead once left alone; the stick is a direct angle that springs back. */
  look(dt, inp, sp) {
    const S = this.set, m = this.m, k = .0038 * S.sens, f = S.invert ? -1 : 1, dx = inp?.dragX || 0, dy = inp?.dragY || 0; m.yaw -= dx * k; m.pit -= dy * k * .8 * f; m.idle = dx || dy ? 0 : m.idle + dt; this.s.x = damp(this.s.x, inp?.lookX || 0, 9, dt); this.s.y = damp(this.s.y, -(inp?.lookY || 0) * f, 9, dt);
    if (this.id !== 'orbit' && this.id !== 'cine' && m.idle > (sp > 2 ? 1.3 : 6)) { const r = Math.min(1, (m.idle - 1.3) * 2); m.yaw = damp(wrap(m.yaw), 0, 3.4 * r, dt); m.pit = damp(m.pit, 0, 3.4 * r, dt); }
  }
  update(dt, snap, inp) {
    const D = this.d, v = D.v, c = D.car, cam = D.app.camera, s = c.spec, B = c.body.matrixWorld, sp = v.speed, S = this.set, R = RIG[c.type], F = D.app.post.fx, id = this.id, m = this.m, p = this.p, l = this.l; if (snap) this.mix = null; snap = snap || this.snap; this.snap = false; this.cutNow = snap && this.mix?.kind !== 'arc'; if (snap) { this.cor.set(0, 0, 0); this.gz = 0; }
    this.look(dt, inp, sp); const z = inp?.zoom || 0, rear = inp?.lookBack, st = this.s; F.dof = 0; F.blur = lerp(.18, 1, smooth(12, 50, sp)); /* a film camera at 24 im/s would blur walking pace too; here the picture stays crisp in town and streaks at speed */ cam.near = .06; this.up.set(0, 1, 0); let fov = 60; if (z && /cockpit|hood|front|rear/.test(id)) this.option('fov', clamp(S.fov + z * .012, -22, 16)); this.gz = damp(this.gz || 0, clamp(v.gz, -1.4, 1.4), 3.6, dt);
    if (id === 'cockpit') {
      // the head leans with the car, looks into the bend, and is kept inside the cabin
      const h = this.head; h.x = damp(h.x, clamp(v.gx * -.022, -.04, .04), 5, dt); h.z = damp(h.z, clamp(-v.gz * .030, -.05, .06), 5, dt); h.y = damp(h.y, -v.view.heave * .6, 9, dt); h.yaw = damp(h.yaw, clamp(D.wheelA * .055 + v.P.k * (D.pd || 1) * 5, -.30, .30) * smooth(1, 9, sp), 3.2, dt); m.yaw = clamp(m.yaw, -2.5, 2.5); m.pit = clamp(m.pit, -.8, .6);
      const yaw = clamp((rear ? PI * .93 : h.yaw) - st.x * 1.9 + m.yaw, -2.92, 2.92), pit = clamp((s.look[1] - s.eye[1]) / 1.36 * .85 + st.y * .55 + m.pit, -.95, .65), turn = smooth(1.0, 2.4, Math.abs(yaw)); this.yaw = yaw;
      p.set(lerp(s.eye[0] + h.x, .16, turn), s.eye[1] + h.y + .004 + clamp(S.seatY, -.06, .05), s.eye[2] + h.z + clamp(S.seatZ, -.10, .08) + turn * .06).applyMatrix4(B); l.set(Math.sin(yaw), pit, Math.cos(yaw)).transformDirection(B); this.up.set(0, 1, 0).transformDirection(B).lerp(this.w.set(0, 1, 0), .35).normalize(); fov = lerp(64, 73, smooth(15, 85, sp)) + S.fov; l.add(p);
    } else if (id === 'hood' || id === 'front' || id === 'rear') {
      const a = id === 'hood' ? s.hood : R[id]; m.pit = clamp(m.pit, -.5, .7); const yaw = (id === 'rear' ? PI : 0) + (rear ? PI : 0) - st.x * 1.5 + m.yaw; p.set(...a).applyMatrix4(B); l.set(Math.sin(yaw), (id === 'hood' ? -.10 : -.045) + st.y * .5 + m.pit, Math.cos(yaw)).transformDirection(B).add(p); this.up.set(0, 1, 0).transformDirection(B); fov = lerp(62, 78, smooth(15, 85, sp)) + S.fov;
    } else if (id === 'orbit') {
      const o = this.o; o.az += -(inp?.lookX || 0) * dt * 2.4 + m.yaw; o.el = clamp(o.el - m.pit - st.y * dt * 1.6, -.03, 1.35); m.yaw = m.pit = 0; if (z) o.r = clamp(o.r * Math.exp(z * .0011), 3.1, 15); const a = v.view.yaw + o.az + (rear ? PI : 0); this.rr = snap ? o.r : damp(this.rr, o.r, 9, dt); const tg = this.t0.copy(c.root.position); tg.y += R.t * .72; p.set(tg.x + Math.sin(a) * Math.cos(o.el) * this.rr, tg.y + Math.sin(o.el) * this.rr, tg.z + Math.cos(a) * Math.cos(o.el) * this.rr); this.keep(p, dt, snap); l.copy(tg); fov = 46; cam.near = .15;
    } else if (id === 'free') { fov = this.free.update(dt, inp, p, l); cam.near = .06; F.blur = this.free.frozen ? 0 : .5; m.yaw = m.pit = 0;
    } else if (id === 'cine') fov = this.film(dt, snap, inp, p, l, z);
    else {
      // chase: follows the direction of travel through a spring, further back with speed and throttle, closer and lower under braking
      if (z) this.option('dist', clamp(S.dist * Math.exp(z * .0011), .62, 2.4)); const d0 = R.d * S.dist, h0 = (R.h + S.high) * lerp(1, S.dist, .7), dir = Math.abs(v.vx) > 3 ? Math.atan2(v.vy, Math.abs(v.vx)) : 0, want = v.view.yaw + clamp(dir, -.6, .6) * .55; if (snap) this.cy = want; this.cy += wrap(want - this.cy) * (1 - Math.exp(-(5.5 + sp * .06) * dt)); m.pit = clamp(m.pit, -.9, .5);
      const yaw = this.cy - st.x * 2.6 + m.yaw + (rear ? PI : 0), dist = d0 + (this.gz > 0 ? this.gz * .55 : this.gz * .42) + sp * .010, slope = Math.sin(v.view.np) * Math.cos(yaw - v.view.yaw); this.sl = snap ? slope : damp(this.sl, slope, 6, dt); const el = clamp(Math.atan2(h0 - R.t, d0) - m.pit - st.y * .55 - this.sl * .9 - Math.max(0, -this.gz) * .035, -.05, 1.25), tg = this.t0.copy(c.root.position); tg.y += R.t + this.gz * .05;
      const ahead = 1.2 + smooth(8, 50, sp) * .9; tg.x += Math.sin(this.cy) * ahead * .4; tg.z += Math.cos(this.cy) * ahead * .4; p.set(tg.x - Math.sin(yaw) * Math.cos(el) * dist, tg.y + Math.sin(el) * dist, tg.z - Math.cos(yaw) * Math.cos(el) * dist); this.keep(p, dt, snap); l.copy(tg); fov = lerp(50, 66, smooth(10, 90, sp)); cam.near = .15;
    }
    const E = FELT[id], J = D.feel; if (E && !snap) { const w = this.w.set(0, 0, 1).transformDirection(B); p.addScaledVector(w, J.z * E[0]); p.y += J.y * E[1]; if (id !== 'chase') { l.addScaledVector(w, J.z * E[0]); l.y += J.y * E[1]; } }
    cam.position.copy(p); cam.up.copy(this.up); cam.lookAt(l); if (E && !snap) cam.rotateX(-J.pitch * E[2]); this.shake = damp(this.shake, 0, 6, dt); const film = id === 'cine' || id === 'free', amp = id === 'free' ? 0 : (this.shake * .05 + smooth(35, 95, sp) * .0025 + v.rough * .004 * smooth(2, 15, sp)) * (film ? .25 : id === 'orbit' ? .15 : 1); if (amp > 1e-5) { const n = D.t * 38; cam.position.x += Math.sin(n) * amp * .5; cam.position.y += Math.sin(n * 1.31 + 2) * amp; cam.rotateZ(Math.sin(n * .77) * amp * .25); }
    this.fv = snap || !this.fv ? fov : damp(this.fv, fov, film ? 14 : 6, dt); cam.fov = this.fv; if (this.mix) { F.blur = 0; this.blend(dt, cam); } this.last = this.pose(cam, this.last); cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
  }
  /** The lens in the frame of the car: metres from its centre and angles, heading taken away. */
  pose(cam, out) { const D = this.d, o = out || { p: new V(), q: new THREE.Quaternion(), fov: 60 }; o.p.copy(cam.position).sub(D.car.root.position).applyAxisAngle(UP, -D.v.view.yaw); o.q.copy(TURN.setFromAxisAngle(UP, -D.v.view.yaw)).multiply(cam.quaternion); o.fov = cam.fov; return o; }
  /** From one view to the next. Outside, the lens travels round the car. The cabin is not entered through the metal: the picture changes at once, then the lens settles. */
  blend(dt, cam) {
    const M = this.mix, D = this.d, T = M.kind === 'arc' ? .8 : .5; M.t += dt; if (M.t >= T) { this.mix = null; return; } const x = M.t / T, k = x * x * (3 - 2 * x), out = 1 - (1 - x) ** 3, a = M.from, b = M.to = this.pose(cam, M.to), yaw = D.v.view.yaw, o = D.car.root.position;
    if (M.kind === 'in') { cam.fov = b.fov * lerp(.84, 1, out); return; }
    if (M.kind === 'out') { if (this.id === 'chase' || this.id === 'orbit') { const r = Math.hypot(b.p.x, b.p.z), near = Math.max(3.1, r * .66); b.p.multiplyScalar(lerp(Math.min(1, near / r), 1, out)); cam.position.copy(b.p).applyAxisAngle(UP, yaw).add(o); this.fence(cam.position); } else cam.fov = b.fov * lerp(.84, 1, out); return; }
    const a0 = Math.atan2(a.p.x, a.p.z), r0 = Math.hypot(a.p.x, a.p.z), a1 = Math.atan2(b.p.x, b.p.z), r1 = Math.hypot(b.p.x, b.p.z); if (M.da === undefined) { M.da = wrap(a1 - a0); if (Math.abs(M.da) > 2.6) { const P = D.v.P, room = (P.limR - P.lat > P.limL + P.lat ? -1 : 1) * (Math.sin(yaw) * P.tx + Math.cos(yaw) * P.tz > 0 ? 1 : -1); if (Math.sin(a0 + M.da / 2) * room < 0) M.da -= Math.sign(M.da) * PI * 2; } } else M.da += wrap(a1 - a0 - M.da); /* round the side that has room */
    const mid = Math.sin(PI * k), an = a0 + M.da * k, r = lerp(r0, r1, k) + mid * Math.min(1.5, Math.abs(M.da) * .55), y = lerp(a.p.y, b.p.y, k) + mid * .3; cam.position.set(Math.sin(an) * r, y, Math.cos(an) * r).applyAxisAngle(UP, yaw).add(o); this.fence(cam.position); cam.quaternion.copy(a.q).slerp(b.q, k).premultiply(TURN.setFromAxisAngle(UP, yaw)); cam.fov = lerp(a.fov, b.fov, k);
  }
  /** Above the ground, inside the walls and the tunnel. */
  fence(P) { const R = this.d.R, q = this.q; R.project(P.x, P.z, this.d.v.P.i, q); const lim = Math.max(.6, (q.lat < 0 ? q.limL : q.limR) - .32), a = Math.abs(q.lat); if (a > lim && a < 30) { const k = (a - lim) * Math.sign(q.lat); P.x += q.tz * k; P.z -= q.tx * k; } P.y = Math.max(P.y, R.yAt(q.i, q.f) + .24); if (q.tun) P.y = Math.min(P.y, q.y + 3.9); }
  /** Keep the lens above the ground, inside the road corridor and the tunnel, and out of the car. A push is immediate, its release is smooth. */
  keep(p, dt, snap) {
    const D = this.d, v = D.v, c = this.w.set(0, 0, 0), x = p.x, y = p.y, z = p.z; this.fence(p); c.set(p.x - x, p.y - y, p.z - z); if (!snap && c.lengthSq() < this.cor.lengthSq()) this.cor.lerp(c, 1 - Math.exp(-4.5 * dt)); else this.cor.copy(c); p.set(x + this.cor.x, y + this.cor.y, z + this.cor.z); this.fence(p);
    // inside the bodywork: rise above the roof instead
    const s = D.car.spec, sn = Math.sin(v.view.yaw), cs = Math.cos(v.view.yaw), dx = p.x - D.car.root.position.x, dz = p.z - D.car.root.position.z, lx = Math.abs(dx * cs - dz * sn), lz = Math.abs(dx * sn + dz * cs), e = Math.max(lx - s.wid / 2, lz - s.len / 2), top = D.car.root.position.y + s.hgt + .28; if (e < .30 && p.y < top) p.y = lerp(top, p.y, smooth(-.05, .30, e));
  }
  /** The director: chains shots, picks the side with room, and still lets the player turn, zoom, or leave at any moment. */
  film(dt, snap, inp, p, l, z) {
    const D = this.d, v = D.v, c = D.car, s = c.spec, F = D.app.post.fx, m = this.m; const L = this.shots, end = this.list && this.shot === L.length - 1; this.k += dt; let sh = L[this.shot], cut = (snap && !end) || !sh || (this.k > sh.T && !end); if (sh?.road && this.post && !end && this.post.distanceTo(c.root.position) > 95) cut = true;
    if (cut) { this.shot = (this.shot + 1) % L.length; if (L[this.shot].road && v.speed < 6) this.shot = (this.shot + 1) % L.length; sh = L[this.shot]; this.k = 0; this.cutNow = true; this.cor.set(0, 0, 0); m.yaw = m.pit = 0; const P = v.P, fw = Math.sin(v.view.yaw) * P.tx + Math.cos(v.view.yaw) * P.tz > 0 ? 1 : -1, r0 = P.limR - P.lat, r1 = P.limL + P.lat; this.side = (r0 > r1 ? -1 : 1) * fw; /* +1 is the car's left, positive offsets are on its right */ this.cy = v.view.yaw; if (sh.road) { const R = D.R, a = P.s + D.pd * (sh.ahead ? sh.ahead * v.speed : 38 + v.speed * .9), i = R.i(Math.round(a / 2)), sd = Math.random() < .5 ? -1 : 1; this.post = R.pos(a, sd * (R.w[i] / 2 - .15)); this.post.y += .5 + Math.random() * 1.6; } }
    if (z) this.zoom = clamp(this.zoom * Math.exp(z * .0011), .5, 2.2); this.cy += wrap(v.view.yaw - this.cy) * (1 - Math.exp(-7 * dt)); const turn = m.yaw - this.s.x * 2.6, tip = clamp(m.pit + this.s.y * .6, -1, .4); let fov = sh.fov;
    if (sh.road) { p.copy(this.post); l.copy(c.root.position); l.y += .65; const d = p.distanceTo(l); fov = clamp(2 * Math.atan(3.3 * this.zoom / Math.max(d, 5)) * 57.3, 7, 58); F.dof = .030; F.focus = d; F.blur = .35; const e = turn * .3; l.sub(p); l.applyAxisAngle(this.up, e).add(p); return fov; }
    const [a, b] = sh.at(this.list ? lerp(clamp(this.k / sh.T, 0, 1), smooth(0, 1, this.k / sh.T), .5) : smooth(0, 1, this.k / sh.T), this.side, s);
    if (sh.body) { const M = c.body.matrixWorld; p.set(...a); l.set(...b); if (this.shotName === 'habitacle') { l.sub(p).applyAxisAngle(this.up, clamp(turn, -1.9, 1.9)); l.y += tip * .8; l.add(p); fov *= clamp(this.zoom, .6, 1.25); } else { p.sub(l).applyAxisAngle(this.up, clamp(turn, -.7, .7)).multiplyScalar(clamp(this.zoom, .8, 2)).add(l); p.x = this.side * Math.max(Math.abs(p.x), s.wid / 2 + .22); } p.applyMatrix4(M); l.applyMatrix4(M); if (this.shotName !== 'habitacle') this.keep(p, dt, cut); F.dof = this.shotName === 'habitacle' ? .005 : .016; F.focus = p.distanceTo(l); return fov; }
    const o = c.root.position, sn = Math.sin(this.cy), cs = Math.cos(this.cy), W = (q, out) => out.set(o.x + q[0] * cs + q[2] * sn, o.y + q[1], o.z - q[0] * sn + q[2] * cs); W(a, p); W(b, l); this.sl = cut ? Math.sin(v.view.np) : damp(this.sl || 0, Math.sin(v.view.np), 5, dt); p.y += this.sl * a[2]; p.sub(l).applyAxisAngle(this.up, turn); p.y = Math.max(p.y - tip * p.length() * .8, -.55); p.multiplyScalar(this.zoom).add(l); if (!sh.high) this.keep(p, dt, cut); F.dof = sh.high ? 0 : .016; F.focus = p.distanceTo(l); F.blur = .5; return fov;
  }
}
