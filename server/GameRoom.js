import { WEAPONS_BY_ID } from '../shared/weapons.js';
import { ZOMBIE_TYPES, getWaveConfig, pickZombieTypeForWave } from '../shared/zombies.js';
import {
  MAP_CONFIG,
  resolveCircleMapCollision,
  raycastMapDistance,
} from '../shared/map_fabriek.js';
import { persistence } from './Persistence.js';

const TICK_HZ = 20;
const TICK_MS = 1000 / TICK_HZ;
const BLEEDOUT_SECONDS = 25;
const REVIVE_DURATION = 2.6;
const REVIVE_RADIUS = 2.9;
const AMMO_RADIUS = 3.4;
const INTERMISSION_SECONDS = 7;

export class GameRoom {
  constructor(id, name, hostPlayerId, isPrivate = false) {
    this.id = id;
    this.name = name || `Squad ${id}`;
    this.hostId = hostPlayerId;
    this.isPrivate = isPrivate;
    this.maxPlayers = 4;
    this.status = 'lobby'; // lobby | playing | intermission | gameover
    this.createdAt = Date.now();

    this.players = new Map(); // playerId -> PlayerState
    this.zombies = new Map(); // zombieId -> ZombieState
    this.nextZombieId = 1;

    this.wave = 0;
    this.waveConfig = null;
    this.zombiesSpawnedInWave = 0;
    this.zombiesRemainingToKill = 0;
    this.lastSpawnAt = 0;
    this.intermissionEndsAt = 0;

    this.tickTimer = null;
    this.lastTickAt = Date.now();
  }

  getSummary() {
    return {
      id: this.id,
      name: this.name,
      hostId: this.hostId,
      isPrivate: this.isPrivate,
      status: this.status,
      wave: this.wave,
      playerCount: this.players.size,
      maxPlayers: this.maxPlayers,
      mapName: MAP_CONFIG.name,
    };
  }

  broadcast(msg, excludePlayerId = null) {
    const payload = JSON.stringify(msg);
    for (const [pid, p] of this.players.entries()) {
      if (pid === excludePlayerId) continue;
      if (p.ws && p.ws.readyState === 1) {
        p.ws.send(payload);
      }
    }
  }

  sendTo(playerId, msg) {
    const p = this.players.get(playerId);
    if (p && p.ws && p.ws.readyState === 1) {
      p.ws.send(JSON.stringify(msg));
    }
  }

  _initPlayerWeapons(primaryId, secondaryId) {
    const pWep = WEAPONS_BY_ID[primaryId] || WEAPONS_BY_ID.m4a1_carbine;
    const sWep = WEAPONS_BY_ID[secondaryId] || WEAPONS_BY_ID.m9_tactical;
    const weapons = {};
    weapons[pWep.id] = { mag: pWep.magSize, reserve: pWep.reserveMax };
    weapons[sWep.id] = { mag: sWep.magSize, reserve: sWep.reserveMax };
    return {
      primaryWeaponId: pWep.id,
      secondaryWeaponId: sWep.id === pWep.id ? 'm9_tactical' : sWep.id,
      weapons,
    };
  }

  addPlayer(playerId, ws) {
    if (this.players.size >= this.maxPlayers && !this.players.has(playerId)) {
      throw new Error('Kamer is vol (maximaal 4 spelers)');
    }
    const profile = persistence.getOrCreateProfile(playerId);
    const spawnIdx = this.players.size % MAP_CONFIG.playerSpawnPoints.length;
    const sp = MAP_CONFIG.playerSpawnPoints[spawnIdx];
    const loadout = this._initPlayerWeapons(profile.equippedPrimary, profile.equippedSecondary);

    const player = {
      id: playerId,
      ws,
      username: profile.username,
      level: profile.level,
      money: profile.money,
      ready: true,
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
      primaryWeaponId: loadout.primaryWeaponId,
      secondaryWeaponId: loadout.secondaryWeaponId,
      activeSlot: 0,
      weapons: loadout.weapons,
      lastShotAt: 0,
      reloadingUntil: 0,
      // Match totals
      kills: 0,
      headshots: 0,
      points: 0,
      revives: 0,
      totalMoneyEarned: 0,
      totalXpEarned: 0,
      // Unbanked current-wave accumulators (saved after every wave or match end)
      unbankedKills: 0,
      unbankedHeadshots: 0,
      unbankedRevives: 0,
      unbankedMoney: 0,
      unbankedXp: 0,
      lastInputAt: Date.now(),
    };

    this.players.set(playerId, player);
    if (!this.hostId) this.hostId = playerId;

    this.broadcastRoomState();
    return player;
  }

