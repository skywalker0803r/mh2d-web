// 玩家狀態機、移動、蓄力大劍、翻滾無敵幀
import type { PlayerState, Vec2, WeaponDef, HitTarget } from '../types';
import { Engine, ARENA, clampToArena, angleDiff, len, hexA } from './engine';
import { getSprites, type Dir } from '../art/sprites';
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
      if (exposed) engine.label(hx, hy - t.radius * 0.5 - 52, '弱點！', '#ffd23f');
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
    if (this.state === 'DODGE') return null;
    if (this.state === 'CHARGE') {
      // 高舉過肩：劍尖朝身後上方
      const a = f + Math.PI * 0.8 * (Math.cos(f) >= 0 ? -1 : 1);
      return { angle: a, behind: Math.sin(a) < 0.2 };
    }
    if (this.state === 'ATTACK') {
      const k = Math.min(1, this.stateTime / 0.09);
      const arc = this.weapon.swingArcRad;
      const sgn = Math.cos(f) >= 0 ? 1 : -1;
      const a = f - sgn * arc / 2 + sgn * arc * k;
      return { angle: a, behind: Math.sin(a) < -0.3 };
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
      ctx.moveTo(x, y);
      ctx.arc(x, y, w.swingRange, this.facing - w.swingArcRad / 2, this.facing + w.swingArcRad / 2);
      ctx.closePath();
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
    const { x, y } = this.pos;
    if (this.state === 'MOVE') this.walkClock += 1 / 60;
    const feetY = y + 16;

    // i-frame 殘影（青色剪影）
    for (const a of this.afterimages) {
      const img = S.hunterGhost[a.dir][a.frame];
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
      blit(ctx, swordImg, hand.x, hand.y, { rot: sw.angle + Math.PI / 2, ax: 0.5, ay: 0.84 });
    };
    if (sw?.behind) drawSword();

    // 本體
    const jitter = this.state === 'CHARGE' && this.chargeLevel === 3 ? (Math.random() < 0.5 ? -PX : PX) : 0;
    const set = this.hurtFlash > 0 ? S.hunterWhite : S.hunter;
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
