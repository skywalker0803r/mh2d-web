// 鍵盤 + 滑鼠輸入（邏輯座標）
import { VIEW_W, VIEW_H, camera } from './engine';

export type AimMode = 'mouse' | 'keyboard' | 'touch';

export class Input {
  private down = new Set<string>();
  private pressed = new Set<string>();
  private released = new Set<string>();
  /** 滑鼠的畫面座標（0~1280 / 0~720） */
  screenX = VIEW_W / 2;
  screenY = VIEW_H / 2;
  /** 滑鼠的世界座標（加上鏡頭位移） */
  get mouseX() { return this.screenX + camera.x; }
  get mouseY() { return this.screenY + camera.y; }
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
    // 只接受真正的滑鼠（觸控點擊畫布不會被當成滑鼠攻擊）
    canvas.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') this.setMouse(e); });
    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      this.setMouse(e);
      this.mouseDown = true;
      this.mousePressed = true;
      this.aimMode = 'mouse';
    });
    window.addEventListener('pointerup', (e) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      if (this.mouseDown) this.mouseReleased = true;
      this.mouseDown = false;
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private setMouse(e: MouseEvent | PointerEvent) {
    const r = this.canvas.getBoundingClientRect();
    this.screenX = ((e.clientX - r.left) / r.width) * VIEW_W;
    this.screenY = ((e.clientY - r.top) / r.height) * VIEW_H;
  }

  // ── 觸控虛擬輸入 ──
  stickX = 0;
  stickY = 0;
  setStick(x: number, y: number) {
    this.stickX = x;
    this.stickY = y;
  }
  /** 虛擬按鍵（觸控按鈕）：與鍵盤共用 pressed / released 流程 */
  virtualDown(code: string) {
    if (!this.down.has(code)) this.pressed.add(code);
    this.down.add(code);
    if (code === 'TouchAttack') this.aimMode = 'touch';
  }
  virtualUp(code: string) {
    if (this.down.delete(code)) this.released.add(code);
  }

  isDown(k: string) { return this.down.has(k); }
  wasPressed(k: string) { return this.pressed.has(k); }

  /** 攻擊鍵（左鍵或 J）是否按住 */
  get attackHeld() { return this.mouseDown || this.down.has('KeyJ') || this.down.has('TouchAttack'); }
  get attackPressed() { return this.mousePressed || this.pressed.has('KeyJ') || this.pressed.has('TouchAttack'); }
  get attackReleased() {
    return (this.mouseReleased || this.released.has('KeyJ') || this.released.has('TouchAttack')) && !this.attackHeld;
  }

  moveVector() {
    // 觸控搖桿優先（死區 15%，超過即全速移動）
    const sl = Math.hypot(this.stickX, this.stickY);
    if (sl > 0.15) return { x: this.stickX / sl, y: this.stickY / sl };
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
    this.stickX = this.stickY = 0;
    this.endStep();
    this.mouseDown = false;
  }
}

function normKey(e: KeyboardEvent) {
  // 用 code 避免中文輸入法 / 大小寫影響
  return e.code || e.key;
}
