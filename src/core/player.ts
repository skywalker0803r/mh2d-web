// 玩家狀態機、移動、蓄力大劍、翻滾無敵幀
import { t as tr } from '../i18n';
import type { PlayerState, Vec2, WeaponDef, HitTarget, Loadout } from '../types';
import { Engine, ARENA, clampToArena, angleDiff, len, hexA } from './engine';
import { getSprites, getHunterSet, type Dir } from '../art/sprites';
import { mitigate } from '../data/armor';
import { BASE_EFFECT } from '../systems/armor';
import { sfx } from '../audio/sfx';
import { blit, ditherPattern, PX } from '../art/draw';
import type { Input } from './input';

export const PLAYER_TUNING = {
  radius: 16,
  maxHp: 100,
  speed: 230,
  chargeMoveSpeed: 38, // 蓄力時極慢速微調
  charge2At: 0.45,
  charge3At: 0.95,
  dodgeDur: 0.3,
  dodgeSpeedMul: 2.4,
  iframeDur: 0.35,
  dodgeCooldown: 0.25,
  dodgeStamina: 20,
  maxStamina: 100,
  staminaRegen: 38,
  potions: 5,
  potionHeal: 0.5,
  healDur: 0.35,
  hurtIframe: 0.6,
  // 每段蓄力的打擊回饋
  hitstopMs: [40, 60, 90] as const,
  shakePx: [4, 7, 12] as const,
  swingDur: [0.3, 0.34, 0.42] as const,
  swingHitAt: 0.05, // 揮擊判定時間點
};

/** 雙劍：點擊 / 按住連段，第 3 段 360° 迴旋 */
export const DUAL_TUNING = {
  stepDur: [0.2, 0.2, 0.32] as const,
  spinArc: Math.PI * 2,
  hitstopMs: [25, 25, 45] as const,
  shakePx: [2, 2, 5] as const,
  moveMul: 0.5,
};

/** 大錘：可移動蓄力，3 段為範圍重擊，累積暈眩 */
export const HAMMER_TUNING = {
  chargeMoveMul: 0.7,
  swingDur: [0.32, 0.38, 0.5] as const,
  arcs: [(Math.PI * 2) / 3, Math.PI / 2] as const,
  hitstopMs: [45, 70, 100] as const,
  shakePx: [5, 8, 14] as const,
  stun: [15, 25, 50] as const,
  aoeRadius: 110,
  aoeOffset: 60,
};

interface Afterimage { x: number; y: number; angle: number; life: number; dir: Dir; frame: number; rot: number }

export class Player {
  pos: Vec2;
  vel: Vec2 = { x: 0, y: 0 };
  knock: Vec2 = { x: 0, y: 0 };
  facing = -Math.PI / 2;
  radius = PLAYER_TUNING.radius;
  hp = PLAYER_TUNING.maxHp;
  maxHp = PLAYER_TUNING.maxHp;
  stamina = PLAYER_TUNING.maxStamina;
  potions = PLAYER_TUNING.potions;
  state: PlayerState = 'IDLE';
  stateTime = 0;
  chargeTime = 0;
  swingLevel: 1 | 2 | 3 = 1;
  /** 雙劍連段：目前第幾段、是否已預約下一段 */
  comboStep: 1 | 2 | 3 = 1;
  private comboQueued = false;
  private swingHitDone = false;
  private dodgeDir: Vec2 = { x: 0, y: -1 };
  iframe = 0;
  private dodgeCd = 0;
  private hurtFlash = 0;
  private afterimages: Afterimage[] = [];
  private afterimageTimer = 0;
  dead = false;
  /** 用於自動化驗收的統計（dodgedHits 由魔物於每招結算時累加） */
  stats = { hitsTaken: 0, dodgedHits: 0, damageTaken: 0, lastRaw: 0, lastTaken: 0 };

  loadout: Loadout;

  constructor(public weapon: WeaponDef, loadout?: Loadout, x = ARENA.cx, y = ARENA.cy + 200) {
    this.pos = { x, y };
    this.loadout = loadout ?? { ...BASE_EFFECT, defense: 0, skills: [], sets: { head: 'iron', chest: 'iron', legs: 'iron' } };
    this.maxHp = this.hp = PLAYER_TUNING.maxHp + this.loadout.maxHp;
  }

