// Standalone Browser-Side Persistence & Co-op Simulation Bridge
// Activates automatically when hosted statically (e.g. GitHub Pages) without a Node.js WebSocket backend.
// Provides 100% identical economy, shop, crates, inventory, profile persistence (localStorage),
// wave progression, zombie AI, hit detection, and 2 active 3D AI Co-op Squadmates!

import {
  WEAPONS,
  WEAPONS_BY_ID,
  STARTER_WEAPON_IDS,
  CRATES_BY_ID,
  RARITY_INFO,
} from '../shared/weapons.js';
import { ZOMBIE_TYPES, getWaveConfig, pickZombieTypeForWave } from '../shared/zombies.js';
import {
  MAP_CONFIG,
  resolveCircleMapCollision,
  raycastMapDistance,
} from '../shared/map_fabriek.js';

const STORAGE_KEY = 'schietfabriek_local_profile_v1';
const TICK_MS = 50; // 20 Hz
const BLEEDOUT_SECONDS = 25;
const REVIVE_DURATION = 2.6;
const REVIVE_RADIUS = 2.9;
const AMMO_RADIUS = 3.4;
const INTERMISSION_SECONDS = 7;

function xpRequiredForLevel(level) {
  return Math.round(160 * Math.pow(1.26, Math.max(0, level - 1)));
}

