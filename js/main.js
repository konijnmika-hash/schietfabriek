import * as THREE from 'three';
import {
  WEAPONS,
  WEAPONS_BY_ID,
  RARITY_INFO,
  CATEGORY_LABELS,
  SUPPLY_CRATES,
  getWeaponStatBars,
} from '../shared/weapons.js';
import { WeaponShowcase } from './WeaponModels.js';
import { GameEngine } from './GameEngine.js';
import { audio } from './AudioEngine.js';
import { LocalPersistence, LocalGameSession } from './LocalGameBridge.js';

// ================= PERSISTENT PLAYER ID =================
function getOrCreatePlayerId() {
  let id = localStorage.getItem('schietfabriek_player_id');
  if (!id) {
    id = 'sf_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
    localStorage.setItem('schietfabriek_player_id', id);
  }
  return id;
}

// ================= APP STATE =================
const state = {
  playerId: getOrCreatePlayerId(),
  profile: null,
  activeTab: 'play',
  selectedShowcaseWeaponId: 'm4a1_carbine',
  shopMode: 'weapons', // weapons | crates
  shopCategory: 'all',
  staticMode: false, // true on GitHub Pages (no Node.js backend)
  localPersistence: new LocalPersistence(),
  localSession: null,
  ws: null,
  wsReady: false,
  currentRoom: null,
  lobbyPlayers: [],
  inMatch: false,
  lastSnapshot: null,
};

// ================= DOM REFERENCES =================
const el = (id) => document.getElementById(id);

const menuLayer = el('menuLayer');
const gameLayer = el('gameLayer');

// Showcase & Game Engine instances
const showcase = new WeaponShowcase(el('weaponShowcaseCanvas'));
const engine = new GameEngine(el('gameCanvas'), {
  sendInput: (data) => wsSend({ type: 'input', ...data }),
  sendShoot: (data) => wsSend({ type: 'shoot', ...data }),
  sendReload: () => wsSend({ type: 'reload' }),
  sendSwitch: (slot) => wsSend({ type: 'switch_weapon', slot }),
  sendBuyAmmo: () => wsSend({ type: 'buy_ammo' }),
  onPointerLockChange: (locked) => {
    if (!state.inMatch) return;
    if (!locked && el('gameOverOverlay').classList.contains('hidden')) {
      el('pauseOverlay').classList.remove('hidden');
      engine.paused = true;
    } else if (locked) {
      el('pauseOverlay').classList.add('hidden');
      engine.paused = false;
    }
  },
  onScoreboardToggle: (show) => {
    if (!state.inMatch) return;
    el('scoreboardOverlay').classList.toggle('hidden', !show);
    if (show) renderTabScoreboard();
  },
  onScopeToggle: (scoped) => {
    el('sniperScope').classList.toggle('hidden', !scoped);
    el('crosshair').classList.toggle('hidden', scoped);
  },
  onHitmarker: (headshot, kill) => {
    const hm = el('hitmarker');
    hm.className = 'hitmarker show' + (headshot ? ' headshot' : '') + (kill ? ' kill' : '');
    clearTimeout(hm._t);
    hm._t = setTimeout(() => { hm.className = 'hitmarker'; }, 140);
  },
  onDamagePopup: (hit) => spawnDamagePopup(hit),
  onHudFrame: (frame) => updateHudFrame(frame),
});

// ================= HELPERS =================
function showToast(text, level = 'info') {
  const container = el('toastContainer');
  const div = document.createElement('div');
  div.className = `toast ${level}`;
  div.textContent = text;
  container.appendChild(div);
  setTimeout(() => div.remove(), 3400);
}

async function apiPost(url, body) {
  if (state.staticMode) {
    return handleLocalApi(url, body);
  }
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('application/json')) {
      throw new Error('STATIC_FALLBACK');
    }
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error || 'Serverfout');
    return data;
  } catch (err) {
    if (err.message === 'STATIC_FALLBACK' || err.name === 'TypeError') {
      enableStaticMode();
      return handleLocalApi(url, body);
    }
    throw err;
  }
}

function enableStaticMode() {
  if (state.staticMode) return;
  state.staticMode = true;
  state.localSession = new LocalGameSession(state.playerId, state.localPersistence, (msg) => handleWsMessage(msg));
}

function handleLocalApi(url, body) {
  const lp = state.localPersistence;
  if (url.endsWith('/api/profile/init')) {
    return { ok: true, profile: lp.getOrCreate(body.playerId) };
  }
  if (url.endsWith('./api/profile/username')) {
    return { ok: true, ...lp.updateUsername(body.playerId, body.username) };
  }
  if (url.endsWith('/api/profile/equip')) {
    return { ok: true, ...lp.equipWeapon(body.playerId, body.weaponId, body.slot) };
  }
  if (url.endsWith('/api/shop/buy')) {
    return { ok: true, ...lp.buyWeapon(body.playerId, body.weaponId) };
  }
  if (url.endsWith('/api/shop/crate')) {
    return { ok: true, ...lp.openCrate(body.playerId, body.crateId) };
  }
  throw new Error('Onbekend API-eindpunt');
}