  get chargeLevel(): 1 | 2 | 3 {
    if (this.chargeTime >= PLAYER_TUNING.charge3At) return 3;
    if (this.chargeTime >= PLAYER_TUNING.charge2At) return 2;
    return 1;
  }
  get invincible() { return this.iframe > 0; }

  private setState(s: PlayerState) {
    if (this.state === 'CHARGE' && s !== 'CHARGE') sfx.humStop();
    this.state = s;
    this.stateTime = 0;
  }

  private canDodge() {
    if (this.dodgeCd > 0 || this.stamina < PLAYER_TUNING.dodgeStamina || this.dead) return false;
    if (this.state === 'DODGE') return false;
    // 攻擊後搖（判定之後）可取消；HEAL 也可取消
    if (this.state === 'ATTACK') return this.swingHitDone;
    return true;
  }

  update(dt: number, input: Input, engine: Engine, targets: HitTarget[]) {
    const T = PLAYER_TUNING;
    this.stateTime += dt;
    if (this.iframe > 0) this.iframe = Math.max(0, this.iframe - dt);
    if (this.dodgeCd > 0) this.dodgeCd = Math.max(0, this.dodgeCd - dt);
    if (this.hurtFlash > 0) this.hurtFlash -= dt;
    for (const a of this.afterimages) a.life -= dt;
    this.afterimages = this.afterimages.filter((a) => a.life > 0);

    if (this.dead) {
      this.applyKnock(dt);
      return;
    }

    if (this.state !== 'DODGE') {
      this.stamina = Math.min(T.maxStamina, this.stamina + T.staminaRegen * this.loadout.staminaMul * dt);
    }

    const mv = input.moveVector();
    const moving = mv.x !== 0 || mv.y !== 0;
    const mouseAngle = Math.atan2(input.mouseY - this.pos.y, input.mouseX - this.pos.x);
    // 觸控自動朝向：最近的目標
    this.autoAngle = null;
    let best = Infinity;
    for (const t of targets) {
      if (t.hp <= 0) continue;
      const d = Math.hypot(t.pos.x - this.pos.x, t.pos.y - this.pos.y);
      if (d < best) { best = d; this.autoAngle = Math.atan2(t.pos.y - this.pos.y, t.pos.x - this.pos.x); }
    }

    // ── 翻滾（可取消 IDLE / MOVE / CHARGE / 後搖 / HEAL） ──
    if (input.wasPressed('Space') && this.canDodge()) {
      const d = moving ? mv : { x: Math.cos(this.facing), y: Math.sin(this.facing) };
      this.dodgeDir = { x: d.x, y: d.y };
      this.facing = Math.atan2(d.y, d.x);
      this.stamina -= T.dodgeStamina;
      this.iframe = Math.max(this.iframe, T.iframeDur + this.loadout.iframeBonus);
      this.chargeTime = 0;
      this.setState('DODGE');
      sfx.dodge();
      engine.puff(this.pos.x, this.pos.y + 10, 5, 'rgba(200,200,210,0.5)', 60);
    }

    // ── 喝藥水 ──
    if (input.wasPressed('KeyQ') && (this.state === 'IDLE' || this.state === 'MOVE')) {
      if (this.potions > 0 && this.hp < this.maxHp) {
        this.potions--;
        const heal = Math.round(this.maxHp * T.potionHeal);
        this.hp = Math.min(this.maxHp, this.hp + heal);
        engine.puff(this.pos.x, this.pos.y, 14, '#6dff9a', 70);
        engine.label(this.pos.x, this.pos.y - 34, `+${heal}`, '#6dff9a');
        this.setState('HEAL');
        sfx.potion();
      } else if (this.potions <= 0) {
        engine.label(this.pos.x, this.pos.y - 34, tr('fx.noPotion'), '#aab');
        sfx.denied();
      }
    }

    // ── 開始攻擊：大劍 / 大錘進入蓄力；雙劍直接出第 1 段（按住也會自動出手） ──
    const type = this.weapon.type;
    const ready = this.state === 'IDLE' || this.state === 'MOVE';
    if (ready && (input.attackPressed || (type === 'dual' && input.attackHeld))) {
      if (type === 'dual') {
        this.faceInput(input, mv, moving, mouseAngle);
        this.startCombo(1);
      } else {
        this.chargeTime = 0;
        this.setState('CHARGE');
        this.faceInput(input, mv, moving, mouseAngle);
      }
    }

    switch (this.state) {
      case 'IDLE':
      case 'MOVE': {
        this.vel.x = mv.x * T.speed;
        this.vel.y = mv.y * T.speed;
        if (input.aimMode === 'mouse') this.facing = mouseAngle;
        else if (moving) this.facing = Math.atan2(mv.y, mv.x);
        this.state = moving ? 'MOVE' : 'IDLE';
        break;
      }
      case 'CHARGE': {
        const prev = this.chargeLevel;
        this.chargeTime += dt;
        const lvl = this.chargeLevel;
        if (lvl !== prev) {
          sfx.chargeLevel(lvl);
          engine.ring(this.pos.x, this.pos.y, 18, lvl === 3 ? 70 : 50, lvl === 3 ? '#ff4040' : '#ffd23f', 0.3);
        }
        const csp = type === 'hammer' ? T.speed * HAMMER_TUNING.chargeMoveMul : T.chargeMoveSpeed;
        this.vel.x = mv.x * csp;
        this.vel.y = mv.y * csp;
        this.faceInput(input, mv, moving, mouseAngle);
        if (input.attackReleased || !input.attackHeld) this.release(engine);
        break;
      }
      case 'ATTACK': {
        const dur = this.attackDur;
        if (type === 'dual') {
          // 雙劍：攻擊中可移動（50%），第 1、2 段帶小前衝
          const lunge = this.comboStep < 3 && this.stateTime < 0.08 ? 120 : 0;
          this.vel.x = mv.x * T.speed * DUAL_TUNING.moveMul + Math.cos(this.facing) * lunge;
          this.vel.y = mv.y * T.speed * DUAL_TUNING.moveMul + Math.sin(this.facing) * lunge;
          if (input.attackPressed) this.comboQueued = true;
        } else {
          // 揮擊時微幅前衝
          const lunge = this.stateTime < 0.12 ? (type === 'hammer' ? 120 : 160) : 0;
          this.vel.x = Math.cos(this.facing) * lunge;
          this.vel.y = Math.sin(this.facing) * lunge;
        }
        if (!this.swingHitDone && this.stateTime >= T.swingHitAt) {
          this.swingHitDone = true;
          this.resolveSwing(engine, targets);
        }
        if (this.stateTime >= dur) {
          if (type === 'dual' && (this.comboQueued || input.attackHeld)) {
            this.faceInput(input, mv, moving, mouseAngle);
            this.startCombo(this.comboStep === 3 ? 1 : ((this.comboStep + 1) as 2 | 3));
          } else {
            this.setState('IDLE');
          }
        }
        break;
      }
      case 'DODGE': {
        const sp = T.speed * T.dodgeSpeedMul;
        this.vel.x = this.dodgeDir.x * sp;
        this.vel.y = this.dodgeDir.y * sp;
        this.afterimageTimer -= dt;
        if (this.afterimageTimer <= 0) {
          this.afterimageTimer = 0.035;
          this.afterimages.push({ x: this.pos.x, y: this.pos.y, angle: this.facing, life: 0.22, dir: this.dir, frame: 0, rot: this.rollAngle });
        }
        if (this.stateTime >= T.dodgeDur) {
          this.dodgeCd = T.dodgeCooldown;
          this.setState('IDLE');
        }
        break;
      }
      case 'HEAL': {
        this.vel.x = mv.x * T.speed * 0.3;
        this.vel.y = mv.y * T.speed * 0.3;
        if (this.stateTime >= T.healDur) this.setState('IDLE');
        break;
      }
    }

    // i-frame 殘影（翻滾結束後剩餘的無敵時間也顯示）
    if (this.iframe > 0 && this.state !== 'DODGE') {
      this.afterimageTimer -= dt;
      if (this.afterimageTimer <= 0) {
        this.afterimageTimer = 0.05;
        this.afterimages.push({ x: this.pos.x, y: this.pos.y, angle: this.facing, life: 0.15, dir: this.dir, frame: this.walkFrame, rot: 0 });
      }
    }

    this.pos.x += this.vel.x * dt;
    this.pos.y += this.vel.y * dt;
    this.applyKnock(dt);
    clampToArena(this.pos, this.radius);
  }

