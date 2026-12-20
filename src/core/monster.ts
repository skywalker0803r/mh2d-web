// 魔物 AI 狀態機、紅框預警、判定框；以及訓練用木樁
import type { MonsterDef, MonsterState, Vec2, HitTarget } from '../types';
import { Engine, ARENA, clampToArena } from './engine';
import { getSprites } from '../art/sprites';
import { blit, ditherPattern, pixelText, PX } from '../art/draw';
import type { Player } from './player';
import { scaledMonsterStats } from '../data/monsters';

export type AttackKind = 'charge' | 'slam';

export const MONSTER_TUNING = {
  introIdle: 1.2,
  telegraphMin: 0.85,
  telegraphMax: 1.1,
  recoverDur: 1.5,
  chargeLength: 420,
  chargeDur: 0.25, // 夠快：紅條填滿瞬間翻滾即可完整躲過
  slamRadius: 165,
  slamDur: 0.22,
  slamTrigger: 150,
  chargeTrigger: 400,
  chaseTimeout: 2.6,
  postRecoverIdle: 0.25,
};

export class Monster implements HitTarget {
  pos: Vec2;
  radius: number;
  hp: number;
  maxHp: number;
  damage: number;
  speed: number;
  state: MonsterState = 'IDLE';
  stateTime = 0;
  facing = Math.PI / 2;
  private idleDur = MONSTER_TUNING.introIdle;
  nextAttack: AttackKind = 'charge';
  attack: AttackKind = 'charge';
  telegraphDur = 1;
  /** 預警/攻擊鎖定的方向與起點 */
  private atkDir: Vec2 = { x: 0, y: 1 };
  private atkOrigin: Vec2 = { x: 0, y: 0 };
  private prevPos: Vec2 = { x: 0, y: 0 };
  private attackResolved = false;
  private dodgeCounted = false;
  private flash = 0;
  /** 驗收統計：ATTACK 以外狀態造成傷害的次數（必須永遠為 0） */
  stats = { attacks: 0, damageOutsideAttack: 0 };
  readonly name: string;

  constructor(public def: MonsterDef, public rank: number, x = ARENA.cx, y = ARENA.cy - 150) {
    const s = scaledMonsterStats(def, rank);
    this.pos = { x, y };
    this.radius = def.radius;
    this.hp = this.maxHp = s.hp;
    this.damage = s.damage;
    this.speed = def.speed;
    this.name = def.name;
    this.pickNext(Infinity);
  }

  isExposed() { return this.state === 'RECOVER'; }

  takeHit(dmg: number) {
    this.hp = Math.max(0, this.hp - dmg);
    this.flash = 0.08; // 受擊閃白 80ms
  }

  get telegraphProgress() {
    return this.state === 'TELEGRAPH' ? Math.min(1, this.stateTime / this.telegraphDur) : 0;
  }

  private setState(s: MonsterState) {
    this.state = s;
    this.stateTime = 0;
  }

  private pickNext(dist: number) {
    if (dist < MONSTER_TUNING.slamTrigger + 40) this.nextAttack = Math.random() < 0.7 ? 'slam' : 'charge';
    else this.nextAttack = Math.random() < 0.65 ? 'charge' : 'slam';
  }