function wsSend(msg) {
  if (state.staticMode) {
    if (!state.localSession) enableStaticMode();
    state.localSession.handleCommand(msg);
    return;
  }
  if (state.ws && state.ws.readyState === WebSocket.OPEN) {
    state.ws.send(JSON.stringify(msg));
  }
}

// ================= WEBSOCKET MULTIPLAYER =================
function connectWebSocket() {
  if (state.staticMode) return;
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(`${proto}//${location.host}/ws`);
  state.ws = ws;

  ws.addEventListener('open', () => {
    state.wsReady = true;
    wsSend({ type: 'auth', playerId: state.playerId });
  });

  ws.addEventListener('message', (ev) => {
    let msg;
    try { msg = JSON.parse(ev.data); } catch { return; }
    handleWsMessage(msg);
  });

  ws.addEventListener('close', () => {
    state.wsReady = false;
    if (!state.staticMode) setTimeout(connectWebSocket, 1800);
  });
}

function handleWsMessage(msg) {
  switch (msg.type) {
    case 'auth_ok':
      if (msg.profile) {
        state.profile = msg.profile;
        renderAllMenu();
      }
      break;

    case 'error':
      showToast(msg.message, 'error');
      break;

    case 'toast':
      showToast(msg.text, msg.level || 'info');
      break;

    case 'profile_sync':
      if (msg.profile) {
        state.profile = msg.profile;
        renderTopBar();
        renderProfileTab();
      }
      break;

    case 'joined_room':
      state.currentRoom = msg.room;
      state.pendingWeapons = msg.weapons;
      state.pendingPrimary = msg.primaryWeaponId;
      state.pendingSecondary = msg.secondaryWeaponId;
      renderPlayTab();
      showToast(`Verbonden met kamer ${msg.room.id}`, 'success');
      break;

    case 'left_room':
      state.currentRoom = null;
      state.lobbyPlayers = [];
      renderPlayTab();
      refreshRoomsList();
      break;

    case 'room_state':
      state.currentRoom = msg.room;
      state.lobbyPlayers = msg.players || [];
      renderPlayTab();
      break;

    case 'match_started':
      enterMatch(msg);
      break;

    case 'wave_start':
      audio.playWaveStart();
      showCenterBanner(`WAVE ${msg.wave}`, `${msg.totalZombies} Zombies naderen het terrein!`);
      break;

    case 'wave_cleared': {
      audio.playWaveClear();
      const myRew = (msg.rewards || []).find((r) => r.playerId === state.playerId);
      const sub = myRew
        ? `+â‚¬${myRew.totalWaveCash} verdiend (Wave-bonus â‚¬${myRew.waveBonus} + Kills/Prestaties â‚¬${myRew.killCash + myRew.perfBonus}) â€¢ Nieuw saldo: â‚¬${myRew.newBalance}`
        : `Volgende wave over ${msg.nextWaveIn}s`;
      showCenterBanner(`WAVE ${msg.wave} VOLTOOID!`, sub, 5200);
      if (myRew?.leveledUp) {
        showToast(`LEVEL UP! Je bent nu Level ${myRew.level}!`, 'success');
      }
      break;
    }

    case 'snapshot':
      state.lastSnapshot = msg;
      engine.onSnapshot(msg);
      updateHudSnapshot(msg);
      break;

    case 'shot_fx':
      engine.onShotFx(msg);
      break;

    case 'zombie_attack':
      engine.onZombieAttack(msg);
      break;

    case 'reload_started':
      engine.onReloadStarted(msg.weaponId, msg.durationMs);
      break;

    case 'ammo_update':
      engine.onAmmoUpdate(msg.weaponId, msg.mag, msg.reserve, !!msg.reloadDone);
      break;

    case 'ammo_refilled':
      engine.onAmmoRefilled(msg.weapons);
      break;

    case 'dry_fire':
      audio.playDryFire();
      break;

    case 'player_hurt': {
      audio.playPlayerHurt();
      const ov = el('hurtOverlay');
      ov.style.opacity = '0.9';
      clearTimeout(ov._t);
      ov._t = setTimeout(() => { ov.style.opacity = '0'; }, 240);
      break;
    }

    case 'player_downed':
      showToast(`${msg.username} is uitgeschakeld! Help met [E]!`, 'warn');
      break;

    case 'player_revived':
      audio.playWaveClear();
      showToast(`${msg.reviverName} heeft ${msg.targetName} gerevived (+â‚¬75)!`, 'success');
      break;

    case 'kill_feed':
      addKillFeedEntry(msg);
      break;

    case 'match_over':
      showMatchOver(msg);
      break;
  }
}