  private applyKnock(dt: number) {
    this.pos.x += this.knock.x * dt;
    this.pos.y += this.knock.y * dt;
    const f = Math.exp(-9 * dt);
    this.knock.x *= f;
    this.knock.y *= f;
    clampToArena(this.pos, this.radius);
  }

  /** 觸控模式下自動朝向的角度（最近目標），由 update 計算 */
  private autoAngle: number | null = null;

  private faceInput(input: Input, mv: Vec2, moving: boolean, mouseAngle: number) {
    if (input.aimMode === 'mouse') this.facing = mouseAngle;
    else if (moving) this.facing = Math.atan2(mv.y, mv.x);
    else if (input.aimMode === 'touch' && this.autoAngle !== null) this.facing = this.autoAngle;
  }

  private startCombo(step: 1 | 2 | 3) {
    this.comboStep = step;
    this.comboQueued = false;
    this.swingHitDone = false;
    this.setState('ATTACK');
  }

  /** 目前攻擊動作的總時間 */
  get attackDur(): number {
    const t = this.weapon.type;
    if (t === 'dual') return DUAL_TUNING.stepDur[this.comboStep - 1];
    if (t === 'hammer') return HAMMER_TUNING.swingDur[this.swingLevel - 1];
    return PLAYER_TUNING.swingDur[this.swingLevel - 1];
  }

