// Hitstop、ScreenShake、粒子效果、浮動傷害字、刀光殘影
import type { Vec2 } from '../types';
import { pixelText } from '../art/draw';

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
/** 可替換的場地邊界：訓練場用圓形鬥技場，開放世界用地形碰撞 */
export interface Bounds {
  /** 把圓形物體推出障礙 / 拉回場內；有修正時回傳 true */
  clamp(p: Vec2, radius: number): boolean;
  /** 攻擊落點（只限制在場內，不管障礙） */
  clampTarget(p: Vec2, radius: number): void;
  /** 預警繪製時的裁切（鬥技場用） */
  clip?(ctx: CanvasRenderingContext2D): void;
}

export const arenaBounds: Bounds = {
  clamp(p, radius) {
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
  },
  clampTarget(p, radius) {
    arenaBounds.clamp(p, radius);
  },
  clip(ctx) {
    ctx.beginPath();
    ctx.arc(ARENA.cx, ARENA.cy, ARENA.r, 0, Math.PI * 2);
    ctx.clip();
  },
};

let bounds: Bounds = arenaBounds;
export function setBounds(b: Bounds) {
  bounds = b;
}
export function getBounds() {
  return bounds;
}
/** 把圓形物體限制在目前場地內（名稱沿用自鬥技場版本） */
export function clampToArena(p: Vec2, radius: number) {
  return bounds.clamp(p, radius);
}
export function clampTarget(p: Vec2, radius: number) {
  bounds.clampTarget(p, radius);
}

