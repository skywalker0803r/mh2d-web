// 8-bit 音序器：營地（悠閒）/ 戰鬥（緊張）兩首循環樂曲，前瞻排程避免掉拍
import { audio } from './audio';
import { midi } from './sfx';

type Step = number | null;
interface Song {
  bpm: number;
  lead: Step[]; // 64 個 16 分音符
  bass: Step[];
  drums: string; // k = 大鼓、s = 小鼓、h = 腳踏鈸、- = 無
  leadType: OscillatorType;
  bassType: OscillatorType;
  leadVol: number;
  bassVol: number;
}

const _ = null;
/** 每 2 格一個音的旋律展開成 16 分音符格 */
const eighths = (notes: Step[]) => notes.flatMap((n) => [n, _]);
const quarters = (notes: Step[]) => notes.flatMap((n) => [n, _, _, _]);

const CAMP: Song = {
  bpm: 96,
  leadType: 'triangle',
  bassType: 'triangle',
  leadVol: 0.16,
  bassVol: 0.18,
  lead: eighths([
    76, 79, 84, 79, 81, 79, 76, 74,
    72, 74, 76, 79, 77, 76, 74, _,
    76, 79, 84, 86, 84, 81, 79, 76,
    77, 76, 74, 71, 72, _, _, _,
  ]),
  bass: quarters([48, 48, 43, 43, 45, 45, 41, 43, 48, 48, 52, 52, 41, 43, 48, 48]),
  drums: 'k-h---h-k-h---h-'.repeat(4),
};

const BATTLE: Song = {
  bpm: 140,
  leadType: 'square',
  bassType: 'square',
  leadVol: 0.07,
  bassVol: 0.09,
  lead: eighths([
    69, 72, 76, 72, 74, 72, 71, 69,
    69, 72, 76, 79, 77, 76, 74, 72,
    81, 79, 76, 72, 74, 76, 77, 74,
    76, _, 75, _, 76, 71, 68, 64,
  ]),
  bass: eighths([
    45, 45, 45, 45, 41, 41, 41, 41,
    43, 43, 43, 43, 40, 40, 40, 40,
    45, 45, 45, 45, 41, 41, 43, 43,
    40, 40, 40, 40, 40, 40, 44, 44,
  ]).map((n) => (n === null ? null : n - 12)),
  drums: 'k-h-s-h-k-hks-h-'.repeat(4),
};

const SONGS = { camp: CAMP, battle: BATTLE };
export type SongName = keyof typeof SONGS;

class Music {
  current: SongName | null = null;
  bpm = 0;
  private song: Song | null = null;
  private out: GainNode | null = null;
  private step = 0;
  private nextTime = 0;
  private timer = 0;

  /** 切換樂曲（淡出舊曲、淡入新曲）；bpm 可覆寫（戰鬥隨 Rank 變快） */
  play(name: SongName, bpm?: number) {
    audio.whenReady(() => this.start(name, bpm));
  }

  private start(name: SongName, bpm?: number) {
    const ctx = audio.ctx!;
    const targetBpm = bpm ?? SONGS[name].bpm;
    if (this.current === name && this.bpm === targetBpm && this.out) return;
    this.fadeOut();
    this.current = name;
    this.bpm = targetBpm;
    this.song = SONGS[name];
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, ctx.currentTime);
    g.gain.linearRampToValueAtTime(1, ctx.currentTime + 0.8);
    g.connect(audio.musicBus);
    this.out = g;
    this.step = 0;
    this.nextTime = ctx.currentTime + 0.1;
    clearInterval(this.timer);
    this.timer = window.setInterval(() => this.schedule(), 25);
    audio.log.push({ name: `music:${name}`, perf: performance.now(), at: ctx.currentTime });
  }

  stop() {
    this.fadeOut();
    this.current = null;
    clearInterval(this.timer);
  }

  private fadeOut() {
    const ctx = audio.ctx;
    if (!ctx || !this.out) return;
    const g = this.out;
    const t = ctx.currentTime;
    g.gain.cancelScheduledValues(t);
    g.gain.setValueAtTime(g.gain.value, t);
    g.gain.linearRampToValueAtTime(0.0001, t + 0.6);
    setTimeout(() => g.disconnect(), 800);
    this.out = null;
  }

  private schedule() {
    const ctx = audio.ctx;
    if (!ctx || !this.song || !this.out) return;
    const s = this.song;
    const stepDur = 60 / this.bpm / 4;
    while (this.nextTime < ctx.currentTime + 0.12) {
      const i = this.step % 64;
      const at = this.nextTime - ctx.currentTime;
      const ln = s.lead[i];
      if (ln !== null && ln !== undefined) {
        let len = 1;
        while (len < 8 && s.lead[(i + len) % 64] === null) len++;
        audio.tone({ type: s.leadType, freq: midi(ln), dur: Math.min(len, 4) * stepDur * 0.95, vol: s.leadVol, at: Math.max(0, at), dest: this.out });
      }
      const bn = s.bass[i];
      if (bn !== null && bn !== undefined) {
        audio.tone({ type: s.bassType, freq: midi(bn), dur: stepDur * 1.8, vol: s.bassVol, at: Math.max(0, at), dest: this.out });
      }
      const d = s.drums[i % s.drums.length];
      if (d === 'k') audio.tone({ type: 'sine', freq: 150, freqEnd: 40, dur: 0.12, vol: 0.3, at: Math.max(0, at), dest: this.out });
      else if (d === 's') audio.noise({ dur: 0.1, vol: 0.12, filter: 'highpass', freq: 1500, at: Math.max(0, at), dest: this.out });
      else if (d === 'h') audio.noise({ dur: 0.03, vol: 0.05, filter: 'highpass', freq: 7000, at: Math.max(0, at), dest: this.out });
      this.nextTime += stepDur;
      this.step++;
    }
  }
}

export const music = new Music();
(window as unknown as { __music: Music }).__music = music;
