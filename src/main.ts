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
import { MONSTERS, getMonster, rollDrops } from './data/monsters';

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
    });
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' && this.phase === 'HUNT' && this.hunt && !this.hunt.ending) this.setPaused(!this.paused);
    });
    window.addEventListener('blur', () => {
      if (this.phase === 'HUNT' && this.hunt && !this.hunt.ending) this.setPaused(true);
    });
    window.addEventListener('resize', () => { this.fit(); this.checkOrientation(); });
    window.addEventListener('orientationchange', () => setTimeout(() => { this.fit(); this.checkOrientation(); }, 150));
    // 全螢幕（支援的瀏覽器會同時鎖定橫向）
    const fsBtn = document.getElementById('btn-fullscreen')!;
    if (document.fullscreenEnabled) fsBtn.classList.remove('hidden');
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
      fsBtn.textContent = document.fullscreenElement ? '離開全螢幕' : '全螢幕';
      setTimeout(() => this.fit(), 100);
    });
    this.fit();
    this.toCamp();
    requestAnimationFrame((t) => this.frame(t));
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
    this.rotated = !!this.touch?.enabled && ih > iw;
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
      this.hud.renderForge(this.save, `鍛造完成：${getWeapon(id).name}（已自動裝備）`);
      sfx.forge();
    } else {
      this.hud.renderForge(this.save, r.reason ?? '無法鍛造', '#ff8080');
    }
  }

  equip(id: string) {
    this.save = equipWeapon(this.save, id);
    this.persist();
    this.hud.renderForge(this.save, `已裝備：${getWeapon(id).name}`);
  }

  armorAction(kind: 'craft' | 'upgrade' | 'equip', id: string) {
    const a = getArmor(id);
    if (kind === 'equip') {
      this.save = equipArmor(this.save, id);
      this.persist();
      this.hud.renderForge(this.save, `已裝備：${a.name}`);
      return;
    }
    const r = kind === 'craft' ? craftArmor(this.save, id) : upgradeArmor(this.save, id);
    if (r.ok) {
      this.save = r.save;
      this.persist();
      const lv = this.save.ownedArmor[id];
      this.hud.renderForge(this.save, kind === 'craft' ? `鍛造完成：${a.name}（已自動裝備）` : `強化完成：${a.name} +${lv}`);
      sfx.forge();
    } else {
      this.hud.renderForge(this.save, r.reason ?? '無法完成', '#ff8080');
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
    this.hud.flashBanner('木樁訓練場', '#e7ebf1', 1100);
    music.play('battle', 120);
  }

  setPaused(p: boolean) {
    if (this.phase !== 'HUNT') return;
    this.paused = p;
    this.touch.show(!p);
    audio.setDuck(p ? 0.3 : 1);
    if (p) { sfx.humStop(); }
    this.hud.show('pause', p);
    const quit = document.getElementById('pause-quit')!;
    quit.textContent = this.hunt?.training ? '返回營地' : '撤退回營地';
    if (!p) {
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
    this.showResult();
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

  private showResult() {
    const h = this.hunt!;
    this.phase = 'RESULT';
    this.touch.show(false);
    this.input.enabled = false;
    this.hud.hideBanner();
    this.hud.renderResult(h.result!, this.save.unlockedRank);
    this.silenceHunt();
    audio.setDuck(1);
    music.stop();
    if (h.result!.victory) sfx.victory(); else sfx.retreat();
    if (h.result!.newlyUnlockedRank) sfx.unlock();
    setTimeout(() => { if (this.phase === 'RESULT') music.play('camp'); }, 2200);
    this.hud.show('result', true);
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
        this.hud.flashBanner('討伐成功！', '#ffd23f', 1700);
      } else if (player.dead) {
        h.ending = { victory: false, timer: 1.8 };
        this.finishHunt(false);
        this.silenceHunt();
        this.hud.flashBanner('力盡…撤退', '#c9d1dc', 1700);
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

const canvas = document.getElementById('game') as HTMLCanvasElement;
canvas.tabIndex = 0;
const game = new Game(canvas);
// 供除錯 / 自動化驗收使用
(window as unknown as { __mh: Game }).__mh = game;
