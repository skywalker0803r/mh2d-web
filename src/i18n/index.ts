// 中英雙語：t(key, vars) 取字串；語言決定順序＝手動設定 > 平台語言 > 瀏覽器語言（zh 開頭用中文，其餘英文）
import { STR, type StrKey } from './strings';

export type Lang = 'zh' | 'en';
const KEY = 'mh2d-web.lang.v1';

let lang: Lang = 'zh';
const listeners: (() => void)[] = [];

export function pickLang(locale: string | null | undefined): Lang {
  return locale && locale.toLowerCase().startsWith('zh') ? 'zh' : 'en';
}

/** 啟動時決定語言（平台 SDK 初始化之後呼叫） */
export function initLang(platformLocale: string | null) {
  let saved: string | null = null;
  try { saved = localStorage.getItem(KEY); } catch { /* */ }
  const forced = new URLSearchParams(location.search).get('lang');
  if (forced === 'zh' || forced === 'en') lang = forced;
  else if (saved === 'zh' || saved === 'en') lang = saved;
  else lang = pickLang(platformLocale ?? navigator.language);
  document.documentElement.lang = lang === 'zh' ? 'zh-Hant-TW' : 'en';
}

export function getLang(): Lang {
  return lang;
}

export function setLang(l: Lang) {
  if (l === lang) return;
  lang = l;
  try { localStorage.setItem(KEY, l); } catch { /* */ }
  document.documentElement.lang = l === 'zh' ? 'zh-Hant-TW' : 'en';
  applyStaticText();
  for (const f of listeners) f();
}

export function onLangChange(f: () => void) {
  listeners.push(f);
}

/** 取字串；{name} 會被 vars 取代 */
export function t(key: StrKey, vars?: Record<string, string | number>): string {
  const pair = STR[key] as readonly [string, string] | undefined;
  let s: string = pair ? pair[lang === 'zh' ? 0 : 1] : key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
}

/** 依語言二選一（給少量一次性的字串） */
export function L(zh: string, en: string): string {
  return lang === 'zh' ? zh : en;
}

/** 中文用「、」，英文用「, 」 */
export function list(items: string[]): string {
  return items.join(lang === 'zh' ? '、' : ', ');
}

/** index.html 裡帶 data-i18n（textContent）/ data-i18n-aria（aria-label）的元素 */
export function applyStaticText() {
  document.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => {
    el.textContent = t(el.dataset.i18n as StrKey);
  });
  document.querySelectorAll<HTMLElement>('[data-i18n-html]').forEach((el) => {
    el.innerHTML = t(el.dataset.i18nHtml as StrKey);
  });
  document.querySelectorAll<HTMLElement>('[data-i18n-aria]').forEach((el) => {
    el.setAttribute('aria-label', t(el.dataset.i18nAria as StrKey));
  });
  document.title = t('doc.title');
}

/**
 * 把資料物件的欄位改成依語言回傳的 getter（呼叫端不用改，照樣讀 .name）。
 * zh 用物件原本的值，en 用傳入的英文。
 */
export function localize<T extends object>(obj: T, en: Partial<Record<keyof T, string>>) {
  for (const [field, enVal] of Object.entries(en) as [keyof T & string, string][]) {
    const zhVal = (obj as Record<string, unknown>)[field];
    Object.defineProperty(obj, field, {
      get: () => (lang === 'zh' ? zhVal : enVal),
      enumerable: true,
      configurable: true,
    });
  }
}