  private release(_engine: Engine) {
    this.swingLevel = this.chargeLevel;
    this.swingHitDone = false;
    this.setState('ATTACK');
  }

  private resolveSwing(engine: Engine, targets: HitTarget[]) {
    const w = this.weapon;
    const type = w.type;
    const { x, y } = this.pos;
    let mult: number, hitstop: number, shake: number, heavy: boolean, stun = 0;
    // 判定區：扇形（arc, range）或圓形範圍（aoe）
    let arc = w.swingArcRad;
    let aoe: { x: number; y: number; r: number } | null = null;

    if (type === 'dual') {
      const st = this.comboStep;
      mult = w.chargeMultipliers[st - 1];
      hitstop = DUAL_TUNING.hitstopMs[st - 1];
      shake = DUAL_TUNING.shakePx[st - 1];
      heavy = false;
      if (st === 3) arc = DUAL_TUNING.spinArc;
      engine.slash(x, y, this.facing, arc, w.swingRange, st === 3 ? 2 : 1, st === 3 ? '#ffd23f' : '#c8f0ff');
    } else if (type === 'hammer') {
      const lvl = this.swingLevel;
      const H = HAMMER_TUNING;
      mult = w.chargeMultipliers[lvl - 1];
      hitstop = H.hitstopMs[lvl - 1];
      shake = H.shakePx[lvl - 1];
      heavy = lvl === 3;
      stun = H.stun[lvl - 1];
      if (lvl === 3) {
        aoe = { x: x + Math.cos(this.facing) * H.aoeOffset, y: y + Math.sin(this.facing) * H.aoeOffset, r: H.aoeRadius };
        engine.ring(aoe.x, aoe.y, 16, aoe.r, '#ffd23f', 0.35);
        engine.puff(aoe.x, aoe.y, 16, '#8a8090', 240);
        engine.sparks(aoe.x, aoe.y, -Math.PI / 2, 12);
        engine.shake(6); // 即使揮空也有落地震動
      } else {
        arc = H.arcs[lvl - 1];
        engine.slash(x, y, this.facing, arc, w.swingRange, lvl);
      }
    } else {
      const lvl = this.swingLevel;
      mult = w.chargeMultipliers[lvl - 1];
      hitstop = PLAYER_TUNING.hitstopMs[lvl - 1];
      shake = PLAYER_TUNING.shakePx[lvl - 1];
      heavy = lvl === 3;
      engine.slash(x, y, this.facing, arc, w.swingRange, lvl);
    }

    let hitAny = false;
    let weakHit = false;
    const lvlForSound = type === 'dual' ? (this.comboStep === 3 ? 2 : 1) : this.swingLevel;
    sfx.swing(type, type === 'dual' ? this.comboStep : this.swingLevel);
    for (const t of targets) {
      if (t.hp <= 0) continue;
      const dx = t.pos.x - x;
      const dy = t.pos.y - y;
      const d = len(dx, dy);
      const a = Math.atan2(dy, dx);
      if (aoe) {
        if (Math.hypot(t.pos.x - aoe.x, t.pos.y - aoe.y) - t.radius > aoe.r) continue;
      } else {
        if (d - t.radius > w.swingRange) continue;
        // 目標貼身時角度判定放寬（目標本體佔的角度）
        const extra = d > 1 ? Math.asin(Math.min(1, t.radius / d)) : Math.PI;
        if (arc < Math.PI * 2 && Math.abs(angleDiff(a, this.facing)) > arc / 2 + extra) continue;
      }
      const exposed = t.isExposed();
      if (exposed) weakHit = true;
      let dmg = w.baseDamage * mult;
      if (exposed) dmg *= this.loadout.weakMul;
      dmg = Math.round(dmg * (0.95 + Math.random() * 0.1));
      t.takeHit(dmg);
      hitAny = true;
      const hx = t.pos.x - Math.cos(a) * t.radius * 0.6;
      const hy = t.pos.y - Math.sin(a) * t.radius * 0.6;
      engine.damageText(hx, hy - t.radius * 0.5, dmg, exposed || heavy);
      if (exposed) engine.label(hx, hy - t.radius * 0.5 - 52, tr('fx.weak'), '#ffd23f');
      engine.sparks(hx, hy, a, 8 + Math.floor(Math.random() * 7));
      if (stun && t.addStun?.(stun)) {
        sfx.stun();
        engine.label(t.pos.x, Math.max(t.pos.y - t.radius - 80, 150), tr('fx.stun'), '#ffe14a', true);
        engine.ring(t.pos.x, t.pos.y, 10, 90, '#ffe14a', 0.4);
      }
    }
    if (hitAny) {
      // 頓幀、震動、命中音效在同一個遊戲步驟觸發
      engine.hitstop(hitstop);
      engine.shake(shake);
      sfx.hit(lvlForSound, heavy, type);
      if (weakHit) sfx.weak();
    }
  }

