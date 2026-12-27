import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import { WebSocketServer } from 'ws';

import {
  WEAPONS,
  SUPPLY_CRATES,
  RARITY_INFO,
  CATEGORY_LABELS,
} from '../shared/weapons.js';
import { MAP_CONFIG } from '../shared/map_fabriek.js';
import { persistence } from './Persistence.js';
import { GameRoom } from './GameRoom.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const app = express();
app.use(express.json());

// Static mounts: root web app, assets, shared ES modules, and vendored Three.js
app.get('/', (req, res) => res.sendFile(path.join(ROOT_DIR, 'index.html')));
app.use('/css', express.static(path.join(ROOT_DIR, 'css')));
app.use('/js', express.static(path.join(ROOT_DIR, 'js')));
app.use('/assets', express.static(path.join(ROOT_DIR, 'assets')));
app.use('/shared', express.static(path.join(ROOT_DIR, 'shared')));
app.use('/vendor', express.static(path.join(ROOT_DIR, 'vendor')));

// Active multiplayer rooms
const rooms = new Map(); // roomId -> GameRoom

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return rooms.has(code) ? generateRoomCode() : code;
}

function cleanupEmptyRooms() {
  for (const [id, room] of rooms.entries()) {
    if (room.players.size === 0) {
      room.stopLoop();
      rooms.delete(id);
    }
  }
}

// === REST API ===
app.get('/api/catalog', (req, res) => {
  res.json({
    weapons: WEAPONS,
    crates: SUPPLY_CRATES,
    rarities: RARITY_INFO,
    categories: CATEGORY_LABELS,
    map: {
      id: MAP_CONFIG.id,
      name: MAP_CONFIG.name,
      spawnCount: MAP_CONFIG.zombieSpawns.length,
    },
  });
});

app.post('/api/profile/init', (req, res) => {
  try {
    const { playerId, username } = req.body || {};
    const profile = persistence.getOrCreateProfile(playerId, username);
    res.json({ ok: true, profile });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/profile/username', (req, res) => {
  try {
    const { playerId, username } = req.body || {};
    const profile = persistence.updateUsername(playerId, username);
    res.json({ ok: true, profile });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/profile/equip', (req, res) => {
  try {
    const { playerId, weaponId, slot } = req.body || {};
    const profile = persistence.equipWeapon(playerId, weaponId, slot || 'primary');
    // Refresh in any lobby the player is currently sitting in
    for (const room of rooms.values()) {
      if (room.players.has(playerId)) room.refreshPlayerLoadout(playerId);
    }
    res.json({ ok: true, profile });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/shop/buy', (req, res) => {
  try {
    const { playerId, weaponId } = req.body || {};
    const result = persistence.buyWeapon(playerId, weaponId);
    for (const room of rooms.values()) {
      if (room.players.has(playerId)) room.refreshPlayerLoadout(playerId);
    }
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/shop/crate', (req, res) => {
  try {
    const { playerId, crateId } = req.body || {};
    const result = persistence.openCrate(playerId, crateId);
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.get('/api/rooms', (req, res) => {
  cleanupEmptyRooms();
  const list = [...rooms.values()]
    .filter((r) => !r.isPrivate && r.status !== 'gameover')
    .map((r) => r.getSummary());
  res.json({ ok: true, rooms: list });
});

// === HTTP + WEBSOCKET SERVER ===
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws) => {
  let currentPlayerId = null;
  let currentRoom = null;

  const leaveCurrentRoom = () => {
    if (currentRoom && currentPlayerId) {
      currentRoom.removePlayer(currentPlayerId);
      if (currentRoom.players.size === 0) {
        rooms.delete(currentRoom.id);
      }
      currentRoom = null;
    }
  };

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    try {
      switch (msg.type) {
        case 'auth': {
          const profile = persistence.getOrCreateProfile(msg.playerId, msg.username);
          currentPlayerId = profile.id;
          ws.send(JSON.stringify({ type: 'auth_ok', profile }));
          break;
        }

        case 'create_room': {
          if (!currentPlayerId) throw new Error('Niet geauthenticeerd');
          leaveCurrentRoom();
          const code = generateRoomCode();
          const roomName = String(msg.roomName || '').trim().slice(0, 28) || `Squad ${code}`;
          const room = new GameRoom(code, roomName, currentPlayerId, !!msg.isPrivate);
          rooms.set(code, room);
          currentRoom = room;
          const player = room.addPlayer(currentPlayerId, ws);
          ws.send(JSON.stringify({
            type: 'joined_room',
            room: room.getSummary(),
            playerId: currentPlayerId,
            weapons: player.weapons,
            primaryWeaponId: player.primaryWeaponId,
            secondaryWeaponId: player.secondaryWeaponId,
          }));
          if (msg.autoStart) {
            room.startMatch(currentPlayerId);
          }
          break;
        }

        case 'join_room': {
          if (!currentPlayerId) throw new Error('Niet geauthenticeerd');
          const code = String(msg.roomId || '').trim().toUpperCase();
          const room = rooms.get(code);
          if (!room) throw new Error(`Kamer "${code}" niet gevonden`);
          if (room.status === 'gameover') throw new Error('Deze wedstrijd is al afgelopen');
          leaveCurrentRoom();
          currentRoom = room;
          const player = room.addPlayer(currentPlayerId, ws);
          ws.send(JSON.stringify({
            type: 'joined_room',
            room: room.getSummary(),
            playerId: currentPlayerId,
            weapons: player.weapons,
            primaryWeaponId: player.primaryWeaponId,
            secondaryWeaponId: player.secondaryWeaponId,
          }));
          // If match is already live, send immediate match_started so teammate drops right in!
          if (room.status === 'playing' || room.status === 'intermission') {
            ws.send(JSON.stringify({ type: 'match_started', map: MAP_CONFIG.id, wave: room.wave }));
          }
          break;
        }

        case 'leave_room': {
          leaveCurrentRoom();
          ws.send(JSON.stringify({ type: 'left_room' }));
          break;
        }

        case 'start_match': {
          if (!currentRoom || !currentPlayerId) return;
          currentRoom.startMatch(currentPlayerId);
          break;
        }

        case 'input': {
          if (currentRoom && currentPlayerId) {
            currentRoom.handlePlayerInput(currentPlayerId, msg);
          }
          break;
        }

        case 'shoot': {
          if (currentRoom && currentPlayerId) {
            currentRoom.handleShoot(currentPlayerId, msg);
          }
          break;
        }

        case 'reload': {
          if (currentRoom && currentPlayerId) {
            currentRoom.handleReload(currentPlayerId);
          }
          break;
        }

        case 'switch_weapon': {
          if (currentRoom && currentPlayerId) {
            currentRoom.handleSwitchWeapon(currentPlayerId, msg.slot);
          }
          break;
        }

        case 'buy_ammo': {
          if (currentRoom && currentPlayerId) {
            currentRoom.handleBuyAmmo(currentPlayerId);
          }
          break;
        }

        case 'ping': {
          ws.send(JSON.stringify({ type: 'pong', t: msg.t }));
          break;
        }
      }
    } catch (err) {
      ws.send(JSON.stringify({ type: 'error', message: err.message }));
    }
  });

  ws.on('close', () => {
    leaveCurrentRoom();
  });
});

const PORT = Number(process.env.PORT) || 3000;
server.listen(PORT, () => {
  console.log(`\n  ================================================`);
  console.log(`   SCHIETFABRIEK 3D Co-op Zombie Shooter Server`);
  console.log(`   Running at: http://localhost:${PORT}`);
  console.log(`  ================================================\n`);
});
