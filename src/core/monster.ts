// 魔物 AI 狀態機、紅框預警、判定框；以及訓練用木樁
import type { MonsterDef, MonsterState, Vec2, HitTarget } from '../types';
import { Engine, ARENA, clampToArena, hexA } from './engine';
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

  draw(ctx: CanvasRenderingContext2D, time: number) {
    const { x, y } = this.pos;
    const r = this.radius;
    const dead = this.hp <= 0;
    const bob = this.state === 'RECOVER' ? Math.sin(time * 6) * 2.5 : 0;

    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.beginPath();
    ctx.ellipse(x, y + r * 0.75, r * 1.05, r * 0.45, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.translate(x, y + bob);
    ctx.rotate(this.facing);
    const white = this.flash > 0;
    // 尾巴
    ctx.fillStyle = white ? '#fff' : dead ? '#4a3a33' : '#8a3b1f';
    ctx.beginPath();
    ctx.moveTo(-r * 0.6, -r * 0.3); ctx.lineTo(-r * 1.8, 0); ctx.lineTo(-r * 0.6, r * 0.3);
    ctx.fill();
    // 身體
    ctx.fillStyle = white ? '#fff' : dead ? '#5b4a42' : this.state === 'TELEGRAPH' ? '#d2552a' : '#b8471f';
    ctx.beginPath();
    ctx.ellipse(0, 0, r, r * 0.85, 0, 0, Math.PI * 2);
    ctx.fill();
    // 背部岩甲
    ctx.fillStyle = white ? '#fff' : '#3a2a26';
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.moveTo(-r * 0.2 + i * r * 0.35, -r * 0.15);
      ctx.lineTo(-r * 0.05 + i * r * 0.35, 0);
      ctx.lineTo(-r * 0.2 + i * r * 0.35, r * 0.15);
      ctx.fill();
    }
    // 熔岩紋
    if (!white && !dead) {
      ctx.strokeStyle = '#ffb347';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-r * 0.7, 0); ctx.lineTo(r * 0.3, 0);
      ctx.stroke();
    }
    // 頭與角
    ctx.fillStyle = white ? '#fff' : dead ? '#5b4a42' : '#c9542a';
    ctx.beginPath();
    ctx.arc(r * 0.85, 0, r * 0.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = white ? '#fff' : '#f0e4cf';
    ctx.beginPath();
    ctx.moveTo(r * 0.95, -r * 0.3); ctx.lineTo(r * 1.45, -r * 0.55); ctx.lineTo(r * 1.1, -r * 0.12);
    ctx.moveTo(r * 0.95, r * 0.3); ctx.lineTo(r * 1.45, r * 0.55); ctx.lineTo(r * 1.1, r * 0.12);
    ctx.fill();
    // 眼
    ctx.fillStyle = dead ? '#222' : this.state === 'RECOVER' ? '#ffe9a8' : '#ffef5a';
    ctx.beginPath();
    ctx.arc(r * 1.05, -r * 0.18, 4, 0, Math.PI * 2);
    ctx.arc(r * 1.05, r * 0.18, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 破綻：金色外框 + 喘氣標記
    if (this.state === 'RECOVER' && !dead) {
      const k = 1 - this.stateTime / MONSTER_TUNING.recoverDur;
      ctx.strokeStyle = `rgba(255,210,63,${0.5 + 0.3 * Math.sin(time * 10)})`;
      ctx.lineWidth = 4;
      ctx.setLineDash([10, 8]);
      ctx.beginPath();
      ctx.arc(x, y + bob, r + 10, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      // 喘氣雲朵
      for (let i = 0; i < 3; i++) {
        const t = (time * 1.3 + i / 3) % 1;
        ctx.globalAlpha = (1 - t) * 0.8;
        ctx.fillStyle = '#e6edf5';
        ctx.beginPath();
        ctx.arc(x - 18 + i * 18, y - r - 18 - t * 24, 5 + t * 5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.font = '800 16px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffd23f';
      ctx.strokeStyle = 'rgba(0,0,0,0.7)';
      ctx.lineWidth = 3;
      ctx.strokeText('破綻！', x, y - r - 54);
      ctx.fillText('破綻！', x, y - r - 54);
      // 剩餘時間條
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillRect(x - 30, y - r - 44, 60, 5);
      ctx.fillStyle = '#ffd23f';
      ctx.fillRect(x - 30, y - r - 44, 60 * k, 5);
    }
  }

  /** 地面紅框預警：需在所有角色之前繪製 */
  drawTelegraph(ctx: CanvasRenderingContext2D) {
    if (this.state !== 'TELEGRAPH' || this.hp <= 0) return;
    const p = this.telegraphProgress;
    const T = MONSTER_TUNING;
    ctx.save();
    // 預警區域只畫在鬥技場內
    ctx.beginPath();
    ctx.arc(ARENA.cx, ARENA.cy, ARENA.r, 0, Math.PI * 2);
    ctx.clip();
    if (this.attack === 'charge') {
      const w = this.radius * 2 + 16;
      ctx.translate(this.atkOrigin.x, this.atkOrigin.y);
      ctx.rotate(Math.atan2(this.atkDir.y, this.atkDir.x));
      const L = T.chargeLength + this.radius;
      ctx.fillStyle = 'rgba(255,40,40,0.18)';
      ctx.fillRect(0, -w / 2, L, w);
      ctx.strokeStyle = 'rgba(255,60,60,0.85)';
      ctx.lineWidth = 3;
      ctx.strokeRect(0, -w / 2, L, w);
      // 由 0% 填滿至 100% 的亮紅進度條
      ctx.fillStyle = 'rgba(255,50,50,0.38)';
      ctx.fillRect(0, -w / 2, L * p, w);
      ctx.fillStyle = '#ff3b3b';
      ctx.fillRect(0, -3, L * p, 6);
      // 箭頭
      ctx.fillStyle = 'rgba(255,80,80,0.6)';
      for (let i = 1; i <= 3; i++) {
        const ax = (L * i) / 4;
        ctx.beginPath();
        ctx.moveTo(ax - 14, -14); ctx.lineTo(ax + 6, 0); ctx.lineTo(ax - 14, 14);
        ctx.fill();
      }
    } else {
      const R = T.slamRadius;
      ctx.translate(this.pos.x, this.pos.y);
      ctx.fillStyle = 'rgba(255,40,40,0.18)';
      ctx.beginPath();
      ctx.arc(0, 0, R, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,60,60,0.85)';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,50,50,0.35)';
      ctx.beginPath();
      ctx.arc(0, 0, R * p, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ff3b3b';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(0, 0, R - 4, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p);
      ctx.stroke();
    }
    ctx.restore();
    // 頭頂驚嘆號
    ctx.font = '900 26px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = hexA('#ff3b3b', 0.6 + 0.4 * Math.sin(this.stateTime * 30));
    ctx.fillText('!', this.pos.x, this.pos.y - this.radius - 20);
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
    const { x, y } = this.pos;
    const tilt = Math.sin(time * 40) * this.wobble * 0.15;
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.beginPath();
    ctx.ellipse(x, y + 22, 30, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.save();
    ctx.translate(x, y + 20);
    ctx.rotate(tilt);
    const white = this.flash > 0;
    ctx.fillStyle = white ? '#fff' : '#8b6a43';
    ctx.fillRect(-12, -60, 24, 60);
    ctx.fillStyle = white ? '#fff' : '#a88252';
    ctx.fillRect(-34, -48, 68, 12);
    ctx.fillStyle = white ? '#fff' : '#c9a06b';
    ctx.beginPath();
    ctx.arc(0, -66, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}
