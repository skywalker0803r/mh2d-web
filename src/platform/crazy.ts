// CrazyGames SDK v3 整合：只在 CrazyGames 網域（或 ?cg=1 本機測試）載入
// 文件：docs.crazygames.com（sdk/intro, sdk/game, sdk/video-ads, sdk/data, requirements/*）

const SDK_URL = 'https://sdk.crazygames.com/crazygames-sdk-v3.js';
const INIT_TIMEOUT_MS = 5000;

type AdType = 'midgame' | 'rewarded';
interface AdError { code: string; message?: string }
interface CGSettings { muteAudio?: boolean; disableChat?: boolean }
interface CGSdk {
  init(): Promise<void>;
  environment: string;
  ad: {
    requestAd(type: AdType, cb: { adStarted?: () => void; adFinished?: () => void; adError?: (e: AdError) => void }): void;
    hasAdblock(): Promise<boolean>;
  };
  game: {
    gameplayStart(): void;
    gameplayStop(): void;
    loadingStart(): void;
    loadingStop(): void;
    happytime(): void;
    settings: CGSettings;
    addSettingsChangeListener(fn: (s: CGSettings) => void): void;
  };
  user?: { systemInfo?: { locale?: string; device?: { type?: string } } };
  data: {
    getItem(k: string): string | null;
    setItem(k: string, v: string): void;
    removeItem(k: string): void;
  };
}

/** 廣告結果：finished = 看完；其他為錯誤碼（adsDisabled / unfilled / adblock / adCooldown / other / unavailable） */
export type AdOutcome = 'finished' | string;

export interface PlatformEvent { name: string; t: number; detail?: string }

/** 是否應該嘗試平台模式 */
export function wantsPlatform(): boolean {
  try {
    const host = location.hostname;
    if (host === 'crazygames.com' || host.endsWith('.crazygames.com')) return true;
    return new URLSearchParams(location.search).has('cg');
  } catch {
    return false;
  }
}

class Platform {
  /** SDK 已初始化且可用 */
  active = false;
  environment = 'none';
  sdk: CGSdk | null = null;
  /** 平台強制靜音（settings.muteAudio） */
  forcedMute = false;
  adblock = false;
  /** 是否在 gameplay 狀態（避免重複呼叫） */
  playing = false;
  /** 廣告是否已被判定不可用（例如 Basic Launch） */
  adsDisabled = false;
  /** 測試 / 除錯用事件記錄 */
  log: PlatformEvent[] = [];
  onMuteChange: (muted: boolean) => void = () => {};
  /** 資料模組可用；否則退回 localStorage */
  private dataOk = true;

  private rec(name: string, detail?: string) {
    this.log.push({ name, t: performance.now(), detail });
    if (this.log.length > 300) this.log.shift();
  }

