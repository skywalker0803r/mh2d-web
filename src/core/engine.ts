// Hitstop、ScreenShake、粒子效果、浮動傷害字、刀光殘影
import type { Vec2 } from '../types';

export const VIEW_W = 1280;
export const VIEW_H = 720;
/** 鬥技場（圓形） */
export const ARENA = { cx: VIEW_W / 2, cy: VIEW_H / 2 + 22, r: 300 };

export function clamp(v: number, a: number, b: number) {
  return v < a ? a : v > b ? b : v;
}
export function len(x: number, y: number) {
  return Math.hypot(x, y);
}
export function angleDiff(a: number, b: number) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}
/** 把圓形物體限制在鬥技場內 */
export function clampToArena(p: Vec2, radius: number) {
  const dx = p.x - ARENA.cx;
  const dy = p.y - ARENA.cy;
  const d = Math.hypot(dx, dy);
  const max = ARENA.r - radius;
  if (d > max) {
    p.x = ARENA.cx + (dx / d) * max;
    p.y = ARENA.cy + (dy / d) * max;
    return true;
  }
  return false;
}

interface Particle {
  x: number; y: number; vx: number; vy: number;
  life: number; maxLife: number; size: number; color: string; drag: number;
}
interface FloatText {
  x: number; y: number; text: string; life: number; maxLife: number;
  big: boolean; color: string;
}
interface Slash {
  x: number; y: number; angle: number; arc: number; range: number;
  life: number; maxLife: number; color: string; level: number;
}
interface Ring {
  x: number; y: number; r0: number; r1: number; life: number; maxLife: number; color: string;
}

export class Engine {
  hitstopMs = 0;
  /** 累計觸發過的頓幀（給自動化驗收用） */
  lastHitstopMs = 0;
  private shakeAmp = 0;
  private shakeTime = 0;
  private shakeDur = 0.0001;
  shakeX = 0;
  shakeY = 0;
  particles: Particle[] = [];
  texts: FloatText[] = [];
  slashes: Slash[] = [];
  rings: Ring[] = [];

  reset() {
    this.hitstopMs = 0;
    this.shakeAmp = 0;
    this.shakeTime = 0;
    this.shakeX = this.shakeY = 0;
    this.particles = [];
    this.texts = [];
    this.slashes = [];
    this.rings = [];
  }

  hitstop(ms: number) {
    this.hitstopMs = Math.max(this.hitstopMs, ms);
    this.lastHitstopMs = ms;
  }
  get frozen() {
    return this.hitstopMs > 0;
  }

  shake(px: number, dur = 0.28) {
    if (px >= this.shakeAmp * (this.shakeTime / this.shakeDur)) {
      this.shakeAmp = px;
      this.shakeDur = dur;
      this.shakeTime = dur;
    }
  }

  sparks(x: number, y: number, dirAngle: number, count: number, colors = ['#ff9a3c', '#ff5a2a', '#ffd36b']) {
    for (let i = 0; i < count; i++) {
      const a = dirAngle + (Math.random() - 0.5) * 1.9;
      const sp = 220 + Math.random() * 380;
      const life = 0.25 + Math.random() * 0.3;
      this.particles.push({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life, maxLife: life,
        size: 2 + Math.random() * 3, color: colors[(Math.random() * colors.length) | 0], drag: 5,
      });
    }
  }