/** 鏡頭：畫面左上角的世界座標（鬥技場時為 0,0） */
export const camera = { x: 0, y: 0 };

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
interface Bolt { x: number; y: number; life: number; seed: number }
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
  bolts: Bolt[] = [];

  reset() {
    this.bolts = [];
    this.hitstopMs = 0;
    this.shakeAmp = 0;
    this.shakeTime = 0;
    this.shakeX = this.shakeY = 0;
    this.particles = [];
    this.texts = [];
    this.slashes = [];
    this.rings = [];
  }

  lastHitstopAt = 0;
  hitstop(ms: number) {
    this.hitstopMs = Math.max(this.hitstopMs, ms);
    this.lastHitstopMs = ms;
    this.lastHitstopAt = performance.now();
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

  /** 落雷：從畫面上方劈到 (x, y) */
  bolt(x: number, y: number) {
    this.bolts.push({ x, y, life: 0.22, seed: Math.random() * 1000 });
  }

  /** 火焰粒子：沿 angle 以 speed 飛行 life 秒，顏色由白黃轉橘紅 */
  flame(x: number, y: number, angle: number, speed: number, life: number) {
    this.particles.push({
      x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, life, maxLife: life,
      size: 8 + Math.random() * 8, color: '#flame', drag: 0.6,
    });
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

  slash(x: number, y: number, angle: number, arc: number, range: number, level: number, colorOverride?: string) {
    const color = colorOverride ?? (level === 3 ? '#ff4040' : level === 2 ? '#ffd23f' : '#ffffff');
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
    for (const b of this.bolts) b.life -= dt;
    this.bolts = this.bolts.filter((b) => b.life > 0);
    for (const r of this.rings) r.life -= dt;
    this.rings = this.rings.filter((r) => r.life > 0);
  }

  drawBelow(ctx: CanvasRenderingContext2D) {
    for (const r of this.rings) {
      const k = 1 - r.life / r.maxLife;
      ctx.globalAlpha = k < 0.6 ? 1 : (1 - k) / 0.4;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 6 * (1 - k) + 2;
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.r0 + (r.r1 - r.r0) * k, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  /** 岩漿飄出的火星（世界座標，鬥技場外） */
  ember() {
    let x = 0, y = 0;
    for (let i = 0; i < 6; i++) {
      x = camera.x + Math.random() * VIEW_W;
      y = camera.y + Math.random() * VIEW_H;
      if (bounds !== arenaBounds || Math.hypot(x - ARENA.cx, y - ARENA.cy) > ARENA.r + 30) break;
    }
    const life = 1.2 + Math.random() * 1.6;
    this.particles.push({
      x, y, vx: (Math.random() - 0.5) * 20, vy: -30 - Math.random() * 50, life, maxLife: life,
      size: Math.random() < 0.3 ? 4 : 2, color: Math.random() < 0.5 ? '#ffa22a' : '#ef6a14', drag: 0.2,
    });
  }

  /** 刀光與粒子：畫在像素緩衝（世界座標） */
  drawAbove(ctx: CanvasRenderingContext2D) {
    for (const s of this.slashes) {
      const k = s.life / s.maxLife;
      const grow = 1 - k; // 0 → 1
      const a0 = s.angle - s.arc / 2, a1 = s.angle + s.arc / 2;
      const sweepEnd = a0 + (a1 - a0) * Math.min(1, 0.55 + grow * 2);
      const R = s.range;
      // 外層彩色弧帶
      ctx.globalAlpha = Math.min(1, k * 1.8);
      ctx.strokeStyle = s.color;
      ctx.lineCap = 'butt';
      ctx.lineWidth = 10 + s.level * 4;
      ctx.beginPath();
      ctx.arc(s.x, s.y, R - 10, a0, sweepEnd);
      ctx.stroke();
      // 內側白芯
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 4 + s.level * 2;
      ctx.beginPath();
      ctx.arc(s.x, s.y, R - 8, a0 + (sweepEnd - a0) * 0.25, sweepEnd);
      ctx.stroke();
      // 殘影
      ctx.globalAlpha = k * 0.5;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(s.x, s.y, R - 30, a0 + 0.2, sweepEnd - 0.1);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // 落雷（鋸齒閃電）
    for (const b of this.bolts) {
      const k = b.life / 0.22;
      let x = b.x, y = b.y - 520;
      let seed = b.seed;
      const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
      for (const [col, w] of [['#4aa8ff', 14], ['#e0f6ff', 6]] as const) {
        x = b.x; y = b.y - 520; seed = b.seed;
        ctx.strokeStyle = col;
        ctx.lineWidth = w * (0.5 + k * 0.5);
        ctx.beginPath();
        ctx.moveTo(x, y);
        while (y < b.y) {
          y = Math.min(b.y, y + 30 + rnd() * 30);
          x = b.x + (rnd() - 0.5) * 50 * (1 - (y - (b.y - 520)) / 520 * 0.8);
          ctx.lineTo(Math.round(x / 2) * 2, Math.round(y / 2) * 2);
        }
        ctx.stroke();
      }
    }
    for (const p of this.particles) {
      const k = Math.max(0, p.life / p.maxLife);
      ctx.globalAlpha = k > 0.35 ? 1 : k / 0.35;
      ctx.fillStyle = p.color === '#flame'
        ? (k > 0.75 ? '#fff1a8' : k > 0.5 ? '#ffd25a' : k > 0.25 ? '#ff7a1a' : '#b33a10')
        : p.color;
      const sz = Math.max(2, Math.round(p.size / 2) * 2);
      ctx.fillRect(Math.round(p.x / 2) * 2, Math.round(p.y / 2) * 2, sz, sz);
    }
    ctx.globalAlpha = 1;
  }

  /** 浮動傷害字與標籤：畫在全解析度層（像素字型） */
  drawTexts(ctx: CanvasRenderingContext2D) {
    for (const t of this.texts) {
      const k = t.life / t.maxLife;
      const pop = t.big && k > 0.82 ? 1.5 : 1;
      ctx.globalAlpha = Math.min(1, k * 2.2);
      pixelText(ctx, t.text, t.x, t.y, Math.round((t.big ? 36 : 24) * pop / 12) * 12, t.color);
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
