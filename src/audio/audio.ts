// 音訊核心：AudioContext 解鎖、混音（主 / 音效 / 音樂）、壓縮器、音量設定存檔
// 全部即時合成，不使用任何音檔。

export interface AudioSettings {
  master: number; // 0~1
  sfx: number;
  music: number;
  muted: boolean;
}
const KEY = 'mh2d-web.audio.v1';
const DEFAULTS: AudioSettings = { master: 0.8, sfx: 0.8, music: 0.5, muted: false };

export interface ToneOpts {
  type?: OscillatorType;
  freq: number;
  freqEnd?: number; // 指數滑音終點
  dur: number;
  vol?: number;
  attack?: number;
  at?: number; // 相對現在延遲（秒）
  bus?: 'sfx' | 'music';
  dest?: AudioNode;
}
export interface NoiseOpts {
  dur: number;
  vol?: number;
  filter?: BiquadFilterType;
  freq?: number;
  freqEnd?: number;
  q?: number;
  attack?: number;
  at?: number;
  bus?: 'sfx' | 'music';
  dest?: AudioNode;
}

interface LogEntry { name: string; perf: number; at: number }

class AudioEngine {
  ctx: AudioContext | null = null;
  private masterGain!: GainNode;
  sfxBus!: GainNode;
  musicBus!: GainNode;
  analyser!: AnalyserNode;
  private noiseBuf!: AudioBuffer;
  settings: AudioSettings = { ...DEFAULTS };
  private duck = 1;
  /** 廣告播放中 */
  private adMute = false;
  /** 平台強制靜音（CrazyGames settings.muteAudio），優先於遊戲內設定 */
  private platformMute = false;
  private last = new Map<string, number>();
  /** 給自動化驗收用：最近播放的音效 */
  log: LogEntry[] = [];
  private onReady: (() => void)[] = [];