  removePlayer(playerId) {
    const p = this.players.get(playerId);
    if (!p) return;

    // Persist any unbanked kills/money so player doesn't lose wave progress on disconnect
    if (this.status === 'playing' || this.status === 'intermission') {
      if (p.unbankedMoney > 0 || p.unbankedKills > 0 || p.unbankedXp > 0) {
        persistence.awardMatchEndRemainder(playerId, {
          money: p.unbankedMoney,
          xp: p.unbankedXp,
          kills: p.unbankedKills,
          headshots: p.unbankedHeadshots,
          revives: p.unbankedRevives,
          reachedWave: Math.max(1, this.wave),
        });
      }
    }

    this.players.delete(playerId);
    if (this.hostId === playerId) {
      const next = this.players.keys().next().value;
      this.hostId = next || null;
    }

    if (this.players.size === 0) {
      this.stopLoop();
    } else {
      this.broadcastRoomState();
      if (this.status === 'playing') {
        this._checkTeamWipe();
      }
    }
  }

  refreshPlayerLoadout(playerId) {
    const p = this.players.get(playerId);
    if (!p || this.status !== 'lobby') return;
    const profile = persistence.getOrCreateProfile(playerId);
    p.username = profile.username;
    p.level = profile.level;
    p.money = profile.money;
    const loadout = this._initPlayerWeapons(profile.equippedPrimary, profile.equippedSecondary);
    p.primaryWeaponId = loadout.primaryWeaponId;
    p.secondaryWeaponId = loadout.secondaryWeaponId;
    p.weapons = loadout.weapons;
    this.broadcastRoomState();
  }

  startMatch(requesterId) {
    if (requesterId && this.hostId && requesterId !== this.hostId && this.players.size > 1) {
      throw new Error('Alleen de host kan de wedstrijd starten');
    }
    if (this.status === 'playing' || this.status === 'intermission') return;

    this.zombies.clear();
    this.nextZombieId = 1;
    this.wave = 0;

    let idx = 0;
    for (const p of this.players.values()) {
      const profile = persistence.getOrCreateProfile(p.id);
      const sp = MAP_CONFIG.playerSpawnPoints[idx % MAP_CONFIG.playerSpawnPoints.length];
      idx++;
      const loadout = this._initPlayerWeapons(profile.equippedPrimary, profile.equippedSecondary);
      p.username = profile.username;
      p.level = profile.level;
      p.money = profile.money;
      p.x = sp.x;
      p.y = 0;
      p.z = sp.z;
      p.yaw = 0;
      p.pitch = 0;
      p.hp = 100;
      p.maxHp = 100;
      p.alive = true;
      p.downed = false;
      p.bleedoutLeft = BLEEDOUT_SECONDS;
      p.reviveProgress = 0;
      p.revivingId = null;
      p.primaryWeaponId = loadout.primaryWeaponId;
      p.secondaryWeaponId = loadout.secondaryWeaponId;
      p.activeSlot = 0;
      p.weapons = loadout.weapons;
      p.reloadingUntil = 0;
      p.kills = 0;
      p.headshots = 0;
      p.points = 0;
      p.revives = 0;
      p.totalMoneyEarned = 0;
      p.totalXpEarned = 0;
      p.unbankedKills = 0;
      p.unbankedHeadshots = 0;
      p.unbankedRevives = 0;
      p.unbankedMoney = 0;
      p.unbankedXp = 0;
    }

    this.broadcast({ type: 'match_started', map: MAP_CONFIG.id });
    this._startNextWave();
    this.startLoop();
  }