// ================= ENTER / EXIT MATCH =================
function enterMatch() {
  state.inMatch = true;
  menuLayer.classList.add('hidden');
  gameLayer.classList.remove('hidden');
  el('gameOverOverlay').classList.add('hidden');
  el('pauseOverlay').classList.add('hidden');
  el('scoreboardOverlay').classList.add('hidden');
  el('hudKillfeed').innerHTML = '';
  showcase.setActive(false);

  const primary = state.profile?.equippedPrimary || state.pendingPrimary || 'm4a1_carbine';
  const secondary = state.profile?.equippedSecondary || state.pendingSecondary || 'm9_tactical';
  const pWep = WEAPONS_BY_ID[primary] || WEAPONS_BY_ID.m4a1_carbine;
  const sWep = WEAPONS_BY_ID[secondary] || WEAPONS_BY_ID.m9_tactical;
  const weapons = state.pendingWeapons || {
    [pWep.id]: { mag: pWep.magSize, reserve: pWep.reserveMax },
    [sWep.id]: { mag: sWep.magSize, reserve: sWep.reserveMax },
  };

  engine.startSession({
    playerId: state.playerId,
    primaryWeaponId: pWep.id,
    secondaryWeaponId: sWep.id,
    weapons,
  });

  // Immediately lock pointer for instant FPS control; show resume prompt if browser deferred lock
  engine.requestPointerLock();
  setTimeout(() => {
    if (state.inMatch && !engine.pointerLocked && el('gameOverOverlay').classList.contains('hidden')) {
      el('pauseOverlay').classList.remove('hidden');
      engine.paused = true;
    }
  }, 260);
}

function spawnDamagePopup(hit) {
  const v = new THREE.Vector3(hit.x, hit.y + 0.15, hit.z);
  v.project(engine.camera);
  if (v.z > 1) return;
  const sx = (v.x * 0.5 + 0.5) * window.innerWidth;
  const sy = (-v.y * 0.5 + 0.5) * window.innerHeight;
  const div = document.createElement('div');
  div.className = 'dmg-popup' + (hit.headshot ? ' hs' : '') + (hit.killed ? ' kill' : '');
  div.textContent = hit.headshot ? `HEADSHOT -${hit.damage}` : `-${hit.damage}`;
  div.style.left = `${Math.round(sx)}px`;
  div.style.top = `${Math.round(sy)}px`;
  el('damagePopups').appendChild(div);
  setTimeout(() => div.remove(), 680);
}

function exitMatchToMenu(targetTab = 'play') {
  state.inMatch = false;
  engine.stopSession();
  wsSend({ type: 'leave_room' });
  state.currentRoom = null;
  state.lobbyPlayers = [];

  gameLayer.classList.add('hidden');
  menuLayer.classList.remove('hidden');
  showcase.setActive(true);
  switchTab(targetTab);
  initProfile().then(() => renderAllMenu());
  refreshRoomsList();
}

// ================= HUD UPDATES =================
function showCenterBanner(title, sub, durationMs = 3400) {
  el('bannerTitle').textContent = title;
  el('bannerSub').textContent = sub;
  const b = el('centerBanner');
  b.classList.remove('hidden');
  clearTimeout(b._t);
  b._t = setTimeout(() => b.classList.add('hidden'), durationMs);
}

function addKillFeedEntry(msg) {
  const kf = el('hudKillfeed');
  const div = document.createElement('div');
  div.className = 'kf-entry' + (msg.headshot ? ' hs' : '');
  div.innerHTML = `<strong>${escapeHtml(msg.killerName)}</strong> [${escapeHtml(msg.weaponName)}] ${msg.headshot ? 'HEADSHOT ' : ''}${escapeHtml(msg.zombieName)} <span style="color:#4ade80">+â‚¬${msg.money}</span>`;
  kf.prepend(div);
  while (kf.children.length > 5) kf.lastChild.remove();
  setTimeout(() => div.remove(), 5500);
}

function updateHudSnapshot(snap) {
  el('hudWave').textContent = snap.wave || 1;
  el('hudZombiesLeft').textContent = snap.rem ?? 0;

  const inter = el('hudIntermission');
  if (snap.status === 'intermission' && snap.inter > 0) {
    inter.classList.remove('hidden');
    inter.textContent = `Volgende wave in ${snap.inter}s`;
  } else {
    inter.classList.add('hidden');
  }

  const teamHtml = (snap.p || []).map((p) => {
    const isMe = p.id === state.playerId;
    if (isMe) {
      el('hudPoints').textContent = p.pts;
      el('hudMoney').textContent = p.m;
      if (p.downed) {
        el('downedBanner').classList.remove('hidden');
        el('downedTimer').textContent = p.bleed;
      } else {
        el('downedBanner').classList.add('hidden');
      }
    }
    const statusTxt = !p.alive ? 'DOOD' : p.downed ? `REVIVE (${p.bleed}s)` : `${p.hp} HP`;
    const cls = p.downed ? 'downed' : p.hp <= 30 ? 'low' : '';
    return `
      <div class="team-member">
        <div class="tm-row">
          <span>${isMe ? 'â˜… ' : ''}${escapeHtml(p.u)}</span>
          <span>${p.k} kills â€¢ ${statusTxt}</span>
        </div>
        <div class="tm-bar"><div class="tm-fill ${cls}" style="width:${Math.max(0, p.hp)}%"></div></div>
      </div>
    `;
  }).join('');
  el('hudTeamList').innerHTML = teamHtml;
}

