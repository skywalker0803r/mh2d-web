// 手機觸控：浮動虛擬搖桿 + 攻擊 / 翻滾 / 藥水 / 暫停按鈕（Pointer Events，多指同時操作）
import type { Input } from './input';

const STICK_R = 60; // 搖桿最大位移（px）

/** 螢幕座標 → 遊戲畫面座標（直拿強制橫向時，畫面被轉了 90°） */
export function toApp(x: number, y: number): { x: number; y: number } {
  if (document.body.classList.contains('force-landscape')) return { x: y, y: window.innerWidth - x };
  return { x, y };
}

export class TouchControls {
  /** 是否處於觸控模式（偵測到手指操作） */
  enabled = false;
  private stickId: number | null = null;
  private ox = 0;
  private oy = 0;
  private root = document.getElementById('touch')!;
  private zone = document.getElementById('stick-zone')!;
  private base = document.getElementById('stick-base')!;
  private knob = document.getElementById('stick-knob')!;
  private visible = false;

  constructor(private input: Input, private onPause: () => void, private onModeChange: (touch: boolean) => void) {
    // 模式切換：手指 → 觸控模式；真正的滑鼠 → 桌機模式
    window.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch' && !this.enabled) this.setEnabled(true);
      else if (e.pointerType === 'mouse' && this.enabled) this.setEnabled(false);
    }, { capture: true });
    if (window.matchMedia?.('(pointer: coarse)').matches) this.setEnabled(true);

    // 搖桿（畫面左半）
    this.zone.addEventListener('pointerdown', (e) => {
      if (this.stickId !== null) return;
      e.preventDefault();
      this.stickId = e.pointerId;
      this.zone.setPointerCapture?.(e.pointerId);
      const p = toApp(e.clientX, e.clientY);
      this.ox = p.x;
      this.oy = p.y;
      this.place(this.base, this.ox, this.oy);
      this.place(this.knob, this.ox, this.oy);
      this.base.classList.remove('hidden');
      this.knob.classList.remove('hidden');
      this.input.setStick(0, 0);
    });
    this.zone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.stickId) return;
      e.preventDefault();
      const p = toApp(e.clientX, e.clientY);
      let dx = p.x - this.ox, dy = p.y - this.oy;
      const d = Math.hypot(dx, dy);
      if (d > STICK_R) { dx = (dx / d) * STICK_R; dy = (dy / d) * STICK_R; }
      this.place(this.knob, this.ox + dx, this.oy + dy);
      this.input.setStick(dx / STICK_R, dy / STICK_R);
    });
    const endStick = (e: PointerEvent) => {
      if (e.pointerId !== this.stickId) return;
      this.stickId = null;
      this.input.setStick(0, 0);
      this.base.classList.add('hidden');
      this.knob.classList.add('hidden');
    };
    this.zone.addEventListener('pointerup', endStick);
    this.zone.addEventListener('pointercancel', endStick);

    this.bindButton('t-attack', 'TouchAttack');
    this.bindButton('t-dodge', 'Space');
    this.bindButton('t-potion', 'KeyQ');
    const pause = document.getElementById('t-pause')!;
    pause.addEventListener('pointerdown', (e) => { e.preventDefault(); this.onPause(); });
    this.root.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private bindButton(id: string, code: string) {
    const el = document.getElementById(id)!;
    const ids = new Set<number>();
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      el.setPointerCapture?.(e.pointerId);
      ids.add(e.pointerId);
      el.classList.add('on');
      this.input.virtualDown(code);
    });
    const up = (e: PointerEvent) => {
      if (!ids.delete(e.pointerId)) return;
      if (ids.size === 0) {
        el.classList.remove('on');
        this.input.virtualUp(code);
      }
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  }

  private place(el: HTMLElement, x: number, y: number) {
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
  }

  setEnabled(on: boolean) {
    this.enabled = on;
    document.body.classList.toggle('touch', on);
    this.onModeChange(on);
    this.refresh();
  }

  /** 只在狩獵進行中（且是觸控模式）顯示按鈕 */
  show(on: boolean) {
    this.visible = on;
    this.refresh();
  }
  private refresh() {
    const v = this.visible && this.enabled;
    this.root.classList.toggle('hidden', !v);
    if (!v) this.reset();
  }
  reset() {
    this.stickId = null;
    this.input.setStick(0, 0);
    this.input.virtualUp('TouchAttack');
    this.input.virtualUp('Space');
    this.input.virtualUp('KeyQ');
    this.base.classList.add('hidden');
    this.knob.classList.add('hidden');
    for (const id of ['t-attack', 't-dodge', 't-potion']) document.getElementById(id)!.classList.remove('on');
  }
  setPotions(n: number) {
    const el = document.getElementById('t-potion-n');
    if (el && el.textContent !== String(n)) el.textContent = String(n);
  }
}
