// 主迴圈 (requestAnimationFrame + fixed step / clamped dt) 與遊戲流程
import '@fontsource/fusion-pixel-12px-proportional-tc';
import type { GamePhase, SaveData, HuntResult, HitTarget } from './types';
import { buildArena, BUF_W, BUF_H, BG_MARGIN, LAVA_FRAMES } from './art/arena';
import { getSprites } from './art/sprites';
import { PX } from './art/draw';
import { Engine, VIEW_W, VIEW_H, ARENA } from './core/engine';
import { Input } from './core/input';
import { TouchControls } from './core/touch';
import { audio } from './audio/audio';
import { sfx } from './audio/sfx';
import { music } from './audio/music';
import { Player } from './core/player';
import { Monster, TrainingDummy } from './core/monster';
import { Hud } from './ui/hud';
import { loadSave, writeSave, resetSave } from './systems/save';
import { craftWeapon, equipWeapon, addMaterials } from './systems/crafting';
import { craftArmor, upgradeArmor, equipArmor, computeLoadout } from './systems/armor';
import { getArmor } from './data/armor';
import { getWeapon } from './data/weapons';
import { MONSTERS, MONSTER_ORDER, getMonster, rollDrops } from './data/monsters';
import { platform, wantsPlatform } from './platform/crazy';
import { initLang, applyStaticText, t } from './i18n';
import { localizeData } from './i18n/data-en';

/** 激勵廣告最短提供間隔 */
const REWARDED_INTERVAL_MS = 5 * 60 * 1000;

const STEP = 1 / 120;
const MAX_FRAME_DT = 0.1;

interface Hunt {
  player: Player;
  monster: Monster | null;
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
        const r = (this.hunt?.rank ?? this.save.currentRank) + 1;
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
  }

  toCamp() {
    platform.gameplayStop();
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

  selectMonster(id: string) {
    const def = MONSTERS[id];
    if (!def || def.unlockRank > this.save.unlockedRank) return;
    this.save = { ...this.save, selectedMonsterId: id };
    this.persist();
    this.hud.renderCamp(this.save);
  }

  openForge(msg = '', color?: string) {
    platform.gameplayStop();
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

  private beginHuntCommon(target: HitTarget, rank: number | null) {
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

  startHunt(rank: number) {
    rank = Math.max(1, Math.min(this.save.unlockedRank, rank));
    if (this.save.currentRank !== rank) {
      this.save = { ...this.save, currentRank: rank };
      this.persist();
    }
    const player = new Player(getWeapon(this.save.equippedWeaponId), computeLoadout(this.save));
    const monster = new Monster(getMonster(this.save.selectedMonsterId), rank);
    this.hunt = { player, monster, dummy: null, rank, training: false, time: 0, ending: null, result: null };
    this.beginHuntCommon(monster, rank);
    this.hud.flashBanner(`${monster.name}　Rank ${rank}`, '#ffb347', 1300);
    music.play('battle', Game.battleBpm(rank));
  }

  startTraining() {
    const player = new Player(getWeapon(this.save.equippedWeaponId), computeLoadout(this.save));
    const dummy = new TrainingDummy();
    this.hunt = { player, monster: null, dummy, rank: 0, training: true, time: 0, ending: null, result: null };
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
    quit.textContent = this.hunt?.training ? t('pause.quitTraining') : t('pause.quit');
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
        this.hud.updateHunt(h.player, (h.monster ?? h.dummy)!, h.dummy ? { total: h.dummy.totalDamage, last: h.dummy.lastHit, stun: h.dummy.stun } : undefined);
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
    // 1) 像素緩衝：背景（調色盤循環岩漿）
    b.setTransform(1, 0, 0, 1, 0, 0);
    b.imageSmoothingEnabled = false;
    const frame = this.bgFrames[Math.floor(this.clock * 6) % LAVA_FRAMES];
    b.drawImage(frame, -BG_MARGIN + sx, -BG_MARGIN + sy);
    // 2) 世界座標（縮半）
    b.setTransform(1 / PX, 0, 0, 1 / PX, sx, sy);
    const h = this.hunt;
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
    // 3) 最近鄰放大到主畫布
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.buf, 0, 0, VIEW_W, VIEW_H);
    // 4) 全解析度文字層
    ctx.setTransform(1, 0, 0, 1, sx * PX, sy * PX);
    if (h) h.monster?.drawOverlay(ctx, this.clock);
    this.engine.drawTexts(ctx);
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