function updateHudFrame(f) {
  el('hudHpVal').textContent = Math.max(0, Math.round(f.hp));
  const hpFill = el('hudHpFill');
  hpFill.style.width = `${Math.max(0, Math.min(100, f.hp))}%`;
  hpFill.classList.toggle('danger', f.hp <= 30);
  el('hudStamFill').style.width = `${Math.max(0, Math.min(100, f.stamina))}%`;

  el('hudWeaponName').textContent = f.weapon.name;
  const magEl = el('hudAmmoMag');
  magEl.textContent = f.mag;
  magEl.classList.toggle('low', f.mag <= Math.ceil(f.weapon.magSize * 0.25));
  el('hudAmmoRes').textContent = f.reserve;

  el('hudSlot0').textContent = `[1] ${f.primaryWeapon?.name || 'Primair'}`;
  el('hudSlot1').textContent = `[2] ${f.secondaryWeapon?.name || 'Secundair'}`;
  el('hudSlot0').classList.toggle('active', f.activeSlot === 0);
  el('hudSlot1').classList.toggle('active', f.activeSlot === 1);

  const ch = el('crosshair');
  ch.classList.toggle('moving', f.moving);
  ch.classList.toggle('ads', f.isAds);

  const rw = el('reloadWrap');
  if (f.reloadRatio > 0 && f.reloadRatio < 1) {
    rw.classList.remove('hidden');
    el('reloadFill').style.width = `${Math.round(f.reloadRatio * 100)}%`;
  } else {
    rw.classList.add('hidden');
  }

  const cp = el('contextPrompt');
  if (f.prompt) {
    cp.classList.remove('hidden');
    cp.textContent = f.prompt.text;
  } else {
    cp.classList.add('hidden');
  }
}

function renderTabScoreboard() {
  const players = state.lastSnapshot?.p || [];
  el('scoreboardBody').innerHTML = players.map((p) => `
    <tr>
      <td><strong>${escapeHtml(p.u)}</strong></td>
      <td>${p.k}</td>
      <td>${p.hs}</td>
      <td>${p.pts}</td>
      <td style="color:#4ade80">â‚¬${p.m}</td>
      <td>${!p.alive ? 'Uitgeschakeld' : p.downed ? 'Downed' : 'Actief'}</td>
    </tr>
  `).join('');
}

function showMatchOver(msg) {
  engine.exitPointerLock();
  engine.paused = true;
  el('pauseOverlay').classList.add('hidden');
  el('downedBanner').classList.add('hidden');
  el('goSubtitle').textContent = `Je squad bereikte Wave ${msg.reachedWave}. Al het verdiende geld en alle XP zijn blijvend opgeslagen op je profiel!`;

  el('goTableBody').innerHTML = (msg.scoreboard || []).map((row) => `
    <tr>
      <td><strong>${escapeHtml(row.username)}</strong> (LVL ${row.level})</td>
      <td>${row.kills}</td>
      <td>${row.headshots}</td>
      <td>${row.revives}</td>
      <td>${row.points}</td>
      <td style="color:#4ade80; font-weight:800">+â‚¬${row.totalMoneyEarned}</td>
    </tr>
  `).join('');

  el('gameOverOverlay').classList.remove('hidden');
}

// ================= MENU RENDERING =================
function switchTab(tabName) {
  state.activeTab = tabName;
  document.querySelectorAll('.nav-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === tabName);
  });
  document.querySelectorAll('.tab-panel').forEach((p) => {
    p.classList.toggle('active', p.id === `tab-${tabName}`);
  });
  if (tabName === 'play') refreshRoomsList();
  if (tabName === 'profile') renderProfileTab();
  renderShowcase(state.selectedShowcaseWeaponId);
}

function renderTopBar() {
  if (!state.profile) return;
  el('topUsername').textContent = state.profile.username;
  el('topLevel').textContent = `LVL ${state.profile.level}`;
  el('topMoney').textContent = state.profile.money.toLocaleString('nl-NL');
}

function renderAllMenu() {
  if (!state.profile) return;
  if (!WEAPONS_BY_ID[state.selectedShowcaseWeaponId]) {
    state.selectedShowcaseWeaponId = state.profile.equippedPrimary;
  }
  renderTopBar();
  renderPlayTab();
  renderSelectionTab();
  renderShopTab();
  renderInventoryTab();
  renderProfileTab();
  renderShowcase(state.selectedShowcaseWeaponId);
}

function renderPlayTab() {
  const inRoom = !!state.currentRoom;
  el('playEntryView').classList.toggle('hidden', inRoom);
  el('playLobbyView').classList.toggle('hidden', !inRoom);

  if (inRoom) {
    el('lobbyRoomName').textContent = state.currentRoom.name;
    el('lobbyRoomCode').textContent = state.currentRoom.id;
    const isHost = state.currentRoom.hostId === state.playerId;
    const startBtn = el('btnStartMatch');
    startBtn.disabled = !isHost && state.lobbyPlayers.length > 1;
    startBtn.textContent = isHost ? 'START WEDSTRIJD' : 'WACHT OP HOST...';

    el('lobbyPlayersList').innerHTML = state.lobbyPlayers.map((p) => {
      const wep = WEAPONS_BY_ID[p.primaryWeaponId];
      return `
        <div class="lobby-player-row">
          <div>
            <strong>${escapeHtml(p.username)} ${p.isHost ? '<span class="tag">HOST</span>' : ''}</strong>
            <div class="muted-small">Level ${p.level} â€¢ Startwapen: ${escapeHtml(wep?.name || p.primaryWeaponId)}</div>
          </div>
          <span style="color:#4ade80; font-weight:800">KLAAR</span>
        </div>
      `;
    }).join('');
  }
}

