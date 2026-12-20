// 玩家狀態機、移動、蓄力大劍、翻滾無敵幀
import type { PlayerState, Vec2, WeaponDef, HitTarget } from '../types';
import { Engine, ARENA, clampToArena, angleDiff, len, hexA } from './engine';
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

interface Afterimage { x: number; y: number; angle: number; life: number }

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
  private swingHitDone = false;
  private dodgeDir: Vec2 = { x: 0, y: -1 };
  iframe = 0;
  private dodgeCd = 0;
  private hurtFlash = 0;
  private afterimages: Afterimage[] = [];
  private afterimageTimer = 0;
  dead = false;
  /** 用於自動化驗收的統計（dodgedHits 由魔物於每招結算時累加） */
  stats = { hitsTaken: 0, dodgedHits: 0, damageTaken: 0 };

  constructor(public weapon: WeaponDef, x = ARENA.cx, y = ARENA.cy + 200) {
    this.pos = { x, y };
  }

  get chargeLevel(): 1 | 2 | 3 {
    if (this.chargeTime >= PLAYER_TUNING.charge3At) return 3;
    if (this.chargeTime >= PLAYER_TUNING.charge2At) return 2;
    return 1;
  }
  get invincible() { return this.iframe > 0; }

  private setState(s: PlayerState) {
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
      this.stamina = Math.min(T.maxStamina, this.stamina + T.staminaRegen * dt);
    }

    const mv = input.moveVector();
    const moving = mv.x !== 0 || mv.y !== 0;
    const mouseAngle = Math.atan2(input.mouseY - this.pos.y, input.mouseX - this.pos.x);

    // ── 翻滾（可取消 IDLE / MOVE / CHARGE / 後搖 / HEAL） ──
    if (input.wasPressed('Space') && this.canDodge()) {
      const d = moving ? mv : { x: Math.cos(this.facing), y: Math.sin(this.facing) };
      this.dodgeDir = { x: d.x, y: d.y };
      this.facing = Math.atan2(d.y, d.x);
      this.stamina -= T.dodgeStamina;
      this.iframe = Math.max(this.iframe, T.iframeDur);
      this.chargeTime = 0;
      this.setState('DODGE');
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
      } else if (this.potions <= 0) {
        engine.label(this.pos.x, this.pos.y - 34, '沒有藥水了', '#aab');
      }
    }

    // ── 開始蓄力 ──
    if (input.attackPressed && (this.state === 'IDLE' || this.state === 'MOVE')) {
      this.chargeTime = 0;
      this.setState('CHARGE');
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
          engine.ring(this.pos.x, this.pos.y, 18, lvl === 3 ? 70 : 50, lvl === 3 ? '#ff4040' : '#ffd23f', 0.3);
        }
        this.vel.x = mv.x * T.chargeMoveSpeed;
        this.vel.y = mv.y * T.chargeMoveSpeed;
        if (input.aimMode === 'mouse') this.facing = mouseAngle;
        else if (moving) this.facing = Math.atan2(mv.y, mv.x);
        if (input.attackReleased || !input.attackHeld) this.release(engine);
        break;
      }
      case 'ATTACK': {
        const dur = T.swingDur[this.swingLevel - 1];
        // 揮擊時微幅前衝
        const lunge = this.stateTime < 0.12 ? 160 : 0;
        this.vel.x = Math.cos(this.facing) * lunge;
        this.vel.y = Math.sin(this.facing) * lunge;
        if (!this.swingHitDone && this.stateTime >= T.swingHitAt) {
          this.swingHitDone = true;
          this.resolveSwing(engine, targets);
        }
        if (this.stateTime >= dur) this.setState('IDLE');
        break;
      }
      case 'DODGE': {
        const sp = T.speed * T.dodgeSpeedMul;
        this.vel.x = this.dodgeDir.x * sp;
        this.vel.y = this.dodgeDir.y * sp;
        this.afterimageTimer -= dt;
        if (this.afterimageTimer <= 0) {
          this.afterimageTimer = 0.035;
          this.afterimages.push({ x: this.pos.x, y: this.pos.y, angle: this.facing, life: 0.22 });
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
        this.afterimages.push({ x: this.pos.x, y: this.pos.y, angle: this.facing, life: 0.15 });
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

  private release(_engine: Engine) {
    this.swingLevel = this.chargeLevel;
    this.swingHitDone = false;
    this.setState('ATTACK');
  }

  private resolveSwing(engine: Engine, targets: HitTarget[]) {
    const T = PLAYER_TUNING;
    const w = this.weapon;
    const lvl = this.swingLevel;
    engine.slash(this.pos.x, this.pos.y, this.facing, w.swingArcRad, w.swingRange, lvl);
    let hitAny = false;
    for (const t of targets) {
      if (t.hp <= 0) continue;
      const dx = t.pos.x - this.pos.x;
      const dy = t.pos.y - this.pos.y;
      const d = len(dx, dy);
      if (d - t.radius > w.swingRange) continue;
      const a = Math.atan2(dy, dx);
      // 目標貼身時角度判定放寬（目標本體佔的角度）
      const extra = d > 1 ? Math.asin(Math.min(1, t.radius / d)) : Math.PI;
      if (Math.abs(angleDiff(a, this.facing)) > w.swingArcRad / 2 + extra) continue;
      const exposed = t.isExposed();
      let dmg = w.baseDamage * w.chargeMultipliers[lvl - 1];
      if (exposed) dmg *= 1.35;
      dmg = Math.round(dmg * (0.95 + Math.random() * 0.1));
      t.takeHit(dmg);
      hitAny = true;
      const hx = t.pos.x - Math.cos(a) * t.radius * 0.6;
      const hy = t.pos.y - Math.sin(a) * t.radius * 0.6;
      const gold = exposed || lvl === 3;
      engine.damageText(hx, hy - t.radius * 0.5, dmg, gold);
      if (exposed) engine.label(hx + 58, hy - t.radius * 0.5 - 6, '弱點！', '#ffd23f');
      engine.sparks(hx, hy, a, 8 + Math.floor(Math.random() * 7));
    }
    if (hitAny) {
      engine.hitstop(T.hitstopMs[lvl - 1]);
      engine.shake(T.shakePx[lvl - 1]);
    }
  }

  /** 被魔物攻擊判定；回傳是否實際受傷 */
  receiveHit(dmg: number, from: Vec2, engine: Engine, knockPower = 520): boolean {
    if (this.dead) return false;
    if (this.invincible) return false;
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
    engine.shake(9);
    engine.hitstop(50);
    engine.sparks(this.pos.x, this.pos.y, Math.atan2(dy, dx), 10, ['#ff4d4d', '#ff9090']);
    if (this.hp <= 0) {
      this.dead = true;
      this.state = 'IDLE';
    }
    return true;
  }

  draw(ctx: CanvasRenderingContext2D, time: number) {
    const { x, y } = this.pos;
    const w = this.weapon;
    // 殘影
    for (const a of this.afterimages) {
      ctx.globalAlpha = (a.life / 0.22) * 0.35;
      ctx.fillStyle = '#7fd3ff';
      ctx.beginPath();
      ctx.arc(a.x, a.y, this.radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 蓄力光圈 白 → 黃 → 紅
    if (this.state === 'CHARGE') {
      const lvl = this.chargeLevel;
      const color = lvl === 3 ? '#ff4040' : lvl === 2 ? '#ffd23f' : '#ffffff';
      const pulse = lvl === 3 ? Math.sin(time * 22) * 0.5 + 0.5 : 0;
      let prog: number;
      if (lvl === 1) prog = this.chargeTime / PLAYER_TUNING.charge2At;
      else if (lvl === 2) prog = (this.chargeTime - PLAYER_TUNING.charge2At) / (PLAYER_TUNING.charge3At - PLAYER_TUNING.charge2At);
      else prog = 1;
      const R = 30 + lvl * 6 + pulse * 6;
      ctx.fillStyle = hexA(color, 0.12 + pulse * 0.15);
      ctx.beginPath();
      ctx.arc(x, y, R, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = hexA(color, 0.35);
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x, y, R, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = color;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(x, y, R, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, prog));
      ctx.stroke();
      // 揮擊範圍預覽
      ctx.fillStyle = hexA(color, 0.07);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.arc(x, y, w.swingRange, this.facing - w.swingArcRad / 2, this.facing + w.swingArcRad / 2);
      ctx.closePath();
      ctx.fill();
    }

    // 影子
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.ellipse(x, y + this.radius * 0.8, this.radius, this.radius * 0.45, 0, 0, Math.PI * 2);
    ctx.fill();

    // 大劍（背在身上 / 舉起）
    const swordAngle =
      this.state === 'CHARGE' ? this.facing + Math.PI * 0.75 :
      this.state === 'ATTACK' ? this.facing + Math.PI * 0.75 - Math.min(1, this.stateTime / 0.1) * Math.PI * 1.25 :
      this.facing + Math.PI * 0.85;
    const sx = x + Math.cos(swordAngle) * 8;
    const sy = y + Math.sin(swordAngle) * 8;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(swordAngle);
    ctx.fillStyle = '#5a4630';
    ctx.fillRect(0, -3, 10, 6);
    ctx.fillStyle = w.color;
    ctx.fillRect(10, -6, 34, 12);
    ctx.beginPath();
    ctx.moveTo(44, -6); ctx.lineTo(52, 0); ctx.lineTo(44, 6);
    ctx.fill();
    ctx.restore();

    // 本體
    const dodging = this.state === 'DODGE';
    ctx.globalAlpha = this.invincible ? 0.65 : 1;
    ctx.fillStyle = this.hurtFlash > 0 ? '#ffffff' : dodging ? '#7fd3ff' : '#3fa9f5';
    ctx.beginPath();
    ctx.arc(x, y, this.radius * (dodging ? 0.85 : 1), 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#0d2a44';
    ctx.lineWidth = 3;
    ctx.stroke();
    // 朝向指示
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(x + Math.cos(this.facing) * 9, y + Math.sin(this.facing) * 9, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
}
