// 血條、耐力條、藥水數、營地 / 鍛造台 / 結算 / 暫停 Modal
import type { SaveData, HuntResult, HitTarget, WeaponDef, WeaponType, ArmorSlot } from '../types';
import type { Player } from '../core/player';
import { PLAYER_TUNING } from '../core/player';
import { MATERIALS, MATERIAL_ORDER } from '../data/materials';
import { WEAPONS, WEAPON_TYPES, getWeapon, weaponTypeInfo } from '../data/weapons';
import { MONSTERS, MONSTER_ORDER, getMonster, scaledMonsterStats, dropChance } from '../data/monsters';
import { forgeStatus } from '../systems/crafting';
import { getSprites, iconURL, armorIcon } from '../art/sprites';
import { ARMORS, ARMOR_SETS, ARMOR_SET_ORDER, MAX_ARMOR_LEVEL, armorDefense, getArmor, upgradeCost } from '../data/armor';
import { armorStatus, computeLoadout, describeBonus } from '../systems/armor';
import { hasMaterials } from '../systems/crafting';
import { audio } from '../audio/audio';
import { sfx } from '../audio/sfx';
import { getMonsterArt } from '../art/monsters';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export interface UiActions {
  setRank(rank: number): void;
  selectMonster(id: string): void;
  startHunt(): void;
  startTraining(): void;
  openForge(): void;
  closeForge(): void;
  craft(weaponId: string): void;
  equip(weaponId: string): void;
  craftArmor(id: string): void;
  upgradeArmor(id: string): void;
  equipArmor(id: string): void;
  reset(): void;
  resultForge(): void;
  resultRetry(): void;
  resultNext(): void;
  resume(): void;
  quit(): void;
}

const iconCache = new Map<string, string>();
function icon(key: string, make: () => string) {
  let v = iconCache.get(key);
  if (!v) { v = make(); iconCache.set(key, v); }
  return v;
}
function img(src: string, w: number, extra = '') {
  return `<img class="px" src="${src}" width="${w}" alt="" ${extra}>`;
}
export function matIcon(id: string, px = 3) {
  const S = getSprites();
  return img(icon(`mat-${id}-${px}`, () => iconURL(S.materials[id], px)), 14 * px, `title="${MATERIALS[id].name}"`);
}
export function weaponIcon(id: string, px = 2) {
  const S = getSprites();
  const w = getWeapon(id);
  if (w.type === 'dual') {
    const cv = S.weaponIcons[id] ?? S.weaponIcons.iron_db;
    return img(icon(`wi-${id}-${px}`, () => iconURL(cv, px)), cv.width * px);
  }
  const cv = S.swords[id] ?? S.swords.iron_gs;
  return img(icon(`wi-${id}-${px}`, () => iconURL(cv, px, Math.PI / 4)), Math.ceil(Math.hypot(cv.width, cv.height)) * px);
}
function monsterPic(id: string, px = 1, gray = false) {
  const art = getMonsterArt(id);
  const cv = art.poses[gray ? 'dead' : 'idle'];
  return img(icon(`mon-${id}-${px}-${gray}`, () => iconURL(cv, px)), cv.width * px);
}
function armorPic(id: string, px = 3) {
  const a = getArmor(id);
  const cv = armorIcon(a.setId, a.slot);
  return img(icon(`ar-${a.setId}-${a.slot}-${px}`, () => iconURL(cv, px)), cv.width * px, `title="${a.name}"`);
}
function costSpans(save: SaveData, cost: Record<string, number>, showLack = true) {
  return Object.entries(cost).map(([id, n]) => {
    const have = save.inventory[id] ?? 0;
    return `<span class="${showLack && have < n ? 'lack' : ''}">${matIcon(id, 2)}${have}/${n}</span>`;
  }).join('');
}
function matChip(id: string, n: number | string, extra = '') {
  const m = MATERIALS[id];
  return `<div class="mat inset" ${extra}>${matIcon(id)}<span class="nm">${m.name}</span><span class="n outline-sm">${n}</span></div>`;
}
/** 精簡素材格：圖示 + 數量 */
function matMini(id: string, n: number) {
  return `<div class="mini inset${n ? '' : ' zero'}">${matIcon(id, 2)}<span class="outline-sm">${n}</span></div>`;
}

export class Hud {
  private banner = $('banner');
  private bannerTimer = 0;
  private lastSave: SaveData | null = null;
  private forgeTab: WeaponType | 'armor' = 'greatsword';
  private armorSet = 'iron';