async function refreshRoomsList() {
  const list = el('roomsList');
  if (state.staticMode) {
    list.innerHTML = '<div class="empty-state"><strong>GitHub Pages Co-op Modus actief:</strong> Klik op <em>Direct Spelen</em> of <em>Co-op Lobby Maken</em> om direct te spelen met 2 slimme 3D AI-teamgenoten! Al je geld, wapens en voortgang worden automatisch opgeslagen in je browser. (Start <code>npm start</code> voor online LAN/multiplayer kamers.)</div>';
    return;
  }
  try {
    const res = await fetch('./api/rooms');
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('application/json')) {
      enableStaticMode();
      return refreshRoomsList();
    }
    const data = await res.json();
    const rooms = data.rooms || [];
    if (rooms.length === 0) {
      list.innerHTML = '<div class="empty-state">Geen openbare kamers actief. Start een nieuwe co-op lobby of klik op Direct Spelen!</div>';
      return;
    }
    list.innerHTML = rooms.map((r) => `
      <div class="room-row">
        <div>
          <strong>${escapeHtml(r.name)}</strong> <span class="tag">${r.id}</span>
          <div class="room-meta">${escapeHtml(r.mapName)} â€¢ ${r.playerCount}/${r.maxPlayers} spelers â€¢ ${r.status === 'lobby' ? 'In Lobby' : `Wave ${r.wave} (Actief)`}</div>
        </div>
        <button class="btn btn-accent btn-join-room" data-room="${r.id}">DEELNEMEN</button>
      </div>
    `).join('');

    list.querySelectorAll('.btn-join-room').forEach((btn) => {
      btn.addEventListener('click', () => {
        audio.playUiClick();
        wsSend({ type: 'join_room', roomId: btn.dataset.room });
      });
    });
  } catch {}
}

function buildWeaponCardHtml(w) {
  const owned = state.profile.ownedWeapons.includes(w.id);
  const isPrimary = state.profile.equippedPrimary === w.id;
  const isSecondary = state.profile.equippedSecondary === w.id;
  const rar = RARITY_INFO[w.rarity] || RARITY_INFO.starter;
  const isSelected = state.selectedShowcaseWeaponId === w.id;

  let statusHtml = `<span class="badge-price">â‚¬${w.price.toLocaleString('nl-NL')}</span>`;
  if (isPrimary) statusHtml = '<span class="badge-equipped">PRIMAIR</span>';
  else if (isSecondary) statusHtml = '<span class="badge-equipped" style="color:#38bdf8;background:rgba(56,189,248,0.16)">SECUNDAIR</span>';
  else if (owned) statusHtml = '<span class="badge-owned">IN BEZIT</span>';

  return `
    <div class="weapon-card ${isSelected ? 'selected' : ''}" data-weapon="${w.id}" style="border-top: 3px solid ${rar.color}">
      <div class="wc-top">
        <span style="color:${rar.color}">${rar.label}</span>
        <span>${w.magSize} RDS</span>
      </div>
      <div class="wc-name">${escapeHtml(w.name)}</div>
      <div class="wc-cat">${CATEGORY_LABELS[w.category] || w.category}</div>
      <div class="wc-bottom">
        <span>DMG ${w.damage}${w.pellets > 1 ? `Ã—${w.pellets}` : ''}</span>
        ${statusHtml}
      </div>
    </div>
  `;
}

function bindWeaponCards(container) {
  container.querySelectorAll('.weapon-card').forEach((card) => {
    card.addEventListener('click', () => {
      audio.playUiClick();
      state.selectedShowcaseWeaponId = card.dataset.weapon;
      renderAllMenu();
    });
  });
}

function renderSelectionTab() {
  const starters = WEAPONS.filter((w) => w.isStarter);
  const unlocked = WEAPONS.filter((w) => !w.isStarter && state.profile.ownedWeapons.includes(w.id));

  const sg = el('starterWeaponsGrid');
  sg.innerHTML = starters.map(buildWeaponCardHtml).join('');
  bindWeaponCards(sg);

  const ug = el('unlockedWeaponsGrid');
  el('unlockedSelectHeading').classList.toggle('hidden', unlocked.length === 0);
  ug.innerHTML = unlocked.map(buildWeaponCardHtml).join('');
  bindWeaponCards(ug);
}