  constructor() {
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (raw && typeof raw === 'object') {
        const n = (v: unknown, d: number) => (typeof v === 'number' && isFinite(v) ? Math.max(0, Math.min(1, v)) : d);
        this.settings = { master: n(raw.master, DEFAULTS.master), sfx: n(raw.sfx, DEFAULTS.sfx), music: n(raw.music, DEFAULTS.music), muted: !!raw.muted };
      }
    } catch { /* 用預設值 */ }
    // 瀏覽器規定：使用者互動後才能發聲
    const unlock = () => this.unlock();
    for (const ev of ['pointerdown', 'touchend', 'click', 'keydown']) window.addEventListener(ev, unlock, { capture: true });
  }

  get ready() { return !!this.ctx && this.ctx.state === 'running'; }
  get now() { return this.ctx ? this.ctx.currentTime : 0; }

  /** 下一次可發聲時執行（已就緒則立即執行） */
  whenReady(fn: () => void) {
    if (this.ready) fn();
    else this.onReady.push(fn);
  }

  unlock() {
    try {
      if (!this.ctx) {
        const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AC) return;
        // iOS：靜音鍵開著時也出聲（Safari 16.4+）
        const nav = navigator as Navigator & { audioSession?: { type: string } };
        if (nav.audioSession) nav.audioSession.type = 'playback';
        const ctx = new AC({ latencyHint: 'interactive' });
        this.ctx = ctx;
        this.masterGain = ctx.createGain();
        this.sfxBus = ctx.createGain();
        this.musicBus = ctx.createGain();
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -14;
        comp.knee.value = 10;
        comp.ratio.value = 8;
        comp.attack.value = 0.003;
        comp.release.value = 0.15;
        this.analyser = ctx.createAnalyser();
        this.analyser.fftSize = 1024;
        this.sfxBus.connect(this.masterGain);
        this.musicBus.connect(this.masterGain);
        this.masterGain.connect(comp);
        comp.connect(this.analyser);
        this.analyser.connect(ctx.destination);
        const len = ctx.sampleRate;
        this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
        const d = this.noiseBuf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        this.apply();
      }
      if (this.ctx.state !== 'running') {
        this.ctx.resume().then(() => this.flushReady()).catch(() => undefined);
      } else this.flushReady();
    } catch { /* 不支援就安靜 */ }
  }
  private flushReady() {
    const fns = this.onReady.splice(0);
    for (const f of fns) f();
  }

  // ── 設定 ──
  setSettings(p: Partial<AudioSettings>) {
    this.settings = { ...this.settings, ...p };
    try { localStorage.setItem(KEY, JSON.stringify(this.settings)); } catch { /* ignore */ }
    this.apply();
  }
  setAdMute(on: boolean) {
    this.adMute = on;
    this.apply(0.02);
  }
  setPlatformMute(on: boolean) {
    this.platformMute = on;
    this.apply(0.05);
  }
  /** 實際是否靜音（任何來源） */
  get effectiveMuted() {
    return this.settings.muted || this.adMute || this.platformMute;
  }
  get platformMuted() {
    return this.platformMute;
  }
  /** 暫停時把音樂壓低 */
  setDuck(v: number) {
    this.duck = v;
    this.apply(0.25);
  }
  private apply(ramp = 0.05) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const s = this.settings;
    const set = (g: GainNode, v: number) => {
      g.gain.cancelScheduledValues(t);
      g.gain.setValueAtTime(g.gain.value, t);
      g.gain.linearRampToValueAtTime(v, t + ramp);
    };
    set(this.masterGain, this.effectiveMuted ? 0 : s.master);
    set(this.sfxBus, s.sfx);
    set(this.musicBus, s.music * this.duck);
  }
  /** 目前輸出音量（RMS，0~1），驗收用 */
  level(): number {
    if (!this.ctx) return 0;
    const buf = new Float32Array(this.analyser.fftSize);
    this.analyser.getFloatTimeDomainData(buf);
    let sum = 0;
    for (const v of buf) sum += v * v;
    return Math.sqrt(sum / buf.length);
  }

  // ── 合成基本件 ──
  private bus(b?: 'sfx' | 'music') { return b === 'music' ? this.musicBus : this.sfxBus; }

  tone(o: ToneOpts) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t0 = ctx.currentTime + (o.at ?? 0);
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = o.type ?? 'square';
    osc.frequency.setValueAtTime(o.freq, t0);
    if (o.freqEnd) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.freqEnd), t0 + o.dur);
    const vol = o.vol ?? 0.2;
    const atk = o.attack ?? 0.005;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur);
    osc.connect(g).connect(o.dest ?? this.bus(o.bus));
    osc.start(t0);
    osc.stop(t0 + o.dur + 0.02);
  }

  noise(o: NoiseOpts) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t0 = ctx.currentTime + (o.at ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const g = ctx.createGain();
    let node: AudioNode = src;
    if (o.filter) {
      const f = ctx.createBiquadFilter();
      f.type = o.filter;
      f.frequency.setValueAtTime(o.freq ?? 1000, t0);
      if (o.freqEnd) f.frequency.exponentialRampToValueAtTime(Math.max(20, o.freqEnd), t0 + o.dur);
      f.Q.value = o.q ?? 1;
      node.connect(f);
      node = f;
    }
    const vol = o.vol ?? 0.2;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + (o.attack ?? 0.004));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur);
    node.connect(g).connect(o.dest ?? this.bus(o.bus));
    src.start(t0, Math.random() * 0.5);
    src.stop(t0 + o.dur + 0.02);
  }

  /** 播放一個具名音效：30ms 內不重複、記錄時間（at = 實際發聲的音訊時間） */
  play(name: string, fn: () => void, at = 0) {
    if (!this.ready) return;
    const now = performance.now();
    if (now - (this.last.get(name) ?? -1e9) < 30) return;
    this.last.set(name, now);
    fn();
    this.log.push({ name, perf: now, at: this.ctx!.currentTime + at });
    if (this.log.length > 300) this.log.splice(0, 100);
  }
}

export const audio = new AudioEngine();
(window as unknown as { __audio: AudioEngine }).__audio = audio;
