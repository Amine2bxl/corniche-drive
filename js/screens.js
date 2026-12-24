// In-car displays drawn on canvases: digital instrument cluster and navigation map.
import { THREE, clamp } from './core.js';
class Screen { constructor(w, h) { this.c = Object.assign(document.createElement('canvas'), { width: w, height: h }); this.x = this.c.getContext('2d'); this.tex = new THREE.CanvasTexture(this.c); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.flipY = false; this.tex.anisotropy = 8; this.tex.generateMipmaps = true; this.w = w; this.h = h; }
  begin() { const x = this.x; x.setTransform(1, 0, 0, -1, 0, this.h); x.fillStyle = '#000'; x.fillRect(0, 0, this.w, this.h); return x; } }
const F = (w, s) => `${w} ${s}px "Barlow Semi Condensed","Arial Narrow",Arial,sans-serif`;
export class Cluster {
  constructor(type) { this.type = type; this.gauge = new Screen(1024, type === 'rs6' ? 456 : 354); this.map = new Screen(768, 368); this.t = 0; this.route = null; this.draw({ rpm: 0, speed: 0, gear: 'P', redline: 6800, maxRpm: 7000 }); this.drawMap({ x: 0, z: 0, yaw: 0, street: '' }); }
  update(dt, s) { this.t += dt; if (this.t < .045) return; this.t = 0; this.draw(s); if ((this.k = (this.k || 0) + 1) % 4 === 0 && this.type === 'rs6') this.drawMap(s); }
  draw(s) {
    const g = this.gauge, x = g.begin(), W = g.w, H = g.h; x.lineCap = 'butt'; x.textAlign = 'center'; x.textBaseline = 'middle';
    if (this.type === 'rs6') {
      const dial = (cx, cy, r, val, max, step, lab, red, big, unit) => {
        const a0 = Math.PI * .75, sw = Math.PI * 1.5; const gr = x.createRadialGradient(cx, cy, r * .3, cx, cy, r); gr.addColorStop(0, '#07080a'); gr.addColorStop(.8, '#0d0f13'); gr.addColorStop(1, '#20242b'); x.fillStyle = gr; x.beginPath(); x.arc(cx, cy, r, 0, 7); x.fill();
        x.strokeStyle = '#3a4048'; x.lineWidth = 3; x.stroke(); const f = clamp(val / max, 0, 1);
        x.lineWidth = 16; x.strokeStyle = '#1a1d22'; x.beginPath(); x.arc(cx, cy, r - 14, a0, a0 + sw); x.stroke(); x.strokeStyle = f * max > red ? '#ff1a14' : '#e01418'; x.beginPath(); x.arc(cx, cy, r - 14, a0, a0 + sw * f); x.stroke();
        for (let v = 0; v <= max + 1e-6; v += step) { const a = a0 + sw * v / max, c = Math.cos(a), n = Math.sin(a); x.strokeStyle = v >= red ? '#ff3028' : '#e9edf2'; x.lineWidth = 4; x.beginPath(); x.moveTo(cx + c * (r - 24), cy + n * (r - 24)); x.lineTo(cx + c * (r - 40), cy + n * (r - 40)); x.stroke(); x.fillStyle = '#cfd5dc'; x.font = F(500, r * .125); if (lab(v) !== '') x.fillText(lab(v), cx + c * (r - 62), cy + n * (r - 62)); }
        const a = a0 + sw * f; x.strokeStyle = '#ff2418'; x.lineWidth = 6; x.beginPath(); x.moveTo(cx + Math.cos(a) * r * .42, cy + Math.sin(a) * r * .42); x.lineTo(cx + Math.cos(a) * (r - 18), cy + Math.sin(a) * (r - 18)); x.stroke();
        x.fillStyle = '#fff'; x.font = F(600, r * .44); x.fillText(big, cx, cy); x.font = F(500, r * .12); x.fillStyle = '#9aa3ad'; x.fillText(unit, cx, cy + r * .34);
      };
      dial(196, 222, 190, s.rpm / 1000, 8, 1, (v) => v, s.redline / 1000, String(s.gear), '1/min ×1000'); dial(W - 196, 222, 190, s.speed, 320, 20, (v) => v % 40 ? '' : v, 999, String(Math.round(s.speed)), 'km/h');
      x.fillStyle = '#fff'; x.font = F(600, 32); x.fillText(s.mode || 'RS', W / 2, 60); x.font = F(500, 25); x.fillStyle = '#aab2bb'; x.fillText(`${(s.power || 0) | 0} ch   ${(s.torque || 0) | 0} Nm`, W / 2, 100);
      // g-meter
      x.strokeStyle = '#49505a'; x.lineWidth = 2; for (const r of [28, 56, 84]) { x.beginPath(); x.arc(W / 2, 222, r, 0, 7); x.stroke(); } x.fillStyle = '#ff2418'; x.beginPath(); x.arc(W / 2 + clamp((s.gx || 0) * 56, -84, 84), 222 + clamp((s.gz || 0) * 56, -84, 84), 9, 0, 7); x.fill();
      x.fillStyle = '#cfd5dc'; x.font = F(500, 24); x.fillText(`${(s.boost || 0).toFixed(1)} bar`, W / 2, 338); x.fillText(s.time || '19:42', W / 2, 376); x.fillText(`${(s.odo || 0).toFixed(1)} km`, W / 2, 412);
    } else {
      const cx = W / 2, cy = 8, r = 318, a0 = Math.PI * .97, sw = Math.PI * .94, f = clamp(s.rpm / 10000, 0, 1); // arc hangs below like the SVJ cluster
      const col = s.rpm > s.redline ? '#ff2010' : '#ffc400';
      x.save(); x.translate(cx, H - cy); x.scale(1.5, 1); const A = (v) => Math.PI + sw * v + (Math.PI - sw) / 2; void a0;
      x.lineWidth = 26; x.strokeStyle = '#17181a'; x.beginPath(); x.arc(0, 0, r - 16, A(0), A(1)); x.stroke(); const gr = x.createLinearGradient(-r, 0, r, 0); gr.addColorStop(0, '#7a5a00'); gr.addColorStop(.6, col); gr.addColorStop(1, '#ff1a0a'); x.strokeStyle = gr; x.beginPath(); x.arc(0, 0, r - 16, A(0), A(f)); x.stroke(); x.restore();
      for (let v = 0; v <= 10; v++) { const a = A(v / 10), c = Math.cos(a) * 1.5, n = Math.sin(a); x.strokeStyle = v >= 8.5 ? '#ff2a1a' : '#fff'; x.lineWidth = 4; x.beginPath(); x.moveTo(cx + c * (r - 34), H - cy + n * (r - 34)); x.lineTo(cx + c * (r - 50), H - cy + n * (r - 50)); x.stroke(); x.fillStyle = x.strokeStyle; x.font = F(600, 34); x.fillText(v, cx + c * (r - 76), H - cy + n * (r - 76)); }
      x.fillStyle = '#fff'; x.font = F(700, 150); x.fillText(String(s.gear), cx, H - 118); x.font = F(700, 74); x.fillText(String(Math.round(s.speed)), cx + 210, H - 62); x.font = F(500, 24); x.fillStyle = '#b9bcc0'; x.fillText('km/h', cx + 210, H - 18); x.fillStyle = '#ff2a1a'; x.font = F(700, 34); x.fillText(s.mode || 'CORSA', cx - 215, H - 74); x.fillStyle = '#b9bcc0'; x.font = F(500, 24); x.fillText(s.time || '19:42', cx - 215, H - 30);
    }
    g.tex.needsUpdate = true;
  }
  drawMap(s) {
    const g = this.map, x = g.begin(), W = g.w, H = g.h; x.fillStyle = '#0b1014'; x.fillRect(0, 0, W, H); const k = .42; x.save(); x.beginPath(); x.rect(0, 0, W, H); x.clip(); x.translate(W * .5, H * .66); x.rotate((s.yaw || 0) + Math.PI); x.scale(-k, -k); x.scale(-1, -1); x.translate(-(s.x || 0), -(s.z || 0));
    if (this.coast) { x.fillStyle = '#0d2f4a'; x.fill(this.coast); }
    if (this.route) { x.lineJoin = 'round'; x.strokeStyle = '#5b6672'; x.lineWidth = 26; x.stroke(this.route); x.strokeStyle = '#c9d2db'; x.lineWidth = 15; x.stroke(this.route); }
    x.restore(); x.fillStyle = '#ff2418'; x.beginPath(); const cx = W / 2, cy = H * .66; x.moveTo(cx, cy - 20); x.lineTo(cx + 14, cy + 14); x.lineTo(cx, cy + 7); x.lineTo(cx - 14, cy + 14); x.fill();
    x.fillStyle = 'rgba(8,10,13,.82)'; x.fillRect(0, 0, W, 54); x.fillStyle = '#fff'; x.font = F(600, 30); x.textAlign = 'left'; x.textBaseline = 'middle'; x.fillText(s.street || 'Monaco', 22, 28); x.textAlign = 'right'; x.fillText(s.time || '19:42', W - 22, 28); g.tex.needsUpdate = true;
  }
}