function renderShopTab() {
  el('shopWeaponsSection').classList.toggle('hidden', state.shopMode !== 'weapons');
  el('shopCratesSection').classList.toggle('hidden', state.shopMode !== 'crates');

  // Category filter pills
  const fb = el('shopCategoryFilters');
  fb.innerHTML = Object.entries(CATEGORY_LABELS).map(([key, label]) => `
    <button class="filter-btn ${state.shopCategory === key ? 'active' : ''}" data-cat="${key}">${label}</button>
  `).join('');
  fb.querySelectorAll('.filter-btn').forEach((b) => {
    b.addEventListener('click', () => {
      audio.playUiClick();
      state.shopCategory = b.dataset.cat;
      renderShopTab();
    });
  });

  // Shop weapons grid
  const shopWeps = WEAPONS.filter((w) => !w.isStarter && (state.shopCategory === 'all' || w.category === state.shopCategory));
  const grid = el('shopWeaponsGrid');
  grid.innerHTML = shopWeps.map(buildWeaponCardHtml).join('');
  bindWeaponCards(grid);

  // Supply crates
  const cg = el('cratesGrid');
  cg.innerHTML = SUPPLY_CRATES.map((c) => {
    const canAfford = state.profile.money >= c.price;
    const odds = Object.entries(c.weights).map(([r, w]) => {
      const info = RARITY_INFO[r];
      return `<span style="color:${info.color}">${info.label}: ${w}%</span>`;
    }).join('');
    return `
      <div class="crate-card" style="border-top: 3px solid ${c.accent}">
        <h3>${escapeHtml(c.name)}</h3>
        <p class="muted-desc">${escapeHtml(c.description)}</p>
        <div class="crate-odds">${odds}</div>
        <button class="btn btn-primary btn-open-crate" data-crate="${c.id}" ${canAfford ? '' : 'disabled'}>
          OPEN KIST â€” â‚¬${c.price.toLocaleString('nl-NL')}
        </button>
      </div>
    `;
  }).join('');

  cg.querySelectorAll('.btn-open-crate').forEach((btn) => {
    btn.addEventListener('click', () => openSupplyCrate(btn.dataset.crate));
  });
}

function renderInventoryTab() {
  const ownedWeps = WEAPONS.filter((w) => state.profile.ownedWeapons.includes(w.id));
  el('inventoryCountTag').textContent = `${ownedWeps.length} / ${WEAPONS.length} WAPENS`;
  const grid = el('inventoryGrid');
  grid.innerHTML = ownedWeps.map(buildWeaponCardHtml).join('');
  bindWeaponCards(grid);
}

function renderProfileTab() {
  const p = state.profile;
  if (!p) return;
  el('profileIdTag').textContent = `ID: ${p.id}`;
  el('profileLevel').textContent = p.level;
  if (document.activeElement !== el('usernameInput')) {
    el('usernameInput').value = p.username;
  }
  const pct = Math.min(100, Math.round((p.xp / Math.max(1, p.xpToNext)) * 100));
  el('profileXpFill').style.width = `${pct}%`;
  el('profileXpLabel').textContent = `${p.xp} / ${p.xpToNext} XP naar Level ${p.level + 1}`;

  const s = p.stats || {};
  const hsRate = s.totalKills > 0 ? Math.round((s.headshots / s.totalKills) * 100) : 0;
  const tiles = [
    ['Huidig Saldo', `â‚¬${p.money.toLocaleString('nl-NL')}`],
    ['Totaal Verdiend', `â‚¬${(s.moneyEarned || 0).toLocaleString('nl-NL')}`],
    ['Totaal Kills', s.totalKills || 0],
    ['Headshots', `${s.headshots || 0} (${hsRate}%)`],
    ['Hoogste Wave', s.highestWave || 0],
    ['Waves Overleefd', s.wavesSurvived || 0],
    ['Wedstrijden', s.matchesPlayed || 0],
    ['Team Revives', s.revives || 0],
    ['Wapens in Bezit', `${p.ownedWeapons.length} / ${WEAPONS.length}`],
    ['Kisten Geopend', s.cratesOpened || 0],
  ];
  el('profileStatsGrid').innerHTML = tiles.map(([label, val]) => `
    <div class="stat-tile"><small>${label}</small><strong>${val}</strong></div>
  `).join('');
}

