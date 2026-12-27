import * as THREE from 'three';
import { WEAPONS_BY_ID } from '../shared/weapons.js';
import { MAP_CONFIG, resolveCircleMapCollision } from '../shared/map_fabriek.js';
import { TextureManager } from './TextureManager.js';
import { buildIndustrialMap } from './MapBuilder.js';
import { buildWeaponModel } from './WeaponModels.js';
import { ZombieEntity } from './ZombieModels.js';
import { PlayerAvatar } from './PlayerAvatar.js';
import { audio } from './AudioEngine.js';

const EYE_HEIGHT = 1.64;
const WALK_SPEED = 5.6;
const SPRINT_SPEED = 8.4;
const GRAVITY = 21.0;
const JUMP_VEL = 6.9;

export class GameEngine {
  constructor(canvas, callbacks) {
    this.canvas = canvas;
    this.cb = callbacks; // { sendInput, sendShoot, sendReload, sendSwitch, sendBuyAmmo, onHudUpdate, onPauseToggle }

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.18;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.06, 260);
    this.scene.add(this.camera);

    // Tactical weapon flashlight mounted to player camera
    this.flashlight = new THREE.SpotLight(0xfff5e0, 26, 42, Math.PI / 5.5, 0.52, 1.35);
    this.flashlight.position.set(0.14, -0.1, 0);
    this.flashlight.target.position.set(0, -0.1, -10);
    this.camera.add(this.flashlight);
    this.camera.add(this.flashlight.target);

    // Muzzle flash dynamic point light
    this.muzzleLight = new THREE.PointLight(0xffb85c, 0, 14);
    this.muzzleLight.position.set(0.18, -0.1, -0.7);
    this.camera.add(this.muzzleLight);

    // First-person weapon anchor
    this.viewmodelRoot = new THREE.Group();
    this.camera.add(this.viewmodelRoot);
    this.viewmodel = null;
    this.currentWeaponId = null;

    // Build industrial factory map
    this.texManager = new TextureManager(this.renderer);
    this.mapController = buildIndustrialMap(this.scene, this.texManager);

    // Entity collections
    this.zombies = new Map();
    this.dyingZombies = [];
    this.teammates = new Map();
    this.tracers = [];
    this.particles = [];

    // Local player state
    this.running = false;
    this.pointerLocked = false;
    this.paused = false;
    this.localPlayerId = null;
    this.pos = new THREE.Vector3(0, 0, 3);
    this.velY = 0;
    this.grounded = true;
    this.yaw = 0;
    this.pitch = 0;
    this.sensitivity = 0.0021;
    this.stamina = 100;
    this.hp = 100;
    this.downed = false;
    this.alive = true;

    // Weapon state
    this.primaryWeaponId = 'm4a1_carbine';
    this.secondaryWeaponId = 'm9_tactical';
    this.activeSlot = 0;
    this.ammo = {};
    this.reloadingUntil = 0;
    this.reloadDurationMs = 2000;
    this.lastLocalShotAt = 0;
    this.isFiring = false;
    this.isAds = false;
    this.adsBlend = 0;
    this.recoilOffset = 0;
    this.recoilPitch = 0;
    this.muzzleFlashTimer = 0;
    this.bobPhase = 0;
    this.lastFootstepPhase = 0;

    // Input state
    this.keys = {};
    this.lastInputSentAt = 0;
    this.lastFrameAt = performance.now();

