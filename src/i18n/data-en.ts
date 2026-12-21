// 資料表的英文名稱：在啟動時把 .name / .title / .hint / .skillName 換成依語言回傳的 getter
import { localize } from './index';
import { MATERIALS } from '../data/materials';
import { MONSTERS, MOBS } from '../data/monsters';
import { WEAPONS, WEAPON_TYPES } from '../data/weapons';
import { ARMORS, ARMOR_SETS } from '../data/armor';

const MAT: Record<string, string> = {
  scale: 'Monster Scale', claw: 'Sharp Claw', plate: 'Prime Scale',
  fur: 'Thunder Fur', shell: 'Charged Shell', jewel: 'Thunder Orb',
  wscale: 'Wyvern Scale', sac: 'Flame Sac', ruby: 'Wyvern Ruby',
};
const MON: Record<string, { name: string; title: string; attacks: Record<string, string> }> = {
  wyvern_alpha: { name: 'Lava Brute', title: 'Rock-armored brute', attacks: { charge: 'Charge', slam: 'Ground Slam' } },
  thunder_wolf: { name: 'Thunderfang', title: 'Agile thunder wolf', attacks: { pounce: 'Pounce', thunder: 'Lightning', sweep: 'Sweep' } },
  azure_rath: { name: 'Azure Wyvern', title: 'King of the skies', attacks: { fireball: 'Fireball', breath: 'Breath', charge: 'Dive', tail: 'Tail Spin' } },
  mob_lizard: { name: 'Lava Lizard', title: 'Small lizard of the Lava Wastes', attacks: { bite: 'Bite', whip: 'Tail Whip' } },
  mob_pup: { name: 'Thunder Pup', title: 'Young thunder wolf', attacks: { pounce: 'Pounce', zap: 'Zap' } },
  mob_drake: { name: 'Azure Drakeling', title: 'Young wyvern of the highlands', attacks: { ember: 'Ember', peck: 'Peck' } },
};
const WPN: Record<string, string> = {
  iron_gs: 'Iron Greatsword', bone_gs: 'Bone Greatsword', rath_gs: 'Azure Greatsword', elder_gs: 'Ruin Greatsword',
  iron_db: 'Iron Blades', thunder_db: 'Thunder Twins', blaze_db: 'Azure Fangs',
  iron_hm: 'Iron Hammer', magma_hm: 'Magma Crusher', thunder_hm: 'Thunder Maul',
};
const WTYPE: Record<string, { name: string; hint: string }> = {
  greatsword: { name: 'Greatsword', hint: 'Click/J: hold to charge, release to slash' },
  dual: { name: 'Dual Blades', hint: 'Click/J: combo (hold to keep going)' },
  hammer: { name: 'Hammer', hint: 'Click/J: charge while moving, Lv3 smash' },
};
const SET: Record<string, { name: string; skill: string; prefix: string }> = {
  iron: { name: 'Iron', skill: '—', prefix: 'Iron' },
  lava: { name: 'Rock', skill: 'Brute Body', prefix: 'Rock' },
  thunder: { name: 'Thunder', skill: 'Wolf Agility', prefix: 'Thunder' },
  azure: { name: 'Azure', skill: 'Wyvern Fury', prefix: 'Azure' },
};
const PIECE: Record<string, string> = { head: 'Helm', chest: 'Mail', legs: 'Greaves' };

let done = false;
export function localizeData() {
  if (done) return;
  done = true;
  for (const [id, en] of Object.entries(MAT)) if (MATERIALS[id]) localize(MATERIALS[id], { name: en });
  for (const [id, m] of Object.entries(MON)) {
    const def = MONSTERS[id] ?? MOBS[id];
    if (!def) continue;
    localize(def, { name: m.name, title: m.title });
    for (const a of def.attacks) if (m.attacks[a.id]) localize(a, { name: m.attacks[a.id] });
  }
  for (const w of WEAPONS) if (WPN[w.id]) localize(w, { name: WPN[w.id] });
  for (const tinfo of WEAPON_TYPES) if (WTYPE[tinfo.type]) localize(tinfo, WTYPE[tinfo.type]);
  for (const [id, s] of Object.entries(SET)) if (ARMOR_SETS[id]) localize(ARMOR_SETS[id], { name: s.name, skillName: s.skill });
  for (const a of ARMORS) {
    const s = SET[a.setId];
    if (s) localize(a, { name: `${s.prefix} ${PIECE[a.slot]}` });
  }
}

/** 給驗收用：所有英文名稱（確認沒有漏翻） */
export const EN_NAME_COUNT = Object.keys(MAT).length + Object.keys(WPN).length;