function renderShowcase(weaponId) {
  const w = WEAPONS_BY_ID[weaponId] || WEAPONS_BY_ID.m4a1_carbine;
  const rar = RARITY_INFO[w.rarity] || RARITY_INFO.starter;
  const owned = state.profile?.ownedWeapons.includes(w.id);
  const isPrimary = state.profile?.equippedPrimary === w.id;
  const isSecondary = state.profile?.equippedSecondary === w.id;

  showcase.setWeapon(w.id);

  el('scRarity').textContent = rar.label;
  el('scRarity').style.color = rar.color;
  el('scName').textContent = w.name;
  el('scCategory').textContent = CATEGORY_LABELS[w.category] || w.category;
  el('scPrice').textContent = w.isStarter ? 'STARTWAPEN' : owned ? 'IN BEZIT' : `â‚¬${w.price.toLocaleString('nl-NL')}`;
  el('scDesc').textContent = w.description;

  const bars = getWeaponStatBars(w);
  const barDefs = [
    ['Schade', bars.damage, `${w.damage}${w.pellets > 1 ? 'Ã—' + w.pellets : ''}`],
    ['Vuursnelheid', bars.fireRate, `${w.fireRate}`],
    ['Nauwkeurigheid', bars.accuracy, `${bars.accuracy}%`],
    ['Bereik', bars.range, `${w.range}m`],
    ['Magazijn', bars.magazine, `${w.magSize}`],
  ];
  el('scStatBars').innerHTML = barDefs.map(([lbl, pct, val]) => `
    <div class="stat-row">
      <span>${lbl}</span>
      <div class="stat-track"><div class="stat-fill" style="width:${pct}%"></div></div>
      <strong style="text-align:right">${val}</strong>
    </div>
  `).join('');

  el('scMeta').innerHTML = `
    <div class="meta-chip"><small>Herlaadtijd</small><strong>${w.reloadTime}s</strong></div>
    <div class="meta-chip"><small>Headshot</small><strong>Ã—${w.headshotMult}</strong></div>
    <div class="meta-chip"><small>Modus</small><strong>${w.auto ? 'Vol-Auto' : 'Semi / Pump'}</strong></div>
  `;

  const actions = el('scActions');
  actions.innerHTML = '';

  if (owned) {
    const btnP = document.createElement('button');
    btnP.className = isPrimary ? 'btn btn-secondary btn-lg' : 'btn btn-primary btn-lg';
    btnP.textContent = isPrimary ? 'âœ“ GESELECTEERD ALS STARTWAPEN' : 'SELECTEER ALS STARTWAPEN';
    btnP.disabled = isPrimary;
    btnP.addEventListener('click', () => equipWeapon(w.id, 'primary'));
    actions.appendChild(btnP);

    if (w.category === 'pistol' && !isSecondary) {
      const btnS = document.createElement('button');
      btnS.className = 'btn btn-accent';
      btnS.textContent = 'ALS SECUNDAIR';
      btnS.addEventListener('click', () => equipWeapon(w.id, 'secondary'));
      actions.appendChild(btnS);
    }
  } else {
    const canAfford = (state.profile?.money || 0) >= w.price;
    const btnBuy = document.createElement('button');
    btnBuy.className = 'btn btn-primary btn-lg';
    btnBuy.disabled = !canAfford;
    btnBuy.textContent = canAfford
      ? `KOOP WAPEN â€” â‚¬${w.price.toLocaleString('nl-NL')}`
      : `TE WEINIG GELD (â‚¬${w.price.toLocaleString('nl-NL')})`;
    btnBuy.addEventListener('click', () => buyWeapon(w.id));
    actions.appendChild(btnBuy);
  }
}

// ================= PROFILE & SHOP ACTIONS =================
async function initProfile() {
  const data = await apiPost('./api/profile/init', { playerId: state.playerId });
  state.profile = data.profile;
  state.selectedShowcaseWeaponId = state.profile.equippedPrimary;
}

async function equipWeapon(weaponId, slot = 'primary') {
  try {
    audio.playUiClick();
    const data = await apiPost('./api/profile/equip', { playerId: state.playerId, weaponId, slot });
    state.profile = data.profile;
    renderAllMenu();
    showToast(`${WEAPONS_BY_ID[weaponId].name} geselecteerd!`, 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function buyWeapon(weaponId) {
  try {
    audio.playWaveClear();
    const data = await apiPost('./api/shop/buy', { playerId: state.playerId, weaponId });
    state.profile = data.profile;
    renderAllMenu();
    showToast(`${data.weapon.name} gekocht en uitgerust!`, 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function openSupplyCrate(crateId) {
  try {
    audio.playUiClick();
    const res = await apiPost('./api/shop/crate', { playerId: state.playerId, crateId });
    state.profile = res.profile;
    renderTopBar();

    const modal = el('crateModal');
    const strip = el('rouletteStrip');
    const resultBox = el('crateResultBox');
    const closeBtn = el('btnCloseCrateModal');

    modal.classList.remove('hidden');
    resultBox.classList.add('hidden');
    closeBtn.classList.add('hidden');
    el('crateModalTitle').textContent = 'Wapenkist openen...';

    strip.style.transition = 'none';
    strip.style.transform = 'translateX(0px)';
    strip.innerHTML = res.strip.map((wid) => {
      const w = WEAPONS_BY_ID[wid];
      const rar = RARITY_INFO[w.rarity];
      return `
        <div class="roulette-item" style="border-color:${rar.color}; box-shadow: inset 0 0 18px ${rar.glow}">
          <span style="font-size:10px; font-weight:800; color:${rar.color}">${rar.label.toUpperCase()}</span>
          <strong style="font-size:14px">${escapeHtml(w.name)}</strong>
          <span style="font-size:11px; color:#94a3b8">${CATEGORY_LABELS[w.category]}</span>
        </div>
      `;
    }).join('');

    // Animate horizontal roulette landing centered on winIndex (22)
    const itemStride = 158; // 148px + 10px gap
    const viewportW = strip.parentElement.clientWidth;
    const targetX = res.winIndex * itemStride - viewportW / 2 + 84 + (Math.random() - 0.5) * 32;

    let ticks = 0;
    const tickInt = setInterval(() => {
      audio.playCrateTick();
      if (++ticks > 16) clearInterval(tickInt);
    }, 180);

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        strip.style.transition = 'transform 3.4s cubic-bezier(0.12, 0.85, 0.16, 1)';
        strip.style.transform = `translateX(-${Math.max(0, targetX)}px)`;
      });
    });

    setTimeout(() => {
      clearInterval(tickInt);
      audio.playWaveClear();
      const rar = RARITY_INFO[res.wonWeapon.rarity];
      el('crateModalTitle').textContent = res.isDuplicate ? 'DUPLICAAT â€” BONUS ONTVANGEN!' : 'NIEUW WAPEN VRIJGESPEELD!';
      resultBox.innerHTML = `
        <div style="font-size:12px; font-weight:800; color:${rar.color}; letter-spacing:1.4px">${rar.label.toUpperCase()}</div>
        <h3 style="font-size:24px; margin:4px 0">${escapeHtml(res.wonWeapon.name)}</h3>
        <p class="muted-desc">${
          res.isDuplicate
            ? `Je bezat dit wapen al. Je ontvangt <strong style="color:#4ade80">+â‚¬${res.refundMoney}</strong> en <strong style="color:#38bdf8">+${res.bonusXp} XP</strong> terug!`
            : 'Toegevoegd aan je inventaris! Je kunt dit wapen direct selecteren als startwapen.'
        }</p>
      `;
      resultBox.classList.remove('hidden');
      closeBtn.classList.remove('hidden');
      state.selectedShowcaseWeaponId = res.wonWeapon.id;
      renderAllMenu();
    }, 3550);
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function escapeHtml(str) {
  return String(str || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ================= WIRE UI EVENTS =================
document.querySelectorAll('.nav-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    audio.playUiClick();
    switchTab(btn.dataset.tab);
  });
});

document.querySelectorAll('.subtab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    audio.playUiClick();
    state.shopMode = btn.dataset.shopMode;
    document.querySelectorAll('.subtab-btn').forEach((b) => b.classList.toggle('active', b === btn));
    renderShopTab();
  });
});