    this._bindEvents();
    this.resize();
    this._loop();
  }

  _bindEvents() {
    window.addEventListener('resize', () => this.resize());

    window.addEventListener('keydown', (e) => {
      if (!this.running) return;
      this.keys[e.code] = true;

      if (e.code === 'KeyR') this.tryReload();
      if (e.code === 'Digit1') this.switchSlot(0);
      if (e.code === 'Digit2') this.switchSlot(1);
      if (e.code === 'KeyF') {
        this.flashlight.visible = !this.flashlight.visible;
        audio.playUiClick();
      }
      if (e.code === 'KeyE') {
        // Quick tap E checks ammo station
        this.cb.sendBuyAmmo?.();
      }
      if (e.code === 'Tab') {
        e.preventDefault();
        this.cb.onScoreboardToggle?.(true);
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys[e.code] = false;
      if (e.code === 'Tab') {
        this.cb.onScoreboardToggle?.(false);
      }
    });

    window.addEventListener('mousemove', (e) => {
      if (!this.running || !this.pointerLocked || this.paused) return;
      const adsMult = this.isAds ? 0.55 : 1.0;
      this.yaw -= e.movementX * this.sensitivity * adsMult;
      this.pitch -= e.movementY * this.sensitivity * adsMult;
      this.pitch = Math.max(-1.46, Math.min(1.46, this.pitch));
    });

    window.addEventListener('mousedown', (e) => {
      if (!this.running || this.paused) return;
      if (!this.pointerLocked) {
        if (e.target === this.canvas) this.requestPointerLock();
        return;
      }
      if (e.button === 0) {
        this.isFiring = true;
        this.tryShoot(true);
      } else if (e.button === 2) {
        this.isAds = true;
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.isFiring = false;
      if (e.button === 2) this.isAds = false;
    });

    window.addEventListener('wheel', (e) => {
      if (!this.running || !this.pointerLocked || this.paused) return;
      this.switchSlot(this.activeSlot === 0 ? 1 : 0);
    }, { passive: true });

    window.addEventListener('contextmenu', (e) => {
      if (this.running) e.preventDefault();
    });

    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === this.canvas;
      if (!this.pointerLocked && this.running) {
        this.isFiring = false;
        this.isAds = false;
        this.cb.onPointerLockChange?.(false);
      } else if (this.pointerLocked) {
        this.paused = false;
        this.cb.onPointerLockChange?.(true);
      }
    });
  }

  resize() {
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
  }

  requestPointerLock() {
    if (this.canvas.requestPointerLock) {
      this.canvas.requestPointerLock();
    }
  }

  exitPointerLock() {
    if (document.pointerLockElement && document.exitPointerLock) {
      document.exitPointerLock();
    }
  }

  setSensitivity(val) {
    this.sensitivity = Number(val) || 0.0021;
  }

  startSession({ playerId, primaryWeaponId, secondaryWeaponId, weapons }) {
    this.running = true;
    this.paused = false;
    this.localPlayerId = playerId;
    this.primaryWeaponId = primaryWeaponId || 'm4a1_carbine';
    this.secondaryWeaponId = secondaryWeaponId || 'm9_tactical';
    this.activeSlot = 0;
    this.ammo = JSON.parse(JSON.stringify(weapons || {}));
    this.hp = 100;
    this.alive = true;
    this.downed = false;
    this.stamina = 100;
    this.reloadingUntil = 0;
    this.pos.set(0, 0, 3);
    this.yaw = 0;
    this.pitch = 0;
    this.keys = {};
    this._clearEntities();
    this._equipViewmodel(this.primaryWeaponId);
    audio.startAmbience();
  }

  stopSession() {
    this.running = false;
    this.isFiring = false;
    this.isAds = false;
    this.exitPointerLock();
    audio.stopAmbience();
    this._clearEntities();
  }

  _clearEntities() {
    for (const z of this.zombies.values()) {
      this.scene.remove(z.root);
      z.dispose();
    }
    this.zombies.clear();
    for (const dz of this.dyingZombies) {
      this.scene.remove(dz.root);
      dz.dispose();
    }
    this.dyingZombies = [];
    for (const tm of this.teammates.values()) {
      this.scene.remove(tm.root);
      tm.dispose();
    }
    this.teammates.clear();
  }

  getActiveWeaponId() {
    return this.activeSlot === 1 ? this.secondaryWeaponId : this.primaryWeaponId;
  }

  _equipViewmodel(weaponId) {
    if (this.currentWeaponId === weaponId && this.viewmodel) return;
    this.currentWeaponId = weaponId;
    while (this.viewmodelRoot.children.length) {
      this.viewmodelRoot.remove(this.viewmodelRoot.children[0]);
    }
    this.viewmodel = buildWeaponModel(weaponId);
    this.viewmodelRoot.add(this.viewmodel);
  }

  switchSlot(slot) {
    const next = slot === 1 ? 1 : 0;
    if (next === this.activeSlot) return;
    this.activeSlot = next;
    this.reloadingUntil = 0;
    this._equipViewmodel(this.getActiveWeaponId());
    audio.playUiClick();
    this.cb.sendSwitch?.(next);
  }

  tryReload() {
    if (!this.alive || this.downed) return;
    const now = Date.now();
    if (this.reloadingUntil > now) return;
    const wid = this.getActiveWeaponId();
    const wep = WEAPONS_BY_ID[wid];
    const st = this.ammo[wid];
    if (!wep || !st) return;
    if (st.mag >= wep.magSize || st.reserve <= 0) return;
    this.cb.sendReload?.();
  }

  onReloadStarted(weaponId, durationMs) {
    this.reloadingUntil = Date.now() + durationMs;
    this.reloadDurationMs = durationMs;
    audio.playReload(durationMs);
  }

  onAmmoUpdate(weaponId, mag, reserve, reloadDone = false) {
    if (!this.ammo[weaponId]) this.ammo[weaponId] = { mag, reserve };
    this.ammo[weaponId].mag = mag;
    this.ammo[weaponId].reserve = reserve;
    if (reloadDone) this.reloadingUntil = 0;
  }

  onAmmoRefilled(weapons) {
    this.ammo = JSON.parse(JSON.stringify(weapons));
    this.reloadingUntil = 0;
    audio.playReload(900);
  }

  tryShoot(isTriggerPress = false) {
    if (!this.running || !this.pointerLocked || this.paused || !this.alive || this.downed) return;
    const now = Date.now();
    if (this.reloadingUntil > now) return;

    const wid = this.getActiveWeaponId();
    const wep = WEAPONS_BY_ID[wid];
    const st = this.ammo[wid];
    if (!wep || !st) return;
    if (!wep.auto && !isTriggerPress) return;

    const minInterval = (60 / wep.fireRate) * 1000;
    if (now - this.lastLocalShotAt < minInterval) return;

    if (st.mag <= 0) {
      if (isTriggerPress) {
        audio.playDryFire();
        if (st.reserve > 0) this.tryReload();
      }
      return;
    }

    this.lastLocalShotAt = now;
    st.mag = Math.max(0, st.mag - 1);

    // Local immediate tactile feel (recoil, muzzle flash, gunshot)
    this.recoilOffset = Math.min(0.14, this.recoilOffset + wep.recoilKick * 1.4);
    this.recoilPitch += wep.recoilKick * (this.isAds ? 0.52 : 0.85);
    this.muzzleFlashTimer = 0.055;
    this.muzzleLight.intensity = 14;
    if (this.viewmodel?.userData?.flashGroup) {
      this.viewmodel.userData.flashGroup.visible = true;
      this.viewmodel.userData.flashGroup.rotation.z = Math.random() * Math.PI * 2;
    }
    audio.playGunshot(wep, 0);

    // Exact camera world ray
    const origin = new THREE.Vector3();
    const dir = new THREE.Vector3();
    this.camera.getWorldPosition(origin);
    this.camera.getWorldDirection(dir);

    this.cb.sendShoot?.({
      origin: { x: origin.x, y: origin.y, z: origin.z },
      dir: { x: dir.x, y: dir.y, z: dir.z },
      weaponId: wid,
      slot: this.activeSlot,
      isAds: this.isAds,
    });

    if (st.mag === 0 && st.reserve > 0) {
      setTimeout(() => this.tryReload(), 220);
    }
  }

  onShotFx(msg) {
    const isMe = msg.shooterId === this.localPlayerId;
    const wep = WEAPONS_BY_ID[msg.weaponId];

    // Teammate audio & muzzle flash
    if (!isMe) {
      const tm = this.teammates.get(msg.shooterId);
      if (tm) {
        tm.triggerMuzzleFlash();
        const dist = tm.root.position.distanceTo(this.pos);
        audio.playGunshot(wep, dist);
      }
    }

    // Bullet tracers & surface impact sparks / blood bursts
    let muzzleStart = null;
    if (isMe && this.viewmodel?.userData?.muzzlePoint) {
      muzzleStart = new THREE.Vector3();
      this.viewmodel.userData.muzzlePoint.getWorldPosition(muzzleStart);
    }

    for (const tr of msg.tracers || []) {
      const start = muzzleStart ? muzzleStart.clone() : new THREE.Vector3(tr.ox, tr.oy - 0.1, tr.oz);
      const end = new THREE.Vector3(tr.ex, tr.ey, tr.ez);
      this._spawnTracer(start, end, isMe ? 0xffe4a0 : 0x7dd3fc);
      if (tr.surface === 'wall') {
        this._spawnImpactParticles(end, 0xffd580, 6);
      }
    }

    // Hits on zombies
    let anyHit = false;
    let anyHeadshot = false;
    let anyKill = false;
    for (const h of msg.hits || []) {
      const z = this.zombies.get(h.zombieId);
      if (z) z.triggerHit(h.hpLeft, h.maxHp);
      this._spawnImpactParticles(new THREE.Vector3(h.x, h.y, h.z), h.headshot ? 0xf59e0b : 0xb91c1c, h.headshot ? 14 : 9);
      if (isMe) {
        anyHit = true;
        if (h.headshot) anyHeadshot = true;
        if (h.killed) anyKill = true;
        this.cb.onDamagePopup?.(h);
      }
    }

    if (isMe && anyHit) {
      audio.playHitmarker(anyHeadshot, anyKill);
      this.cb.onHitmarker?.(anyHeadshot, anyKill);
    }

    // Zombie deaths
    for (const k of msg.kills || []) {
      const z = this.zombies.get(k.zombieId);
      if (z) {
        this.zombies.delete(k.zombieId);
        z.triggerDeath();
        this.dyingZombies.push(z);
        const dist = z.root.position.distanceTo(this.pos);
        audio.playZombieVocal('death', dist, z.type);
      }
    }
  }

  onZombieAttack(msg) {
    const z = this.zombies.get(msg.zombieId);
    if (z) {
      const dist = z.root.position.distanceTo(this.pos);
      audio.playZombieVocal('attack', dist, z.type);
    }
  }

  onSnapshot(snap) {
    if (!this.running) return;

    // 1. Sync players (local authoritative status + remote teammates)
    const seenPlayers = new Set();
    for (const p of snap.p || []) {
      seenPlayers.add(p.id);
      if (p.id === this.localPlayerId) {
        this.hp = p.hp;
        this.alive = p.alive;
        this.downed = p.downed;
        // Reconcile only on big server desync (e.g. respawn between waves)
        if (Math.hypot(p.x - this.pos.x, p.z - this.pos.z) > 6.5) {
          this.pos.set(p.x, p.y || 0, p.z);
        }
      } else {
        let tm = this.teammates.get(p.id);
        if (!tm) {
          tm = new PlayerAvatar(p);
          this.teammates.set(p.id, tm);
          this.scene.add(tm.root);
        }
        tm.applySnapshot(p);
      }
    }
    for (const [pid, tm] of this.teammates.entries()) {
      if (!seenPlayers.has(pid)) {
        this.scene.remove(tm.root);
        tm.dispose();
        this.teammates.delete(pid);
      }
    }

    // 2. Sync zombies
    const seenZombies = new Set();
    for (const zd of snap.z || []) {
      seenZombies.add(zd.id);
      let z = this.zombies.get(zd.id);
      if (!z) {
        z = new ZombieEntity(zd);
        this.zombies.set(zd.id, z);
        this.scene.add(z.root);
      } else {
        z.applySnapshot(zd);
      }
    }
    for (const [zid, z] of this.zombies.entries()) {
      if (!seenZombies.has(zid)) {
        this.scene.remove(z.root);
        z.dispose();
        this.zombies.delete(zid);
      }
    }
  }

  _spawnTracer(start, end, colorHex) {
    const geo = new THREE.BufferGeometry().setFromPoints([start, end]);
    const mat = new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity: 0.85 });
    const line = new THREE.Line(geo, mat);
    this.scene.add(line);
    this.tracers.push({ line, life: 0.065 });
  }

  _spawnImpactParticles(pos, colorHex, count = 8) {
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(0.06, 0.06, 0.06),
        new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.95 })
      );
      m.position.copy(pos);
      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * 4.5,
        1.2 + Math.random() * 3.5,
        (Math.random() - 0.5) * 4.5
      );
      this.scene.add(m);
      this.particles.push({ mesh: m, vel, life: 0.35 + Math.random() * 0.2 });
    }
  }

  _findContextPrompt() {
    // Check nearby downed teammate first
    for (const tm of this.teammates.values()) {
      if (tm.alive && tm.downed) {
        const d = Math.hypot(tm.root.position.x - this.pos.x, tm.root.position.z - this.pos.z);
        if (d <= 2.9) {
          return { kind: 'revive', text: `Houd [E] ingedrukt om ${tm.username} te reviven` };
        }
      }
    }
    // Check nearby ammo station
    for (const st of MAP_CONFIG.ammoStations) {
      const d = Math.hypot(st.x - this.pos.x, st.z - this.pos.z);
      if (d <= 3.4) {
        return { kind: 'ammo', text: `Druk op [E] voor volle munitie (${st.costPoints} punten)` };
      }
    }
    return null;
  }

  _loop() {
    requestAnimationFrame(() => this._loop());
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.lastFrameAt) / 1000);
    this.lastFrameAt = now;
    const timeSec = now * 0.001;

    if (!this.running) return;

    // 1. Update local player movement & camera
    const wep = WEAPONS_BY_ID[this.getActiveWeaponId()] || WEAPONS_BY_ID.m4a1_carbine;
    let isMoving = false;
    let isSprinting = false;

    if (this.alive && !this.downed && !this.paused && this.pointerLocked) {
      const fwd = (this.keys.KeyW ? 1 : 0) - (this.keys.KeyS ? 1 : 0);
      const strafe = (this.keys.KeyD ? 1 : 0) - (this.keys.KeyA ? 1 : 0);
      const wantSprint = !!this.keys.ShiftLeft && fwd > 0 && !this.isAds && this.stamina > 8;
      isSprinting = wantSprint;

      if (fwd !== 0 || strafe !== 0) {
        isMoving = true;
        const speed = (isSprinting ? SPRINT_SPEED : WALK_SPEED) * (wep.moveSpeedMult || 1) * (this.isAds ? 0.68 : 1);
        const sinY = Math.sin(this.yaw);
        const cosY = Math.cos(this.yaw);
        let mx = -sinY * fwd + cosY * strafe;
        let mz = -cosY * fwd - sinY * strafe;
        const len = Math.hypot(mx, mz);
        if (len > 0) {
          mx = (mx / len) * speed * dt;
          mz = (mz / len) * speed * dt;
        }
        const resolved = resolveCircleMapCollision(this.pos.x + mx, this.pos.z + mz, 0.45);
        this.pos.x = resolved.x;
        this.pos.z = resolved.z;

        this.bobPhase += dt * (isSprinting ? 12.5 : 8.5);
        if (Math.floor(this.bobPhase / Math.PI) !== this.lastFootstepPhase && this.grounded) {
          this.lastFootstepPhase = Math.floor(this.bobPhase / Math.PI);
          audio.playFootstep(isSprinting);
        }
      }

      if (isSprinting && isMoving) {
        this.stamina = Math.max(0, this.stamina - dt * 24);
      } else {
        this.stamina = Math.min(100, this.stamina + dt * 18);
      }

      // Jump & gravity
      if (this.keys.Space && this.grounded) {
        this.velY = JUMP_VEL;
        this.grounded = false;
      }
      if (!this.grounded) {
        this.velY -= GRAVITY * dt;
        this.pos.y += this.velY * dt;
        if (this.pos.y <= 0) {
          this.pos.y = 0;
          this.velY = 0;
          this.grounded = true;
        }
      }

      // Automatic weapon firing
      if (this.isFiring && wep.auto) {
        this.tryShoot(false);
      }
    }

    // Smooth camera recoil recovery
    if (this.recoilPitch > 0.0001) {
      const rec = Math.min(this.recoilPitch, dt * 0.28);
      this.pitch = Math.min(1.46, this.pitch + rec * 0.45);
      this.recoilPitch -= dt * 0.42;
      if (this.recoilPitch < 0) this.recoilPitch = 0;
    }
    this.recoilOffset = Math.max(0, this.recoilOffset - dt * 0.65);

    // Camera transform
    const eyeY = this.downed ? 0.62 : EYE_HEIGHT;
    const headBob = isMoving && this.grounded ? Math.sin(this.bobPhase) * 0.042 : 0;
    this.camera.position.set(this.pos.x, this.pos.y + eyeY + headBob, this.pos.z);
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;

    // ADS FOV + Viewmodel positioning & reload animation
    const targetAds = this.isAds && !this.downed && this.reloadingUntil <= Date.now() ? 1 : 0;
    this.adsBlend += (targetAds - this.adsBlend) * Math.min(1, dt * 13);
    const targetFov = THREE.MathUtils.lerp(75, wep.adsFov || 54, this.adsBlend);
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = targetFov;
      this.camera.updateProjectionMatrix();
    }

    if (this.viewmodel) {
      const hipX = 0.23;
      const hipY = -0.22;
      const hipZ = -0.44;
      const adsX = 0.0;
      const adsY = wep.model?.style === 'pistol' ? -0.115 : -0.148;
      const adsZ = wep.model?.style === 'sniper' ? -0.34 : -0.36;

      let vx = THREE.MathUtils.lerp(hipX, adsX, this.adsBlend);
      let vy = THREE.MathUtils.lerp(hipY, adsY, this.adsBlend);
      let vz = THREE.MathUtils.lerp(hipZ, adsZ, this.adsBlend) + this.recoilOffset;

      // Subtle breathing & walk sway
      const swayMult = 1 - this.adsBlend * 0.8;
      vx += Math.cos(this.bobPhase * 0.5) * 0.012 * swayMult;
      vy += Math.abs(Math.sin(this.bobPhase)) * 0.014 * swayMult + Math.sin(timeSec * 2.2) * 0.003;

      let rotX = this.recoilOffset * 1.4;
      let rotZ = 0;

      // Reload animation (tilt gun + drop & re-insert magazine)
      const nowMs = Date.now();
      if (this.reloadingUntil > nowMs) {
        const progress = 1 - (this.reloadingUntil - nowMs) / Math.max(200, this.reloadDurationMs);
        const tilt = Math.sin(progress * Math.PI);
        rotX -= tilt * 0.35;
        rotZ += tilt * 0.42;
        vy -= tilt * 0.06;
        if (this.viewmodel.userData.magMesh) {
          const drop = progress < 0.5 ? progress * 2 : (1 - progress) * 2;
          this.viewmodel.userData.magMesh.position.y = this.viewmodel.userData.magBaseY - drop * 0.22;
        }
      } else if (this.viewmodel.userData.magMesh) {
        this.viewmodel.userData.magMesh.position.y = this.viewmodel.userData.magBaseY;
      }

      // Slide/bolt kickback
      if (this.viewmodel.userData.slideMesh) {
        this.viewmodel.userData.slideMesh.position.z = this.viewmodel.userData.slideBaseZ + this.recoilOffset * 0.5;
      }

      // Hide viewmodel when sniper fully scoped in (for crisp scope overlay)
      const scopedSniper = wep.category === 'sniper' && this.adsBlend > 0.82;
      this.viewmodel.visible = !this.downed && !scopedSniper;
      this.viewmodelRoot.position.set(vx, vy, vz);
      this.viewmodelRoot.rotation.set(rotX, 0, rotZ);
      this.cb.onScopeToggle?.(scopedSniper);
    }

    // Muzzle flash decay
    if (this.muzzleFlashTimer > 0) {
      this.muzzleFlashTimer -= dt;
      if (this.muzzleFlashTimer <= 0) {
        this.muzzleLight.intensity = 0;
        if (this.viewmodel?.userData?.flashGroup) {
          this.viewmodel.userData.flashGroup.visible = false;
        }
      }
    }

    // 2. Update Map, Zombies, Dying Zombies, Teammates, Tracers, Particles
    this.mapController.update(dt, timeSec);

    for (const z of this.zombies.values()) {
      z.update(dt, timeSec);
      // Ambient zombie groans when nearby
      if (now > z.lastGroanAt) {
        z.lastGroanAt = now + 5000 + Math.random() * 8000;
        const dist = z.root.position.distanceTo(this.pos);
        if (dist < 22) audio.playZombieVocal('groan', dist, z.type);
      }
    }

    for (let i = this.dyingZombies.length - 1; i >= 0; i--) {
      const dz = this.dyingZombies[i];
      const stillFalling = dz.update(dt, timeSec);
      if (!stillFalling) {
        dz._corpseTimer = (dz._corpseTimer || 0) + dt;
        if (dz._corpseTimer > 3.5) {
          this.scene.remove(dz.root);
          dz.dispose();
          this.dyingZombies.splice(i, 1);
        }
      }
    }

    for (const tm of this.teammates.values()) {
      tm.update(dt, timeSec);
    }

    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.life -= dt;
      tr.line.material.opacity = Math.max(0, tr.life / 0.065);
      if (tr.life <= 0) {
        this.scene.remove(tr.line);
        tr.line.geometry.dispose();
        tr.line.material.dispose();
        this.tracers.splice(i, 1);
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      pt.vel.y -= 13 * dt;
      pt.mesh.position.addScaledVector(pt.vel, dt);
      pt.mesh.material.opacity = Math.max(0, pt.life * 2);
      if (pt.life <= 0) {
        this.scene.remove(pt.mesh);
        pt.mesh.geometry.dispose();
        pt.mesh.material.dispose();
        this.particles.splice(i, 1);
      }
    }

    // 3. Send network state at 20 Hz
    if (now - this.lastInputSentAt >= 48) {
      this.lastInputSentAt = now;
      this.cb.sendInput?.({
        x: this.pos.x,
        y: this.pos.y,
        z: this.pos.z,
        yaw: this.yaw,
        pitch: this.pitch,
        reviving: !!this.keys.KeyE,
      });
    }

    // 4. Push live HUD telemetry
    const wid = this.getActiveWeaponId();
    const st = this.ammo[wid] || { mag: 0, reserve: 0 };
    const reloadRatio = this.reloadingUntil > Date.now()
      ? 1 - (this.reloadingUntil - Date.now()) / Math.max(100, this.reloadDurationMs)
      : 0;

    this.cb.onHudFrame?.({
      hp: this.hp,
      stamina: this.stamina,
      downed: this.downed,
      alive: this.alive,
      weapon: wep,
      activeSlot: this.activeSlot,
      primaryWeapon: WEAPONS_BY_ID[this.primaryWeaponId],
      secondaryWeapon: WEAPONS_BY_ID[this.secondaryWeaponId],
      mag: st.mag,
      reserve: st.reserve,
      reloadRatio,
      isAds: this.isAds,
      moving: isMoving,
      prompt: this._findContextPrompt(),
    });

    this.renderer.render(this.scene, this.camera);
  }
}