  _startNextWave() {
    this.wave += 1;
    this.status = 'playing';
    this.waveConfig = getWaveConfig(this.wave, this.players.size);
    this.zombiesSpawnedInWave = 0;
    this.zombiesRemainingToKill = this.waveConfig.totalZombies;
    this.lastSpawnAt = 0;

    // Bring back any dead teammates between waves with 75 HP & starter ammo boost
    let idx = 0;
    for (const p of this.players.values()) {
      if (!p.alive || p.downed) {
        const sp = MAP_CONFIG.playerSpawnPoints[idx % MAP_CONFIG.playerSpawnPoints.length];
        p.x = sp.x;
        p.z = sp.z;
        p.hp = 75;
        p.alive = true;
        p.downed = false;
        p.bleedoutLeft = BLEEDOUT_SECONDS;
        p.reviveProgress = 0;
      } else {
        // Slight wave recovery heal
        p.hp = Math.min(p.maxHp, p.hp + 25);
      }
      idx++;
    }

    this.broadcast({
      type: 'wave_start',
      wave: this.wave,
      totalZombies: this.waveConfig.totalZombies,
    });
    this.broadcastRoomState();
  }

  startLoop() {
    if (this.tickTimer) return;
    this.lastTickAt = Date.now();
    this.tickTimer = setInterval(() => this._tick(), TICK_MS);
  }

  stopLoop() {
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }

  _getActiveWeaponId(p) {
    return p.activeSlot === 1 ? p.secondaryWeaponId : p.primaryWeaponId;
  }

  handlePlayerInput(playerId, data) {
    const p = this.players.get(playerId);
    if (!p || (this.status !== 'playing' && this.status !== 'intermission')) return;

    const now = Date.now();
    p.lastInputAt = now;

    // Update yaw/pitch always (even downed so they can look around)
    if (typeof data.yaw === 'number' && Number.isFinite(data.yaw)) p.yaw = data.yaw;
    if (typeof data.pitch === 'number' && Number.isFinite(data.pitch)) {
      p.pitch = Math.max(-1.48, Math.min(1.48, data.pitch));
    }

    if (p.alive && !p.downed) {
      if (typeof data.x === 'number' && typeof data.z === 'number' && Number.isFinite(data.x) && Number.isFinite(data.z)) {
        // Clamp teleport distance per packet for sanity
        const dx = data.x - p.x;
        const dz = data.z - p.z;
        const dist = Math.hypot(dx, dz);
        let tx = data.x;
        let tz = data.z;
        if (dist > 3.5) {
          tx = p.x + (dx / dist) * 3.5;
          tz = p.z + (dz / dist) * 3.5;
        }
        const resolved = resolveCircleMapCollision(tx, tz, 0.45);
        p.x = resolved.x;
        p.z = resolved.z;
      }
      if (typeof data.y === 'number' && Number.isFinite(data.y)) {
        p.y = Math.max(0, Math.min(2.2, data.y));
      }
      p.revivingId = data.reviving ? this._findNearbyDownedTeammate(p) : null;
    } else {
      p.revivingId = null;
    }
  }

  _findNearbyDownedTeammate(reviver) {
    for (const other of this.players.values()) {
      if (other.id === reviver.id || !other.alive || !other.downed) continue;
      const dist = Math.hypot(other.x - reviver.x, other.z - reviver.z);
      if (dist <= REVIVE_RADIUS) return other.id;
    }
    return null;
  }

  handleSwitchWeapon(playerId, slot) {
    const p = this.players.get(playerId);
    if (!p || !p.alive || p.downed) return;
    const newSlot = slot === 1 ? 1 : 0;
    if (p.activeSlot !== newSlot) {
      p.activeSlot = newSlot;
      p.reloadingUntil = 0;
    }
  }

  handleReload(playerId) {
    const p = this.players.get(playerId);
    if (!p || !p.alive || p.downed) return;
    const now = Date.now();
    if (p.reloadingUntil > now) return;

    const wepId = this._getActiveWeaponId(p);
    const wep = WEAPONS_BY_ID[wepId];
    const state = p.weapons[wepId];
    if (!wep || !state) return;
    if (state.mag >= wep.magSize || state.reserve <= 0) return;

    p.reloadingUntil = now + Math.round(wep.reloadTime * 1000);
    this.sendTo(playerId, {
      type: 'reload_started',
      weaponId: wepId,
      durationMs: Math.round(wep.reloadTime * 1000),
    });
  }

