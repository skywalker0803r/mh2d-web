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
import { t, list, setLang, getLang, onLangChange } from '../i18n';
import { bandBiome, BIOME_MONSTER, BIOME_MOB, type BiomeId } from '../world/world';
import { MOBS } from '../data/monsters';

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
  watchAdDouble(): void;
  relocalize(): void;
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
      if (confirm(t('confirm.reset'))) this.act.reset();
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
    $('vol-mute').onclick = () => { if (audio.platformMuted) return; audio.setSettings({ muted: !audio.settings.muted }); this.renderSettings(); };
    $('lang-zh').onclick = () => { setLang('zh'); this.renderSettings(); };
    $('lang-en').onclick = () => { setLang('en'); this.renderSettings(); };
    $('res-ad').onclick = () => this.act.watchAdDouble();
    onLangChange(() => this.act.relocalize());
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
    const pm = audio.platformMuted;
    const mute = $<HTMLButtonElement>('vol-mute');
    mute.textContent = pm ? t('set.mutePlatform') : t('set.mute', { v: st.muted ? t('set.on') : t('set.off') });
    mute.classList.toggle('gold', st.muted || pm);
    mute.disabled = pm;
    $('lang-zh').classList.toggle('sel', getLang() === 'zh');
    $('lang-en').classList.toggle('sel', getLang() === 'en');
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

    // 出發地點的區域資訊：地形、大型魔物、小怪、採集
    const r = save.currentRank;
    const biome = bandBiome(r);
    $('rank-label').textContent = `Rank ${r}`;
    $('start-title').innerHTML = `${t('camp.start')}　<span class="rank-kind">${r === 1 ? t('camp.mainCamp') : t('camp.outpost')}</span>`;
    $('monster-list').innerHTML = MONSTER_ORDER.map((id) => {
      const habit = habitatRank(id, save.unlockedRank);
      const locked = habit === null;
      const sel = BIOME_MONSTER[biome] === id;
      return `<button data-mon="${id}" class="mon-btn ${sel ? 'sel' : ''}" ${locked ? 'disabled' : ''}>
        ${monsterPic(id, 1, locked)}<span class="mon-name">${locked ? t('mon.unlockAt', { n: firstHabitat(id) }) : MONSTERS[id].name}</span></button>`;
    }).join('');
    const def = getMonster(BIOME_MONSTER[biome]);
    const mob = MOBS[BIOME_MOB[biome]];
    const s = scaledMonsterStats(def, r);
    $('monster-title').textContent = t('camp.region', { biome: t(`biome.${biome}`), r });
    const rare = def.drops[def.drops.length - 1];
    $('monster-stats').innerHTML = `
      <dt>${t('stat.big')}</dt><dd>${def.name}　<span style="color:var(--muted)">${t('stat.hp')}</span> ${s.hp.toLocaleString()}　<span style="color:var(--muted)">${t('stat.atk')}</span> ${s.damage}</dd>
      <dt>${t('stat.moves')}</dt><dd>${list(def.attacks.map((a) => a.name))}</dd>
      <dt>${t('stat.mob')}</dt><dd>${mob.name}</dd>
      <dt>${t('stat.drops')}</dt><dd class="drop-row">${def.drops.map((d) => matIcon(d.materialId, 2)).join('')}<span style="color:var(--muted)">×${s.dropBonusMultiplier.toFixed(2)}　${MATERIALS[rare.materialId].name} ${Math.round(dropChance(rare, r) * 100)}%</span></dd>`;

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
    }).join('') + `<span class="def">${t('camp.defHp', { def: lo.defense, hp: PLAYER_TUNING.maxHp + lo.maxHp })}</span>`;
    $('camp-skills').textContent = lo.skills.length ? t('camp.skills', { list: list(lo.skills) }) : t('camp.noSkills');
  }

  private weaponStatLine(w: WeaponDef) {
    if (w.type === 'dual') return t('w.combo', { v: w.chargeMultipliers.map((m) => Math.round(w.baseDamage * m)).join(' / ') });
    return t('w.charge', { v: w.chargeMultipliers.map((m) => Math.round(w.baseDamage * m)).join(' / ') });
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
    }).join('') + `<button data-tab="armor" class="${this.forgeTab === 'armor' ? 'sel' : ''}">${t('tab.armor', { a: Object.keys(save.ownedArmor).length, b: ARMORS.length })}</button>`;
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
        : `<span style="color:var(--muted)">${t('forge.starter')}</span>`;
      let btn = '';
      let status = '';
      if (st === 'OWNED') {
        btn = equipped ? `<button disabled>${t('btn.equipped')}</button>` : `<button data-act="equip" data-id="${w.id}">${t('btn.equip')}</button>`;
        status = t('st.owned');
      } else if (st === 'CRAFTABLE') {
        btn = `<button class="primary" data-act="craft" data-id="${w.id}">${t('btn.craftEquip')}</button>`;
        status = t('st.canCraft');
      } else if (st === 'LOCKED_PREREQ') {
        btn = `<button disabled>${t('btn.locked')}</button>`;
        status = t('st.needOwn', { name: getWeapon(w.requires!).name });
      } else {
        btn = `<button disabled>${t('btn.noMats')}</button>`;
        status = t('st.keepHunting');
      }
      return `<div class="wcard inset ${equipped ? 'equipped' : ''}">
        <div class="icon">${weaponIcon(w.id, 2)}</div>
        <div class="top"><span class="wn">${w.name}</span><span class="tier">T${w.tier}</span></div>
        <div class="dmg">${t('forge.atk', { v: w.baseDamage })}　${this.weaponStatLine(w)}</div>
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
      ? t('armor.skillLine', { name: set.skillName, b2: describeBonus(set.bonus2), b3: describeBonus(set.bonus3) })
      : t('armor.starterNoSkill');
    const cards = ARMORS.filter((a) => a.setId === this.armorSet).map((a) => {
      const st = armorStatus(save, a);
      const lv = save.ownedArmor[a.id] ?? 0;
      const equipped = save.equippedArmor[a.slot] === a.id;
      let body = '';
      if (st === 'OWNED') {
        const up = lv < MAX_ARMOR_LEVEL;
        const cost = up ? upgradeCost(a, lv) : {};
        const can = up && hasMaterials(save, cost);
        body = `<div class="dmg">${t('armor.def', { v: armorDefense(a, lv) })}${up ? ` → ${armorDefense(a, lv + 1)}` : t('armor.max')}</div>
          <div class="cost">${up ? costSpans(save, cost) : ''}</div>
          <div class="btns">${equipped ? `<button disabled>${t('btn.equipped')}</button>` : `<button data-act="aequip" data-id="${a.id}">${t('btn.equip')}</button>`}
          <button class="${can ? 'gold' : ''}" data-act="aup" data-id="${a.id}" ${can ? '' : 'disabled'}>${up ? t('btn.upgrade', { n: lv + 1 }) : 'MAX'}</button></div>`;
      } else {
        const can = st === 'CRAFTABLE';
        body = `<div class="dmg">${t('armor.def', { v: armorDefense(a, 0) })}</div>
          <div class="cost">${costSpans(save, a.cost)}</div>
          <div class="btns"><button class="${can ? 'primary' : ''}" data-act="acraft" data-id="${a.id}" ${can ? '' : 'disabled'}>${can ? t('btn.craftEquip') : t('btn.noMats')}</button></div>`;
      }
      return `<div class="acard inset ${equipped ? 'equipped' : ''}">
        <div class="top">${armorPic(a.id, 3)}<span class="wn">${a.name}${lv ? ` <span style="color:var(--gold)">+${lv}</span>` : ''}</span></div>
        ${body}
      </div>`;
    }).join('');
    return `<div class="aset-row">${sets}</div>
      <div class="askill">${skill}</div>
      <div class="acards">${cards}</div>
      <div class="asum">${t('armor.summary', { def: lo.defense, hp: PLAYER_TUNING.maxHp + lo.maxHp, skills: lo.skills.length ? list(lo.skills) : t('armor.noSkill') })}</div>`;
  }

  // ── 狩獵 HUD ──
  setupHunt(target: HitTarget | null, rank: number | null, weapon: WeaponDef) {
    $('boss').classList.toggle('zone', !target);
    if (target) {
      $('boss-name').textContent = target.name;
      $('boss-rank').textContent = rank ? `Rank ${rank}` : t('hud.training');
    }
    $('weapon-name').textContent = weapon.name;
    $('weapon-icon').innerHTML = weaponIcon(weapon.id, 1);
    $('hint-attack').textContent = weaponTypeInfo(weapon.type).hint;
    $('boss').classList.toggle('hidden', rank === null);
    $('dummy-stats').classList.toggle('hidden', rank !== null);
  }

  /** 開放世界：沒有鎖定大型魔物時，頂部改顯示目前區域 */
  setZone(rank: number, biomeName: string) {
    $('boss').classList.add('zone');
    $('boss').classList.remove('hidden');
    $('boss-name').textContent = biomeName;
    $('boss-rank').textContent = `Rank ${rank}`;
  }

  updateHunt(player: Player, target: HitTarget | null, dummyInfo?: { total: number; last: number; stun: number }) {
    const hpPct = (player.hp / player.maxHp) * 100;
    $('hp-fill').style.width = `${hpPct}%`;
    $('hp-lag').style.width = `${hpPct}%`;
    $('hp-text').textContent = `${Math.ceil(player.hp)} / ${player.maxHp}`;
    $('sta-fill').style.width = `${(player.stamina / PLAYER_TUNING.maxStamina) * 100}%`;
    $('potion-count').textContent = String(player.potions);
    if (target) $('boss-fill').style.width = `${(target.hp / target.maxHp) * 100}%`;
    if (dummyInfo) {
      $('dummy-stats').innerHTML = `${t('dummy.last')} <span style="color:var(--gold)">${dummyInfo.last}</span><br>${t('dummy.total')} ${dummyInfo.total}${dummyInfo.stun ? `<br>${t('dummy.stun')} ${dummyInfo.stun}` : ''}<br><span style="color:var(--muted)">${t('dummy.back')}</span>`;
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
  /**
   * 結算畫面。ad：'offer' 顯示激勵廣告按鈕；'doubled' 已加倍；'failed' 播放失敗；'adblock' 偵測到攔截；'none' 不提供
   */
  renderResult(r: HuntResult, unlockedRank: number, ad: 'none' | 'offer' | 'doubled' | 'failed' | 'adblock' = 'none') {
    const title = $('result-title');
    if (r.expedition) return this.renderExpeditionResult(r, unlockedRank, ad);
    ($('res-retry') as HTMLButtonElement).textContent = t('res.retry');
    title.textContent = r.victory ? t('res.win') : t('res.lose');
    title.className = `outline-text ${r.victory ? 'win' : 'lose'}`;
    const mm = Math.floor(r.timeSec / 60);
    const ss = Math.floor(r.timeSec % 60).toString().padStart(2, '0');
    const mname = r.monsterId ? getMonster(r.monsterId).name : '';
    $('result-sub').textContent = r.victory
      ? t('res.winSub', { m: mname, r: r.rank, t: `${mm}:${ss}` })
      : t('res.loseSub', { m: mname, r: r.rank });
    const ids = MATERIAL_ORDER.filter((id) => r.drops[id]);
    const dbl = ad === 'doubled';
    $('result-drops').innerHTML = r.victory
      ? ids.length
        ? ids.map((id, i) => matChip(id, `+${r.drops[id] * (dbl ? 2 : 1)}`, dbl ? 'data-dbl="1"' : `style="animation-delay:${0.15 + i * 0.15}s"`)).join('')
        : `<div class="sub">${t('res.noDrops')}</div>`
      : `<div class="sub">${t('res.noReward')}</div>`;
    const u = $('result-unlock');
    u.classList.toggle('hidden', !r.newlyUnlockedRank);
    if (r.newlyUnlockedRank) {
      const newMon = MONSTER_ORDER.map((id) => MONSTERS[id]).find((m) => m.unlockRank === r.newlyUnlockedRank);
      u.textContent = t('res.unlock', { n: r.newlyUnlockedRank }) + (newMon ? ` ${t('res.newMon', { name: newMon.name })}` : '');
    }
    const next = $('res-next') as HTMLButtonElement;
    next.disabled = r.rank + 1 > unlockedRank;
    next.textContent = t('res.nextRank', { n: r.rank + 1 });
    this.renderAdState(ad);
  }

  private renderExpeditionResult(r: HuntResult, unlockedRank: number, ad: 'none' | 'offer' | 'doubled' | 'failed' | 'adblock') {
    const x = r.expedition!;
    const title = $('result-title');
    title.textContent = x.end === 'faint' ? t('res.expFaint') : x.end === 'retreat' ? t('res.expRetreat') : t('res.expReturn');
    title.className = `outline-text ${x.end === 'faint' ? 'lose' : 'win'}`;
    const mm = Math.floor(r.timeSec / 60);
    const ss = Math.floor(r.timeSec % 60).toString().padStart(2, '0');
    $('result-sub').textContent = t('res.expSub', { d: x.deepestRank, b: x.bigKills.length, m: x.mobKills, g: x.gathered, t: `${mm}:${ss}` }) + (x.end === 'faint' ? `　${t('res.keepAll')}` : '');
    const ids = MATERIAL_ORDER.filter((id) => r.drops[id]);
    const dbl = ad === 'doubled';
    $('result-drops').innerHTML = ids.length
      ? ids.map((id, i) => matChip(id, `+${r.drops[id] * (dbl ? 2 : 1)}`, dbl ? 'data-dbl="1"' : `style="animation-delay:${0.15 + i * 0.1}s"`)).join('')
      : `<div class="sub">${t('res.noLoot')}</div>`;
    const u = $('result-unlock');
    u.classList.toggle('hidden', !r.newlyUnlockedRank);
    if (r.newlyUnlockedRank) u.textContent = t('banner.unlockOutpost', { n: r.newlyUnlockedRank });
    ($('res-retry') as HTMLButtonElement).textContent = t('res.again');
    const next = $('res-next') as HTMLButtonElement;
    next.disabled = unlockedRank === r.rank;
    next.textContent = t('res.fromOutpost', { n: unlockedRank });
    this.renderAdState(ad);
  }

  private renderAdState(ad: 'none' | 'offer' | 'doubled' | 'failed' | 'adblock') {
    // 激勵廣告：只有 offer 時顯示按鈕（與其他按鈕同尺寸同樣式）；失敗 / 攔截只顯示小字說明
    $('res-ad').classList.toggle('hidden', ad !== 'offer');
    ($('res-ad') as HTMLButtonElement).disabled = false;
    const note = $('result-adnote');
    const noteText = ad === 'failed' ? t('ad.failed') : ad === 'adblock' ? t('ad.adblock') : '';
    note.textContent = noteText;
    note.classList.toggle('hidden', !noteText);
  }

}

/** 魔物棲息的 Rank：地形每 2 階換一種、循環 → 回傳已解鎖範圍內最深的那一階；還沒走到則 null */
export function habitatRank(monsterId: string, unlockedRank: number): number | null {
  for (let r = unlockedRank; r >= 1; r--) if (BIOME_MONSTER[bandBiome(r)] === monsterId) return r;
  return null;
}
export function firstHabitat(monsterId: string): number {
  for (let r = 1; r < 10; r++) if (BIOME_MONSTER[bandBiome(r)] === monsterId) return r;
  return 1;
}
export type { BiomeId };
