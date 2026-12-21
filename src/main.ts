// 主迴圈 (requestAnimationFrame + fixed step / clamped dt) 與遊戲流程
import '@fontsource/fusion-pixel-12px-proportional-tc';
import type { GamePhase, SaveData, HuntResult, HitTarget } from './types';
import { buildArena, BUF_W, BUF_H, BG_MARGIN, LAVA_FRAMES } from './art/arena';
import { getSprites } from './art/sprites';
import { PX } from './art/draw';
import { Engine, VIEW_W, VIEW_H, ARENA, setBounds, arenaBounds, camera } from './core/engine';
import { Input } from './core/input';
import { TouchControls } from './core/touch';
import { audio } from './audio/audio';
import { sfx } from './audio/sfx';
import { music } from './audio/music';
import { Player, PLAYER_TUNING } from './core/player';
import { Monster, TrainingDummy } from './core/monster';
import { Hud, habitatRank } from './ui/hud';
import { loadSave, writeSave, resetSave } from './systems/save';
import { craftWeapon, equipWeapon, addMaterials } from './systems/crafting';
import { craftArmor, upgradeArmor, equipArmor, computeLoadout } from './systems/armor';
import { getArmor } from './data/armor';
import { getWeapon } from './data/weapons';
import { MONSTERS, MONSTER_ORDER, getMonster, rollDrops } from './data/monsters';
import { platform, wantsPlatform } from './platform/crazy';
import { initLang, applyStaticText, t } from './i18n';
import { localizeData } from './i18n/data-en';
import { World, worldBands, bandBiome, BIOME_MOB, BIOME_COMMON, type GatherNode, type Outpost } from './world/world';
import { GroundCache, CHUNK, drawObstacle, drawOutpost, drawNode } from './world/art';
import { Minimap, REVEAL } from './world/minimap';
import { MATERIALS } from './data/materials';
import { pixelText } from './art/draw';

/** 激勵廣告最短提供間隔 */
const REWARDED_INTERVAL_MS = 5 * 60 * 1000;

const STEP = 1 / 120;
const MAX_FRAME_DT = 0.1;

/** 開放世界遠征（決鬥測試模式也用同一套世界與鏡頭） */
interface Expedition {
  world: World;
  ground: GroundCache;
  minimap: Minimap;
  monsters: Monster[];
  /** 決鬥測試模式：空曠世界、一隻大型魔物、打倒即結算（沿用鬥技場驗收） */
  duel: boolean;
  startRank: number;
  startTent: Outpost;
  loot: Record<string, number>;
  bigKills: string[];
  mobKills: number;
  gathered: number;
  deepest: number;
  zoneRank: number;
  newly: number | null;
  leftTent: boolean;
  returning: number;
  returnTent: Outpost | null;
  gather: { node: GatherNode; t: number } | null;
  calmTimer: number;
  battleMusic: boolean;
}

/** 測試 / 除錯參數 */
const PARAMS = new URLSearchParams(location.search);
const DUEL_MODE = PARAMS.has('duel');
const FIXED_SEED = PARAMS.get('seed');

/** 大型魔物 / 小怪注意到玩家的距離、放棄追擊的距離 */
const AGGRO = { big: 340, mob: 260 };
const LEASH = { big: 1000, mob: 650 };
const GATHER_TIME = 0.8;
const RETURN_TIME = 1.2;

interface Hunt {
  player: Player;
  monster: Monster | null;
  exp: Expedition | null;
  dummy: TrainingDummy | null;
  rank: number;
  training: boolean;
  time: number;
  ending: { victory: boolean; timer: number } | null;
  result: HuntResult | null;
}

