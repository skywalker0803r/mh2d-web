// 所有音效的合成配方（振盪器 + 雜訊 + 包絡）
import { audio } from './audio';
import type { WeaponType } from '../types';

const A = audio;

/** 持續音的控制柄（蓄力嗡鳴、預警警告音） */
interface Held { stop(fade?: number): void }

function held(build: (ctx: AudioContext, out: GainNode) => AudioScheduledSourceNode[], vol: number, attack = 0.05): Held | null {
  const ctx = A.ctx;
  if (!ctx || !A.ready) return null;
  const g = ctx.createGain();
  const t = ctx.currentTime;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(vol, t + attack);
  g.connect(A.sfxBus);
  const srcs = build(ctx, g);
  srcs.forEach((s) => s.start(t));
  let stopped = false;
  return {
    stop(fade = 0.08) {
      if (stopped) return;
      stopped = true;
      const t1 = ctx.currentTime;
      g.gain.cancelScheduledValues(t1);
      g.gain.setValueAtTime(g.gain.value, t1);
      g.gain.linearRampToValueAtTime(0.0001, t1 + fade);
      srcs.forEach((s) => s.stop(t1 + fade + 0.02));
    },
  };
}

// ───────────────────────── 武器 / 獵人 ─────────────────────────
let hum: Held | null = null;

/** 預警音基準音高：小怪比較高，一聽就分得出是小怪還是大型魔物 */
const TELE_BASE: Record<string, number> = { wyvern_alpha: 196, thunder_wolf: 330, azure_rath: 247, mob_lizard: 392, mob_pup: 523, mob_drake: 440 };