  /** 被魔物攻擊判定（rawDmg 為減傷前）；回傳是否實際受傷 */
  receiveHit(rawDmg: number, from: Vec2, engine: Engine, knockPower = 520): boolean {
    if (this.dead) return false;
    if (this.invincible) return false;
    const dmg = mitigate(rawDmg, this.loadout.defense);
    this.stats.lastRaw = rawDmg;
    this.stats.lastTaken = dmg;
    this.hp = Math.max(0, this.hp - dmg);
    this.stats.hitsTaken++;
    this.stats.damageTaken += dmg;
    this.hurtFlash = 0.15;
    this.iframe = PLAYER_TUNING.hurtIframe;
    let dx = this.pos.x - from.x;
    let dy = this.pos.y - from.y;
    const d = Math.hypot(dx, dy) || 1;
    dx /= d; dy /= d;
    this.knock.x = dx * knockPower;
    this.knock.y = dy * knockPower;
    this.chargeTime = 0;
    if (this.state === 'CHARGE' || this.state === 'ATTACK' || this.state === 'HEAL') this.setState('IDLE');
    engine.label(this.pos.x, this.pos.y - 30, `-${dmg}`, '#ff6b6b');
    sfx.hurt();
    engine.shake(9);
    engine.hitstop(50);
    engine.sparks(this.pos.x, this.pos.y, Math.atan2(dy, dx), 10, ['#ff4d4d', '#ff9090']);
    if (this.hp <= 0) {
      this.dead = true;
      sfx.humStop();
      this.state = 'IDLE';
    }
    return true;
  }