  puff(x: number, y: number, count: number, color: string, speed = 90) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = speed * (0.3 + Math.random());
      const life = 0.4 + Math.random() * 0.4;
      this.particles.push({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 30, life, maxLife: life,
        size: 3 + Math.random() * 4, color, drag: 3,
      });
    }
  }

  ring(x: number, y: number, r0: number, r1: number, color: string, dur = 0.35) {
    this.rings.push({ x, y, r0, r1, life: dur, maxLife: dur, color });
  }

  damageText(x: number, y: number, value: number, big: boolean) {
    this.texts.push({
      x: x + (Math.random() - 0.5) * 24, y, text: String(Math.round(value)),
      life: big ? 1.0 : 0.8, maxLife: big ? 1.0 : 0.8, big, color: big ? '#ffd23f' : '#ffffff',
    });
  }
  label(x: number, y: number, text: string, color: string, big = false) {
    this.texts.push({ x, y, text, life: 1.1, maxLife: 1.1, big, color });
  }

  slash(x: number, y: number, angle: number, arc: number, range: number, level: number) {
    const color = level === 3 ? '#ff4040' : level === 2 ? '#ffd23f' : '#ffffff';
    this.slashes.push({ x, y, angle, arc, range, life: 0.2, maxLife: 0.2, color, level });
  }

  /** 以真實時間扣頓幀與震動（頓幀期間其他特效凍結） */
  updateReal(dtSec: number) {
    if (this.hitstopMs > 0) this.hitstopMs = Math.max(0, this.hitstopMs - dtSec * 1000);
    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dtSec);
      const k = this.shakeTime / this.shakeDur;
      const amp = this.shakeAmp * k * k;
      this.shakeX = (Math.random() * 2 - 1) * amp;
      this.shakeY = (Math.random() * 2 - 1) * amp;
    } else {
      this.shakeX = this.shakeY = 0;
      this.shakeAmp = 0;
    }
  }

  update(dt: number) {
    for (const p of this.particles) {
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const f = Math.exp(-p.drag * dt);
      p.vx *= f;
      p.vy *= f;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    for (const t of this.texts) {
      t.life -= dt;
      t.y -= (t.big ? 55 : 45) * dt;
    }
    this.texts = this.texts.filter((t) => t.life > 0);
    for (const s of this.slashes) s.life -= dt;
    this.slashes = this.slashes.filter((s) => s.life > 0);
    for (const r of this.rings) r.life -= dt;
    this.rings = this.rings.filter((r) => r.life > 0);
  }

  drawArena(ctx: CanvasRenderingContext2D) {
    ctx.fillStyle = '#1e222a';
    ctx.fillRect(-40, -40, VIEW_W + 80, VIEW_H + 80);
    // 網格
    ctx.strokeStyle = 'rgba(255,255,255,0.035)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= VIEW_W; x += 40) { ctx.moveTo(x, 0); ctx.lineTo(x, VIEW_H); }
    for (let y = 0; y <= VIEW_H; y += 40) { ctx.moveTo(0, y); ctx.lineTo(VIEW_W, y); }
    ctx.stroke();
    // 地面
    ctx.fillStyle = '#262b35';
    ctx.beginPath();
    ctx.arc(ARENA.cx, ARENA.cy, ARENA.r, 0, Math.PI * 2);
    ctx.fill();
    // 同心圓參考線（每 80px）
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    for (let r = 80; r < ARENA.r; r += 80) {
      ctx.beginPath();
      ctx.arc(ARENA.cx, ARENA.cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(ARENA.cx - ARENA.r, ARENA.cy); ctx.lineTo(ARENA.cx + ARENA.r, ARENA.cy);
    ctx.moveTo(ARENA.cx, ARENA.cy - ARENA.r); ctx.lineTo(ARENA.cx, ARENA.cy + ARENA.r);
    ctx.stroke();
    // 外牆
    ctx.strokeStyle = '#4a5262';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(ARENA.cx, ARENA.cy, ARENA.r + 4, 0, Math.PI * 2);
    ctx.stroke();
  }

  drawBelow(ctx: CanvasRenderingContext2D) {
    for (const r of this.rings) {
      const k = 1 - r.life / r.maxLife;
      ctx.globalAlpha = (1 - k) * 0.8;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.r0 + (r.r1 - r.r0) * k, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  drawAbove(ctx: CanvasRenderingContext2D) {
    // 刀光：漸層弧形殘影
    for (const s of this.slashes) {
      const k = s.life / s.maxLife;
      const inner = s.range * 0.35;
      const g = ctx.createRadialGradient(s.x, s.y, inner, s.x, s.y, s.range);
      g.addColorStop(0, 'rgba(255,255,255,0)');
      g.addColorStop(0.7, hexA(s.color, 0.35 * k));
      g.addColorStop(0.93, hexA(s.color, 0.95 * k));
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      // 揮擊方向掃過：隨時間展開
      const sweep = 1 - k * 0.15;
      ctx.arc(s.x, s.y, s.range, s.angle - (s.arc / 2) * sweep, s.angle + (s.arc / 2) * sweep);
      ctx.arc(s.x, s.y, inner, s.angle + (s.arc / 2) * sweep, s.angle - (s.arc / 2) * sweep, true);
      ctx.closePath();
      ctx.fill();
    }
    for (const p of this.particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const t of this.texts) {
      const k = t.life / t.maxLife;
      const pop = t.big ? 1 + Math.max(0, (k - 0.8) * 2.5) : 1;
      ctx.globalAlpha = Math.min(1, k * 1.6);
      ctx.font = t.big ? `900 ${Math.round(28 * pop)}px system-ui, sans-serif` : '600 18px system-ui, sans-serif';
      ctx.lineWidth = t.big ? 5 : 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.75)';
      ctx.strokeText(t.text, t.x, t.y);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, t.x, t.y);
    }
    ctx.globalAlpha = 1;
  }
}

export function hexA(hex: string, a: number) {
  const h = hex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${a})`;
}