  update(dt: number, player: Player, engine: Engine) {
    const T = MONSTER_TUNING;
    this.stateTime += dt;
    if (this.flash > 0) this.flash -= dt;
    if (this.hp <= 0) return;

    const dx = player.pos.x - this.pos.x;
    const dy = player.pos.y - this.pos.y;
    const dist = Math.hypot(dx, dy);
    this.prevPos.x = this.pos.x;
    this.prevPos.y = this.pos.y;

    switch (this.state) {
      case 'IDLE':
        if (this.stateTime >= this.idleDur) {
          this.pickNext(dist);
          this.setState('CHASE');
        }
        break;
      case 'CHASE': {
        if (player.dead) break;
        this.facing = Math.atan2(dy, dx);
        const trigger = this.nextAttack === 'slam' ? T.slamTrigger : T.chargeTrigger;
        const minGap = this.nextAttack === 'charge' ? 120 : 0;
        if ((dist <= trigger && dist >= minGap) || this.stateTime >= T.chaseTimeout) {
          if (this.stateTime >= T.chaseTimeout && dist > T.slamTrigger) this.nextAttack = 'charge';
          this.beginTelegraph(player);
        } else if (dist < minGap) {
          // 太近不適合衝撞 → 改用震地
          this.nextAttack = 'slam';
        } else {
          this.pos.x += (dx / dist) * this.speed * dt;
          this.pos.y += (dy / dist) * this.speed * dt;
        }
        break;
      }
      case 'TELEGRAPH':
        if (this.stateTime >= this.telegraphDur) {
          this.attackResolved = false;
          this.dodgeCounted = false;
          this.stats.attacks++;
          this.setState('ATTACK');
          if (this.attack === 'slam') {
            engine.shake(10);
            engine.ring(this.pos.x, this.pos.y, this.radius, T.slamRadius, '#ff7b3a', 0.35);
            engine.puff(this.pos.x, this.pos.y, 18, 'rgba(180,140,110,0.6)', 260);
          } else {
            engine.shake(5);
          }
        }
        break;
      case 'ATTACK': {
        if (this.attack === 'charge') {
          const sp = T.chargeLength / T.chargeDur;
          this.pos.x += this.atkDir.x * sp * dt;
          this.pos.y += this.atkDir.y * sp * dt;
          if (Math.random() < 0.6) engine.puff(this.pos.x, this.pos.y + this.radius * 0.6, 1, 'rgba(160,130,100,0.5)', 40);
        }
        this.resolveHurtbox(player, engine);
        const dur = this.attack === 'charge' ? T.chargeDur : T.slamDur;
        if (this.stateTime >= dur) this.setState('RECOVER');
        break;
      }
      case 'RECOVER':
        if (this.stateTime >= T.recoverDur) {
          this.idleDur = T.postRecoverIdle;
          this.setState('IDLE');
        }
        break;
    }
    if (clampToArena(this.pos, this.radius) && this.state === 'ATTACK' && this.attack === 'charge') {
      // 撞牆：提早結束衝撞
      engine.shake(8);
      this.setState('RECOVER');
    }
  }

  private beginTelegraph(player: Player) {
    this.attack = this.nextAttack;
    const dx = player.pos.x - this.pos.x;
    const dy = player.pos.y - this.pos.y;
    const d = Math.hypot(dx, dy) || 1;
    this.atkDir = { x: dx / d, y: dy / d };
    this.facing = Math.atan2(dy, dx);
    this.atkOrigin = { x: this.pos.x, y: this.pos.y };
    const T = MONSTER_TUNING;
    this.telegraphDur = T.telegraphMin + Math.random() * (T.telegraphMax - T.telegraphMin);
    this.setState('TELEGRAPH');
  }

  /** 只在 ATTACK 期間呼叫：開啟 Hurtbox */
  private resolveHurtbox(player: Player, engine: Engine) {
    if (this.attackResolved || player.dead) return;
    if (this.state !== 'ATTACK') {
      this.stats.damageOutsideAttack++;
      return;
    }
    let inside = false;
    if (this.attack === 'slam') {
      inside = Math.hypot(player.pos.x - this.pos.x, player.pos.y - this.pos.y) <= MONSTER_TUNING.slamRadius + player.radius * 0.5;
    } else {
      // 本幀衝撞掃過的線段（防穿隧）
      inside = segDist(player.pos, this.prevPos, this.pos) <= this.radius + player.radius;
    }
    if (!inside) return;
    if (player.invincible) {
      if (!this.dodgeCounted) {
        this.dodgeCounted = true;
        player.stats.dodgedHits++;
        engine.label(player.pos.x, player.pos.y - 36, '迴避！', '#9fd8ff');
      }
      return;
    }
    if (player.receiveHit(this.damage, this.pos, engine, this.attack === 'slam' ? 560 : 640)) {
      this.attackResolved = true;
    }
  }