  handleBuyAmmo(playerId) {
    const p = this.players.get(playerId);
    if (!p || !p.alive || p.downed) return;
    if (this.status !== 'playing' && this.status !== 'intermission') return;

    const station = MAP_CONFIG.ammoStations.find(
      (st) => Math.hypot(st.x - p.x, st.z - p.z) <= AMMO_RADIUS
    );
    if (!station) return;
    if (p.points < station.costPoints) {
      this.sendTo(playerId, { type: 'toast', level: 'warn', text: `Je hebt ${station.costPoints} punten nodig voor munitie!` });
      return;
    }

    p.points -= station.costPoints;
    for (const wid of [p.primaryWeaponId, p.secondaryWeaponId]) {
      const wep = WEAPONS_BY_ID[wid];
      if (wep && p.weapons[wid]) {
        p.weapons[wid].mag = wep.magSize;
        p.weapons[wid].reserve = wep.reserveMax;
      }
    }
    p.reloadingUntil = 0;
    this.sendTo(playerId, { type: 'ammo_refilled', weapons: p.weapons, points: p.points });
    this.sendTo(playerId, { type: 'toast', level: 'success', text: 'Munitie volledig aangevuld!' });
  }

  handleShoot(playerId, data) {
    const p = this.players.get(playerId);
    if (!p || !p.alive || p.downed) return;
    if (this.status !== 'playing' && this.status !== 'intermission') return;

    const now = Date.now();
    if (p.reloadingUntil > now) return;

    const wepId = this._getActiveWeaponId(p);
    const wep = WEAPONS_BY_ID[wepId];
    const ammoState = p.weapons[wepId];
    if (!wep || !ammoState) return;

    const minInterval = (60 / wep.fireRate) * 1000 * 0.85;
    if (now - p.lastShotAt < minInterval) return;

    if (ammoState.mag <= 0) {
      this.sendTo(playerId, { type: 'dry_fire', weaponId: wepId });
      return;
    }

    p.lastShotAt = now;
    ammoState.mag -= 1;

    // Validate shot origin near player eye height
    const eyeY = p.y + 1.62;
    let ox = p.x;
    let oy = eyeY;
    let oz = p.z;
    if (data.origin && Number.isFinite(data.origin.x) && Number.isFinite(data.origin.y) && Number.isFinite(data.origin.z)) {
      if (Math.hypot(data.origin.x - p.x, data.origin.z - p.z) < 1.6) {
        ox = data.origin.x;
        oy = Math.max(0.4, Math.min(3.4, data.origin.y));
        oz = data.origin.z;
      }
    }

    // Aim direction
    let baseDx = -Math.sin(p.yaw) * Math.cos(p.pitch);
    let baseDy = Math.sin(p.pitch);
    let baseDz = -Math.cos(p.yaw) * Math.cos(p.pitch);
    if (data.dir && Number.isFinite(data.dir.x) && Number.isFinite(data.dir.y) && Number.isFinite(data.dir.z)) {
      const len = Math.hypot(data.dir.x, data.dir.y, data.dir.z);
      if (len > 0.1) {
        baseDx = data.dir.x / len;
        baseDy = data.dir.y / len;
        baseDz = data.dir.z / len;
      }
    }

    const spread = data.isAds ? wep.adsSpread : wep.spread;
    const tracers = [];
    const hitEvents = [];
    const killedZombies = [];

    for (let pel = 0; pel < wep.pellets; pel++) {
      let dx = baseDx;
      let dy = baseDy;
      let dz = baseDz;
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

        const dmg = Math.round(wep.damage * (h.headshot ? wep.headshotMult : 1));
        z.hp -= dmg;
        z.lastHitAt = now;
        endDist = h.dist;
        hitSurface = 'flesh';

        const killed = z.hp <= 0;
        hitEvents.push({
          zombieId: z.id,
          damage: dmg,
          headshot: h.headshot,
          killed,
          x: h.x,
          y: h.y,
          z: h.z,
          hpLeft: Math.max(0, z.hp),
          maxHp: z.maxHp,
        });

        if (killed) {
          this._onZombieKilled(z, p, h.headshot, wep);
          killedZombies.push({
            zombieId: z.id,
            killerId: p.id,
            killerName: p.username,
            zombieType: z.type,
            headshot: h.headshot,
            x: z.x,
            z: z.z,
          });
        }
      }

      tracers.push({
        ox, oy, oz,
        ex: ox + dx * endDist,
        ey: oy + dy * endDist,
        ez: oz + dz * endDist,
        surface: hitSurface,
      });
    }

    // Broadcast shot visuals & audio to all players
    this.broadcast({
      type: 'shot_fx',
      shooterId: p.id,
      weaponId: wepId,
      tracers,
      hits: hitEvents,
      kills: killedZombies,
    });