  private walkClock = 0;
  get dir(): Dir {
    const c = Math.cos(this.facing), sn = Math.sin(this.facing);
    if (Math.abs(c) > Math.abs(sn) * 1.1) return c > 0 ? 'right' : 'left';
    return sn > 0 ? 'down' : 'up';
  }
  get walkFrame(): number {
    if (this.state !== 'MOVE') return this.state === 'ATTACK' ? 1 : 0;
    return [1, 0, 2, 0][Math.floor(this.walkClock * 9) % 4];
  }
  get rollAngle(): number {
    if (this.state !== 'DODGE') return 0;
    const sgn = Math.cos(this.facing) >= 0 ? 1 : -1;
    return sgn * (this.stateTime / PLAYER_TUNING.dodgeDur) * Math.PI * 2;
  }
  /** 劍的角度（劍尖方向）與是否畫在身體後面 */
  private swordPose(): { angle: number; behind: boolean } | null {
    const f = this.facing;
    const type = this.weapon.type;
    if (this.state === 'DODGE') return null;
    const sgn = Math.cos(f) >= 0 ? 1 : -1;
    if (this.state === 'CHARGE') {
      if (type === 'hammer') {
        // 大錘：拖在身後低處
        const a = f + Math.PI * 0.75 * sgn;
        return { angle: a, behind: Math.sin(a) < 0.2 };
      }
      // 高舉過肩：劍尖朝身後上方
      const a = f + Math.PI * 0.8 * -sgn;
      return { angle: a, behind: Math.sin(a) < 0.2 };
    }
    if (this.state === 'ATTACK') {
      if (type === 'dual') {
        if (this.comboStep === 3) {
          const a = f + (this.stateTime / DUAL_TUNING.stepDur[2]) * Math.PI * 2 * sgn;
          return { angle: a, behind: Math.sin(a) < -0.3 };
        }
        const k = Math.min(1, this.stateTime / 0.07);
        const dirS = this.comboStep === 1 ? sgn : -sgn;
        const arc = this.weapon.swingArcRad;
        const a = f - (dirS * arc) / 2 + dirS * arc * k;
        return { angle: a, behind: Math.sin(a) < -0.3 };
      }
      const k = Math.min(1, this.stateTime / (type === 'hammer' ? 0.12 : 0.09));
      const arc = type === 'hammer' && this.swingLevel === 3 ? Math.PI * 1.2 : this.weapon.swingArcRad;
      // 大錘 1 段為上撈（反方向），其餘由上往下
      const dirS = type === 'hammer' && this.swingLevel === 1 ? -sgn : sgn;
      const a = f - (dirS * arc) / 2 + dirS * arc * k;
      return { angle: a, behind: Math.sin(a) < -0.3 };
    }
    if (type === 'dual') {
      // 雙劍：反手垂在身側
      return { angle: Math.PI / 2 + 0.5 * sgn, behind: this.dir === 'up' };
    }
    // 背在背上
    const d = this.dir;
    const a = d === 'left' ? -Math.PI * 0.25 : d === 'right' ? -Math.PI * 0.75 : -Math.PI * 0.7;
    return { angle: a, behind: d !== 'up' };
  }