class Game {
  phase: GamePhase = 'CAMP';
  save: SaveData = loadSave();
  engine = new Engine();
  input: Input;
  touch: TouchControls;
  hud: Hud;
  hunt: Hunt | null = null;
  paused = false;
  private ctx: CanvasRenderingContext2D;
  /** 像素緩衝（640×360），世界畫在這裡再放大 */
  private buf: HTMLCanvasElement;
  private bctx: CanvasRenderingContext2D;
  private bgFrames: HTMLCanvasElement[];
  private emberAcc = 0;
  private acc = 0;
  private last = performance.now();
  private clock = 0;

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    this.buf = document.createElement('canvas');
    this.buf.width = BUF_W;
    this.buf.height = BUF_H;
    this.bctx = this.buf.getContext('2d')!;
    getSprites();
    this.bgFrames = buildArena({ cx: ARENA.cx / PX, cy: ARENA.cy / PX, r: ARENA.r / PX });
    this.input = new Input(canvas);
    this.touch = new TouchControls(
      this.input,
      () => { if (this.phase === 'HUNT' && this.hunt && !this.hunt.ending) this.setPaused(true); },
      () => this.checkOrientation(),
    );
    this.hud = new Hud({
      setRank: (r) => this.setRank(r),
      selectMonster: (id) => this.selectMonster(id),
      startHunt: () => this.startHunt(this.save.currentRank),
      startTraining: () => this.startTraining(),
      openForge: () => this.openForge(),
      closeForge: () => this.toCamp(),
      craft: (id) => this.craft(id),
      equip: (id) => this.equip(id),
      craftArmor: (id) => this.armorAction('craft', id),
      upgradeArmor: (id) => this.armorAction('upgrade', id),
      equipArmor: (id) => this.armorAction('equip', id),
      reset: () => {
        this.save = resetSave();
        this.toCamp();
      },
      resultForge: () => this.openForge(),
      resultRetry: () => this.startHunt(this.hunt?.rank ?? this.save.currentRank),
      resultNext: () => {
        // 開放世界：從最深的前哨出發；決鬥測試模式：下一階
        const r = this.hunt?.exp && !this.hunt.exp.duel ? this.save.unlockedRank : (this.hunt?.rank ?? this.save.currentRank) + 1;
        if (r <= this.save.unlockedRank) this.startHunt(r);
      },
      resume: () => this.setPaused(false),
      quit: () => this.quitHunt(),
      watchAdDouble: () => this.watchAdDouble(),
      relocalize: () => this.relocalize(),
    });
    window.addEventListener('keydown', (e) => {
      // 全螢幕時 Esc 會被瀏覽器拿去退出全螢幕，所以另外提供 P
      if ((e.code === 'Escape' || e.code === 'KeyP') && this.phase === 'HUNT' && this.hunt && !this.hunt.ending) this.setPaused(!this.paused);
    });
    window.addEventListener('blur', () => {
      if (this.phase === 'HUNT' && this.hunt && !this.hunt.ending) this.setPaused(true);
    });
    window.addEventListener('resize', () => { this.fit(); this.checkOrientation(); });
    window.addEventListener('orientationchange', () => setTimeout(() => { this.fit(); this.checkOrientation(); }, 150));
    // 全螢幕（支援的瀏覽器會同時鎖定橫向）
    const fsBtn = document.getElementById('btn-fullscreen')!;
    // CrazyGames 規定不得有自製全螢幕按鈕（平台提供）
    if (document.fullscreenEnabled && !platform.active) fsBtn.classList.remove('hidden');
    fsBtn.addEventListener('click', async () => {
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else {
          await document.documentElement.requestFullscreen();
          const so = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
          await so.lock?.('landscape').catch(() => undefined);
        }
      } catch { /* 不支援就略過 */ }
    });
    document.addEventListener('fullscreenchange', () => {
      this.updateFsLabel();
      setTimeout(() => this.fit(), 100);
    });
    this.updateFsLabel();
    // 平台：靜音設定、手機判斷（依 SDK 裝置類型，不用觸控偵測）
    audio.setPlatformMute(platform.forcedMute);
    platform.onMuteChange = (m) => { audio.setPlatformMute(m); this.hud.renderSettings(); };
    if (platform.active && platform.deviceType) this.touch.setEnabled(platform.deviceType === 'mobile' || platform.deviceType === 'tablet');
    this.fit();
    this.toCamp();
    requestAnimationFrame((now) => this.frame(now));
  }

  /** 觸控裝置直拿時改為強制橫向顯示（重新排版） */
  private checkOrientation() {
    this.fit();
  }

  /** 是否把整個畫面轉 90° 顯示（觸控裝置直拿時） */
  rotated = false;

  private fit() {
    const iw = window.innerWidth, ih = window.innerHeight;
    // 手機直拿：不依賴手機自動旋轉，直接把遊戲轉成橫向顯示，玩家把手機橫拿即可
    // 平台上架時已設定橫向、由平台提示旋轉，不自己轉
    this.rotated = !!this.touch?.enabled && ih > iw && !platform.active;
    const W = this.rotated ? ih : iw;
    const H = this.rotated ? iw : ih;
    const app = document.getElementById('app')!;
    app.style.width = `${W}px`;
    app.style.height = `${H}px`;
    app.style.transform = this.rotated ? `translateX(${iw}px) rotate(90deg)` : '';
    document.body.classList.toggle('force-landscape', this.rotated);
    const root = document.documentElement;
    root.style.setProperty('--vw', `${W / 100}px`);
    root.style.setProperty('--vh', `${H / 100}px`);
    root.classList.toggle('short', H <= 520);
    root.classList.toggle('narrow', W <= 760 && H > 520);
    const s = Math.min(W / VIEW_W, H / VIEW_H);
    const wrap = document.getElementById('wrap')!;
    wrap.style.transform = `scale(${s}) translate(-50%, -50%)`;
  }

  private persist() {
    writeSave(this.save);
  }

  // ── 流程 ──
  /** 離開戰鬥時收掉所有持續音 */
  private silenceHunt() {
    sfx.humStop();
    this.hunt?.monster?.silence();
    this.hunt?.exp?.monsters.forEach((m) => m.silence());
  }

  /** 回到營地 / 訓練場時：場地換回鬥技場、鏡頭歸零 */
  private leaveWorld() {
    setBounds(arenaBounds);
    camera.x = camera.y = 0;
    document.getElementById('minimap')!.classList.add('hidden');
  }

  toCamp() {
    platform.gameplayStop();
    this.leaveWorld();
    this.silenceHunt();
    audio.setDuck(1);
    music.play('camp');
    this.phase = 'CAMP';
    this.paused = false;
    this.hunt = null;
    this.engine.reset();
    this.input.enabled = false;
    this.hud.hideAllScreens();
    this.hud.hideBanner();
    this.hud.show('hud', false);
    this.touch.show(false);
    this.hud.renderCamp(this.save);
    this.hud.show('camp', true);
  }

  setRank(r: number) {
    const rank = Math.max(1, Math.min(this.save.unlockedRank, Math.floor(r)));
    this.save = { ...this.save, currentRank: rank };
    this.persist();
    this.hud.renderCamp(this.save);
  }

  /** 點營地的魔物圖：跳到已解鎖範圍內、牠棲息的最深 Rank（決鬥測試模式：改選對戰魔物） */
  selectMonster(id: string) {
    const def = MONSTERS[id];
    if (!def) return;
    const habit = habitatRank(id, this.save.unlockedRank);
    if (habit === null) return;
    this.save = DUEL_MODE ? { ...this.save, selectedMonsterId: id } : { ...this.save, selectedMonsterId: id, currentRank: habit };
    this.persist();
    this.hud.renderCamp(this.save);
  }

  openForge(msg = '', color?: string) {
    platform.gameplayStop();
    this.leaveWorld();
    this.silenceHunt();
    audio.setDuck(1);
    music.play('camp');
    this.phase = 'CAMP';
    this.hunt = null;
    this.engine.reset();
    this.hud.hideAllScreens();
    this.hud.show('hud', false);
    this.touch.show(false);
    this.hud.renderForge(this.save, msg, color);
    this.hud.show('forge', true);
  }

  craft(id: string) {
    const r = craftWeapon(this.save, id);
    if (r.ok) {
      this.save = r.save;
      this.persist();
      this.hud.renderForge(this.save, t('msg.crafted', { name: getWeapon(id).name }));
      sfx.forge();
    } else {
      this.hud.renderForge(this.save, r.reason ?? t('msg.cantCraft'), '#ff8080');
    }
  }

  equip(id: string) {
    this.save = equipWeapon(this.save, id);
    this.persist();
    this.hud.renderForge(this.save, t('msg.equipped', { name: getWeapon(id).name }));
  }

  armorAction(kind: 'craft' | 'upgrade' | 'equip', id: string) {
    const a = getArmor(id);
    if (kind === 'equip') {
      this.save = equipArmor(this.save, id);
      this.persist();
      this.hud.renderForge(this.save, t('msg.equipped', { name: a.name }));
      return;
    }
    const r = kind === 'craft' ? craftArmor(this.save, id) : upgradeArmor(this.save, id);
    if (r.ok) {
      this.save = r.save;
      this.persist();
      const lv = this.save.ownedArmor[id];
      this.hud.renderForge(this.save, kind === 'craft' ? t('msg.crafted', { name: a.name }) : t('msg.upgraded', { name: a.name, lv }));
      sfx.forge();
    } else {
      this.hud.renderForge(this.save, r.reason ?? t('msg.cantDo'), '#ff8080');
    }
  }

  private beginHuntCommon(target: HitTarget | null, rank: number | null) {
    this.phase = 'HUNT';
    this.paused = false;
    this.acc = 0;
    this.engine.reset();
    this.input.clearAll();
    this.input.enabled = true;
    this.hud.hideAllScreens();
    this.hud.show('hud', true);
    this.touch.show(true);
    this.checkOrientation();
    this.hud.setupHunt(target, rank, getWeapon(this.save.equippedWeaponId));
    this.canvas.focus();
    platform.gameplayStart();
  }

  /** 戰鬥音樂：140 BPM，每升 1 Rank +3，上限 180 */
  static battleBpm(rank: number) {
    return Math.min(180, 140 + 3 * (rank - 1));
  }

  /** 出發：從 Rank rank 的營地 / 前哨開始開放世界遠征（?duel=1 時為決鬥測試模式） */
  startHunt(rank: number) {
    rank = Math.max(1, Math.min(this.save.unlockedRank, rank));
    if (this.save.currentRank !== rank) {
      this.save = { ...this.save, currentRank: rank };
      this.persist();
    }
    if (DUEL_MODE) return this.startDuel(rank);
    const seed = FIXED_SEED ? Number(FIXED_SEED) : (Math.random() * 2 ** 31) | 0;
    const world = new World(seed, worldBands(this.save.unlockedRank));
    setBounds(world);
    const tent = world.outposts.find((o) => o.rank === rank) ?? world.outposts[0];
    const player = new Player(getWeapon(this.save.equippedWeaponId), computeLoadout(this.save), tent.x, tent.y + 80);
    const monsters: Monster[] = [];
    for (const b of world.bigs) {
      const m = new Monster(getMonster(b.monsterId), b.rank, b.x, b.y);
      m.aggro = false;
      m.roamRadius = 240;
      monsters.push(m);
    }
    for (const pk of world.packs) {
      for (let i = 0; i < pk.count; i++) {
        const a = (i / pk.count) * Math.PI * 2 + Math.random();
        const m = new Monster(getMonster(BIOME_MOB[pk.biome]), pk.rank, pk.x + Math.cos(a) * 50, pk.y + Math.sin(a) * 50);
        m.aggro = false;
        m.roamRadius = 120;
        m.home = { x: pk.x, y: pk.y };
        monsters.push(m);
      }
    }
    const exp = this.newExpedition(world, monsters, rank, tent, false);
    this.hunt = { player, monster: null, exp, dummy: null, rank, training: false, time: 0, ending: null, result: null };
    this.beginHuntCommon(null, rank);
    this.enterZone(exp, rank, true);
    music.play('camp');
  }

  private newExpedition(world: World, monsters: Monster[], rank: number, tent: Outpost, duel: boolean): Expedition {
    const mm = document.getElementById('minimap') as HTMLCanvasElement;
    mm.classList.toggle('hidden', duel);
    return {
      world, ground: new GroundCache(world), minimap: new Minimap(world, mm), monsters, duel,
      startRank: rank, startTent: tent, loot: {}, bigKills: [], mobKills: 0, gathered: 0,
      deepest: rank, zoneRank: rank, newly: null, leftTent: false, returning: 0, returnTent: null,
      gather: null, calmTimer: 0, battleMusic: false,
    };
  }

  /** 決鬥測試模式：空曠世界中與一隻大型魔物對戰（沿用 M1～M10 的驗收流程） */
  private startDuel(rank: number) {
    const world = new World(1, worldBands(this.save.unlockedRank), { empty: true });
    setBounds(world);
    // 位置與鏡頭和鬥技場版完全相同（鏡頭固定），舊的驗收腳本可直接沿用
    const player = new Player(getWeapon(this.save.equippedWeaponId), computeLoadout(this.save));
    const monster = new Monster(getMonster(this.save.selectedMonsterId), rank);
    const exp = this.newExpedition(world, [monster], rank, world.outposts[0], true);
    this.hunt = { player, monster, exp, dummy: null, rank, training: false, time: 0, ending: null, result: null };
    this.beginHuntCommon(monster, rank);
    this.hud.flashBanner(`${monster.name}　Rank ${rank}`, '#ffb347', 1300);
    music.play('battle', Game.battleBpm(rank));
  }

  startTraining() {
    const player = new Player(getWeapon(this.save.equippedWeaponId), computeLoadout(this.save));
    const dummy = new TrainingDummy();
    this.leaveWorld();
    this.hunt = { player, monster: null, exp: null, dummy, rank: 0, training: true, time: 0, ending: null, result: null };
    this.beginHuntCommon(dummy, null);
    this.hud.flashBanner(t('banner.training'), '#e7ebf1', 1100);
    music.play('battle', 120);
  }

  setPaused(p: boolean) {
    if (this.phase !== 'HUNT') return;
    this.paused = p;
    this.touch.show(!p);
    audio.setDuck(p ? 0.3 : 1);
    if (p) { sfx.humStop(); }
    this.hud.show('pause', p);
    this.updatePauseLabel();
    if (p) platform.gameplayStop();
    if (!p) {
      platform.gameplayStart();
      this.input.clearAll();
      this.last = performance.now();
    }
  }

  quitHunt() {
    if (!this.hunt || this.hunt.training) {
      this.toCamp();
      return;
    }
    // 主動撤退：同撤退結算，無懲罰
    this.paused = false;
    this.hud.show('pause', false);
    if (this.hunt.exp && !this.hunt.exp.duel) {
      this.endExpedition('retreat');
      this.showResult(true);
      return;
    }
    this.finishHunt(false);
    this.showResult(true);
  }

  /** 勝負確定當下就存檔（避免慢動作期間重新整理遺失） */
  private finishHunt(victory: boolean) {
    const h = this.hunt!;
    let drops: Record<string, number> = {};
    let newly: number | null = null;
    if (victory && h.monster) {
      drops = rollDrops(h.monster.def, h.rank);
      this.save = addMaterials(this.save, drops);
      if (h.rank >= this.save.unlockedRank) {
        newly = h.rank + 1;
        this.save = { ...this.save, unlockedRank: newly };
      }
      this.persist();
    }
    h.result = { victory, rank: h.rank, monsterId: h.monster?.def.id ?? '', training: false, drops, newlyUnlockedRank: newly, timeSec: h.time };
  }

  private updatePauseLabel() {
    const quit = document.getElementById('pause-quit')!;
    quit.textContent = this.hunt?.training ? t('pause.quitTraining') : this.hunt?.exp && !this.hunt.exp.duel ? t('pause.quitExp') : t('pause.quit');
  }
  private updateFsLabel() {
    document.getElementById('btn-fullscreen')!.textContent = document.fullscreenElement ? t('btn.exitFullscreen') : t('btn.fullscreen');
  }

  /** 上次「提供」激勵廣告的時間（不是看完的時間） */
  private lastRewardedOffer = -Infinity;
  /** 結算畫面目前的廣告狀態 */
  private resultAd: 'none' | 'offer' | 'doubled' | 'failed' | 'adblock' = 'none';
  private adBusy = false;

  /** 擋住畫面直到廣告結束 */
  private blockUi(on: boolean) {
    let el = document.getElementById('ad-block');
    if (on && !el) {
      el = document.createElement('div');
      el.id = 'ad-block';
      document.getElementById('wrap')!.appendChild(el);
    } else if (!on && el) el.remove();
  }

  /** 請求廣告：真正開始播放才靜音，結束 / 錯誤時恢復 */
  private async playAd(type: 'midgame' | 'rewarded') {
    this.adBusy = true;
    this.blockUi(true);
    const r = await platform.requestAd(type, () => audio.setAdMute(true));
    audio.setAdMute(false);
    this.blockUi(false);
    this.adBusy = false;
    return r;
  }

  /** 討伐結束 → （可能的插頁廣告）→ 結算畫面 */
  /** manualRetreat：從暫停選單撤退（屬於導航操作，不插播廣告） */
  private showResult(manualRetreat = false) {
    const h = this.hunt!;
    if (this.phase === 'RESULT') return;
    this.phase = 'RESULT';
    platform.gameplayStop();
    this.touch.show(false);
    this.input.enabled = false;
    this.hud.hideBanner();
    this.silenceHunt();
    const res = h.result!;
    // 兩關之間：激勵廣告與插頁廣告二選一
    const now = performance.now();
    let ad: typeof this.resultAd = 'none';
    if (res.victory && platform.active) {
      if (platform.adblock) ad = 'adblock';
      else if (platform.rewardedAvailable && now - this.lastRewardedOffer >= REWARDED_INTERVAL_MS && Object.keys(res.drops).length) {
        ad = 'offer';
        this.lastRewardedOffer = now;
      }
    }
    this.resultAd = ad;
    if (res.newlyUnlockedRank && MONSTER_ORDER.some((id) => MONSTERS[id].unlockRank === res.newlyUnlockedRank)) platform.happytime();
    const reveal = () => {
      if (this.phase !== 'RESULT' || this.hunt !== h) return;
      this.hud.renderResult(res, this.save.unlockedRank, this.resultAd);
      audio.setDuck(1);
      music.stop();
      if (res.victory) sfx.victory(); else sfx.retreat();
      if (res.newlyUnlockedRank) sfx.unlock();
      setTimeout(() => { if (this.phase === 'RESULT') music.play('camp'); }, 2200);
      this.hud.show('result', true);
    };
    if (ad !== 'offer' && platform.active && !platform.adsDisabled && !manualRetreat) {
      music.stop();
      void this.playAd('midgame').then(reveal);
    } else reveal();
  }

  /** 結算畫面：看激勵廣告把本場掉落再發一次 */
  async watchAdDouble() {
    const h = this.hunt;
    if (!h?.result || this.phase !== 'RESULT' || this.resultAd !== 'offer' || this.adBusy) return;
    (document.getElementById('res-ad') as HTMLButtonElement).disabled = true;
    music.stop();
    const r = await this.playAd('rewarded');
    if (this.phase !== 'RESULT' || this.hunt !== h) return;
    if (r === 'finished') {
      this.save = addMaterials(this.save, h.result.drops);
      this.persist();
      this.resultAd = 'doubled';
      this.hud.renderResult(h.result, this.save.unlockedRank, 'doubled');
      this.hud.flashBanner(t('ad.doubled'), '#ffd23f', 1600);
      sfx.unlock();
    } else {
      this.resultAd = r === 'adblock' ? 'adblock' : platform.adsDisabled ? 'none' : 'failed';
      this.hud.renderResult(h.result, this.save.unlockedRank, this.resultAd);
    }
    music.play('camp');
  }

  /** 切換語言：重畫目前畫面 */
  relocalize() {
    this.updateFsLabel();
    this.updatePauseLabel();
    if (this.phase === 'CAMP') {
      if (!document.getElementById('forge')!.classList.contains('hidden')) this.hud.renderForge(this.save);
      else this.hud.renderCamp(this.save);
    } else if (this.phase === 'RESULT' && this.hunt?.result) {
      this.hud.renderResult(this.hunt.result, this.save.unlockedRank, this.resultAd);
    } else if (this.phase === 'HUNT' && this.hunt) {
      const target = this.hunt.monster ?? this.hunt.dummy!;
      this.hud.setupHunt(target, this.hunt.training ? null : this.hunt.rank, getWeapon(this.save.equippedWeaponId));
    }
  }

  // ── 模擬 ──
  private step(dt: number) {
    if (this.hunt!.exp) return this.stepWorld(dt);
    const h = this.hunt!;
    const { player, monster, dummy } = h;
    if (!h.ending) h.time += dt;
    const targets: HitTarget[] = monster ? [monster] : dummy ? [dummy] : [];
    player.update(dt, this.input, this.engine, targets);
    monster?.update(dt, player, this.engine);
    dummy?.update(dt);

    // 身體碰撞：翻滾可穿過魔物；其餘時間把玩家推開
    const body = monster && monster.hp > 0 ? monster : dummy;
    if (body && player.state !== 'DODGE') {
      const dx = player.pos.x - body.pos.x;
      const dy = player.pos.y - body.pos.y;
      const d = Math.hypot(dx, dy) || 0.001;
      const min = body.radius + player.radius;
      if (d < min) {
        player.pos.x = body.pos.x + (dx / d) * min;
        player.pos.y = body.pos.y + (dy / d) * min;
      }
    }

    this.emberAcc += dt;
    while (this.emberAcc > 0.06) { this.emberAcc -= 0.06; this.engine.ember(); }
    this.engine.update(dt);
    this.input.endStep();

    if (!h.ending && !h.training) {
      if (monster && monster.hp <= 0) {
        h.ending = { victory: true, timer: 1.8 };
        this.finishHunt(true);
        sfx.humStop();
        sfx.death(monster.def.id);
        this.engine.hitstop(160);
        this.engine.shake(16, 0.5);
        this.engine.sparks(monster.pos.x, monster.pos.y, 0, 30);
        this.engine.sparks(monster.pos.x, monster.pos.y, Math.PI, 30);
        this.hud.flashBanner(t('banner.win'), '#ffd23f', 1700);
      } else if (player.dead) {
        h.ending = { victory: false, timer: 1.8 };
        this.finishHunt(false);
        this.silenceHunt();
        this.hud.flashBanner(t('banner.lose'), '#c9d1dc', 1700);
      }
    }
    if (h.ending) {
      h.ending.timer -= dt;
      if (h.ending.timer <= 0) this.showResult();
    }
  }


  // ── 開放世界 ──
  private stepWorld(dt: number) {
    const h = this.hunt!;
    const e = h.exp!;
    const p = h.player;
    if (!h.ending) h.time += dt;
    // 附近的目標（玩家攻擊與自動瞄準用）
    const near: Monster[] = [];
    for (const m of e.monsters) {
      if (m.hp > 0 && Math.hypot(m.pos.x - p.pos.x, m.pos.y - p.pos.y) < 560) near.push(m);
    }
    p.update(dt, this.input, this.engine, near);
    for (const m of e.monsters) {
      if (m.hp <= 0) {
        if (!m.deathHandled) this.onMonsterDeath(m);
        m.deadTime += dt;
        continue;
      }
      const d = Math.hypot(m.pos.x - p.pos.x, m.pos.y - p.pos.y);
      if (!m.aggro && d > 1700) continue; // 遠處的魔物凍結，省效能
      if (!m.aggro) {
        m.roam(dt);
        if (!p.dead && !h.ending && (d < (m.isMob ? AGGRO.mob : AGGRO.big) || m.hp < m.maxHp)) m.wake();
      } else {
        m.update(dt, p, this.engine);
        if (!e.duel && (d > (m.isMob ? LEASH.mob : LEASH.big) || p.dead)) m.calm();
      }
      if (!m.isMob && d < REVEAL) {
        m.seen = true;
        m.lastSeen = { x: m.pos.x, y: m.pos.y };
      }
      // 身體碰撞：翻滾可穿過；其餘時間把玩家推開
      if (p.state !== 'DODGE' && d < m.radius + p.radius) {
        const dd = d || 0.001;
        p.pos.x = m.pos.x + ((p.pos.x - m.pos.x) / dd) * (m.radius + p.radius);
        p.pos.y = m.pos.y + ((p.pos.y - m.pos.y) / dd) * (m.radius + p.radius);
      }
    }
    this.emberAcc += dt;
    while (this.emberAcc > 0.06) {
      this.emberAcc -= 0.06;
      if (e.world.biomeAt(p.pos.x, p.pos.y) === 'lava') this.engine.ember();
    }
    this.engine.update(dt);
    this.input.endStep();

    if (e.duel) {
      const monster = h.monster!;
      if (!h.ending) {
        if (monster.hp <= 0) {
          h.ending = { victory: true, timer: 1.8 };
          this.finishHunt(true);
          sfx.humStop();
          this.hud.flashBanner(t('banner.win'), '#ffd23f', 1700);
        } else if (p.dead) {
          h.ending = { victory: false, timer: 1.8 };
          this.finishHunt(false);
          this.silenceHunt();
          this.hud.flashBanner(t('banner.lose'), '#c9d1dc', 1700);
        }
      }
    } else if (!h.ending) {
      this.updateZone(e, p);
      this.updateGather(e, p, dt);
      this.updateFocus(e, p, dt);
      if (this.updateReturn(e, p, dt)) return;
      if (p.dead) {
        h.ending = { victory: false, timer: 1.8 };
        this.endExpedition('faint');
        this.silenceHunt();
        this.hud.flashBanner(t('banner.lose'), '#c9d1dc', 1700);
      }
    }
    if (h.ending) {
      h.ending.timer -= dt;
      if (h.ending.timer <= 0) this.showResult();
    }
  }

  /** 魔物倒下：掉落直接進背包（立刻存檔）；大型魔物會解鎖更深的前哨 */
  private onMonsterDeath(m: Monster) {
    const h = this.hunt!;
    const e = h.exp!;
    m.deathHandled = true;
    m.silence();
    if (e.duel) {
      // 決鬥模式沿用 finishHunt 的結算；這裡只做演出
      sfx.death(m.def.id);
      this.engine.hitstop(160);
      this.engine.shake(16, 0.5);
      this.engine.sparks(m.pos.x, m.pos.y, 0, 30);
      this.engine.sparks(m.pos.x, m.pos.y, Math.PI, 30);
      return;
    }
    const drops = rollDrops(m.def, m.rank);
    this.addLoot(drops, m.pos.x, m.pos.y - 40);
    if (m.isMob) {
      e.mobKills++;
      this.engine.sparks(m.pos.x, m.pos.y, -Math.PI / 2, 10);
      this.engine.puff(m.pos.x, m.pos.y, 8, '#8a7a70', 120);
      return;
    }
    e.bigKills.push(m.def.id);
    sfx.humStop();
    sfx.death(m.def.id);
    this.engine.hitstop(160);
    this.engine.shake(16, 0.5);
    this.engine.sparks(m.pos.x, m.pos.y, 0, 30);
    this.engine.sparks(m.pos.x, m.pos.y, Math.PI, 30);
    let text = t('banner.bigKill', { name: m.name });
    if (m.rank >= this.save.unlockedRank) {
      const n = m.rank + 1;
      this.save = { ...this.save, unlockedRank: n };
      e.newly = Math.max(e.newly ?? 0, n);
      this.persist();
      text += `\n${t('banner.unlockOutpost', { n })}`;
      platform.happytime();
      setTimeout(() => sfx.unlock(), 500);
    }
    this.hud.flashBanner(text, '#ffd23f', 2200);
    this.importantBannerUntil = performance.now() + 2200;
  }
  /** 討伐 / 解鎖橫幅顯示期間，區域橫幅不覆蓋它 */
  private importantBannerUntil = 0;

  private addLoot(drops: Record<string, number>, x: number, y: number) {
    const e = this.hunt!.exp!;
    let i = 0;
    for (const [id, n] of Object.entries(drops)) {
      if (!n) continue;
      e.loot[id] = (e.loot[id] ?? 0) + n;
      this.engine.label(x, y - i * 30, t('fx.loot', { n, name: MATERIALS[id]?.name ?? id }), '#ffd23f');
      i++;
    }
    if (i) {
      this.save = addMaterials(this.save, drops);
      this.persist();
    }
  }

  /** 跨過 Rank 環帶：提示目前的難度與地形 */
  private updateZone(e: Expedition, p: Player) {
    const r = e.world.rankAt(p.pos.x, p.pos.y);
    e.minimap.reveal(p.pos);
    if (r === e.zoneRank) return;
    this.enterZone(e, r, false);
  }
  private enterZone(e: Expedition, r: number, first: boolean) {
    e.zoneRank = r;
    e.deepest = Math.max(e.deepest, r);
    const biome = bandBiome(r);
    const col = biome === 'lava' ? '#ff9a4a' : biome === 'thunder' ? '#ffe14a' : '#8cc4f4';
    if (!this.hunt?.monster) this.hud.setZone(r, t(`biome.${biome}`));
    if (performance.now() < this.importantBannerUntil) return;
    this.hud.flashBanner(t('banner.zone', { r, biome: t(`biome.${biome}`) }), col, first ? 1500 : 1200);
  }

  /** 採集：站在採集點上 0.8 秒 */
  private updateGather(e: Expedition, p: Player, dt: number) {
    let best: GatherNode | null = null;
    let bd = 52;
    for (const nd of e.world.nodes) {
      if (nd.taken) continue;
      const d = Math.hypot(nd.x - p.pos.x, nd.y - p.pos.y);
      if (d < bd) { bd = d; best = nd; }
    }
    if (!best || p.state === 'DODGE' || p.dead) { e.gather = null; return; }
    if (e.gather?.node !== best) e.gather = { node: best, t: 0 };
    e.gather.t += dt;
    if (e.gather.t < GATHER_TIME) return;
    best.taken = true;
    e.gather = null;
    e.gathered++;
    if (best.kind === 'herb') {
      if (p.potions < PLAYER_TUNING.potions) {
        p.potions++;
        this.engine.label(best.x, best.y - 40, t('fx.potion'), '#9fff9a');
      } else {
        p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.3);
        this.engine.label(best.x, best.y - 40, t('fx.heal'), '#9fff9a');
      }
      sfx.potion();
    } else {
      const id = BIOME_COMMON[best.biome];
      this.addLoot({ [id]: 1 + Math.floor((best.rank - 1) / 2) }, best.x, best.y - 40);
      sfx.click();
    }
  }

  /** 鎖定最近、正在戰鬥的大型魔物：顯示血條、切換戰鬥音樂 */
  private updateFocus(e: Expedition, p: Player, dt: number) {
    const h = this.hunt!;
    let focus: Monster | null = null;
    let bd = 1100;
    for (const m of e.monsters) {
      if (m.isMob || m.hp <= 0 || !m.aggro) continue;
      const d = Math.hypot(m.pos.x - p.pos.x, m.pos.y - p.pos.y);
      if (d < bd) { bd = d; focus = m; }
    }
    if (focus !== h.monster) {
      h.monster = focus;
      if (focus) this.hud.setupHunt(focus, focus.rank, getWeapon(this.save.equippedWeaponId));
      else this.hud.setZone(e.zoneRank, t(`biome.${bandBiome(e.zoneRank)}`));
    }
    if (focus) {
      e.calmTimer = 0;
      if (!e.battleMusic) { e.battleMusic = true; music.play('battle', Game.battleBpm(focus.rank)); }
    } else if (e.battleMusic) {
      e.calmTimer += dt;
      if (e.calmTimer > 3) { e.battleMusic = false; music.play('camp'); }
    }
  }

  /** 走進任何營地 / 前哨帳篷並停留 1.2 秒：平安返回營地 */
  private updateReturn(e: Expedition, p: Player, dt: number): boolean {
    if (!e.leftTent && Math.hypot(p.pos.x - e.startTent.x, p.pos.y - e.startTent.y) > 260) e.leftTent = true;
    let tent: Outpost | null = null;
    for (const o of e.world.outposts) {
      if (Math.hypot(o.x - p.pos.x, o.y - (p.pos.y - 30)) < 95) { tent = o; break; }
    }
    if (!tent || !e.leftTent || p.dead || p.state === 'DODGE') {
      e.returning = 0;
      e.returnTent = null;
      return false;
    }
    e.returnTent = tent;
    e.returning += dt;
    if (e.returning < RETURN_TIME) return false;
    this.endExpedition('return');
    this.showResult();
    return true;
  }

  /** 結束遠征：素材都已在拿到時存檔，這裡只整理摘要 */
  private endExpedition(end: 'return' | 'retreat' | 'faint') {
    const h = this.hunt!;
    const e = h.exp!;
    h.result = {
      victory: end !== 'faint',
      rank: e.startRank,
      monsterId: e.bigKills[e.bigKills.length - 1] ?? '',
      training: false,
      drops: { ...e.loot },
      newlyUnlockedRank: e.newly,
      timeSec: h.time,
      expedition: { end, deepestRank: e.deepest, bigKills: [...e.bigKills], mobKills: e.mobKills, gathered: e.gathered },
    };
  }

  private frame(now: number) {
    const realDt = Math.min(MAX_FRAME_DT, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    this.clock += realDt;

    if (this.phase === 'HUNT' && this.hunt && !this.paused) {
      this.engine.updateReal(realDt);
      if (this.engine.frozen) {
        this.acc = 0; // 頓幀：凍結模擬
      } else {
        // 結算慢動作
        const scale = this.hunt.ending && this.hunt.ending.timer > 1.0 ? 0.35 : 1;
        this.acc += realDt * scale;
        let n = 0;
        while (this.acc >= STEP && n < 16 && this.phase === 'HUNT') {
          this.step(STEP);
          this.acc -= STEP;
          n++;
        }
      }
      if (this.hunt) {
        const h = this.hunt;
        this.touch.setPotions(h.player.potions);
        this.hud.updateHunt(h.player, h.monster ?? h.dummy, h.dummy ? { total: h.dummy.totalDamage, last: h.dummy.lastHit, stun: h.dummy.stun } : undefined);
        if (h.exp && !h.exp.duel) {
          const e = h.exp;
          e.minimap.draw(h.player.pos, h.player.facing, e.monsters, now);
        }
      }
    } else if (this.phase !== 'HUNT') {
      // 營地背景也有火星飄動
      this.emberAcc += realDt;
      while (this.emberAcc > 0.06) { this.emberAcc -= 0.06; this.engine.ember(); }
      this.engine.update(realDt);
    }
    this.render();
    requestAnimationFrame((t) => this.frame(t));
  }

  private render() {
    const ctx = this.ctx;
    const b = this.bctx;
    const sx = Math.round(this.engine.shakeX / PX);
    const sy = Math.round(this.engine.shakeY / PX);
    const h = this.hunt;
    if (h?.exp) {
      this.renderWorld(h, h.exp, sx, sy);
    } else {
      camera.x = camera.y = 0;
      // 1) 像素緩衝：背景（調色盤循環岩漿）
      b.setTransform(1, 0, 0, 1, 0, 0);
      b.imageSmoothingEnabled = false;
      const frame = this.bgFrames[Math.floor(this.clock * 6) % LAVA_FRAMES];
      b.drawImage(frame, -BG_MARGIN + sx, -BG_MARGIN + sy);
      // 2) 世界座標（縮半）
      b.setTransform(1 / PX, 0, 0, 1 / PX, sx, sy);
      if (h) {
        this.engine.drawBelow(b);
        h.monster?.drawTelegraph(b);
        h.player.drawGround(b, this.clock);
        const drawables: { y: number; draw: () => void }[] = [];
        if (h.monster) drawables.push({ y: h.monster.pos.y, draw: () => h.monster!.draw(b, this.clock) });
        if (h.dummy) drawables.push({ y: h.dummy.pos.y, draw: () => h.dummy!.draw(b, this.clock) });
        drawables.push({ y: h.player.pos.y, draw: () => h.player.draw(b, this.clock) });
        drawables.sort((p, q) => p.y - q.y).forEach((d) => d.draw());
      }
      this.engine.drawAbove(b);
    }
    // 3) 最近鄰放大到主畫布
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.buf, 0, 0, VIEW_W, VIEW_H);
    // 4) 全解析度文字層
    ctx.setTransform(1, 0, 0, 1, sx * PX - camera.x, sy * PX - camera.y);
    if (h?.exp) {
      for (const m of h.exp.monsters) if (this.inView(m.pos.x, m.pos.y, 200)) m.drawOverlay(ctx, this.clock);
      this.drawPrompts(ctx, h, h.exp);
    } else if (h) h.monster?.drawOverlay(ctx, this.clock);
    this.engine.drawTexts(ctx);
  }

  private inView(x: number, y: number, margin: number) {
    return x > camera.x - margin && x < camera.x + VIEW_W + margin && y > camera.y - margin && y < camera.y + VIEW_H + margin;
  }

  /** 開放世界：鏡頭跟隨玩家；分塊地表 → 預警 → 依 y 排序的障礙物 / 帳篷 / 採集點 / 魔物 / 玩家 */
  private renderWorld(h: Hunt, e: Expedition, sx: number, sy: number) {
    const b = this.bctx;
    const p = h.player;
    // 鏡頭對齊緩衝像素，避免像素抖動（決鬥測試模式固定在原點，與鬥技場版座標一致）
    camera.x = e.duel ? 0 : Math.round((p.pos.x - VIEW_W / 2) / PX) * PX;
    camera.y = e.duel ? 0 : Math.round((p.pos.y - VIEW_H / 2 - 20) / PX) * PX;
    b.setTransform(1, 0, 0, 1, 0, 0);
    b.imageSmoothingEnabled = false;
    b.fillStyle = '#0a0810';
    b.fillRect(0, 0, BUF_W, BUF_H);
    const cx0 = Math.floor((camera.x - PX * 8) / CHUNK), cx1 = Math.floor((camera.x + VIEW_W + PX * 8) / CHUNK);
    const cy0 = Math.floor((camera.y - PX * 8) / CHUNK), cy1 = Math.floor((camera.y + VIEW_H + PX * 8) / CHUNK);
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cy = cy0; cy <= cy1; cy++) {
        b.drawImage(e.ground.get(cx, cy), (cx * CHUNK - camera.x) / PX + sx, (cy * CHUNK - camera.y) / PX + sy);
      }
    }
    b.setTransform(1 / PX, 0, 0, 1 / PX, sx - camera.x / PX, sy - camera.y / PX);
    this.engine.drawBelow(b);
    const vis = e.monsters.filter((m) => this.inView(m.pos.x, m.pos.y, 700) && (m.hp > 0 || m.deadTime < 6));
    for (const m of vis) m.drawTelegraph(b);
    // 採集 / 返回進度圈
    const ring = (x: number, y: number, r: number, k: number, col: string) => {
      b.strokeStyle = '#1a1222';
      b.lineWidth = 8;
      b.beginPath(); b.arc(x, y, r, 0, Math.PI * 2); b.stroke();
      b.strokeStyle = col;
      b.lineWidth = 4;
      b.beginPath(); b.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k); b.stroke();
    };
    if (e.gather) ring(e.gather.node.x, e.gather.node.y, 30, e.gather.t / GATHER_TIME, '#9fff9a');
    if (e.returnTent) ring(e.returnTent.x, e.returnTent.y + 10, 70, e.returning / RETURN_TIME, '#ffd23f');
    p.drawGround(b, this.clock);
    const drawables: { y: number; draw: () => void }[] = [];
    for (const o of e.world.obstaclesIn(camera.x - 200, camera.y - 100, camera.x + VIEW_W + 200, camera.y + VIEW_H + 260)) {
      if (!o.flat) drawables.push({ y: o.y, draw: () => drawObstacle(b, o) });
    }
    for (const o of e.world.outposts) if (this.inView(o.x, o.y, 120)) drawables.push({ y: o.y, draw: () => drawOutpost(b, o) });
    for (const nd of e.world.nodes) if (!nd.taken && this.inView(nd.x, nd.y, 60)) drawables.push({ y: nd.y - 20, draw: () => drawNode(b, nd, this.clock) });
    for (const m of vis) drawables.push({ y: m.hp > 0 ? m.pos.y : m.pos.y - 40, draw: () => m.draw(b, this.clock) });
    drawables.push({ y: p.pos.y, draw: () => p.draw(b, this.clock) });
    drawables.sort((q, r) => q.y - r.y).forEach((d) => d.draw());
    this.engine.drawAbove(b);
  }

  /** 採集 / 返回營地的文字提示（全解析度層、世界座標） */
  private drawPrompts(ctx: CanvasRenderingContext2D, h: Hunt, e: Expedition) {
    if (e.duel) return;
    const p = h.player;
    if (e.gather) pixelText(ctx, t('prompt.gather'), e.gather.node.x, e.gather.node.y - 52, 24, '#9fff9a');
    if (e.returnTent) pixelText(ctx, t('prompt.return'), e.returnTent.x, e.returnTent.y - 96, 28, '#ffd23f');
    // 剛出發時提示怎麼回營地
    if (!e.leftTent && h.time < 8) pixelText(ctx, t('hint.return'), e.startTent.x, e.startTent.y - 96, 22, '#c9d1dc');
    void p;
  }
}

async function boot() {
  localizeData();
  // CrazyGames：先初始化 SDK（其他網域直接略過），再決定語言、讀存檔
  let loading: HTMLDivElement | null = null;
  if (wantsPlatform()) {
    loading = document.createElement('div');
    loading.id = 'boot';
    loading.style.cssText = 'position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:#140c0a;color:#c9d1dc;font:20px "Fusion Pixel 12px Proportional TC",monospace;z-index:99';
    loading.textContent = 'Loading…';
    document.body.appendChild(loading);
  }
  await platform.init();
  platform.loadingStart();
  initLang(platform.locale);
  applyStaticText();
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  canvas.tabIndex = 0;
  const game = new Game(canvas);
  // 供除錯 / 自動化驗收使用
  (window as unknown as { __mh: Game }).__mh = game;
  loading?.remove();
  platform.loadingStop();
}
void boot();
