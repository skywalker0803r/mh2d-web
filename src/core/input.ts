// 鍵盤 + 滑鼠輸入（邏輯座標）
import { VIEW_W, VIEW_H } from './engine';

export type AimMode = 'mouse' | 'keyboard';

export class Input {
  private down = new Set<string>();
  private pressed = new Set<string>();
  private released = new Set<string>();
  mouseX = VIEW_W / 2;
  mouseY = VIEW_H / 2;
  mouseDown = false;
  private mousePressed = false;
  private mouseReleased = false;
  aimMode: AimMode = 'mouse';
  enabled = true;

  constructor(private canvas: HTMLCanvasElement) {
    window.addEventListener('keydown', (e) => {
      const k = normKey(e);
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(k) && this.enabled) e.preventDefault();
      if (e.repeat) return;
      if (!this.down.has(k)) this.pressed.add(k);
      this.down.add(k);
      if (k === 'KeyJ') this.aimMode = 'keyboard';
    });
    window.addEventListener('keyup', (e) => {
      const k = normKey(e);
      this.down.delete(k);
      this.released.add(k);
    });
    window.addEventListener('blur', () => {
      for (const k of this.down) this.released.add(k);
      this.down.clear();
      if (this.mouseDown) this.mouseReleased = true;
      this.mouseDown = false;
    });
    canvas.addEventListener('mousemove', (e) => this.setMouse(e));
    canvas.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      this.setMouse(e);
      this.mouseDown = true;
      this.mousePressed = true;
      this.aimMode = 'mouse';
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button !== 0) return;
      if (this.mouseDown) this.mouseReleased = true;
      this.mouseDown = false;
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private setMouse(e: MouseEvent) {
    const r = this.canvas.getBoundingClientRect();
    this.mouseX = ((e.clientX - r.left) / r.width) * VIEW_W;
    this.mouseY = ((e.clientY - r.top) / r.height) * VIEW_H;
  }

  isDown(k: string) { return this.down.has(k); }
  wasPressed(k: string) { return this.pressed.has(k); }

  /** 攻擊鍵（左鍵或 J）是否按住 */
  get attackHeld() { return this.mouseDown || this.down.has('KeyJ'); }
  get attackPressed() { return this.mousePressed || this.pressed.has('KeyJ'); }
  get attackReleased() {
    return (this.mouseReleased || this.released.has('KeyJ')) && !this.attackHeld;
  }

  moveVector() {
    let x = 0, y = 0;
    if (this.down.has('KeyA') || this.down.has('ArrowLeft')) x -= 1;
    if (this.down.has('KeyD') || this.down.has('ArrowRight')) x += 1;
    if (this.down.has('KeyW') || this.down.has('ArrowUp')) y -= 1;
    if (this.down.has('KeyS') || this.down.has('ArrowDown')) y += 1;
    const l = Math.hypot(x, y);
    return l > 0 ? { x: x / l, y: y / l } : { x: 0, y: 0 };
  }

  /** 每個模擬步結束後清除單次事件 */
  endStep() {
    this.pressed.clear();
    this.released.clear();
    this.mousePressed = false;
    this.mouseReleased = false;
  }

  clearAll() {
    this.down.clear();
    this.endStep();
    this.mouseDown = false;
  }
}

function normKey(e: KeyboardEvent) {
  // 用 code 避免中文輸入法 / 大小寫影響
  return e.code || e.key;
}