export class LocalPersistence {
  _loadMap() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') || {};
    } catch {
      return {};
    }
  }

  _saveMap(map) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
    } catch {}
  }

  _normalize(p, playerId) {
    if (!p.id) p.id = playerId;
    if (!p.username) p.username = `Soldaat-${playerId.slice(0, 4).toUpperCase()}`;
    if (typeof p.money !== 'number' || Number.isNaN(p.money)) p.money = 500;
    if (typeof p.xp !== 'number' || Number.isNaN(p.xp)) p.xp = 0;
    if (typeof p.level !== 'number' || p.level < 1) p.level = 1;
    if (!Array.isArray(p.ownedWeapons)) p.ownedWeapons = [...STARTER_WEAPON_IDS];
    for (const sid of STARTER_WEAPON_IDS) {
      if (!p.ownedWeapons.includes(sid)) p.ownedWeapons.push(sid);
    }
    if (!p.equippedPrimary || !p.ownedWeapons.includes(p.equippedPrimary)) p.equippedPrimary = 'm4a1_carbine';
    if (!p.equippedSecondary || !p.ownedWeapons.includes(p.equippedSecondary)) p.equippedSecondary = 'm9_tactical';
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

  getOrCreate(playerId) {
    const map = this._loadMap();
    if (!map[playerId]) {
      map[playerId] = {
        id: playerId,
        username: `Soldaat-${playerId.slice(0, 4).toUpperCase()}`,
        money: 500,
        xp: 0,
        level: 1,
        ownedWeapons: [...STARTER_WEAPON_IDS],
        equippedPrimary: 'm4a1_carbine',
        equippedSecondary: 'm9_tactical',
        stats: {},
      };
    }
    const p = this._normalize(map[playerId], playerId);
    this._saveMap(map);
    return p;
  }

  _mutate(playerId, fn) {
    const map = this._loadMap();
    const p = this._normalize(map[playerId] || this.getOrCreate(playerId), playerId);
    const extra = fn(p);
    map[playerId] = this._normalize(p, playerId);
    this._saveMap(map);
    return { profile: map[playerId], ...extra };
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

  updateUsername(playerId, username) {
    const safe = String(username || '').trim().replace(/[^\w\s-]/g, '').slice(0, 20);
    if (safe.length < 2) throw new Error('Naam moet minimaal 2 tekens bevatten');
    return this._mutate(playerId, (p) => { p.username = safe; });
  }

  equipWeapon(playerId, weaponId, slot = 'primary') {
    const wep = WEAPONS_BY_ID[weaponId];
    if (!wep) throw new Error('Onbekend wapen');
    return this._mutate(playerId, (p) => {
      if (!p.ownedWeapons.includes(weaponId)) throw new Error('Je bezit dit wapen nog niet');
      if (slot === 'secondary') {
        if (wep.category !== 'pistol') throw new Error('Alleen pistolen als secundair');
        p.equippedSecondary = weaponId;
      } else {
        p.equippedPrimary = weaponId;
      }
    });
  }

  buyWeapon(playerId, weaponId) {
    const weapon = WEAPONS_BY_ID[weaponId];
    if (!weapon) throw new Error('Wapen niet gevonden');
    return this._mutate(playerId, (p) => {
      if (p.ownedWeapons.includes(weaponId)) throw new Error('Je bezit dit wapen al');
      if (p.money < weapon.price) throw new Error('Onvoldoende geld om dit wapen te kopen');
      p.money -= weapon.price;
      p.ownedWeapons.push(weaponId);
      p.equippedPrimary = weaponId;
      return { weapon };
    });
  }

  openCrate(playerId, crateId) {
    const crate = CRATES_BY_ID[crateId];
    if (!crate) throw new Error('Wapenkist niet gevonden');
    return this._mutate(playerId, (p) => {
      if (p.money < crate.price) throw new Error('Onvoldoende geld voor deze wapenkist');
      p.money -= crate.price;
      p.stats.cratesOpened += 1;

      const entries = Object.entries(crate.weights);
      const total = entries.reduce((s, [, w]) => s + w, 0);
      let roll = Math.random() * total;
      let chosenRarity = entries[0][0];
      for (const [rar, w] of entries) {
        roll -= w;
        if (roll <= 0) { chosenRarity = rar; break; }
      }

      const pool = WEAPONS.filter((w) => !w.isStarter && w.rarity === chosenRarity);
      const fallback = WEAPONS.filter((w) => !w.isStarter);
      const list = pool.length ? pool : fallback;
      const wonWeapon = list[Math.floor(Math.random() * list.length)];

      const isDuplicate = p.ownedWeapons.includes(wonWeapon.id);
      let refundMoney = 0;
      let bonusXp = 0;
      if (isDuplicate) {
        refundMoney = RARITY_INFO[wonWeapon.rarity]?.refund || 400;
        bonusXp = 120;
        p.money += refundMoney;
        this._addXp(p, bonusXp);
      } else {
        p.ownedWeapons.push(wonWeapon.id);
        this._addXp(p, 75);
      }

      const strip = [];
      for (let i = 0; i < 28; i++) {
        strip.push(i === 22 ? wonWeapon.id : fallback[Math.floor(Math.random() * fallback.length)].id);
      }
      return { wonWeapon, isDuplicate, refundMoney, bonusXp, strip, winIndex: 22 };
    });
  }

  awardWave(playerId, { money, xp, wave, kills, headshots, revives }) {
    return this._mutate(playerId, (p) => {
      const m = Math.max(0, Math.round(money));
      p.money += m;
      p.stats.moneyEarned += m;
      p.stats.totalKills += kills;
      p.stats.headshots += headshots;
      p.stats.revives += revives;
      p.stats.wavesSurvived += 1;
      if (wave > p.stats.highestWave) p.stats.highestWave = wave;
      const leveledUp = this._addXp(p, xp);
      return { leveledUp };
    });
  }

  awardMatchEnd(playerId, { money, xp, kills, headshots, revives, reachedWave }) {
    return this._mutate(playerId, (p) => {
      const m = Math.max(0, Math.round(money));
      p.money += m;
      p.stats.moneyEarned += m;
      p.stats.totalKills += kills;
      p.stats.headshots += headshots;
      p.stats.revives += revives;
      p.stats.matchesPlayed += 1;
      if (reachedWave > p.stats.highestWave) p.stats.highestWave = reachedWave;
      const leveledUp = this._addXp(p, xp);
      return { leveledUp };
    });
  }
}

/**
 * Local in-browser authoritative simulation with 2 AI Co-op Squadmates
 * Emits the exact same protocol messages as the Node.js WebSocket server!
 */
export class LocalGameSession {
  constructor(playerId, persistence, onMessage) {
    this.playerId = playerId;
    this.persistence = persistence;
    this.emit = onMessage;

    this.room = null;
    this.players = new Map();
    this.zombies = new Map();
    this.nextZombieId = 1;
    this.status = 'idle';
    this.wave = 0;
    this.waveConfig = null;
    this.zombiesSpawnedInWave = 0;
    this.zombiesRemainingToKill = 0;
    this.lastSpawnAt = 0;
    this.intermissionEndsAt = 0;
    this.timer = null;
    this.lastTickAt = performance.now();
  }

  handleCommand(msg) {
    switch (msg.type) {
      case 'create_room':
        this._createRoom(msg);
        break;
      case 'leave_room':
        this._stop();
        this.room = null;
        this.emit({ type: 'left_room' });
        break;
      case 'start_match':
        this._startMatch();
        break;
      case 'input':
        this._onInput(msg);
        break;
      case 'shoot':
        this._onShoot(msg);
        break;
      case 'reload':
        this._onReload();
        break;
      case 'switch_weapon':
        this._onSwitch(msg.slot);
        break;
      case 'buy_ammo':
        this._onBuyAmmo();
        break;
    }
  }

  _createRoom(msg) {
    this._stop();
    const profile = this.persistence.getOrCreate(this.playerId);
    const code = 'AI' + Math.floor(10 + Math.random() * 89);
    this.room = {
      id: code,
      name: msg.roomName || `${profile.username}'s Co-op Squad`,
      hostId: this.playerId,
      isPrivate: false,
      status: 'lobby',
      wave: 0,
      playerCount: 3,
      maxPlayers: 4,
      mapName: MAP_CONFIG.name,
    };

    this.players.clear();
    const human = this._makePlayer(profile.id, profile.username, profile.level, profile.money, profile.equippedPrimary, profile.equippedSecondary, 0, false);
    const bot1 = this._makePlayer('bot_bram', 'Korp. Bram (AI)', 4, 1200, 'm4a1_carbine', 'm9_tactical', 1, true);
    const bot2 = this._makePlayer('bot_mila', 'Sgt. Mila (AI)', 6, 1850, 'm870_breacher', 'm9_tactical', 2, true);
    this.players.set(human.id, human);
    this.players.set(bot1.id, bot1);
    this.players.set(bot2.id, bot2);

    this.emit({
      type: 'joined_room',
      room: this.room,
      playerId: this.playerId,
      weapons: human.weapons,
      primaryWeaponId: human.primaryWeaponId,
      secondaryWeaponId: human.secondaryWeaponId,
    });
    this._emitRoomState();

    if (msg.autoStart) {
      this._startMatch();
    }
  }

  _makePlayer(id, username, level, money, primaryId, secondaryId, spawnIdx, isBot) {
    const sp = MAP_CONFIG.playerSpawnPoints[spawnIdx % MAP_CONFIG.playerSpawnPoints.length];
    const pWep = WEAPONS_BY_ID[primaryId] || WEAPONS_BY_ID.m4a1_carbine;
    const sWep = WEAPONS_BY_ID[secondaryId] || WEAPONS_BY_ID.m9_tactical;
    const secId = sWep.id === pWep.id ? 'm9_tactical' : sWep.id;
    return {
      id,
      username,
      level,
      money,
      isBot,
      x: sp.x,
      y: 0,
      z: sp.z,
      yaw: 0,
      pitch: 0,
      hp: 100,
      maxHp: 100,
      alive: true,
      downed: false,
      bleedoutLeft: BLEEDOUT_SECONDS,
      reviveProgress: 0,
      revivingId: null,
      primaryWeaponId: pWep.id,
      secondaryWeaponId: secId,
      activeSlot: 0,
      weapons: {
        [pWep.id]: { mag: pWep.magSize, reserve: pWep.reserveMax },
        [secId]: { mag: WEAPONS_BY_ID[secId].magSize, reserve: WEAPONS_BY_ID[secId].reserveMax },
      },
      lastShotAt: 0,
      reloadingUntil: 0,
      kills: 0,
      headshots: 0,
      points: 0,
      revives: 0,
      totalMoneyEarned: 0,
      totalXpEarned: 0,
      unbankedKills: 0,
      unbankedHeadshots: 0,
      unbankedRevives: 0,
      unbankedMoney: 0,
      unbankedXp: 0,
    };
  }

  _emitRoomState() {
    if (!this.room) return;
    this.emit({
      type: 'room_state',
      room: this.room,
      players: [...this.players.values()].map((p) => ({
        id: p.id,
        username: p.username,
        level: p.level,
        isHost: p.id === this.playerId,
        primaryWeaponId: p.primaryWeaponId,
        secondaryWeaponId: p.secondaryWeaponId,
        ready: true,
      })),
    });
  }

  _startMatch() {
    if (!this.room) return;
    const profile = this.persistence.getOrCreate(this.playerId);
    const human = this.players.get(this.playerId);
    if (human) {
      const fresh = this._makePlayer(profile.id, profile.username, profile.level, profile.money, profile.equippedPrimary, profile.equippedSecondary, 0, false);
      this.players.set(this.playerId, fresh);
    }

    this.zombies.clear();
    this.nextZombieId = 1;
    this.wave = 0;
    this.emit({ type: 'match_started', map: MAP_CONFIG.id });
    this._startNextWave();

    this.lastTickAt = performance.now();
    this.timer = setInterval(() => this._tick(), TICK_MS);
  }

  _stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.status = 'idle';
    this.zombies.clear();
  }

  _startNextWave() {
    this.wave += 1;
    this.status = 'playing';
    this.room.status = 'playing';
    this.room.wave = this.wave;
    // Scale for 2 effective players so AI squad feels balanced & action-packed
    this.waveConfig = getWaveConfig(this.wave, 2);
    this.zombiesSpawnedInWave = 0;
    this.zombiesRemainingToKill = this.waveConfig.totalZombies;
    this.lastSpawnAt = 0;

    let idx = 0;
    for (const p of this.players.values()) {
      if (!p.alive || p.downed) {
        const sp = MAP_CONFIG.playerSpawnPoints[idx % MAP_CONFIG.playerSpawnPoints.length];
        p.x = sp.x; p.z = sp.z; p.hp = 75; p.alive = true; p.downed = false; p.bleedoutLeft = BLEEDOUT_SECONDS;
      } else {
        p.hp = Math.min(100, p.hp + 25);
      }
      idx++;
    }

    this.emit({ type: 'wave_start', wave: this.wave, totalZombies: this.waveConfig.totalZombies });
  }

  _getActiveWeaponId(p) {
    return p.activeSlot === 1 ? p.secondaryWeaponId : p.primaryWeaponId;
  }

  _onInput(data) {
    const p = this.players.get(this.playerId);
    if (!p) return;
    p.yaw = data.yaw ?? p.yaw;
    p.pitch = data.pitch ?? p.pitch;
    if (p.alive && !p.downed) {
      const res = resolveCircleMapCollision(data.x ?? p.x, data.z ?? p.z, 0.45);
      p.x = res.x;
      p.z = res.z;
      p.y = data.y ?? 0;
      p.revivingId = data.reviving ? this._findNearbyDowned(p) : null;
    } else {
      p.revivingId = null;
    }
  }

  _findNearbyDowned(reviver) {
    for (const other of this.players.values()) {
      if (other.id === reviver.id || !other.alive || !other.downed) continue;
      if (Math.hypot(other.x - reviver.x, other.z - reviver.z) <= REVIVE_RADIUS) return other.id;
    }
    return null;
  }

  _onSwitch(slot) {
    const p = this.players.get(this.playerId);
    if (!p || !p.alive || p.downed) return;
    p.activeSlot = slot === 1 ? 1 : 0;
    p.reloadingUntil = 0;
  }

  _onReload() {
    const p = this.players.get(this.playerId);
    if (!p || !p.alive || p.downed) return;
    const now = Date.now();
    if (p.reloadingUntil > now) return;
    const wid = this._getActiveWeaponId(p);
    const wep = WEAPONS_BY_ID[wid];
    const st = p.weapons[wid];
    if (!wep || !st || st.mag >= wep.magSize || st.reserve <= 0) return;
    const dur = Math.round(wep.reloadTime * 1000);
    p.reloadingUntil = now + dur;
    this.emit({ type: 'reload_started', weaponId: wid, durationMs: dur });
  }

  _onBuyAmmo() {
    const p = this.players.get(this.playerId);
    if (!p || !p.alive || p.downed) return;
    const st = MAP_CONFIG.ammoStations.find((a) => Math.hypot(a.x - p.x, a.z - p.z) <= AMMO_RADIUS);
    if (!st) return;
    if (p.points < st.costPoints) {
      this.emit({ type: 'toast', level: 'warn', text: `Je hebt ${st.costPoints} punten nodig voor munitie!` });
      return;
    }
    p.points -= st.costPoints;
    for (const wid of [p.primaryWeaponId, p.secondaryWeaponId]) {
      const w = WEAPONS_BY_ID[wid];
      if (w && p.weapons[wid]) {
        p.weapons[wid].mag = w.magSize;
        p.weapons[wid].reserve = w.reserveMax;
      }
    }
    p.reloadingUntil = 0;
    this.emit({ type: 'ammo_refilled', weapons: p.weapons, points: p.points });
    this.emit({ type: 'toast', level: 'success', text: 'Munitie volledig aangevuld!' });
  }

  _onShoot(data, shooter = null) {
    const p = shooter || this.players.get(this.playerId);
    if (!p || !p.alive || p.downed) return;
    const now = Date.now();
    if (p.reloadingUntil > now) return;
    const wid = this._getActiveWeaponId(p);
    const wep = WEAPONS_BY_ID[wid];
    const st = p.weapons[wid];
    if (!wep || !st) return;
    if (!p.isBot && st.mag <= 0) {
      this.emit({ type: 'dry_fire', weaponId: wid });
      return;
    }

    p.lastShotAt = now;
    if (!p.isBot) st.mag -= 1;

    const ox = data.origin?.x ?? p.x;
    const oy = data.origin?.y ?? (p.y + 1.62);
    const oz = data.origin?.z ?? p.z;
    let baseDx = data.dir?.x ?? (-Math.sin(p.yaw) * Math.cos(p.pitch));
    let baseDy = data.dir?.y ?? Math.sin(p.pitch);
    let baseDz = data.dir?.z ?? (-Math.cos(p.yaw) * Math.cos(p.pitch));
    const bl = Math.hypot(baseDx, baseDy, baseDz) || 1;
    baseDx /= bl; baseDy /= bl; baseDz /= bl;

    const spread = data.isAds ? wep.adsSpread : wep.spread;
    const tracers = [];
    const hitEvents = [];
    const killedZombies = [];

    for (let pel = 0; pel < wep.pellets; pel++) {
      let dx = baseDx, dy = baseDy, dz = baseDz;
      if (spread > 0 && (wep.pellets > 1 || !data.isAds)) {
        const s = wep.pellets > 1 ? spread : spread * 0.65;
        dx += (Math.random() - 0.5) * 2 * s;
        dy += (Math.random() - 0.5) * 2 * s;
        dz += (Math.random() - 0.5) * 2 * s;
        const l = Math.hypot(dx, dy, dz);
        dx /= l; dy /= l; dz /= l;
      }

      const wallDist = raycastMapDistance(ox, oy, oz, dx, dy, dz, wep.range);
      const hits = this._raycastZombies(ox, oy, oz, dx, dy, dz, wallDist, wep.penetration || 1);
      let endDist = wallDist;
      let hitSurface = wallDist < wep.range ? 'wall' : 'air';

      for (const h of hits) {
        const z = this.zombies.get(h.zombieId);
        if (!z || z.hp <= 0) continue;
        // Slightly lower AI bot damage so player stays the star!
        const dmgScale = p.isBot ? 0.52 : 1.0;
        const dmg = Math.round(wep.damage * dmgScale * (h.headshot ? wep.headshotMult : 1));
        z.hp -= dmg;
        endDist = h.dist;
        hitSurface = 'flesh';
        const killed = z.hp <= 0;
        hitEvents.push({ zombieId: z.id, damage: dmg, headshot: h.headshot, killed, x: h.x, y: h.y, z: h.z, hpLeft: Math.max(0, z.hp), maxHp: z.maxHp });
        if (killed) {
          this._onZombieKilled(z, p, h.headshot, wep);
          killedZombies.push({ zombieId: z.id, killerId: p.id, killerName: p.username, zombieType: z.type, headshot: h.headshot, x: z.x, z: z.z });
        }
      }
      tracers.push({ ox, oy, oz, ex: ox + dx * endDist, ey: oy + dy * endDist, ez: oz + dz * endDist, surface: hitSurface });
    }

    this.emit({ type: 'shot_fx', shooterId: p.id, weaponId: wid, tracers, hits: hitEvents, kills: killedZombies });
    if (!p.isBot) {
      this.emit({ type: 'ammo_update', weaponId: wid, mag: st.mag, reserve: st.reserve });
    }
    if (killedZombies.length > 0) this._checkWaveCompletion();
  }

  _raycastZombies(ox, oy, oz, dx, dy, dz, maxDist, maxPen) {
    const hits = [];
    for (const z of this.zombies.values()) {
      if (z.hp <= 0) continue;
      const arch = ZOMBIE_TYPES[z.type] || ZOMBIE_TYPES.walker;
      const headY = arch.height * 0.87;
      const headR = 0.34 * arch.scale;
      const bodyR = arch.radius + 0.12;

      const hx = ox - z.x, hy = oy - headY, hz = oz - z.z;
      const hb = hx * dx + hy * dy + hz * dz;
      const hc = hx * hx + hy * hy + hz * hz - headR * headR;
      const hDisc = hb * hb - hc;
      let hitDist = null, isHead = false;

      if (hDisc >= 0) {
        const t = -hb - Math.sqrt(hDisc);
        if (t > 0.1 && t < maxDist) { hitDist = t; isHead = true; }
      }
      if (hitDist === null) {
        const a = dx * dx + dz * dz;
        const bx = ox - z.x, bz = oz - z.z;
        if (a > 1e-6) {
          const b = 2 * (bx * dx + bz * dz);
          const c = bx * bx + bz * bz - bodyR * bodyR;
          const disc = b * b - 4 * a * c;
          if (disc >= 0) {
            const t = (-b - Math.sqrt(disc)) / (2 * a);
            if (t > 0.1 && t < maxDist) {
              const py = oy + dy * t;
              if (py >= 0.05 && py <= arch.height * 0.96) {
                hitDist = t;
                isHead = py >= arch.height * 0.78;
              }
            }
          }
        }
      }
      if (hitDist !== null) {
        hits.push({ zombieId: z.id, dist: hitDist, headshot: isHead, x: ox + dx * hitDist, y: oy + dy * hitDist, z: oz + dz * hitDist });
      }
    }
    hits.sort((a, b) => a.dist - b.dist);
    return hits.slice(0, maxPen);
  }

  _onZombieKilled(z, killer, headshot, wep) {
    this.zombies.delete(z.id);
    this.zombiesRemainingToKill = Math.max(0, this.zombiesRemainingToKill - 1);
    const arch = ZOMBIE_TYPES[z.type] || ZOMBIE_TYPES.walker;
    const pts = arch.points + (headshot ? 45 : 0);
    const cash = arch.moneyReward + (headshot ? 8 : 0);
    const xp = arch.xpReward + (headshot ? 6 : 0);
    killer.kills += 1;
    if (headshot) killer.headshots += 1;
    killer.points += pts;
    killer.totalMoneyEarned += cash;
    killer.totalXpEarned += xp;
    killer.unbankedKills += 1;
    if (headshot) killer.unbankedHeadshots += 1;
    killer.unbankedMoney += cash;
    killer.unbankedXp += xp;

    this.emit({ type: 'kill_feed', killerName: killer.username, zombieName: arch.name, weaponName: wep.name, headshot, points: pts, money: cash });
  }

  _checkWaveCompletion() {
    if (this.status !== 'playing') return;
    if (this.zombiesSpawnedInWave >= this.waveConfig.totalZombies && this.zombies.size === 0) {
      this.status = 'intermission';
      this.intermissionEndsAt = Date.now() + INTERMISSION_SECONDS * 1000;

      const human = this.players.get(this.playerId);
      const waveBonus = this.waveConfig.waveClearBonusMoney;
      const perfBonus = human.unbankedKills * 10 + human.unbankedHeadshots * 8;
      const totalWaveCash = human.unbankedMoney + waveBonus + perfBonus;
      const totalWaveXp = human.unbankedXp + this.waveConfig.waveClearXp;

      human.points += this.waveConfig.waveClearBonusPoints;
      human.totalMoneyEarned += waveBonus + perfBonus;
      human.totalXpEarned += this.waveConfig.waveClearXp;

      const { profile, leveledUp } = this.persistence.awardWave(this.playerId, {
        money: totalWaveCash,
        xp: totalWaveXp,
        wave: this.wave,
        kills: human.unbankedKills,
        headshots: human.unbankedHeadshots,
        revives: human.unbankedRevives,
      });
      human.money = profile.money;
      human.level = profile.level;

      const rewards = [{
        playerId: human.id,
        username: human.username,
        waveKills: human.unbankedKills,
        waveHeadshots: human.unbankedHeadshots,
        waveBonus,
        perfBonus,
        killCash: human.unbankedMoney,
        totalWaveCash,
        newBalance: profile.money,
        level: profile.level,
        leveledUp,
      }];

      human.unbankedKills = 0; human.unbankedHeadshots = 0; human.unbankedRevives = 0;
      human.unbankedMoney = 0; human.unbankedXp = 0;

      this.emit({ type: 'profile_sync', profile });
      this.emit({ type: 'wave_cleared', wave: this.wave, nextWaveIn: INTERMISSION_SECONDS, rewards });
    }
  }

  _spawnZombie() {
    const typeId = pickZombieTypeForWave(this.wave);
    const arch = ZOMBIE_TYPES[typeId];
    const human = this.players.get(this.playerId);
    const spawns = [...MAP_CONFIG.zombieSpawns].sort((a, b) =>
      Math.hypot(human.x - b.x, human.z - b.z) - Math.hypot(human.x - a.x, human.z - a.z)
    );
    const sp = spawns[Math.floor(Math.random() * Math.min(5, spawns.length))];
    const pos = resolveCircleMapCollision(sp.x + (Math.random() - 0.5) * 3, sp.z + (Math.random() - 0.5) * 3, arch.radius);
    const maxHp = Math.round(arch.baseHp * this.waveConfig.hpMult);
    const id = this.nextZombieId++;
    this.zombies.set(id, {
      id, type: typeId, x: pos.x, z: pos.z, yaw: 0,
      hp: maxHp, maxHp,
      speed: arch.speed * this.waveConfig.speedMult * (0.93 + Math.random() * 0.14),
      damage: Math.round(arch.damage * this.waveConfig.damageMult),
      attackRange: arch.attackRange,
      attackCooldownMs: Math.round(arch.attackCooldown * 1000),
      radius: arch.radius,
      lastAttackAt: 0, attackAnimUntil: 0,
      animSeed: Math.random() * 6.28,
    });
    this.zombiesSpawnedInWave += 1;
  }

  _updateAiSquadmates(dt, now) {
    const human = this.players.get(this.playerId);
    const zList = [...this.zombies.values()];

    for (const bot of this.players.values()) {
      if (!bot.isBot || !bot.alive || bot.downed) continue;

      // Priority 1: Revive downed human or teammate!
      let downedTarget = null;
      for (const other of this.players.values()) {
        if (other.id !== bot.id && other.alive && other.downed) { downedTarget = other; break; }
      }

      if (downedTarget) {
        const dist = Math.hypot(downedTarget.x - bot.x, downedTarget.z - bot.z);
        bot.yaw = Math.atan2(-(downedTarget.x - bot.x), -(downedTarget.z - bot.z));
        if (dist <= REVIVE_RADIUS - 0.4) {
          bot.revivingId = downedTarget.id;
        } else {
          bot.revivingId = null;
          const res = resolveCircleMapCollision(
            bot.x + ((downedTarget.x - bot.x) / dist) * 5.2 * dt,
            bot.z + ((downedTarget.z - bot.z) / dist) * 5.2 * dt,
            0.45
          );
          bot.x = res.x; bot.z = res.z;
        }
        continue;
      }

      bot.revivingId = null;

      // Priority 2: Follow near human player at tactical spacing, backing away from nearby zombies
      let nearZ = null;
      let nearZDist = 999;
      for (const z of zList) {
        const d = Math.hypot(z.x - bot.x, z.z - bot.z);
        if (d < nearZDist) { nearZDist = d; nearZ = z; }
      }

      const offsetAng = bot.id === 'bot_bram' ? 0.9 : -0.9;
      const goalX = human.x + Math.cos(offsetAng) * 5.5;
      const goalZ = human.z + Math.sin(offsetAng) * 5.5;
      let mx = 0, mz = 0;

      if (nearZ && nearZDist < 5.5) {
        // Kite away from close zombie
        mx = (bot.x - nearZ.x) / Math.max(0.1, nearZDist);
        mz = (bot.z - nearZ.z) / Math.max(0.1, nearZDist);
      } else {
        const gd = Math.hypot(goalX - bot.x, goalZ - bot.z);
        if (gd > 2.2) {
          mx = (goalX - bot.x) / gd;
          mz = (goalZ - bot.z) / gd;
        }
      }

      if (mx !== 0 || mz !== 0) {
        const res = resolveCircleMapCollision(bot.x + mx * 4.4 * dt, bot.z + mz * 4.4 * dt, 0.45);
        bot.x = res.x; bot.z = res.z;
      }

      // Priority 3: Shoot visible zombies
      if (nearZ && nearZDist < 34) {
        const dx = nearZ.x - bot.x;
        const dz = nearZ.z - bot.z;
        const dy = 1.35 - 1.55;
        bot.yaw = Math.atan2(-dx, -dz);
        const len = Math.hypot(dx, dy, dz);
        const wallD = raycastMapDistance(bot.x, 1.55, bot.z, dx / len, dy / len, dz / len, nearZDist);
        if (wallD >= nearZDist - 0.8 && now - bot.lastShotAt > 560 + Math.random() * 260) {
          this._onShoot({
            origin: { x: bot.x, y: 1.55, z: bot.z },
            dir: { x: dx / len, y: dy / len, z: dz / len },
            isAds: false,
          }, bot);
        }
      }
    }
  }

  _tick() {
    const now = Date.now();
    const dt = Math.min(0.1, (now - this.lastTickAt) / 1000);
    this.lastTickAt = now;

    // Finish reload
    const human = this.players.get(this.playerId);
    if (human && human.reloadingUntil > 0 && now >= human.reloadingUntil) {
      human.reloadingUntil = 0;
      const wid = this._getActiveWeaponId(human);
      const wep = WEAPONS_BY_ID[wid];
      const st = human.weapons[wid];
      if (wep && st) {
        const take = Math.min(wep.magSize - st.mag, st.reserve);
        st.mag += take; st.reserve -= take;
        this.emit({ type: 'ammo_update', weaponId: wid, mag: st.mag, reserve: st.reserve, reloadDone: true });
      }
    }

    if (this.status === 'intermission') {
      if (now >= this.intermissionEndsAt) this._startNextWave();
      this._emitSnapshot(now);
      return;
    }
    if (this.status !== 'playing') return;

    this._updateAiSquadmates(dt, now);

    // Revives & bleedout
    const revMap = new Map();
    for (const p of this.players.values()) {
      if (p.alive && !p.downed && p.revivingId) {
        const t = this.players.get(p.revivingId);
        if (t && t.alive && t.downed && Math.hypot(t.x - p.x, t.z - p.z) <= REVIVE_RADIUS) revMap.set(t.id, p);
      }
    }
    for (const p of this.players.values()) {
      if (p.alive && p.downed) {
        const reviver = revMap.get(p.id);
        if (reviver) {
          p.reviveProgress += dt;
          if (p.reviveProgress >= REVIVE_DURATION) {
            p.downed = false; p.hp = 60; p.bleedoutLeft = BLEEDOUT_SECONDS; p.reviveProgress = 0;
            reviver.revives += 1; reviver.unbankedRevives += 1;
            reviver.points += 150; reviver.totalMoneyEarned += 75; reviver.unbankedMoney += 75; reviver.unbankedXp += 40;
            this.emit({ type: 'player_revived', targetId: p.id, targetName: p.username, reviverId: reviver.id, reviverName: reviver.username });
          }
        } else {
          p.bleedoutLeft -= dt;
          if (p.bleedoutLeft <= 0) {
            p.alive = false; p.downed = false;
            this._checkTeamWipe();
          }
        }
      }
    }

    // Spawn zombies
    if (
      this.zombiesSpawnedInWave < this.waveConfig.totalZombies &&
      this.zombies.size < this.waveConfig.maxConcurrent &&
      now - this.lastSpawnAt >= this.waveConfig.spawnIntervalMs
    ) {
      this._spawnZombie();
      this.lastSpawnAt = now;
    }

    // Move & attack zombies
    const standing = [...this.players.values()].filter((p) => p.alive && !p.downed);
    const zList = [...this.zombies.values()];
    for (let i = 0; i < zList.length; i++) {
      const z = zList[i];
      if (!standing.length) break;
      let target = standing[0];
      let bestDist = Math.hypot(target.x - z.x, target.z - z.z);
      for (let j = 1; j < standing.length; j++) {
        const d = Math.hypot(standing[j].x - z.x, standing[j].z - z.z);
        if (d < bestDist) { bestDist = d; target = standing[j]; }
      }
      const desiredAngle = Math.atan2(target.x - z.x, target.z - z.z);
      z.yaw = desiredAngle;

      if (bestDist <= z.attackRange) {
        if (now - z.lastAttackAt >= z.attackCooldownMs) {
          z.lastAttackAt = now;
          z.attackAnimUntil = now + 520;
          this._damagePlayer(target, z.damage, z);
          this.emit({ type: 'zombie_attack', zombieId: z.id, targetId: target.id, damage: z.damage });
        }
      } else {
        const step = z.speed * dt;
        const offsets = [0, 0.55, -0.55, 1.15, -1.15, 1.75, -1.75];
        let bestMove = null, bestProg = -999;
        for (const off of offsets) {
          const ang = desiredAngle + off;
          const res = resolveCircleMapCollision(z.x + Math.sin(ang) * step, z.z + Math.cos(ang) * step, z.radius);
          const moved = Math.hypot(res.x - z.x, res.z - z.z);
          const prog = (bestDist - Math.hypot(target.x - res.x, target.z - res.z)) + (moved > step * 0.45 ? 0.06 : -0.1);
          if (prog > bestProg) { bestProg = prog; bestMove = res; }
          if (off === 0 && moved >= step * 0.78) break;
        }
        if (bestMove) { z.x = bestMove.x; z.z = bestMove.z; }
      }
    }

    this._emitSnapshot(now);
  }

  _damagePlayer(target, amount, zombie) {
    if (!target.alive || target.downed) return;
    target.hp = Math.max(0, target.hp - amount);
    if (!target.isBot) {
      this.emit({ type: 'player_hurt', hp: target.hp, damage: amount, fromX: zombie.x, fromZ: zombie.z });
    }
    if (target.hp <= 0) {
      const others = [...this.players.values()].filter((p) => p.id !== target.id && p.alive && !p.downed);
      if (others.length > 0) {
        target.downed = true;
        target.bleedoutLeft = BLEEDOUT_SECONDS;
        target.reviveProgress = 0;
        this.emit({ type: 'player_downed', playerId: target.id, username: target.username, x: target.x, z: target.z });
      } else {
        target.alive = false; target.downed = false;
        this._checkTeamWipe();
      }
    }
  }

  _checkTeamWipe() {
    const anyUp = [...this.players.values()].some((p) => p.alive && !p.downed);
    if (!anyUp) {
      this._stop();
      const human = this.players.get(this.playerId);
      const { profile, leveledUp } = this.persistence.awardMatchEnd(this.playerId, {
        money: human.unbankedMoney,
        xp: human.unbankedXp,
        kills: human.unbankedKills,
        headshots: human.unbankedHeadshots,
        revives: human.unbankedRevives,
        reachedWave: Math.max(1, this.wave),
      });
      this.emit({ type: 'profile_sync', profile });
      const scoreboard = [...this.players.values()].map((p) => ({
        playerId: p.id,
        username: p.username,
        kills: p.kills,
        headshots: p.headshots,
        points: p.points,
        revives: p.revives,
        totalMoneyEarned: p.totalMoneyEarned,
        level: p.id === this.playerId ? profile.level : p.level,
        leveledUp: p.id === this.playerId ? leveledUp : false,
      })).sort((a, b) => b.points - a.points);
      this.emit({ type: 'match_over', reachedWave: this.wave, scoreboard });
    }
  }

  _emitSnapshot(now) {
    this.emit({
      type: 'snapshot',
      status: this.status,
      wave: this.wave,
      rem: this.zombiesRemainingToKill,
      inter: this.status === 'intermission' ? Math.max(0, Math.ceil((this.intermissionEndsAt - now) / 1000)) : 0,
      p: [...this.players.values()].map((p) => ({
        id: p.id, u: p.username, x: p.x, y: p.y, z: p.z, yaw: p.yaw, pitch: p.pitch,
        hp: p.hp, alive: p.alive, downed: p.downed, bleed: Math.ceil(p.bleedoutLeft),
        wep: this._getActiveWeaponId(p), slot: p.activeSlot, k: p.kills, hs: p.headshots,
        pts: p.points, m: p.money + p.unbankedMoney,
      })),
      z: [...this.zombies.values()].map((z) => ({
        id: z.id, t: z.type, x: z.x, z: z.z, yaw: z.yaw,
        hp: z.hp, mhp: z.maxHp, atk: now < z.attackAnimUntil ? 1 : 0, seed: z.animSeed,
      })),
    });
  }
}