el('btnQuickSolo').addEventListener('click', () => {
  audio.ensureReady();
  audio.playUiClick();
  wsSend({
    type: 'create_room',
    roomName: `${state.profile?.username || 'Soldaat'}'s Squad`,
    isPrivate: false,
    autoStart: true,
  });
});

el('btnCreateLobby').addEventListener('click', () => {
  audio.ensureReady();
  audio.playUiClick();
  wsSend({
    type: 'create_room',
    roomName: `${state.profile?.username || 'Soldaat'}'s Squad`,
    isPrivate: false,
    autoStart: false,
  });
});

el('btnJoinByCode').addEventListener('click', () => {
  audio.ensureReady();
  const code = el('joinCodeInput').value.trim().toUpperCase();
  if (!code) return showToast('Voer eerst een kamercode in', 'warn');
  wsSend({ type: 'join_room', roomId: code });
});

el('btnRefreshRooms').addEventListener('click', () => {
  audio.playUiClick();
  refreshRoomsList();
});

el('btnCopyCode').addEventListener('click', () => {
  if (!state.currentRoom) return;
  navigator.clipboard?.writeText(state.currentRoom.id).catch(() => {});
  showToast(`Kamercode ${state.currentRoom.id} gekopieerd!`, 'success');
});

el('btnLeaveLobby').addEventListener('click', () => {
  audio.playUiClick();
  wsSend({ type: 'leave_room' });
});

el('btnStartMatch').addEventListener('click', () => {
  audio.ensureReady();
  audio.playUiClick();
  wsSend({ type: 'start_match' });
});

el('btnSaveUsername').addEventListener('click', async () => {
  const val = el('usernameInput').value.trim();
  if (val.length < 2) return showToast('Naam moet minimaal 2 tekens bevatten', 'warn');
  try {
    const data = await apiPost('./api/profile/username', { playerId: state.playerId, username: val });
    state.profile = data.profile;
    renderAllMenu();
    showToast('Spelernaam opgeslagen!', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
});

el('btnCloseCrateModal').addEventListener('click', () => {
  audio.playUiClick();
  el('crateModal').classList.add('hidden');
});

el('btnResumeGame').addEventListener('click', () => {
  audio.playUiClick();
  engine.paused = false;
  el('pauseOverlay').classList.add('hidden');
  engine.requestPointerLock();
});

el('btnQuitMatch').addEventListener('click', () => {
  audio.playUiClick();
  exitMatchToMenu('play');
});

el('btnGoMenu').addEventListener('click', () => {
  audio.playUiClick();
  exitMatchToMenu('play');
});

el('btnGoShop').addEventListener('click', () => {
  audio.playUiClick();
  exitMatchToMenu('shop');
});

el('sensSlider').addEventListener('input', (e) => engine.setSensitivity(e.target.value));
el('volSlider').addEventListener('input', (e) => audio.setVolume(e.target.value));

// ================= BOOTSTRAP =================
(async () => {
  await initProfile();
  renderAllMenu();
  connectWebSocket();
  refreshRoomsList();
})();

