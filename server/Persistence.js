import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  WEAPONS,
  WEAPONS_BY_ID,
  STARTER_WEAPON_IDS,
  CRATES_BY_ID,
  RARITY_INFO,
} from '../shared/weapons.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.join(__dirname, 'data');
const PROFILES_FILE = path.join(DATA_DIR, 'profiles.json');

export function xpRequiredForLevel(level) {
  return Math.round(160 * Math.pow(1.26, Math.max(0, level - 1)));
}

class PersistenceStore {
  constructor() {
    this.profiles = {};
    this._ensureDataDir();
    this._load();
  }

  _ensureDataDir() {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
  }

  _load() {
    try {
      if (fs.existsSync(PROFILES_FILE)) {
        const raw = fs.readFileSync(PROFILES_FILE, 'utf8');
        this.profiles = JSON.parse(raw) || {};
      }
    } catch (err) {
      console.error('[Persistence] Kon profiles.json niet laden:', err);
      this.profiles = {};
    }
  }

  _save() {
    try {
      this._ensureDataDir();
      const tmp = `${PROFILES_FILE}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.profiles, null, 2), 'utf8');
      fs.renameSync(tmp, PROFILES_FILE);
    } catch (err) {
      console.error('[Persistence] Opslaan mislukt:', err);
    }
  }

  _normalizeProfile(p, playerId) {
    if (!p.id) p.id = playerId;
    if (!p.username || typeof p.username !== 'string') {
      p.username = `Soldaat-${playerId.slice(0, 4).toUpperCase()}`;
    }
    if (typeof p.money !== 'number' || Number.isNaN(p.money)) p.money = 500;
    if (typeof p.xp !== 'number' || Number.isNaN(p.xp)) p.xp = 0;
    if (typeof p.level !== 'number' || p.level < 1) p.level = 1;
    if (!Array.isArray(p.ownedWeapons)) p.ownedWeapons = [...STARTER_WEAPON_IDS];
    // Guarantee all 3 starter weapons are always available
    for (const sid of STARTER_WEAPON_IDS) {
      if (!p.ownedWeapons.includes(sid)) p.ownedWeapons.push(sid);
    }
    if (!p.equippedPrimary || !p.ownedWeapons.includes(p.equippedPrimary) || !WEAPONS_BY_ID[p.equippedPrimary]) {
      p.equippedPrimary = 'm4a1_carbine';
    }
    if (!p.equippedSecondary || !p.ownedWeapons.includes(p.equippedSecondary) || !WEAPONS_BY_ID[p.equippedSecondary]) {
      p.equippedSecondary = 'm9_tactical';
    }
    p.stats = {
      totalKills: 0,
      headshots: 0,
      wavesSurvived: 0,
      highestWave: 0,
      matchesPlayed: 0,
      revives: 0,
      moneyEarned: 0,
      cratesOpened: 0,
      ...(p.stats || {}),
    };
    p.xpToNext = xpRequiredForLevel(p.level);
    return p;
  }

  getOrCreateProfile(playerId, preferredUsername = null) {
    const cleanId = String(playerId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
    if (!cleanId) throw new Error('Ongeldig speler-ID');

    let changed = false;
    if (!this.profiles[cleanId]) {
      const safeName = preferredUsername
        ? this._sanitizeName(preferredUsername)
        : `Soldaat-${cleanId.slice(0, 4).toUpperCase()}`;
      this.profiles[cleanId] = {
        id: cleanId,
        username: safeName,
        money: 500, // Beperkt startbudget
        xp: 0,
        level: 1,
        ownedWeapons: [...STARTER_WEAPON_IDS],
        equippedPrimary: 'm4a1_carbine',
        equippedSecondary: 'm9_tactical',
        createdAt: new Date().toISOString(),
        stats: {
          totalKills: 0,
          headshots: 0,
          wavesSurvived: 0,
          highestWave: 0,
          matchesPlayed: 0,
          revives: 0,
          moneyEarned: 0,
          cratesOpened: 0,
        },
      };
      changed = true;
    }

    const profile = this._normalizeProfile(this.profiles[cleanId], cleanId);
    if (changed) this._save();
    return profile;
  }

  _sanitizeName(name) {
    const trimmed = String(name || '').trim().replace(/[^\w\s-]/g, '').slice(0, 20);
    return trimmed.length >= 2 ? trimmed : 'Soldaat';
  }

  updateUsername(playerId, username) {
    const profile = this.getOrCreateProfile(playerId);
    profile.username = this._sanitizeName(username);
    this._save();
    return profile;
  }

  equipWeapon(playerId, weaponId, slot = 'primary') {
    const profile = this.getOrCreateProfile(playerId);
    if (!WEAPONS_BY_ID[weaponId]) throw new Error('Onbekend wapen');
    if (!profile.ownedWeapons.includes(weaponId)) throw new Error('Je bezit dit wapen nog niet');

    if (slot === 'secondary') {
      if (WEAPONS_BY_ID[weaponId].category !== 'pistol') {
        throw new Error('Alleen pistolen kunnen als secundair wapen worden geselecteerd');
      }
      profile.equippedSecondary = weaponId;
    } else {
      profile.equippedPrimary = weaponId;
    }
    this._save();
    return profile;
  }

  buyWeapon(playerId, weaponId) {
    const profile = this.getOrCreateProfile(playerId);
    const weapon = WEAPONS_BY_ID[weaponId];
    if (!weapon) throw new Error('Wapen niet gevonden');
    if (profile.ownedWeapons.includes(weaponId)) throw new Error('Je bezit dit wapen al');
    if (profile.money < weapon.price) throw new Error('Onvoldoende geld om dit wapen te kopen');

    profile.money -= weapon.price;
    profile.ownedWeapons.push(weaponId);
    profile.equippedPrimary = weaponId;
    this._save();
    return { profile, weapon };
  }

  openCrate(playerId, crateId) {
    const profile = this.getOrCreateProfile(playerId);
    const crate = CRATES_BY_ID[crateId];
    if (!crate) throw new Error('Wapenkist niet gevonden');
    if (profile.money < crate.price) throw new Error('Onvoldoende geld voor deze wapenkist');

    profile.money -= crate.price;
    profile.stats.cratesOpened += 1;

    // Weighted rarity pick
    const entries = Object.entries(crate.weights);
    const totalWeight = entries.reduce((sum, [, w]) => sum + w, 0);
    let roll = Math.random() * totalWeight;
    let chosenRarity = entries[0][0];
    for (const [rarity, weight] of entries) {
      roll -= weight;
      if (roll <= 0) {
        chosenRarity = rarity;
        break;
      }
    }

    const pool = WEAPONS.filter((w) => !w.isStarter && w.rarity === chosenRarity);
    const fallbackPool = WEAPONS.filter((w) => !w.isStarter);
    const candidates = pool.length > 0 ? pool : fallbackPool;
    const wonWeapon = candidates[Math.floor(Math.random() * candidates.length)];

    const isDuplicate = profile.ownedWeapons.includes(wonWeapon.id);
    let refundMoney = 0;
    let bonusXp = 0;

    if (isDuplicate) {
      refundMoney = RARITY_INFO[wonWeapon.rarity]?.refund || 400;
      bonusXp = 120;
      profile.money += refundMoney;
      this._addXp(profile, bonusXp);
    } else {
      profile.ownedWeapons.push(wonWeapon.id);
      this._addXp(profile, 75);
    }

    // Build roulette strip for client animation (28 items, winner at index 22)
    const strip = [];
    for (let i = 0; i < 28; i++) {
      if (i === 22) {
        strip.push(wonWeapon.id);
      } else {
        const randW = fallbackPool[Math.floor(Math.random() * fallbackPool.length)];
        strip.push(randW.id);
      }
    }

    this._save();
    return {
      profile: this._normalizeProfile(profile, playerId),
      wonWeapon,
      isDuplicate,
      refundMoney,
      bonusXp,
      strip,
      winIndex: 22,
    };
  }

  _addXp(profile, amount) {
    if (amount <= 0) return false;
    profile.xp += Math.round(amount);
    let leveledUp = false;
    while (profile.xp >= xpRequiredForLevel(profile.level)) {
      profile.xp -= xpRequiredForLevel(profile.level);
      profile.level += 1;
      leveledUp = true;
    }
    profile.xpToNext = xpRequiredForLevel(profile.level);
    return leveledUp;
  }

  awardWaveProgress(playerId, { money = 0, xp = 0, wave = 1, kills = 0, headshots = 0, revives = 0 }) {
    const profile = this.getOrCreateProfile(playerId);
    const addMoney = Math.max(0, Math.round(money));
    profile.money += addMoney;
    profile.stats.moneyEarned += addMoney;
    profile.stats.totalKills += Math.max(0, kills);
    profile.stats.headshots += Math.max(0, headshots);
    profile.stats.revives += Math.max(0, revives);
    profile.stats.wavesSurvived += 1;
    if (wave > profile.stats.highestWave) profile.stats.highestWave = wave;
    const leveledUp = this._addXp(profile, xp);
    this._save();
    return { profile, leveledUp };
  }

  awardMatchEndRemainder(playerId, { money = 0, xp = 0, kills = 0, headshots = 0, revives = 0, reachedWave = 1 }) {
    const profile = this.getOrCreateProfile(playerId);
    const addMoney = Math.max(0, Math.round(money));
    profile.money += addMoney;
    profile.stats.moneyEarned += addMoney;
    profile.stats.totalKills += Math.max(0, kills);
    profile.stats.headshots += Math.max(0, headshots);
    profile.stats.revives += Math.max(0, revives);
    profile.stats.matchesPlayed += 1;
    if (reachedWave > profile.stats.highestWave) profile.stats.highestWave = reachedWave;
    const leveledUp = this._addXp(profile, xp);
    this._save();
    return { profile, leveledUp };
  }
}

export const persistence = new PersistenceStore();
