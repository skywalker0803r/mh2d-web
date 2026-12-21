// 資料驅動的魔物 AI 狀態機、5 種紅框預警、判定框、暈眩；以及訓練用木樁
import { t } from '../i18n';
import type { MonsterDef, MonsterState, Vec2, HitTarget, AttackDef } from '../types';
import { Engine, ARENA, clampToArena, clampTarget, angleDiff, getBounds, camera } from './engine';
import { getSprites } from '../art/sprites';
import { getMonsterArt } from '../art/monsters';
import { blit, ditherPattern, pixelText, PX } from '../art/draw';
import type { Player } from './player';
import { scaledMonsterStats } from '../data/monsters';
import { sfx } from '../audio/sfx';

export const MONSTER_TUNING = {
  introIdle: 1.2,
  telegraphMin: 0.85,
  telegraphMax: 1.1,
  recoverDur: 1.5,
  stunDur: 2.5,
  stunBase: 100,
  stunGrowth: 1.6,
  chaseTimeout: 2.6,
  postRecoverIdle: 0.25,
  leapHeight: 70,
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
  next: AttackDef;
  attack: AttackDef;
  telegraphDur = 1;
  /** 預警開始時鎖定的幾何 */
  atkDir: Vec2 = { x: 0, y: 1 };
  private atkOrigin: Vec2 = { x: 0, y: 0 };
  private atkTarget: Vec2 = { x: 0, y: 0 };
  private rainPts: Vec2[] = [];
  private proj: Vec2 = { x: 0, y: 0 };
  private prevProj: Vec2 = { x: 0, y: 0 };
  private prevPos: Vec2 = { x: 0, y: 0 };
  private attackResolved = false;
  private dodgeCounted = false;
  private flash = 0;
  private recoverDur = MONSTER_TUNING.recoverDur;
  stunned = false;
  private teleSound: { stop(f?: number): void } | null = null;
  stun = 0;
  stunMax = MONSTER_TUNING.stunBase;
  /** 驗收統計 */
  stats = { attacks: 0, damageOutsideAttack: 0, stuns: 0, byAttack: {} as Record<string, number> };
  readonly name: string;

  // ── 開放世界 ──
  /** 是否已注意到玩家（未注意時由 roam() 在家附近遊蕩） */
  aggro = true;
  /** 家（大型魔物的空地中心 / 小怪群的位置） */
  home: Vec2;
  roamRadius = 220;
  private wander: Vec2 | null = null;
  private wanderWait = 0;
  /** 小怪：顯示頭上血條、不顯示招式名稱 */
  readonly isMob: boolean;
  /** 已處理死亡（掉落、統計） */
  deathHandled = false;
  /** 死亡經過時間（屍體淡出用） */
  deadTime = 0;
  /** 小地圖：玩家看過、最後看到的位置 */
  seen = false;
  lastSeen: Vec2 | null = null;

  constructor(public def: MonsterDef, public rank: number, x = ARENA.cx, y = ARENA.cy - 150) {
    const s = scaledMonsterStats(def, rank);
    this.pos = { x, y };
    this.radius = def.radius;
    this.hp = this.maxHp = s.hp;
    this.damage = s.damage;
    this.speed = def.speed;
    this.name = def.name;
    this.attack = this.next = def.attacks[0];
    this.pickNext(Infinity);
    this.home = { x, y };
    this.isMob = def.id.startsWith('mob_');
  }

  /** 未注意到玩家：在家附近慢慢走、停一下、再走 */
  roam(dt: number) {
    this.stateTime += dt;
    if (this.flash > 0) this.flash -= dt;
    if (this.hp <= 0) return;
    if (this.wanderWait > 0) {
      this.wanderWait -= dt;
      if (this.state !== 'IDLE') this.setState('IDLE');
      return;
    }
    if (!this.wander) {
      const a = Math.random() * Math.PI * 2, r = Math.random() * this.roamRadius;
      this.wander = { x: this.home.x + Math.cos(a) * r, y: this.home.y + Math.sin(a) * r };
    }
    const dx = this.wander.x - this.pos.x, dy = this.wander.y - this.pos.y;
    const d = Math.hypot(dx, dy);
    if (d < 12) {
      this.wander = null;
      this.wanderWait = 1 + Math.random() * 2.5;
      return;
    }
    if (this.state !== 'CHASE') this.setState('CHASE');
    this.facing = Math.atan2(dy, dx);
    const sp = this.speed * 0.4;
    this.pos.x += (dx / d) * sp * dt;
    this.pos.y += (dy / d) * sp * dt;
    // 卡在障礙物上就換個目的地
    if (clampToArena(this.pos, this.radius) && Math.random() < dt * 2) this.wander = null;
  }

  /** 注意到玩家：短暫停頓（吼叫）後開始戰鬥 */
  wake() {
    if (this.aggro || this.hp <= 0) return;
    this.aggro = true;
    this.idleDur = this.isMob ? 0.35 : 0.7;
    this.setState('IDLE');
    if (!this.isMob) sfx.growl(this.def.id);
  }

  /** 玩家跑遠：放棄追擊、回家附近遊蕩（只在沒有出招時） */
  calm(): boolean {
    if (!this.aggro || this.hp <= 0) return false;
    if (this.state !== 'IDLE' && this.state !== 'CHASE') return false;
    this.aggro = false;
    this.wander = { ...this.home };
    this.wanderWait = 0;
    this.silence();
    this.setState('IDLE');
    return true;
  }

  isExposed() { return this.state === 'RECOVER'; }

  takeHit(dmg: number) {
    this.hp = Math.max(0, this.hp - dmg);
    this.flash = 0.08; // 受擊閃白 80ms
    if (this.hp <= 0) { this.teleSound?.stop(); this.teleSound = null; }
  }
  /** 離開狩獵時收掉持續音 */
  silence() { this.teleSound?.stop(0.02); this.teleSound = null; }

  /** 大錘暈眩：達門檻時回傳 true */
  addStun(v: number): boolean {
    if (this.hp <= 0 || this.state === 'RECOVER') return false;
    this.stun += v;
    if (this.stun < this.stunMax) return false;
    this.stun = 0;
    this.stunMax *= MONSTER_TUNING.stunGrowth;
    this.stunned = true;
    this.stats.stuns++;
    this.recoverDur = MONSTER_TUNING.stunDur;
    this.teleSound?.stop();
    this.teleSound = null;
    this.setState('RECOVER');
    return true;
  }

  get telegraphProgress() {
    return this.state === 'TELEGRAPH' ? Math.min(1, this.stateTime / this.telegraphDur) : 0;
  }
  get recoverProgress() {
    return this.state === 'RECOVER' ? this.stateTime / this.recoverDur : 0;
  }

  private setState(s: MonsterState) {
    this.state = s;
    this.stateTime = 0;
  }

  /** 依權重挑選距離允許的招式（dist=Infinity 時不限距離） */
  private pickNext(dist: number) {
    const pool = this.def.attacks.filter((a) => dist === Infinity || dist >= a.minRange);
    const list = pool.length ? pool : this.def.attacks;
    let total = 0;
    for (const a of list) total += a.weight;
    let r = Math.random() * total;
    for (const a of list) {
      r -= a.weight;
      if (r <= 0) { this.next = a; return; }
    }
    this.next = list[list.length - 1];
  }

  update(dt: number, player: Player, engine: Engine) {
    const T = MONSTER_TUNING;
    this.stateTime += dt;
    if (this.flash > 0) this.flash -= dt;
    if (this.hp <= 0) return;

    const dx = player.pos.x - this.pos.x;
    const dy = player.pos.y - this.pos.y;
    const dist = Math.hypot(dx, dy) || 0.001;
    this.prevPos.x = this.pos.x;
    this.prevPos.y = this.pos.y;

    switch (this.state) {
      case 'IDLE':
        if (this.stateTime >= this.idleDur) {
          this.pickNext(Infinity);
          this.setState('CHASE');
        }
        break;
      case 'CHASE': {
        if (player.dead) break;
        this.facing = Math.atan2(dy, dx);
        const a = this.next;
        if (dist < a.minRange) this.pickNext(dist); // 太近：換成近距離招式
        const b = this.next;
        if ((dist >= b.minRange && dist <= b.maxRange) || this.stateTime >= T.chaseTimeout) {
          this.beginTelegraph(player, engine);
        } else {
          this.pos.x += (dx / dist) * this.speed * dt;
          this.pos.y += (dy / dist) * this.speed * dt;
        }
        break;
      }
      case 'TELEGRAPH':
        if (this.stateTime >= this.telegraphDur) this.beginAttack(engine);
        break;
      case 'ATTACK':
        this.updateAttack(dt, engine);
        this.resolveHurtbox(player, engine);
        if (this.stateTime >= this.attack.active) this.endAttack(engine);
        break;
      case 'RECOVER':
        if (this.stateTime >= this.recoverDur) {
          this.idleDur = T.postRecoverIdle;
          this.stunned = false;
          this.recoverDur = T.recoverDur;
          this.setState('IDLE');
        }
        break;
    }
    if (clampToArena(this.pos, this.radius) && this.state === 'ATTACK' && this.attack.motion === 'dash') {
      engine.shake(8); // 撞牆：提早結束衝撞
      this.endAttack(engine);
    }
  }

  private beginTelegraph(player: Player, engine: Engine) {
    const a = this.next;
    this.attack = a;
    const dx = player.pos.x - this.pos.x;
    const dy = player.pos.y - this.pos.y;
    const d = Math.hypot(dx, dy) || 1;
    this.atkDir = { x: dx / d, y: dy / d };
    this.facing = Math.atan2(dy, dx);
    this.atkOrigin = { x: this.pos.x, y: this.pos.y };
    this.atkTarget = { x: player.pos.x, y: player.pos.y };
    clampTarget(this.atkTarget, (a.radius ?? 40) * 0.5);
    if (a.shape === 'rain') {
      this.rainPts = [{ ...this.atkTarget }];
      const n = a.count ?? 5;
      for (let i = 1; i < n; i++) {
        const ang = (i / (n - 1)) * Math.PI * 2 + Math.random() * 0.8;
        const rr = (a.spread ?? 160) * (0.55 + Math.random() * 0.45);
        const p = { x: this.atkTarget.x + Math.cos(ang) * rr, y: this.atkTarget.y + Math.sin(ang) * rr };
        clampTarget(p, (a.radius ?? 50) * 0.6);
        this.rainPts.push(p);
      }
    }
    const T = MONSTER_TUNING;
    this.telegraphDur = T.telegraphMin + Math.random() * (T.telegraphMax - T.telegraphMin);
    this.setState('TELEGRAPH');
    // 預警音：音高隨進度條上升，填滿那一刻發出提示音
    this.teleSound = sfx.telegraph(this.telegraphDur, this.def.id);
    void engine;
  }

  private beginAttack(engine: Engine) {
    const a = this.attack;
    this.attackResolved = false;
    this.dodgeCounted = false;
    this.stats.attacks++;
    this.stats.byAttack[a.id] = (this.stats.byAttack[a.id] ?? 0) + 1;
    this.setState('ATTACK');
    this.teleSound?.stop(0.02);
    this.teleSound = null;
    sfx.telePeak(this.def.id);
    sfx.attack(a.id);
    this.proj = { ...this.atkOrigin };
    this.prevProj = { ...this.atkOrigin };
    if (a.shape === 'circle' && a.anchor === 'self') {
      engine.shake(10);
      engine.ring(this.pos.x, this.pos.y, this.radius, a.radius!, '#ff7b3a', 0.35);
      engine.puff(this.pos.x, this.pos.y, 18, '#8a7a70', 260);
    } else if (a.shape === 'rain') {
      engine.shake(9);
      for (const p of this.rainPts) {
        engine.bolt(p.x, p.y);
        engine.ring(p.x, p.y, 8, a.radius!, '#9ff3ff', 0.3);
        engine.sparks(p.x, p.y, -Math.PI / 2, 8, ['#ffffff', '#9ff3ff', '#ffe14a']);
      }
    } else if (a.shape === 'cone') {
      engine.shake(a.id === 'breath' ? 8 : 6);
    } else {
      engine.shake(5);
    }
  }

  private updateAttack(dt: number, engine: Engine) {
    const a = this.attack;
    const k = Math.min(1, this.stateTime / a.active);
    if (a.motion === 'dash') {
      const sp = a.length! / a.active;
      this.pos.x += this.atkDir.x * sp * dt;
      this.pos.y += this.atkDir.y * sp * dt;
      if (Math.random() < 0.6) engine.puff(this.pos.x, this.pos.y + this.radius * 0.6, 1, '#7a6a60', 40);
    } else if (a.motion === 'leap') {
      this.pos.x = this.atkOrigin.x + (this.atkTarget.x - this.atkOrigin.x) * k;
      this.pos.y = this.atkOrigin.y + (this.atkTarget.y - this.atkOrigin.y) * k;
    } else if (a.motion === 'projectile') {
      this.prevProj = { ...this.proj };
      const L = a.length! * k;
      this.proj = { x: this.atkOrigin.x + this.atkDir.x * L, y: this.atkOrigin.y + this.atkDir.y * L };
      engine.sparks(this.proj.x, this.proj.y, Math.atan2(-this.atkDir.y, -this.atkDir.x), 2, ['#ffd25a', '#ff7a1a', '#7fd3ff']);
    }
    if (a.id === 'breath') {
      // 火焰粒子沿扇形噴出
      const base = Math.atan2(this.atkDir.y, this.atkDir.x);
      for (let i = 0; i < 8; i++) {
        const ang = base + (Math.random() - 0.5) * a.arc!;
        const sp = 600 + Math.random() * 500;
        engine.flame(this.pos.x + Math.cos(base) * this.radius, this.pos.y + Math.sin(base) * this.radius, ang, sp, a.radius! / sp);
      }
    }
  }

  private endAttack(engine: Engine) {
    const a = this.attack;
    if (a.motion === 'leap') {
      sfx.impact('land');
      engine.shake(9);
      engine.ring(this.pos.x, this.pos.y, 20, a.radius!, '#ffe14a', 0.3);
      engine.puff(this.pos.x, this.pos.y + 20, 12, '#8a8090', 200);
    } else if (a.motion === 'projectile') {
      sfx.impact('explode');
      engine.ring(this.proj.x, this.proj.y, 10, 70, '#ff7a1a', 0.3);
      engine.sparks(this.proj.x, this.proj.y, 0, 14, ['#ffd25a', '#ff7a1a', '#7fd3ff']);
    }
    this.recoverDur = MONSTER_TUNING.recoverDur;
    this.setState('RECOVER');
    sfx.tired();
  }

  /** 只在 ATTACK 期間呼叫：開啟 Hurtbox，每招最多命中一次 */
  private resolveHurtbox(player: Player, engine: Engine) {
    if (this.attackResolved || player.dead) return;
    if (this.state !== 'ATTACK') {
      this.stats.damageOutsideAttack++;
      return;
    }
    const a = this.attack;
    const pr = player.radius;
    const pp = player.pos;
    let inside = false;
    let from: Vec2 = this.pos;
    if (a.shape === 'line' && a.motion === 'dash') {
      inside = segDist(pp, this.prevPos, this.pos) <= this.radius + pr;
    } else if (a.shape === 'line' && a.motion === 'projectile') {
      inside = segDist(pp, this.prevProj, this.proj) <= a.width! / 2 + pr;
      from = this.proj;
    } else if (a.shape === 'circle') {
      const c = a.anchor === 'self' ? this.pos : this.atkTarget;
      inside = Math.hypot(pp.x - c.x, pp.y - c.y) <= a.radius! + pr * 0.5;
      from = c;
    } else if (a.shape === 'rain') {
      for (const p of this.rainPts) {
        if (Math.hypot(pp.x - p.x, pp.y - p.y) <= a.radius! + pr * 0.5) { inside = true; from = p; break; }
      }
    } else if (a.shape === 'cone') {
      const d = Math.hypot(pp.x - this.pos.x, pp.y - this.pos.y);
      const ang = Math.atan2(pp.y - this.pos.y, pp.x - this.pos.x);
      const extra = d > 1 ? Math.asin(Math.min(1, pr / d)) : Math.PI;
      inside = d <= a.radius! + pr * 0.5 && Math.abs(angleDiff(ang, Math.atan2(this.atkDir.y, this.atkDir.x))) <= a.arc! / 2 + extra;
    }
    if (!inside) return;
    if (player.invincible) {
      if (!this.dodgeCounted) {
        this.dodgeCounted = true;
        player.stats.dodgedHits++;
        engine.label(pp.x, pp.y - 36, t('fx.evade'), '#9fd8ff');
        sfx.evade();
      }
      return;
    }
    const dmg = Math.round(this.damage * a.dmgMul);
    if (player.receiveHit(dmg, from, engine, a.shape === 'circle' ? 560 : 640)) this.attackResolved = true;
  }

  // ───────────────────────── 繪製 ─────────────────────────
  private animClock = 0;
  private get pose(): string {
    if (this.hp <= 0) return 'dead';
    switch (this.state) {
      case 'CHASE': return Math.floor(this.animClock * (this.speed > 150 ? 10 : 7)) % 2 ? 'walk1' : 'walk2';
      case 'TELEGRAPH': return 'tele';
      case 'ATTACK': return this.attack.motion === 'dash' || this.attack.motion === 'leap' ? 'attack' : 'slam';
      case 'RECOVER': return 'tired';
      default: return Math.floor(this.animClock * 1.5) % 2 ? 'idle' : 'walk2';
    }
  }

  /** 像素緩衝層（世界座標） */
  draw(ctx: CanvasRenderingContext2D, time: number) {
    const S = getSprites();
    const art = getMonsterArt(this.def.id);
    this.animClock += 1 / 60;
    const { x, y } = this.pos;
    const pose = this.pose;
    const img = (this.flash > 0 ? art.white : art.poses)[pose];
    const dirX = this.state === 'TELEGRAPH' || this.state === 'ATTACK' ? this.atkDir.x : Math.cos(this.facing);
    const flip = dirX < 0;
    const shake = this.state === 'TELEGRAPH' ? (Math.floor(time * 30) % 2 ? PX : -PX) : 0;
    // 跳躍高度
    let lift = 0;
    if (this.state === 'ATTACK' && this.attack.motion === 'leap') {
      const k = this.stateTime / this.attack.active;
      lift = Math.sin(Math.PI * Math.min(1, k)) * MONSTER_TUNING.leapHeight;
    }
    const feet = (art.feetY - art.center[1]) * PX;
    blit(ctx, this.isMob ? S.shadowS : S.shadowL, x, y + feet, { ay: 0.5, alpha: lift > 0 ? 0.6 : 1 });
    if (this.state === 'RECOVER' && this.hp > 0) {
      ctx.strokeStyle = this.stunned ? (Math.floor(time * 8) % 2 ? '#ffe14a' : '#ffffff') : Math.floor(time * 8) % 2 ? '#ffd23f' : '#b8901f';
      ctx.lineWidth = 4;
      ctx.setLineDash([12, 8]);
      ctx.beginPath();
      ctx.ellipse(x, y + feet - 10, this.radius + 22, (this.radius + 22) * 0.45, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    blit(ctx, img, x + shake, y - lift - art.center[1] * PX + img.height * PX, { ax: art.center[0] / img.width, ay: 1, flip });

    // 火球
    if (this.state === 'ATTACK' && this.attack.motion === 'projectile') {
      const p = this.proj;
      const r = Math.round((this.attack.width! / 2) / PX) * PX;
      ctx.fillStyle = '#ff7a1a';
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffd25a';
      ctx.beginPath(); ctx.arc(p.x, p.y, r * 0.65, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#e0f6ff';
      ctx.beginPath(); ctx.arc(p.x, p.y, r * 0.3, 0, Math.PI * 2); ctx.fill();
    }

    if (this.state === 'RECOVER' && this.hp > 0) {
      if (this.stunned) {
        // 頭上轉圈的星星
        for (let i = 0; i < 3; i++) {
          const a = time * 5 + (i / 3) * Math.PI * 2;
          const sx = Math.round((x + Math.cos(a) * 30) / PX) * PX;
          const sy = Math.round((y - this.radius - 40 + Math.sin(a) * 8) / PX) * PX;
          ctx.fillStyle = '#ffe14a';
          ctx.fillRect(sx - 2, sy - 6, 4, 12);
          ctx.fillRect(sx - 6, sy - 2, 12, 4);
        }
      } else {
        for (let i = 0; i < 3; i++) {
          const t = (time * 1.1 + i / 3) % 1;
          const hx = x + (flip ? -1 : 1) * this.radius * 1.2;
          ctx.globalAlpha = (1 - t) * 0.85;
          ctx.fillStyle = '#d9d2e0';
          const s = Math.round(3 + t * 4) * PX;
          ctx.fillRect(Math.round((hx + (i - 1) * 10) / PX) * PX, Math.round((y - 40 - t * 40) / PX) * PX, s, s);
        }
        ctx.globalAlpha = 1;
      }
    }
  }

  /** 全解析度文字層 */
  drawOverlay(ctx: CanvasRenderingContext2D, time: number) {
    if (this.hp <= 0) return;
    const x = this.pos.x;
    if (this.isMob) {
      // 小怪：受傷後顯示小血條；預警時只顯示驚嘆號
      if (this.hp < this.maxHp) {
        const w = 44, top = this.pos.y - this.radius - 30;
        ctx.fillStyle = '#1a1222';
        ctx.fillRect(Math.round(x - w / 2 - 2), Math.round(top - 2), w + 4, 8);
        ctx.fillStyle = '#e4402a';
        ctx.fillRect(Math.round(x - w / 2), Math.round(top), Math.round((w * this.hp) / this.maxHp), 4);
      }
      if (this.state === 'TELEGRAPH') pixelText(ctx, '!', x, this.pos.y - this.radius - 40 + (Math.floor(time * 12) % 2) * 3, 32, '#ff3b2a');
      return;
    }
    const y = Math.max(this.pos.y, camera.y + 230); // 不要被上方 HUD 擋住
    if (this.state === 'TELEGRAPH') {
      pixelText(ctx, '!', x, y - 110 + (Math.floor(time * 12) % 2) * 4, 48, '#ff3b2a');
      pixelText(ctx, this.attack.name, x, y - 150, 24, '#ffb0a0');
    } else if (this.state === 'RECOVER') {
      const k = 1 - this.recoverProgress;
      pixelText(ctx, this.stunned ? t('fx.stun') : t('fx.opening'), x, y - 120, 24, this.stunned ? '#ffe14a' : '#ffd23f');
      ctx.fillStyle = '#1a1222';
      ctx.fillRect(Math.round(x - 34), Math.round(y - 100), 68, 10);
      ctx.fillStyle = '#ffd23f';
      ctx.fillRect(Math.round(x - 32), Math.round(y - 98), Math.round((64 * k) / 2) * 2, 6);
    }
  }

  /** 地面紅框預警：需在所有角色之前繪製（抖色像素風） */
  drawTelegraph(ctx: CanvasRenderingContext2D) {
    if (this.state !== 'TELEGRAPH' || this.hp <= 0) return;
    const p = this.telegraphProgress;
    const a = this.attack;
    ctx.save();
    getBounds().clip?.(ctx);
    const lo = ditherPattern(ctx, '#ff2a2a', 'lo');
    const hi = ditherPattern(ctx, '#ff4a3a', 'mid');
    const edge = '#ff3b2a';
    const dirA = Math.atan2(this.atkDir.y, this.atkDir.x);

    const circle = (cx: number, cy: number, R: number) => {
      ctx.fillStyle = lo;
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = hi;
      ctx.beginPath(); ctx.arc(cx, cy, R * p, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = edge; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = '#ff5a3a'; ctx.lineWidth = 8;
      ctx.beginPath(); ctx.arc(cx, cy, Math.max(4, R - 8), -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p); ctx.stroke();
    };

    if (a.shape === 'line') {
      const w = a.width ?? this.radius * 2 + 16;
      const L = a.length! + (a.motion === 'dash' ? this.radius : 0);
      ctx.translate(this.atkOrigin.x, this.atkOrigin.y);
      ctx.rotate(dirA);
      ctx.fillStyle = lo;
      ctx.fillRect(0, -w / 2, L, w);
      ctx.fillStyle = hi;
      ctx.fillRect(0, -w / 2, L * p, w);
      ctx.strokeStyle = edge;
      ctx.lineWidth = 4;
      ctx.strokeRect(0, -w / 2, L, w);
      // 由 0% 填滿至 100% 的亮紅進度條
      ctx.fillStyle = '#ff5a3a';
      ctx.fillRect(0, -4, L * p, 8);
      ctx.fillStyle = '#ffd0c0';
      ctx.fillRect(Math.max(0, L * p - 8), -4, 8, 8);
      ctx.fillStyle = edge;
      const ah = Math.min(16, w / 2 - 2);
      for (let i = 1; i <= 3; i++) {
        const ax = (L * i) / 4;
        ctx.beginPath();
        ctx.moveTo(ax - ah, -ah); ctx.lineTo(ax + 6, 0); ctx.lineTo(ax - ah, ah); ctx.lineTo(ax - ah * 0.6, 0);
        ctx.fill();
      }
    } else if (a.shape === 'circle') {
      const c = a.anchor === 'self' ? this.pos : this.atkTarget;
      circle(c.x, c.y, a.radius!);
      if (a.anchor === 'target') {
        // 落點十字準星
        ctx.strokeStyle = '#ffd0c0'; ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(c.x - 14, c.y); ctx.lineTo(c.x + 14, c.y);
        ctx.moveTo(c.x, c.y - 14); ctx.lineTo(c.x, c.y + 14);
        ctx.stroke();
      }
    } else if (a.shape === 'rain') {
      for (const pt of this.rainPts) circle(pt.x, pt.y, a.radius!);
    } else if (a.shape === 'cone') {
      const R = a.radius!;
      const a0 = dirA - a.arc! / 2, a1 = dirA + a.arc! / 2;
      const wedge = (r: number) => {
        ctx.beginPath();
        ctx.moveTo(this.pos.x, this.pos.y);
        ctx.arc(this.pos.x, this.pos.y, r, a0, a1);
        ctx.closePath();
      };
      ctx.fillStyle = lo; wedge(R); ctx.fill();
      ctx.fillStyle = hi; wedge(R * p); ctx.fill();
      ctx.strokeStyle = edge; ctx.lineWidth = 4; wedge(R); ctx.stroke();
      ctx.strokeStyle = '#ff5a3a'; ctx.lineWidth = 8;
      ctx.beginPath(); ctx.arc(this.pos.x, this.pos.y, R - 8, a0, a0 + (a1 - a0) * p); ctx.stroke();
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
  get name() { return t('dummy.name'); }
  private flash = 0;
  private wobble = 0;
  totalDamage = 0;
  lastHit = 0;
  stun = 0;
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
  addStun(v: number) {
    this.stun += v;
    return false;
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