  async init(): Promise<void> {
    if (!wantsPlatform()) return;
    this.rec('load');
    try {
      await Promise.race([
        (async () => {
          await loadScript(SDK_URL);
          const sdk = (window as unknown as { CrazyGames?: { SDK?: CGSdk } }).CrazyGames?.SDK;
          if (!sdk) throw new Error('no sdk');
          await sdk.init();
          this.sdk = sdk;
        })(),
        new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), INIT_TIMEOUT_MS)),
      ]);
    } catch (e) {
      this.rec('init-failed', String((e as Error)?.message ?? e));
      this.sdk = null;
      return;
    }
    const sdk = this.sdk!;
    this.environment = sdk.environment;
    if (sdk.environment !== 'crazygames' && sdk.environment !== 'local') {
      this.rec('env-disabled', sdk.environment);
      this.sdk = null;
      return;
    }
    this.active = true;
    this.rec('init', sdk.environment);
    try {
      this.forcedMute = !!sdk.game.settings?.muteAudio;
      sdk.game.addSettingsChangeListener((s) => {
        this.forcedMute = !!s.muteAudio;
        this.rec('settings', `muteAudio=${this.forcedMute}`);
        this.onMuteChange(this.forcedMute);
      });
    } catch { /* ignore */ }
    try { this.adblock = await sdk.ad.hasAdblock(); } catch { this.adblock = false; }
  }

  /** 平台給的語言（例如 'en-US'、'zh-TW'） */
  get locale(): string | null {
    try { return this.sdk?.user?.systemInfo?.locale ?? null; } catch { return null; }
  }
  /** 平台給的裝置類型：desktop / tablet / mobile */
  get deviceType(): string | null {
    try { return this.sdk?.user?.systemInfo?.device?.type ?? null; } catch { return null; }
  }

  loadingStart() { if (this.active) { this.rec('loadingStart'); try { this.sdk!.game.loadingStart(); } catch { /* */ } } }
  loadingStop() { if (this.active) { this.rec('loadingStop'); try { this.sdk!.game.loadingStop(); } catch { /* */ } } }

  gameplayStart() {
    if (!this.active || this.playing) return;
    this.playing = true;
    this.rec('gameplayStart');
    try { this.sdk!.game.gameplayStart(); } catch { /* */ }
  }
  gameplayStop() {
    if (!this.active || !this.playing) return;
    this.playing = false;
    this.rec('gameplayStop');
    try { this.sdk!.game.gameplayStop(); } catch { /* */ }
  }
  happytime() {
    if (!this.active) return;
    this.rec('happytime');
    try { this.sdk!.game.happytime(); } catch { /* */ }
  }

  /** 激勵廣告是否可以提供（平台啟用、沒有攔截、沒被判定停用） */
  get rewardedAvailable(): boolean {
    return this.active && !this.adblock && !this.adsDisabled;
  }

  /**
   * 請求廣告。onStart 在廣告真正開始時呼叫（此時才靜音）。
   * 回傳 'finished' 或錯誤碼；平台未啟用時回傳 'unavailable'。
   */
  requestAd(type: AdType, onStart: () => void = () => {}): Promise<AdOutcome> {
    if (!this.active) return Promise.resolve('unavailable');
    this.rec(`ad-request:${type}`);
    return new Promise((resolve) => {
      let done = false;
      const finish = (r: AdOutcome) => {
        if (done) return;
        done = true;
        this.rec(`ad-end:${type}`, r);
        if (r === 'adsDisabled' || r === 'adsDisabledBasicLaunch') this.adsDisabled = true;
        if (r === 'adblock') this.adblock = true;
        resolve(r);
      };
      try {
        this.sdk!.ad.requestAd(type, {
          adStarted: () => { this.rec(`ad-start:${type}`); onStart(); },
          adFinished: () => finish('finished'),
          adError: (e) => finish(e?.code || 'other'),
        });
      } catch {
        finish('other');
      }
    });
  }

  // ── 存檔：平台模式用 Data 模組，失敗退回 localStorage ──
  getItem(key: string): string | null {
    if (this.active && this.dataOk) {
      try { return this.sdk!.data.getItem(key); } catch (e) { this.dataFail(e); }
    }
    try { return localStorage.getItem(key); } catch { return null; }
  }
  setItem(key: string, value: string): boolean {
    if (this.active && this.dataOk) {
      try { this.sdk!.data.setItem(key, value); return true; } catch (e) { this.dataFail(e); }
    }
    try { localStorage.setItem(key, value); return true; } catch { return false; }
  }
  removeItem(key: string) {
    if (this.active && this.dataOk) {
      try { this.sdk!.data.removeItem(key); return; } catch (e) { this.dataFail(e); }
    }
    try { localStorage.removeItem(key); } catch { /* */ }
  }
  /** 平台存檔區是否在使用中 */
  get usingCloudSave() { return this.active && this.dataOk; }
  private dataFail(e: unknown) {
    this.dataOk = false;
    this.rec('data-fallback', String((e as { code?: string; message?: string })?.code ?? (e as Error)?.message ?? e));
  }
}

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('script load failed'));
    document.head.appendChild(s);
  });
}

export const platform = new Platform();
(window as unknown as { __platform: Platform }).__platform = platform;