export const sfx = {
  chargeLevel(lvl: number) {
    A.play(`charge${lvl}`, () => {
      const f = [0, 523, 784, 1046][lvl];
      A.tone({ type: 'square', freq: f, dur: 0.12, vol: 0.12 });
      A.tone({ type: 'square', freq: f * 1.5, dur: 0.1, vol: 0.06, at: 0.05 });
      if (lvl === 3) A.noise({ dur: 0.25, vol: 0.1, filter: 'highpass', freq: 4000 });
    });
    if (lvl === 3) this.humStart();
  },
  humStart() {
    if (hum) return;
    hum = held((ctx, out) => {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = 98;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 600;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 9;
      const lg = ctx.createGain();
      lg.gain.value = 6;
      lfo.connect(lg).connect(o.frequency);
      o.connect(lp).connect(out);
      return [o, lfo];
    }, 0.07);
    if (hum) A.log.push({ name: 'hum', perf: performance.now(), at: A.now });
  },
  humStop() {
    hum?.stop(0.06);
    hum = null;
  },

  swing(type: WeaponType, level: number) {
    A.play(`swing-${type}`, () => {
      if (type === 'dual') {
        A.noise({ dur: level === 3 ? 0.28 : 0.1, vol: 0.18, filter: 'bandpass', freq: 1800, freqEnd: level === 3 ? 4000 : 3200, q: 1.5 });
      } else {
        const heavy = type === 'hammer' ? 1 : 0.8;
        A.noise({ dur: 0.14 + level * 0.04, vol: 0.2 + level * 0.03, filter: 'bandpass', freq: 500 * heavy, freqEnd: 1800 * heavy, q: 1.2 });
      }
    });
  },

  /** 命中：level 1~3，heavy = 大劍 / 大錘 3 段 */
  hit(level: number, heavy: boolean, type: WeaponType) {
    A.play('hit', () => {
      const v = 0.22 + level * 0.08;
      A.noise({ dur: 0.08 + level * 0.04, vol: v, filter: 'lowpass', freq: 2400, freqEnd: 300 });
      A.tone({ type: 'sine', freq: 220 - level * 30, freqEnd: 50, dur: 0.12 + level * 0.06, vol: v });
      if (heavy) {
        A.tone({ type: 'square', freq: 110, freqEnd: 35, dur: 0.35, vol: 0.18 });
        if (type === 'hammer') A.tone({ type: 'sine', freq: 75, freqEnd: 28, dur: 0.5, vol: 0.4 });
      }
    });
  },
  weak() {
    A.play('weak', () => {
      A.tone({ type: 'square', freq: 1568, dur: 0.16, vol: 0.09 });
      A.tone({ type: 'triangle', freq: 2093, dur: 0.22, vol: 0.09, at: 0.03 });
    });
  },
  stun() {
    A.play('stun', () => {
      [880, 1175, 1480, 1175, 1480].forEach((f, i) => A.tone({ type: 'triangle', freq: f, dur: 0.09, vol: 0.12, at: i * 0.07 }));
    });
  },
  dodge() {
    A.play('dodge', () => A.noise({ dur: 0.18, vol: 0.14, filter: 'highpass', freq: 1500, freqEnd: 600 }));
  },
  evade() {
    A.play('evade', () => A.tone({ type: 'sine', freq: 880, freqEnd: 1760, dur: 0.14, vol: 0.16 }));
  },
  hurt() {
    A.play('hurt', () => {
      A.tone({ type: 'square', freq: 260, freqEnd: 90, dur: 0.2, vol: 0.16 });
      A.noise({ dur: 0.12, vol: 0.2, filter: 'lowpass', freq: 1800 });
    });
  },
  potion() {
    A.play('potion', () => [523, 659, 784, 1046].forEach((f, i) => A.tone({ type: 'triangle', freq: f, dur: 0.14, vol: 0.12, at: i * 0.06 })));
  },
  denied() {
    A.play('denied', () => A.tone({ type: 'square', freq: 140, dur: 0.14, vol: 0.1 }));
  },

  // ───────────────────────── 魔物 ─────────────────────────
  /** 預警：音高隨進度條升高，填滿的同一刻發出提示音。回傳可中止的控制柄 */
  telegraph(duration: number, monsterId: string): Held | null {
    if (!A.ready) return null;
    const base = TELE_BASE[monsterId] ?? 196;
    if (!monsterId.startsWith('mob_')) this.growl(monsterId);
    const h = held((ctx, out) => {
      const o = ctx.createOscillator();
      o.type = 'square';
      const t = ctx.currentTime;
      o.frequency.setValueAtTime(base, t);
      o.frequency.linearRampToValueAtTime(base * 3, t + duration);
      const trem = ctx.createOscillator();
      trem.frequency.setValueAtTime(6, t);
      trem.frequency.linearRampToValueAtTime(18, t + duration);
      const tg = ctx.createGain();
      tg.gain.value = 0.5;
      const amp = ctx.createGain();
      amp.gain.value = 0.5;
      trem.connect(tg).connect(amp.gain);
      o.connect(amp).connect(out);
      return [o, trem];
    }, 0.05, 0.08);
    A.log.push({ name: 'teleStart', perf: performance.now(), at: A.now });
    if (!h) return null;
    const ctx = A.ctx!;
    const endAt = ctx.currentTime + duration;
    // 填滿後自動收掉警告音
    const timer = window.setTimeout(() => h.stop(0.03), duration * 1000);
    return { stop(f?: number) { clearTimeout(timer); if (ctx.currentTime < endAt) h.stop(f); } };
  },
  /** 紅條填滿的那一刻（由魔物在進入 ATTACK 的同一步呼叫，與畫面完全同步） */
  telePeak(monsterId: string) {
    const base = TELE_BASE[monsterId] ?? 196;
    A.play('telePeak', () => {
      A.tone({ type: 'square', freq: base * 4, dur: 0.1, vol: 0.14 });
      A.noise({ dur: 0.05, vol: 0.12, filter: 'highpass', freq: 5000 });
    });
  },
  growl(monsterId: string) {
    A.play('growl', () => {
      const f = monsterId === 'thunder_wolf' ? 160 : monsterId === 'azure_rath' ? 120 : 80;
      A.tone({ type: 'sawtooth', freq: f, freqEnd: f * 0.7, dur: 0.35, vol: 0.12 });
      A.noise({ dur: 0.3, vol: 0.08, filter: 'lowpass', freq: 700 });
    });
  },
  /** 招式發動 */
  attack(id: string) {
    A.play(`atk-${id}`, () => {
      switch (id) {
        case 'charge':
          A.noise({ dur: 0.35, vol: 0.25, filter: 'lowpass', freq: 300 });
          for (let i = 0; i < 4; i++) A.tone({ type: 'sine', freq: 90, freqEnd: 40, dur: 0.08, vol: 0.35, at: i * 0.06 });
          break;
        case 'slam':
          A.tone({ type: 'sine', freq: 85, freqEnd: 28, dur: 0.6, vol: 0.5 });
          A.noise({ dur: 0.5, vol: 0.35, filter: 'lowpass', freq: 900, freqEnd: 120 });
          break;
        case 'pounce':
          A.noise({ dur: 0.25, vol: 0.2, filter: 'bandpass', freq: 600, freqEnd: 2200, q: 1 });
          break;
        case 'thunder':
          A.noise({ dur: 0.08, vol: 0.4, filter: 'highpass', freq: 2500 });
          A.noise({ dur: 0.7, vol: 0.3, filter: 'lowpass', freq: 500, freqEnd: 80, at: 0.03 });
          A.tone({ type: 'square', freq: 1800, freqEnd: 200, dur: 0.15, vol: 0.08 });
          break;
        case 'sweep':
        case 'tail':
          A.noise({ dur: 0.28, vol: 0.25, filter: 'bandpass', freq: 400, freqEnd: 1400, q: 1 });
          A.tone({ type: 'sine', freq: 110, freqEnd: 50, dur: 0.2, vol: 0.25, at: 0.12 });
          break;
        case 'fireball':
          A.noise({ dur: 0.3, vol: 0.25, filter: 'bandpass', freq: 1500, freqEnd: 400, q: 0.8 });
          A.tone({ type: 'sawtooth', freq: 220, freqEnd: 70, dur: 0.3, vol: 0.1 });
          break;
        case 'breath':
          A.noise({ dur: 0.45, vol: 0.35, filter: 'lowpass', freq: 1400, freqEnd: 500 });
          A.tone({ type: 'sawtooth', freq: 95, freqEnd: 70, dur: 0.45, vol: 0.12 });
          break;
        // 小怪：較輕、較短
        case 'bite':
        case 'peck':
          A.noise({ dur: 0.12, vol: 0.18, filter: 'bandpass', freq: 1800, freqEnd: 900, q: 1.2 });
          A.tone({ type: 'square', freq: 320, freqEnd: 160, dur: 0.07, vol: 0.06 });
          break;
        case 'whip':
          A.noise({ dur: 0.2, vol: 0.14, filter: 'bandpass', freq: 600, freqEnd: 1800, q: 1 });
          break;
        case 'zap':
          A.noise({ dur: 0.06, vol: 0.2, filter: 'highpass', freq: 3000 });
          A.tone({ type: 'square', freq: 1400, freqEnd: 400, dur: 0.12, vol: 0.06 });
          break;
        case 'ember':
          A.noise({ dur: 0.2, vol: 0.14, filter: 'bandpass', freq: 2000, freqEnd: 700, q: 0.8 });
          break;
      }
    });
  },
  /** 落地 / 爆炸 */
  impact(kind: 'land' | 'explode') {
    A.play(`impact-${kind}`, () => {
      A.tone({ type: 'sine', freq: kind === 'land' ? 100 : 140, freqEnd: 35, dur: 0.3, vol: 0.35 });
      A.noise({ dur: 0.3, vol: 0.25, filter: 'lowpass', freq: kind === 'land' ? 700 : 1600, freqEnd: 150 });
    });
  },
  tired() {
    A.play('tired', () => {
      for (let i = 0; i < 3; i++) A.noise({ dur: 0.22, vol: 0.12, filter: 'bandpass', freq: 900, q: 2, at: i * 0.42, attack: 0.08 });
    });
  },
  death(monsterId: string) {
    A.play('death', () => {
      const f = monsterId === 'thunder_wolf' ? 300 : monsterId === 'azure_rath' ? 220 : 160;
      A.tone({ type: 'sawtooth', freq: f, freqEnd: f * 0.3, dur: 1.0, vol: 0.18, attack: 0.05 });
      A.noise({ dur: 0.9, vol: 0.15, filter: 'lowpass', freq: 900, freqEnd: 200 });
    });
  },

  // ───────────────────────── 介面 ─────────────────────────
  click() {
    A.play('click', () => A.tone({ type: 'square', freq: 1046, dur: 0.035, vol: 0.06 }));
  },
  forge() {
    A.play('forge', () => {
      for (let i = 0; i < 3; i++) {
        A.noise({ dur: 0.1, vol: 0.22, filter: 'bandpass', freq: 3200, q: 3, at: i * 0.17 });
        A.tone({ type: 'triangle', freq: 1568 + i * 220, dur: 0.18, vol: 0.1, at: i * 0.17 });
      }
    });
  },
  victory() {
    A.play('victory', () => {
      const notes = [72, 76, 79, 84, 79, 84];
      const lens = [0.12, 0.12, 0.12, 0.3, 0.12, 0.5];
      let t = 0;
      notes.forEach((n, i) => {
        A.tone({ type: 'square', freq: midi(n), dur: lens[i] + 0.05, vol: 0.1, at: t });
        A.tone({ type: 'triangle', freq: midi(n - 24), dur: lens[i] + 0.05, vol: 0.12, at: t });
        t += lens[i];
      });
    });
  },
  retreat() {
    A.play('retreat', () => [67, 64, 60, 55].forEach((n, i) => A.tone({ type: 'triangle', freq: midi(n), dur: 0.28, vol: 0.12, at: i * 0.22 })));
  },
  unlock() {
    A.play('unlock', () => [84, 88, 91, 96].forEach((n, i) => A.tone({ type: 'square', freq: midi(n), dur: 0.12, vol: 0.07, at: 0.9 + i * 0.07 })));
  },
};

export function midi(n: number) {
  return 440 * Math.pow(2, (n - 69) / 12);
}