    // Send authoritative ammo update to shooter
    this.sendTo(p.id, {
      type: 'ammo_update',
      weaponId: wepId,
      mag: ammoState.mag,
      reserve: ammoState.reserve,
    });

    // Check wave completion if zombies died
    if (killedZombies.length > 0) {
      this._checkWaveCompletion();
    }
  }

  _raycastZombies(ox, oy, oz, dx, dy, dz, maxDist, maxPenetration) {
    const hits = [];
    for (const z of this.zombies.values()) {
      if (z.hp <= 0) continue;
      const arch = ZOMBIE_TYPES[z.type] || ZOMBIE_TYPES.walker;
      const headY = arch.height * 0.87;
      const headR = 0.34 * arch.scale;
      const bodyR = (arch.radius + 0.12);

      // 1. Check Head Sphere intersection first
      const hx = ox - z.x;
      const hy = oy - headY;
      const hz = oz - z.z;
      const hb = hx * dx + hy * dy + hz * dz;
      const hc = hx * hx + hy * hy + hz * hz - headR * headR;
      const hDisc = hb * hb - hc;
      let hitDist = null;
      let isHead = false;

      if (hDisc >= 0) {
        const t = -hb - Math.sqrt(hDisc);
        if (t > 0.1 && t < maxDist) {
          hitDist = t;
          isHead = true;
        }
      }

      // 2. Check Body Cylinder (XZ) + Y bounds
      if (hitDist === null) {
        const a = dx * dx + dz * dz;
        const bx = ox - z.x;
        const bz = oz - z.z;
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
        hits.push({
          zombieId: z.id,
          dist: hitDist,
          headshot: isHead,
          x: ox + dx * hitDist,
          y: oy + dy * hitDist,
          z: oz + dz * hitDist,
        });
      }
    }

    hits.sort((a, b) => a.dist - b.dist);
    return hits.slice(0, maxPenetration);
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

    this.broadcast({
      type: 'kill_feed',
      killerName: killer.username,
      zombieName: arch.name,
      weaponName: wep.name,
      headshot,
      points: pts,
      money: cash,
    });
  }

  _checkWaveCompletion() {
    if (this.status !== 'playing') return;
    if (this.zombiesSpawnedInWave >= this.waveConfig.totalZombies && this.zombies.size === 0) {
      this.status = 'intermission';
      this.intermissionEndsAt = Date.now() + INTERMISSION_SECONDS * 1000;

      const summary = [];
      for (const p of this.players.values()) {
        const waveBonus = this.waveConfig.waveClearBonusMoney;
        const perfBonus = p.unbankedKills * 10 + p.unbankedHeadshots * 8;
        const totalWaveCash = p.unbankedMoney + waveBonus + perfBonus;
        const totalWaveXp = p.unbankedXp + this.waveConfig.waveClearXp;

        p.points += this.waveConfig.waveClearBonusPoints;
        p.totalMoneyEarned += waveBonus + perfBonus;
        p.totalXpEarned += this.waveConfig.waveClearXp;

        const { profile, leveledUp } = persistence.awardWaveProgress(p.id, {
          money: totalWaveCash,
          xp: totalWaveXp,
          wave: this.wave,
          kills: p.unbankedKills,
          headshots: p.unbankedHeadshots,
          revives: p.unbankedRevives,
        });

        p.money = profile.money;
        p.level = profile.level;

        summary.push({
          playerId: p.id,
          username: p.username,
          waveKills: p.unbankedKills,
          waveHeadshots: p.unbankedHeadshots,
          waveBonus,
          perfBonus,
          killCash: p.unbankedMoney,
          totalWaveCash,
          newBalance: profile.money,
          level: profile.level,
          leveledUp,
        });

        // Reset wave accumulators
        p.unbankedKills = 0;
        p.unbankedHeadshots = 0;
        p.unbankedRevives = 0;
        p.unbankedMoney = 0;
        p.unbankedXp = 0;

        this.sendTo(p.id, { type: 'profile_sync', profile });
      }

      this.broadcast({
        type: 'wave_cleared',
        wave: this.wave,
        nextWaveIn: INTERMISSION_SECONDS,
        rewards: summary,
      });
    }
  }

  _checkTeamWipe() {
    if (this.status !== 'playing') return;
    let anyoneStanding = false;
    for (const p of this.players.values()) {
      if (p.alive && !p.downed) {
        anyoneStanding = true;
        break;
      }
    }
    if (!anyoneStanding && this.players.size > 0) {
      this._triggerGameOver();
    }
  }

  _triggerGameOver() {
    this.status = 'gameover';
    this.stopLoop();
    this.zombies.clear();

    const scoreboard = [];
    for (const p of this.players.values()) {
      const { profile, leveledUp } = persistence.awardMatchEndRemainder(p.id, {
        money: p.unbankedMoney,
        xp: p.unbankedXp,
        kills: p.unbankedKills,
        headshots: p.unbankedHeadshots,
        revives: p.unbankedRevives,
        reachedWave: Math.max(1, this.wave),
      });
      p.money = profile.money;
      p.level = profile.level;
      p.unbankedKills = 0;
      p.unbankedHeadshots = 0;
      p.unbankedRevives = 0;
      p.unbankedMoney = 0;
      p.unbankedXp = 0;

      scoreboard.push({
        playerId: p.id,
        username: p.username,
        kills: p.kills,
        headshots: p.headshots,
        points: p.points,
        revives: p.revives,
        totalMoneyEarned: p.totalMoneyEarned,
        totalXpEarned: p.totalXpEarned,
        newBalance: profile.money,
        level: profile.level,
        leveledUp,
      });

      this.sendTo(p.id, { type: 'profile_sync', profile });
    }

    scoreboard.sort((a, b) => b.points - a.points);
    this.broadcast({
      type: 'match_over',
      reachedWave: this.wave,
      scoreboard,
    });
  }

  _spawnZombie() {
    const typeId = pickZombieTypeForWave(this.wave);
    const arch = ZOMBIE_TYPES[typeId];

    // Prefer spawns further from living players
    const living = [...this.players.values()].filter((p) => p.alive && !p.downed);
    const spawns = [...MAP_CONFIG.zombieSpawns];
    spawns.sort((a, b) => {
      const dA = living.reduce((m, p) => Math.min(m, Math.hypot(p.x - a.x, p.z - a.z)), 999);
      const dB = living.reduce((m, p) => Math.min(m, Math.hypot(p.x - b.x, p.z - b.z)), 999);
      return dB - dA;
    });
    const pickPool = spawns.slice(0, Math.min(5, spawns.length));
    const sp = pickPool[Math.floor(Math.random() * pickPool.length)];
    const jitterX = (Math.random() - 0.5) * 3.0;
    const jitterZ = (Math.random() - 0.5) * 3.0;
    const pos = resolveCircleMapCollision(sp.x + jitterX, sp.z + jitterZ, arch.radius);

    const maxHp = Math.round(arch.baseHp * this.waveConfig.hpMult);
    const id = this.nextZombieId++;
    this.zombies.set(id, {
      id,
      type: typeId,
      x: pos.x,
      z: pos.z,
      yaw: 0,
      hp: maxHp,
      maxHp,
      speed: arch.speed * this.waveConfig.speedMult * (0.93 + Math.random() * 0.14),
      damage: Math.round(arch.damage * this.waveConfig.damageMult),
      attackRange: arch.attackRange,
      attackCooldownMs: Math.round(arch.attackCooldown * 1000),
      radius: arch.radius,
      lastAttackAt: 0,
      attackAnimUntil: 0,
      lastHitAt: 0,
      animSeed: Math.random() * Math.PI * 2,
    });
    this.zombiesSpawnedInWave += 1;
  }

  _tick() {
    const now = Date.now();
    const dt = Math.min(0.1, (now - this.lastTickAt) / 1000);
    this.lastTickAt = now;

    // 1. Finish reloads
    for (const p of this.players.values()) {
      if (p.reloadingUntil > 0 && now >= p.reloadingUntil) {
        p.reloadingUntil = 0;
        const wid = this._getActiveWeaponId(p);
        const wep = WEAPONS_BY_ID[wid];
        const st = p.weapons[wid];
        if (wep && st) {
          const needed = wep.magSize - st.mag;
          const take = Math.min(needed, st.reserve);
          st.mag += take;
          st.reserve -= take;
          this.sendTo(p.id, {
            type: 'ammo_update',
            weaponId: wid,
            mag: st.mag,
            reserve: st.reserve,
            reloadDone: true,
          });
        }
      }
    }

    // 2. Intermission countdown
    if (this.status === 'intermission') {
      if (now >= this.intermissionEndsAt) {
        this._startNextWave();
      }
      this._broadcastSnapshot(now);
      return;
    }

    if (this.status !== 'playing') return;

    // 3. Downed bleedout & Co-op Reviving
    const reviveMap = new Map();
    for (const p of this.players.values()) {
      if (p.alive && !p.downed && p.revivingId) {
        const target = this.players.get(p.revivingId);
        if (target && target.alive && target.downed && Math.hypot(target.x - p.x, target.z - p.z) <= REVIVE_RADIUS) {
          reviveMap.set(target.id, p);
        } else {
          p.revivingId = null;
        }
      }
    }

    for (const p of this.players.values()) {
      if (p.alive && p.downed) {
        const reviver = reviveMap.get(p.id);
        if (reviver) {
          p.reviveProgress += dt;
          if (p.reviveProgress >= REVIVE_DURATION) {
            p.downed = false;
            p.hp = 60;
            p.bleedoutLeft = BLEEDOUT_SECONDS;
            p.reviveProgress = 0;
            reviver.revivingId = null;
            reviver.revives += 1;
            reviver.unbankedRevives += 1;
            reviver.points += 150;
            reviver.totalMoneyEarned += 75;
            reviver.unbankedMoney += 75;
            reviver.unbankedXp += 40;
            this.broadcast({
              type: 'player_revived',
              targetId: p.id,
              targetName: p.username,
              reviverId: reviver.id,
              reviverName: reviver.username,
            });
          }
        } else {
          p.reviveProgress = Math.max(0, p.reviveProgress - dt * 0.5);
          p.bleedoutLeft -= dt;
          if (p.bleedoutLeft <= 0) {
            p.alive = false;
            p.downed = false;
            this.broadcast({ type: 'player_died', playerId: p.id, username: p.username });
            this._checkTeamWipe();
          }
        }
      }
    }

    // 4. Spawn zombies
    if (
      this.zombiesSpawnedInWave < this.waveConfig.totalZombies &&
      this.zombies.size < this.waveConfig.maxConcurrent &&
      now - this.lastSpawnAt >= this.waveConfig.spawnIntervalMs
    ) {
      this._spawnZombie();
      this.lastSpawnAt = now;
    }

    // 5. Update Zombie AI & Steering
    const standingPlayers = [...this.players.values()].filter((p) => p.alive && !p.downed);
    const zombieList = [...this.zombies.values()];

    for (let i = 0; i < zombieList.length; i++) {
      const z = zombieList[i];
      if (standingPlayers.length === 0) break;

      // Nearest standing player
      let target = standingPlayers[0];
      let bestDist = Math.hypot(target.x - z.x, target.z - z.z);
      for (let j = 1; j < standingPlayers.length; j++) {
        const d = Math.hypot(standingPlayers[j].x - z.x, standingPlayers[j].z - z.z);
        if (d < bestDist) {
          bestDist = d;
          target = standingPlayers[j];
        }
      }

      const toX = target.x - z.x;
      const toZ = target.z - z.z;
      const desiredAngle = Math.atan2(toX, toZ);
      z.yaw = desiredAngle;

      if (bestDist <= z.attackRange) {
        // Melee attack
        if (now - z.lastAttackAt >= z.attackCooldownMs) {
          z.lastAttackAt = now;
          z.attackAnimUntil = now + 520;
          this._damagePlayer(target, z.damage, z);
          this.broadcast({
            type: 'zombie_attack',
            zombieId: z.id,
            targetId: target.id,
            damage: z.damage,
          });
        }
      } else {
        // Move with obstacle steering + zombie separation
        const step = z.speed * dt;
        let sepX = 0;
        let sepZ = 0;
        for (let k = 0; k < zombieList.length; k++) {
          if (k === i) continue;
          const oz = zombieList[k];
          const sdx = z.x - oz.x;
          const sdz = z.z - oz.z;
          const sDistSq = sdx * sdx + sdz * sdz;
          const minSep = z.radius + oz.radius + 0.25;
          if (sDistSq > 0.0001 && sDistSq < minSep * minSep) {
            const sd = Math.sqrt(sDistSq);
            const push = (minSep - sd) / minSep;
            sepX += (sdx / sd) * push * 0.65;
            sepZ += (sdz / sd) * push * 0.65;
          }
        }

        // Try direct angle, then fallback flanking angles around obstacles
        const candidateAngles = [0, 0.55, -0.55, 1.15, -1.15, 1.75, -1.75];
        let bestMove = null;
        let bestProgress = -999;

        for (const offset of candidateAngles) {
          const ang = desiredAngle + offset;
          const tryX = z.x + Math.sin(ang) * step + sepX * dt * 2.2;
          const tryZ = z.z + Math.cos(ang) * step + sepZ * dt * 2.2;
          const res = resolveCircleMapCollision(tryX, tryZ, z.radius);
          const moved = Math.hypot(res.x - z.x, res.z - z.z);
          const newDist = Math.hypot(target.x - res.x, target.z - res.z);
          const progress = (bestDist - newDist) + (moved > step * 0.45 ? 0.06 : -0.1);
          if (progress > bestProgress) {
            bestProgress = progress;
            bestMove = res;
          }
          if (offset === 0 && moved >= step * 0.78) break;
        }

        if (bestMove) {
          z.x = bestMove.x;
          z.z = bestMove.z;
        }
      }
    }

    // 6. Broadcast authoritative world state snapshot
    this._broadcastSnapshot(now);
  }

  _damagePlayer(target, amount, zombie) {
    if (!target.alive || target.downed) return;
    target.hp = Math.max(0, target.hp - amount);
    this.sendTo(target.id, {
      type: 'player_hurt',
      hp: target.hp,
      damage: amount,
      fromX: zombie.x,
      fromZ: zombie.z,
    });

    if (target.hp <= 0) {
      // If any teammate is still standing, enter co-op downed state; else match over!
      const standingTeammates = [...this.players.values()].filter(
        (p) => p.id !== target.id && p.alive && !p.downed
      );
      if (standingTeammates.length > 0) {
        target.downed = true;
        target.bleedoutLeft = BLEEDOUT_SECONDS;
        target.reviveProgress = 0;
        this.broadcast({
          type: 'player_downed',
          playerId: target.id,
          username: target.username,
          x: target.x,
          z: target.z,
        });
      } else {
        target.alive = false;
        target.downed = false;
        this._checkTeamWipe();
      }
    }
  }

  broadcastRoomState() {
    const players = [...this.players.values()].map((p) => ({
      id: p.id,
      username: p.username,
      level: p.level,
      isHost: p.id === this.hostId,
      primaryWeaponId: p.primaryWeaponId,
      secondaryWeaponId: p.secondaryWeaponId,
      ready: p.ready,
    }));
    this.broadcast({
      type: 'room_state',
      room: this.getSummary(),
      players,
    });
  }

  _broadcastSnapshot(now) {
    const players = [];
    for (const p of this.players.values()) {
      players.push({
        id: p.id,
        u: p.username,
        x: Math.round(p.x * 100) / 100,
        y: Math.round(p.y * 100) / 100,
        z: Math.round(p.z * 100) / 100,
        yaw: Math.round(p.yaw * 1000) / 1000,
        pitch: Math.round(p.pitch * 1000) / 1000,
        hp: p.hp,
        alive: p.alive,
        downed: p.downed,
        bleed: Math.ceil(p.bleedoutLeft),
        rev: Math.round((p.reviveProgress / REVIVE_DURATION) * 100),
        wep: this._getActiveWeaponId(p),
        slot: p.activeSlot,
        k: p.kills,
        hs: p.headshots,
        pts: p.points,
        m: p.money + p.unbankedMoney,
      });
    }

    const zombies = [];
    for (const z of this.zombies.values()) {
      zombies.push({
        id: z.id,
        t: z.type,
        x: Math.round(z.x * 100) / 100,
        z: Math.round(z.z * 100) / 100,
        yaw: Math.round(z.yaw * 100) / 100,
        hp: z.hp,
        mhp: z.maxHp,
        atk: now < z.attackAnimUntil ? 1 : 0,
        seed: Math.round(z.animSeed * 100) / 100,
      });
    }

    this.broadcast({
      type: 'snapshot',
      status: this.status,
      wave: this.wave,
      rem: this.zombiesRemainingToKill,
      inter: this.status === 'intermission' ? Math.max(0, Math.ceil((this.intermissionEndsAt - now) / 1000)) : 0,
      p: players,
      z: zombies,
    });
  }
}
