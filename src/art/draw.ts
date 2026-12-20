// 世界座標下的像素繪圖輔助（世界 1280×720 → 緩衝 640×360，1 像素 = 2 世界單位）
export const PX = 2;
export const PIXEL_FONT = '"Fusion Pixel 12px Proportional TC", "Microsoft JhengHei", monospace';

export interface BlitOpts {
  flip?: boolean;
  rot?: number; // 弧度
  alpha?: number;
  /** 錨點（0~1，相對圖片） */
  ax?: number;
  ay?: number;
}

/** 以錨點把像素圖畫到世界座標 (x, y) */
export function blit(ctx: CanvasRenderingContext2D, img: CanvasImageSource & { width: number; height: number }, x: number, y: number, o: BlitOpts = {}) {
  const w = img.width * PX, h = img.height * PX;
  const ax = o.ax ?? 0.5, ay = o.ay ?? 1;
  const a = o.alpha ?? 1;
  if (a <= 0) return;
  ctx.save();
  if (a < 1) ctx.globalAlpha = a;
  if (o.rot) {
    ctx.translate(x, y);
    ctx.rotate(o.rot);
    if (o.flip) ctx.scale(-1, 1);
    ctx.drawImage(img, -w * ax, -h * ay, w, h);
  } else {
    // 不旋轉時對齊到緩衝像素格，保持銳利
    const sx = Math.round((x - w * (o.flip ? 1 - ax : ax)) / PX) * PX;
    const sy = Math.round((y - h * ay) / PX) * PX;
    if (o.flip) {
      ctx.translate(sx + w, sy);
      ctx.scale(-1, 1);
      ctx.drawImage(img, 0, 0, w, h);
    } else {
      ctx.drawImage(img, sx, sy, w, h);
    }
  }
  ctx.restore();
}

/** 抖色危險圖樣（紅框預警） */
const patternCache = new Map<string, CanvasPattern>();
export function ditherPattern(ctx: CanvasRenderingContext2D, color: string, density: 'lo' | 'mid' | 'hi'): CanvasPattern {
  const key = `${color}|${density}`;
  let p = patternCache.get(key);
  if (p) return p;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 4;
  const c = cv.getContext('2d')!;
  c.fillStyle = color;
  const B = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const th = density === 'lo' ? 4 : density === 'mid' ? 8 : 12;
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) if (B[y * 4 + x] < th) c.fillRect(x, y, 1, 1);
  p = ctx.createPattern(cv, 'repeat')!;
  // 圖樣像素 = 1 緩衝像素
  p.setTransform(new DOMMatrix().scale(PX));
  patternCache.set(key, p);
  return p;
}

/** 像素字：四向描邊（不用 strokeText，保持像素感） */
export function pixelText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, color: string, outline = '#1a1222', align: CanvasTextAlign = 'center') {
  ctx.font = `${size}px ${PIXEL_FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  const s = Math.max(2, Math.round(size / 12));
  x = Math.round(x);
  y = Math.round(y);
  ctx.fillStyle = outline;
  for (const [dx, dy] of [[-s, 0], [s, 0], [0, -s], [0, s], [-s, -s], [s, -s], [-s, s], [s, s]]) ctx.fillText(text, x + dx, y + dy);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}