  constructor(private act: UiActions) {
    const S = getSprites();
    $('hud-portrait').innerHTML = img(iconURL(S.hunter.down[0], 3), 48);
    $('potion-icon').innerHTML = img(iconURL(S.potion, 3), 21);
    $('rank-dec').onclick = () => this.act.setRank(this.lastSave!.currentRank - 1);
    $('rank-inc').onclick = () => this.act.setRank(this.lastSave!.currentRank + 1);
    $('btn-hunt').onclick = () => this.act.startHunt();
    $('btn-training').onclick = () => this.act.startTraining();
    $('btn-forge').onclick = () => this.act.openForge();
    $('forge-close').onclick = () => this.act.closeForge();
    $('btn-reset').onclick = () => {
      if (confirm('確定要重置存檔？所有素材、武器與 Rank 進度都會清除。')) this.act.reset();
    };
    $('res-forge').onclick = () => this.act.resultForge();
    $('res-retry').onclick = () => this.act.resultRetry();
    $('res-next').onclick = () => this.act.resultNext();
    $('pause-resume').onclick = () => this.act.resume();
    $('pause-quit').onclick = () => this.act.quit();
    // 音量設定
    $('btn-audio').onclick = () => this.openSettings();
    $('pause-audio').onclick = () => this.openSettings();
    $('vol-close').onclick = () => this.show('settings', false);
    $('vol-mute').onclick = () => { audio.setSettings({ muted: !audio.settings.muted }); this.renderSettings(); };
    for (const k of ['master', 'sfx', 'music'] as const) {
      const el = $<HTMLInputElement>(`vol-${k}`);
      el.addEventListener('input', () => { audio.setSettings({ [k]: Number(el.value) / 100 }); this.renderSettings(); });
      el.addEventListener('change', () => { if (k === 'sfx' || k === 'master') sfx.hit(2, false, 'greatsword'); });
    }
    // 所有一般按鈕的點擊音（觸控按鈕除外）
    document.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (b && !b.classList.contains('tbtn') && !b.disabled) sfx.click();
    }, true);
    $('rank-list').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button[data-rank]') as HTMLElement | null;
      if (b) this.act.setRank(Number(b.dataset.rank));
    });
    $('monster-list').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button[data-mon]') as HTMLButtonElement | null;
      if (b && !b.disabled) this.act.selectMonster(b.dataset.mon!);
    });
    $('forge-tabs').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button[data-tab]') as HTMLElement | null;
      if (!b) return;
      this.forgeTab = b.dataset.tab as WeaponType | 'armor';
      if (this.lastSave) this.renderForge(this.lastSave);
    });
    $('forge-list').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button[data-act]') as HTMLElement | null;
      if (!b) return;
      const id = b.dataset.id!;
      switch (b.dataset.act) {
        case 'craft': this.act.craft(id); break;
        case 'equip': this.act.equip(id); break;
        case 'acraft': this.act.craftArmor(id); break;
        case 'aequip': this.act.equipArmor(id); break;
        case 'aup': this.act.upgradeArmor(id); break;
        case 'aset': this.armorSet = id; if (this.lastSave) this.renderForge(this.lastSave); break;
      }
    });
  }

  openSettings() {
    audio.unlock();
    this.renderSettings();
    this.show('settings', true);
  }
  renderSettings() {
    const st = audio.settings;
    for (const k of ['master', 'sfx', 'music'] as const) {
      const v = Math.round(st[k] * 100);
      $<HTMLInputElement>(`vol-${k}`).value = String(v);
      $(`vol-${k}-v`).textContent = `${v}`;
    }
    $('vol-mute').textContent = `靜音：${st.muted ? '開' : '關'}`;
    $('vol-mute').classList.toggle('gold', st.muted);
  }

  show(id: 'camp' | 'forge' | 'result' | 'pause' | 'hud' | 'settings', on: boolean) {
    $(id).classList.toggle('hidden', !on);
  }
  hideAllScreens() {
    for (const id of ['camp', 'forge', 'result', 'pause', 'settings'] as const) this.show(id, false);
  }

  // ── 營地 ──
  renderCamp(save: SaveData) {
    this.lastSave = save;
    $('rank-label').textContent = `Rank ${save.currentRank}`;
    $('unlocked-label').textContent = String(save.unlockedRank);
    ($('rank-dec') as HTMLButtonElement).disabled = save.currentRank <= 1;
    ($('rank-inc') as HTMLButtonElement).disabled = save.currentRank >= save.unlockedRank;
    // 最多列出最近 30 階，避免無限升階後清單爆炸
    const from = Math.max(1, save.unlockedRank - 29);
    let html = '';
    for (let r = from; r <= save.unlockedRank; r++) {
      html += `<button data-rank="${r}" class="${r === save.currentRank ? 'sel' : ''}">R${r}</button>`;
    }
    $('rank-list').innerHTML = html;

    // 討伐對象選擇
    $('monster-list').innerHTML = MONSTER_ORDER.map((id) => {
      const m = MONSTERS[id];
      const locked = m.unlockRank > save.unlockedRank;
      const sel = save.selectedMonsterId === id;
      return `<button data-mon="${id}" class="mon-btn ${sel ? 'sel' : ''}" ${locked ? 'disabled' : ''}>
        ${monsterPic(id, 1, locked)}<span>${locked ? `Rank ${m.unlockRank} 解鎖` : m.name}</span></button>`;
    }).join('');

    const def = getMonster(save.selectedMonsterId);
    const s = scaledMonsterStats(def, save.currentRank);
    $('monster-title').textContent = `${def.name}　${def.title}`;
    const rare = def.drops[def.drops.length - 1];
    $('monster-stats').innerHTML = `
      <dt>體力</dt><dd>${s.hp.toLocaleString()}</dd>
      <dt>攻擊</dt><dd>${s.damage} <span style="color:var(--muted)">/ 你 ${PLAYER_TUNING.maxHp} HP</span></dd>
      <dt>招式</dt><dd>${def.attacks.map((a) => a.name).join('・')}</dd>
      <dt>掉落</dt><dd class="drop-row">${def.drops.map((d) => matIcon(d.materialId, 2)).join('')}<span style="color:var(--muted)">×${s.dropBonusMultiplier.toFixed(2)}　${MATERIALS[rare.materialId].name} ${Math.round(dropChance(rare, save.currentRank) * 100)}%</span></dd>`;

    const w = getWeapon(save.equippedWeaponId);
    $('camp-weapon-icon').innerHTML = weaponIcon(w.id, 2);
    $('camp-weapon').textContent = w.name;
    $('camp-weapon-dmg').textContent = `${weaponTypeInfo(w.type).name}　${this.weaponStatLine(w)}`;
    $('camp-inv').innerHTML = MATERIAL_ORDER.map((id) => matMini(id, save.inventory[id] ?? 0)).join('');
    const lo = computeLoadout(save);
    $('camp-armor').innerHTML = (['head', 'chest', 'legs'] as ArmorSlot[]).map((slot) => {
      const id = save.equippedArmor[slot];
      const lv = save.ownedArmor[id] ?? 0;
      return `<span class="arm">${armorPic(id, 2)}<span>${lv ? `+${lv}` : ''}</span></span>`;
    }).join('') + `<span class="def">防禦 <b>${lo.defense}</b>　體力 <b>${PLAYER_TUNING.maxHp + lo.maxHp}</b></span>`;
    $('camp-skills').textContent = lo.skills.length ? `技能：${lo.skills.join('、')}` : '技能：無（同套穿 2 件以上觸發）';
  }

  private weaponStatLine(w: WeaponDef) {
    if (w.type === 'dual') return `連段 ${w.chargeMultipliers.map((m) => Math.round(w.baseDamage * m)).join(' / ')}`;
    return `蓄力 ${w.chargeMultipliers.map((m) => Math.round(w.baseDamage * m)).join(' / ')}`;
  }

  // ── 鍛造台 ──
  renderForge(save: SaveData, msg = '', msgColor = 'var(--ok)') {
    this.lastSave = save;
    $('forge-inv').innerHTML = MATERIAL_ORDER.map((id) => matMini(id, save.inventory[id] ?? 0)).join('');
    $('forge-tabs').innerHTML = WEAPON_TYPES.map((t) => {
      const owned = WEAPONS.filter((w) => w.type === t.type && save.ownedWeaponIds.includes(w.id)).length;
      const total = WEAPONS.filter((w) => w.type === t.type).length;
      const eq = getWeapon(save.equippedWeaponId).type === t.type ? ' ●' : '';
      return `<button data-tab="${t.type}" class="${this.forgeTab === t.type ? 'sel' : ''}">${t.name} ${owned}/${total}${eq}</button>`;
    }).join('') + `<button data-tab="armor" class="${this.forgeTab === 'armor' ? 'sel' : ''}">防具 ${Object.keys(save.ownedArmor).length}/${ARMORS.length}</button>`;
    const m = $('forge-msg');
    m.textContent = msg;
    m.style.color = msgColor;
    $('forge-list').classList.toggle('armor', this.forgeTab === 'armor');
    if (this.forgeTab === 'armor') {
      $('forge-list').innerHTML = this.armorPage(save);
      return;
    }
    $('forge-list').innerHTML = WEAPONS.filter((w) => w.type === this.forgeTab).map((w) => {
      const st = forgeStatus(save, w);
      const equipped = save.equippedWeaponId === w.id;
      const costHtml = Object.keys(w.cost).length
        ? Object.entries(w.cost).map(([id, n]) => {
            const have = save.inventory[id] ?? 0;
            const lack = have < n && st !== 'OWNED';
            return `<span class="${lack ? 'lack' : ''}">${matIcon(id, 2)}${have}/${n}</span>`;
          }).join('')
        : '<span style="color:var(--muted)">初始裝備</span>';
      let btn = '';
      let status = '';
      if (st === 'OWNED') {
        btn = equipped ? '<button disabled>裝備中</button>' : `<button data-act="equip" data-id="${w.id}">裝備</button>`;
        status = '已擁有';
      } else if (st === 'CRAFTABLE') {
        btn = `<button class="primary" data-act="craft" data-id="${w.id}">鍛造並裝備</button>`;
        status = '素材足夠，可以鍛造！';
      } else if (st === 'LOCKED_PREREQ') {
        btn = '<button disabled>未解鎖</button>';
        status = `需先擁有「${getWeapon(w.requires!).name}」`;
      } else {
        btn = '<button disabled>素材不足</button>';
        status = '繼續討伐收集素材';
      }
      return `<div class="wcard inset ${equipped ? 'equipped' : ''}">
        <div class="icon">${weaponIcon(w.id, 2)}</div>
        <div class="top"><span class="wn">${w.name}</span><span class="tier">T${w.tier}</span></div>
        <div class="dmg">攻擊 <b>${w.baseDamage}</b>　${this.weaponStatLine(w)}</div>
        <div class="cost">${costHtml}</div>
        <div class="status">${status}</div>
        ${btn}
      </div>`;
    }).join('');
  }

  private armorPage(save: SaveData): string {
    const lo = computeLoadout(save);
    const sets = ARMOR_SET_ORDER.map((sid) => {
      const owned = ARMORS.filter((a) => a.setId === sid && a.id in save.ownedArmor).length;
      return `<button data-act="aset" data-id="${sid}" class="${this.armorSet === sid ? 'sel' : ''}">${ARMOR_SETS[sid].name} ${owned}/3</button>`;
    }).join('');
    const set = ARMOR_SETS[this.armorSet];
    const skill = set.bonus2 || set.bonus3
      ? `「${set.skillName}」 2件：${describeBonus(set.bonus2)}　3件：${describeBonus(set.bonus3)}`
      : '初始防具，無套裝技能';
    const cards = ARMORS.filter((a) => a.setId === this.armorSet).map((a) => {
      const st = armorStatus(save, a);
      const lv = save.ownedArmor[a.id] ?? 0;
      const equipped = save.equippedArmor[a.slot] === a.id;
      let body = '';
      if (st === 'OWNED') {
        const up = lv < MAX_ARMOR_LEVEL;
        const cost = up ? upgradeCost(a, lv) : {};
        const can = up && hasMaterials(save, cost);
        body = `<div class="dmg">防禦 <b>${armorDefense(a, lv)}</b>${up ? ` → ${armorDefense(a, lv + 1)}` : '（最高）'}</div>
          <div class="cost">${up ? costSpans(save, cost) : ''}</div>
          <div class="btns">${equipped ? '<button disabled>裝備中</button>' : `<button data-act="aequip" data-id="${a.id}">裝備</button>`}
          <button class="${can ? 'gold' : ''}" data-act="aup" data-id="${a.id}" ${can ? '' : 'disabled'}>${up ? `強化 +${lv + 1}` : 'MAX'}</button></div>`;
      } else {
        const can = st === 'CRAFTABLE';
        body = `<div class="dmg">防禦 <b>${armorDefense(a, 0)}</b></div>
          <div class="cost">${costSpans(save, a.cost)}</div>
          <div class="btns"><button class="${can ? 'primary' : ''}" data-act="acraft" data-id="${a.id}" ${can ? '' : 'disabled'}>${can ? '鍛造並裝備' : '素材不足'}</button></div>`;
      }
      return `<div class="acard inset ${equipped ? 'equipped' : ''}">
        <div class="top">${armorPic(a.id, 3)}<span class="wn">${a.name}${lv ? ` <span style="color:var(--gold)">+${lv}</span>` : ''}</span></div>
        ${body}
      </div>`;
    }).join('');
    return `<div class="aset-row">${sets}</div>
      <div class="askill">${skill}</div>
      <div class="acards">${cards}</div>
      <div class="asum">目前：防禦 <b>${lo.defense}</b>　體力 <b>${PLAYER_TUNING.maxHp + lo.maxHp}</b>　${lo.skills.length ? lo.skills.join('、') : '無套裝技能'}</div>`;
  }

  // ── 狩獵 HUD ──
  setupHunt(target: HitTarget, rank: number | null, weapon: WeaponDef) {
    $('boss-name').textContent = target.name;
    $('boss-rank').textContent = rank ? `Rank ${rank}` : '訓練';
    $('weapon-name').textContent = weapon.name;
    $('weapon-icon').innerHTML = weaponIcon(weapon.id, 1);
    $('hint-attack').textContent = weaponTypeInfo(weapon.type).hint;
    $('boss').classList.toggle('hidden', rank === null);
    $('dummy-stats').classList.toggle('hidden', rank !== null);
  }

  updateHunt(player: Player, target: HitTarget, dummyInfo?: { total: number; last: number; stun: number }) {
    const hpPct = (player.hp / player.maxHp) * 100;
    $('hp-fill').style.width = `${hpPct}%`;
    $('hp-lag').style.width = `${hpPct}%`;
    $('hp-text').textContent = `${Math.ceil(player.hp)} / ${player.maxHp}`;
    $('sta-fill').style.width = `${(player.stamina / PLAYER_TUNING.maxStamina) * 100}%`;
    $('potion-count').textContent = String(player.potions);
    $('boss-fill').style.width = `${(target.hp / target.maxHp) * 100}%`;
    if (dummyInfo) {
      $('dummy-stats').innerHTML = `上一擊 <span style="color:var(--gold)">${dummyInfo.last}</span><br>累計 ${dummyInfo.total}${dummyInfo.stun ? `<br>暈眩值 ${dummyInfo.stun}` : ''}<br><span style="color:var(--muted)">Esc／暫停 返回營地</span>`;
    }
  }

  flashBanner(text: string, color: string, ms = 1400) {
    this.banner.textContent = text;
    this.banner.style.color = color;
    this.banner.classList.add('show');
    clearTimeout(this.bannerTimer);
    this.bannerTimer = window.setTimeout(() => this.banner.classList.remove('show'), ms);
  }
  hideBanner() {
    clearTimeout(this.bannerTimer);
    this.banner.classList.remove('show');
  }

  // ── 結算 ──
  renderResult(r: HuntResult, unlockedRank: number) {
    const t = $('result-title');
    t.textContent = r.victory ? '討伐成功' : '撤退';
    t.className = `outline-text ${r.victory ? 'win' : 'lose'}`;
    const mm = Math.floor(r.timeSec / 60);
    const ss = Math.floor(r.timeSec % 60).toString().padStart(2, '0');
    const mname = r.monsterId ? getMonster(r.monsterId).name : '';
    $('result-sub').textContent = r.victory
      ? `${mname}・Rank ${r.rank}・討伐時間 ${mm}:${ss}`
      : `${mname}・Rank ${r.rank}・素材一個都不會少，整備後再來！`;
    const ids = MATERIAL_ORDER.filter((id) => r.drops[id]);
    $('result-drops').innerHTML = r.victory
      ? ids.length
        ? ids.map((id, i) => matChip(id, `+${r.drops[id]}`, `style="animation-delay:${0.15 + i * 0.15}s"`)).join('')
        : '<div class="sub">這次沒有掉落素材…</div>'
      : '<div class="sub">本次無報酬（也無懲罰）</div>';
    const u = $('result-unlock');
    u.classList.toggle('hidden', !r.newlyUnlockedRank);
    if (r.newlyUnlockedRank) {
      const newMon = MONSTER_ORDER.map((id) => MONSTERS[id]).find((m) => m.unlockRank === r.newlyUnlockedRank);
      u.textContent = `★ 解鎖 Rank ${r.newlyUnlockedRank}！${newMon ? `新魔物「${newMon.name}」登場` : ''}`;
    }
    const next = $('res-next') as HTMLButtonElement;
    next.disabled = r.rank + 1 > unlockedRank;
    next.textContent = `挑戰 Rank ${r.rank + 1}`;
  }
}