  private animClock = 0;
  private get pose(): string {
    if (this.hp <= 0) return 'dead';
    switch (this.state) {
      case 'CHASE': return Math.floor(this.animClock * 7) % 2 ? 'walk1' : 'walk2';
      case 'TELEGRAPH': return 'tele';
      case 'ATTACK': return this.attack === 'slam' ? 'slam' : 'attack';
      case 'RECOVER': return 'tired';
      default: return Math.floor(this.animClock * 1.5) % 2 ? 'idle' : 'walk2';
    }
  }

  /** 像素緩衝層（世界座標） */
  draw(ctx: CanvasRenderingContext2D, time: number) {
    const S = getSprites();
    this.animClock += 1 / 60;
    const { x, y } = this.pos;
    const pose = this.pose;
    const img = (this.flash > 0 ? S.beastWhite : S.beast)[pose];
    const dirX = this.state === 'TELEGRAPH' || this.state === 'ATTACK' ? this.atkDir.x : Math.cos(this.facing);
    const flip = dirX < 0;
    const shake = this.state === 'TELEGRAPH' ? (Math.floor(time * 30) % 2 ? PX : -PX) : 0;
    blit(ctx, S.shadowL, x, y + 46, { ay: 0.5 });
    if (this.state === 'RECOVER' && this.hp > 0) {
      // 破綻金色虛線圈
      ctx.strokeStyle = Math.floor(time * 8) % 2 ? '#ffd23f' : '#b8901f';
      ctx.lineWidth = 4;
      ctx.setLineDash([12, 8]);
      ctx.beginPath();
      ctx.ellipse(x, y + 30, this.radius + 22, (this.radius + 22) * 0.45, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    // 圖中身體中心約在 (42, 34) 像素
    blit(ctx, img, x + shake, y - 34 * PX + img.height * PX, { ax: 42 / img.width, ay: 1, flip });

    if (this.state === 'RECOVER' && this.hp > 0) {
      // 喘氣蒸氣（像素雲）
      for (let i = 0; i < 3; i++) {
        const t = (time * 1.1 + i / 3) % 1;
        const hx = x + (flip ? -1 : 1) * 56;
        ctx.globalAlpha = (1 - t) * 0.85;
        ctx.fillStyle = '#d9d2e0';
        const s = Math.round((3 + t * 4)) * PX;
        ctx.fillRect(Math.round((hx + (i - 1) * 10) / PX) * PX, Math.round((y - 40 - t * 40) / PX) * PX, s, s);
      }
      ctx.globalAlpha = 1;
    }
  }

  /** 全解析度文字層 */
  drawOverlay(ctx: CanvasRenderingContext2D, time: number) {
    if (this.hp <= 0) return;
    const x = this.pos.x;
    const y = Math.max(this.pos.y, 230); // 不要被上方 HUD 擋住
    if (this.state === 'TELEGRAPH') {
      pixelText(ctx, '!', x, y - 110 + (Math.floor(time * 12) % 2) * 4, 48, '#ff3b2a');
    } else if (this.state === 'RECOVER') {
      const k = 1 - this.stateTime / MONSTER_TUNING.recoverDur;
      pixelText(ctx, '破綻！', x, y - 120, 24, '#ffd23f');
      ctx.fillStyle = '#1a1222';
      ctx.fillRect(Math.round(x - 34), Math.round(y - 100), 68, 10);
      ctx.fillStyle = '#ffd23f';
      ctx.fillRect(Math.round(x - 32), Math.round(y - 98), Math.round(64 * k / 2) * 2, 6);
    }
  }

  /** 地面紅框預警：需在所有角色之前繪製（抖色像素風） */
  drawTelegraph(ctx: CanvasRenderingContext2D) {
    if (this.state !== 'TELEGRAPH' || this.hp <= 0) return;
    const p = this.telegraphProgress;
    const T = MONSTER_TUNING;
    ctx.save();
    ctx.beginPath();
    ctx.arc(ARENA.cx, ARENA.cy, ARENA.r, 0, Math.PI * 2);
    ctx.clip();
    const lo = ditherPattern(ctx, '#ff2a2a', 'lo');
    const hi = ditherPattern(ctx, '#ff4a3a', 'mid');
    if (this.attack === 'charge') {
      const w = this.radius * 2 + 16;
      ctx.translate(this.atkOrigin.x, this.atkOrigin.y);
      ctx.rotate(Math.atan2(this.atkDir.y, this.atkDir.x));
      const L = T.chargeLength + this.radius;
      ctx.fillStyle = lo;
      ctx.fillRect(0, -w / 2, L, w);
      ctx.fillStyle = hi;
      ctx.fillRect(0, -w / 2, L * p, w);
      ctx.strokeStyle = '#ff3b2a';
      ctx.lineWidth = 4;
      ctx.strokeRect(0, -w / 2, L, w);
      // 由 0% 填滿至 100% 的亮紅進度條
      ctx.fillStyle = '#ff5a3a';
      ctx.fillRect(0, -4, L * p, 8);
      ctx.fillStyle = '#ffd0c0';
      ctx.fillRect(Math.max(0, L * p - 8), -4, 8, 8);
      // 箭頭
      ctx.fillStyle = '#ff3b2a';
      for (let i = 1; i <= 3; i++) {
        const ax = (L * i) / 4;
        ctx.beginPath();
        ctx.moveTo(ax - 16, -16); ctx.lineTo(ax + 6, 0); ctx.lineTo(ax - 16, 16); ctx.lineTo(ax - 10, 0);
        ctx.fill();
      }
    } else {
      const R = T.slamRadius;
      ctx.translate(this.pos.x, this.pos.y);
      ctx.fillStyle = lo;
      ctx.beginPath();
      ctx.arc(0, 0, R, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = hi;
      ctx.beginPath();
      ctx.arc(0, 0, R * p, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ff3b2a';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, R, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#ff5a3a';
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.arc(0, 0, R - 8, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function segDist(p: Vec2, a: Vec2, b: Vec2) {
  const abx = b.x - a.x, aby = b.y - a.y;
  const l2 = abx * abx + aby * aby;
  let t = l2 > 0 ? ((p.x - a.x) * abx + (p.y - a.y) * aby) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + abx * t), p.y - (a.y + aby * t));
}

/** Milestone 1：不會動的木樁 */
export class TrainingDummy implements HitTarget {
  pos: Vec2;
  radius = 28;
  hp = 999999;
  maxHp = 999999;
  readonly name = '訓練木樁';
  private flash = 0;
  private wobble = 0;
  totalDamage = 0;
  lastHit = 0;
  constructor(x = ARENA.cx, y = ARENA.cy - 60) {
    this.pos = { x, y };
  }
  isExposed() { return false; }
  takeHit(dmg: number) {
    this.totalDamage += dmg;
    this.lastHit = dmg;
    this.flash = 0.08;
    this.wobble = 1;
  }
  update(dt: number) {
    if (this.flash > 0) this.flash -= dt;
    this.wobble = Math.max(0, this.wobble - dt * 3);
  }
  draw(ctx: CanvasRenderingContext2D, time: number) {
    const S = getSprites();
    const { x, y } = this.pos;
    const tilt = Math.sin(time * 40) * this.wobble * 0.12;
    blit(ctx, S.shadowS, x, y + 26, { ay: 0.5 });
    blit(ctx, this.flash > 0 ? S.dummyWhite : S.dummy, x, y + 28, { ay: 1, rot: tilt || undefined });
  }
}