  /** 地面層（在所有角色之前畫）：蓄力光圈與揮擊範圍預覽 */
  drawGround(ctx: CanvasRenderingContext2D, time: number) {
    const { x, y } = this.pos;
    // 蓄力光圈 白 → 黃 → 紅（像素圓環 + 抖色範圍預覽）
    if (this.state === 'CHARGE') {
      const lvl = this.chargeLevel;
      const color = lvl === 3 ? '#ff4040' : lvl === 2 ? '#ffd23f' : '#ffffff';
      const pulse = lvl === 3 ? Math.round(Math.sin(time * 22) * 0.5 + 0.5) : 0;
      let prog: number;
      if (lvl === 1) prog = this.chargeTime / PLAYER_TUNING.charge2At;
      else if (lvl === 2) prog = (this.chargeTime - PLAYER_TUNING.charge2At) / (PLAYER_TUNING.charge3At - PLAYER_TUNING.charge2At);
      else prog = 1;
      const w = this.weapon;
      ctx.fillStyle = ditherPattern(ctx, hexA(color, 0.5), 'lo');
      ctx.beginPath();
      if (w.type === 'hammer' && lvl === 3) {
        // 大錘 3 段：預覽前方圓形範圍
        const H = HAMMER_TUNING;
        ctx.arc(x + Math.cos(this.facing) * H.aoeOffset, y + Math.sin(this.facing) * H.aoeOffset, H.aoeRadius, 0, Math.PI * 2);
      } else {
        const arc = w.type === 'hammer' ? HAMMER_TUNING.arcs[lvl - 1] : w.swingArcRad;
        ctx.moveTo(x, y);
        ctx.arc(x, y, w.swingRange, this.facing - arc / 2, this.facing + arc / 2);
        ctx.closePath();
      }
      ctx.fill();
      const R = 34 + lvl * 4 + pulse * 6;
      ctx.strokeStyle = hexA(color, 0.35);
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.ellipse(x, y + 8, R, R * 0.7, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = color;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.ellipse(x, y + 8, R, R * 0.7, 0, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, prog));
      ctx.stroke();
      if (lvl === 3 && pulse) {
        ctx.fillStyle = ditherPattern(ctx, '#ff4040', 'lo');
        ctx.beginPath();
        ctx.ellipse(x, y + 8, R, R * 0.7, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

  }

  draw(ctx: CanvasRenderingContext2D, time: number) {
    const S = getSprites();
    const HS = getHunterSet(this.loadout.sets);
    const { x, y } = this.pos;
    if (this.state === 'MOVE') this.walkClock += 1 / 60;
    const feetY = y + 16;

    // i-frame 殘影（青色剪影）
    for (const a of this.afterimages) {
      const img = HS.ghost[a.dir][a.frame];
      blit(ctx, img, a.x, a.rot ? a.y + 4 : a.y + 16, { alpha: (a.life / 0.22) * 0.55, rot: a.rot || undefined, ay: a.rot ? 0.6 : 1 });
    }

    // 影子
    blit(ctx, S.shadowS, x, feetY + 2, { ay: 0.5 });

    const sw = this.swordPose();
    const swordImg = S.swords[this.weapon.id] ?? S.swords.iron_gs;
    const drawSword = () => {
      if (!sw) return;
      const hand = this.state === 'IDLE' || this.state === 'MOVE' || this.state === 'HEAL'
        ? { x: x + (this.dir === 'left' ? 4 : this.dir === 'right' ? -4 : 0), y: y - 2 }
        : { x: x + Math.cos(this.facing) * 6, y: y + Math.sin(this.facing) * 4 - 2 };
      const ay = this.weapon.type === 'hammer' ? 0.9 : this.weapon.type === 'dual' ? 0.8 : 0.84;
      blit(ctx, swordImg, hand.x, hand.y, { rot: sw.angle + Math.PI / 2, ax: 0.5, ay });
      if (this.weapon.type === 'dual') {
        // 第二把：另一隻手，角度錯開
        const off = this.state === 'ATTACK' ? (this.comboStep === 3 ? Math.PI : -0.9) : 0.9;
        blit(ctx, swordImg, hand.x - Math.cos(this.facing) * 8, hand.y + 4, { rot: sw.angle + off + Math.PI / 2, ax: 0.5, ay });
      }
    };
    if (sw?.behind) drawSword();

    // 本體
    const jitter = this.state === 'CHARGE' && this.chargeLevel === 3 ? (Math.random() < 0.5 ? -PX : PX) : 0;
    const set = this.hurtFlash > 0 ? HS.white : HS.normal;
    const img = set[this.dir][this.walkFrame];
    const blink = this.invincible && this.state !== 'DODGE' && Math.floor(time * 20) % 2 === 0;
    if (this.state === 'DODGE') {
      blit(ctx, img, x, y + 4, { rot: this.rollAngle, ay: 0.6 });
    } else if (!blink) {
      blit(ctx, img, x + jitter, feetY, { ay: 1 });
    }
    if (sw && !sw.behind) drawSword();

    // 喝藥
    if (this.state === 'HEAL') {
      const lift = Math.min(1, this.stateTime / 0.12) * 10;
      blit(ctx, S.potion, x + 10, y - 26 - lift, { ay: 1 });
    }
  }
}
