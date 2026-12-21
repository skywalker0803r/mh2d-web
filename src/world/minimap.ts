// 小地圖：只顯示走過（看過）的地方；Rank 環線、營地 / 前哨、已發現的採集點與魔物
import { BAND, type World, type BiomeId } from './world';
import type { Vec2 } from '../types';

/** 探索格大小（世界單位） */
const FOG = 160;
/** 視野半徑：走過的地方周圍這麼遠會被揭開 */
export const REVEAL = 720;
/** 小地圖顯示範圍（以玩家為中心的半徑） */
const VIEW_R = 2600;

const BIOME_COL: Record<BiomeId, string> = { lava: '#4a2a26', thunder: '#24402f', azure: '#26324e' };

export interface MapMonster { pos: Vec2; isMob: boolean; hp: number; aggro: boolean; seen: boolean; lastSeen: Vec2 | null }

export class Minimap {
  private explored = new Set<number>();
  private n: number;
  private last = 0;
  constructor(private world: World, private canvas: HTMLCanvasElement) {
    this.n = Math.ceil((world.radius * 2) / FOG) + 2;
  }
  private cell(x: number, y: number) {
    const i = Math.floor((x + this.world.radius) / FOG), j = Math.floor((y + this.world.radius) / FOG);
    return i * this.n + j;
  }
  isExplored(x: number, y: number) {
    return this.explored.has(this.cell(x, y));
  }
  /** 揭開玩家附近 */
  reveal(p: Vec2) {
    const r = REVEAL;
    for (let x = p.x - r; x <= p.x + r; x += FOG) {
      for (let y = p.y - r; y <= p.y + r; y += FOG) {
        if ((x - p.x) ** 2 + (y - p.y) ** 2 <= r * r) this.explored.add(this.cell(x, y));
      }
    }
  }
  get exploredCount() {
    return this.explored.size;
  }

  /** 約 10fps 重畫 */
  draw(player: Vec2, facing: number, monsters: MapMonster[], now: number, force = false) {
    if (!force && now - this.last < 100) return;
    this.last = now;
    const cv = this.canvas;
    const S = cv.width; // 正方形
    const g = cv.getContext('2d')!;
    const k = S / (VIEW_R * 2);
    const toX = (x: number) => (x - player.x) * k + S / 2;
    const toY = (y: number) => (y - player.y) * k + S / 2;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.imageSmoothingEnabled = false;
    g.fillStyle = '#0b0910';
    g.fillRect(0, 0, S, S);
    // 已探索的格子
    const w = this.world;
    const cs = Math.max(1, Math.ceil(FOG * k));
    for (let x = player.x - VIEW_R; x < player.x + VIEW_R; x += FOG) {
      for (let y = player.y - VIEW_R; y < player.y + VIEW_R; y += FOG) {
        const gx = Math.floor(x / FOG) * FOG, gy = Math.floor(y / FOG) * FOG;
        if (!this.explored.has(this.cell(gx + 1, gy + 1))) continue;
        if (gx * gx + gy * gy > w.radius * w.radius) continue;
        g.fillStyle = BIOME_COL[w.biomeAt(gx + FOG / 2, gy + FOG / 2)];
        g.fillRect(Math.floor(toX(gx)), Math.floor(toY(gy)), cs, cs);
      }
    }
    // Rank 環線
    g.strokeStyle = 'rgba(255,210,63,0.35)';
    g.lineWidth = 1;
    const dmin = Math.max(0, Math.hypot(player.x, player.y) - VIEW_R * 1.5);
    const dmax = Math.hypot(player.x, player.y) + VIEW_R * 1.5;
    for (let b = Math.max(1, Math.floor(dmin / BAND)); b * BAND <= Math.min(dmax, w.radius); b++) {
      g.beginPath();
      g.arc(toX(0), toY(0), b * BAND * k, 0, Math.PI * 2);
      g.stroke();
    }
    // 世界邊緣
    g.strokeStyle = 'rgba(160,160,200,0.5)';
    g.beginPath();
    g.arc(toX(0), toY(0), w.radius * k, 0, Math.PI * 2);
    g.stroke();
    // 採集點（已探索才顯示）
    for (const nd of w.nodes) {
      if (nd.taken || !this.isExplored(nd.x, nd.y)) continue;
      const x = toX(nd.x), y = toY(nd.y);
      if (x < -2 || y < -2 || x > S + 2 || y > S + 2) continue;
      g.fillStyle = nd.kind === 'herb' ? '#6fdc5a' : '#e8dcb8';
      g.fillRect(Math.round(x) - 1, Math.round(y) - 1, 2, 2);
    }
    // 魔物：大型魔物看過就標在最後看到的位置；小怪只在附近時顯示
    for (const m of monsters) {
      if (m.hp <= 0) continue;
      const p = m.isMob ? (Math.hypot(m.pos.x - player.x, m.pos.y - player.y) < 900 ? m.pos : null) : m.lastSeen;
      if (!p) continue;
      const x = toX(p.x), y = toY(p.y);
      if (x < -4 || y < -4 || x > S + 4 || y > S + 4) continue;
      if (m.isMob) {
        g.fillStyle = '#ff9a6a';
        g.fillRect(Math.round(x) - 1, Math.round(y) - 1, 2, 2);
      } else {
        g.fillStyle = '#1a1222';
        g.fillRect(Math.round(x) - 4, Math.round(y) - 4, 8, 8);
        g.fillStyle = m.aggro ? '#ff3b2a' : '#ff8a3a';
        g.fillRect(Math.round(x) - 3, Math.round(y) - 3, 6, 6);
      }
    }
    // 營地 / 前哨
    for (const o of w.outposts) {
      const x = toX(o.x), y = toY(o.y);
      if (x < -6 || y < -6 || x > S + 6 || y > S + 6) continue;
      g.fillStyle = '#1a1222';
      g.beginPath(); g.moveTo(x, y - 6); g.lineTo(x + 6, y + 4); g.lineTo(x - 6, y + 4); g.closePath(); g.fill();
      g.fillStyle = o.main ? '#ffd23f' : '#c9a36a';
      g.beginPath(); g.moveTo(x, y - 4); g.lineTo(x + 4, y + 3); g.lineTo(x - 4, y + 3); g.closePath(); g.fill();
    }
    // 營地方向箭頭（營地在畫面外時，貼在邊緣指向主營地）
    const cx = toX(0), cy = toY(0);
    if (cx < 0 || cy < 0 || cx > S || cy > S) {
      const a = Math.atan2(cy - S / 2, cx - S / 2);
      const ex = S / 2 + Math.cos(a) * (S / 2 - 7), ey = S / 2 + Math.sin(a) * (S / 2 - 7);
      g.fillStyle = '#ffd23f';
      g.beginPath();
      g.moveTo(ex + Math.cos(a) * 5, ey + Math.sin(a) * 5);
      g.lineTo(ex + Math.cos(a + 2.4) * 5, ey + Math.sin(a + 2.4) * 5);
      g.lineTo(ex + Math.cos(a - 2.4) * 5, ey + Math.sin(a - 2.4) * 5);
      g.closePath();
      g.fill();
    }
    // 玩家
    g.save();
    g.translate(S / 2, S / 2);
    g.rotate(facing);
    g.fillStyle = '#1a1222';
    g.beginPath(); g.moveTo(7, 0); g.lineTo(-5, 5); g.lineTo(-5, -5); g.closePath(); g.fill();
    g.fillStyle = '#ffffff';
    g.beginPath(); g.moveTo(5, 0); g.lineTo(-3, 3); g.lineTo(-3, -3); g.closePath(); g.fill();
    g.restore();
  }
}
