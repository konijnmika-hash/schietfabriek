import * as THREE from 'three';
import { WEAPONS_BY_ID, RARITY_INFO } from '../shared/weapons.js';

/**
 * Builds a high-detail multi-part 3D tactical weapon model facing -Z (forward).
 * Used for FPS viewmodels, 3rd-person teammate models, and the Main Menu 3D Weapon Showcase.
 */
export function buildWeaponModel(weaponId) {
  const wep = WEAPONS_BY_ID[weaponId] || WEAPONS_BY_ID.m4a1_carbine;
  const cfg = wep.model || {};
  const root = new THREE.Group();
  root.name = `weapon_${wep.id}`;

  const bodyMat = new THREE.MeshStandardMaterial({
    color: cfg.bodyColor ?? 0x24272c,
    roughness: 0.42,
    metalness: 0.58,
  });
  const metalMat = new THREE.MeshStandardMaterial({
    color: cfg.metalColor ?? 0x3b4048,
    roughness: 0.32,
    metalness: 0.78,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: cfg.accentColor ?? 0x4b515c,
    roughness: 0.45,
    metalness: 0.48,
  });
  const gripMat = new THREE.MeshStandardMaterial({
    color: cfg.gripColor ?? 0x17191c,
    roughness: 0.85,
    metalness: 0.12,
  });
  const glowColor = new THREE.Color(RARITY_INFO[wep.rarity]?.color || '#38bdf8');
  const sightGlowMat = new THREE.MeshStandardMaterial({
    color: glowColor,
    emissive: glowColor,
    emissiveIntensity: 1.8,
    roughness: 0.2,
  });

  const addPart = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, parent = root) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  };

  let magMesh = null;
  let slideMesh = null;
  let muzzleZ = -0.5;
  let muzzleY = 0.04;

  if (cfg.style === 'pistol') {
    const bLen = cfg.barrelLength || 0.22;
    // Lower frame
    addPart(new THREE.BoxGeometry(0.044, 0.042, bLen + 0.04), bodyMat, 0, 0.0, -bLen * 0.42);
    // Slide (reciprocating on shot)
    slideMesh = new THREE.Group();
    root.add(slideMesh);
    addPart(new THREE.BoxGeometry(0.046, 0.042, bLen + 0.05), metalMat, 0, 0.042, -bLen * 0.44, 0, 0, 0, slideMesh);
    // Slide serrations
    for (let i = 0; i < 4; i++) {
      addPart(new THREE.BoxGeometry(0.049, 0.026, 0.006), accentMat, 0, 0.042, 0.015 - i * 0.014, 0, 0, 0, slideMesh);
    }
    // Tritium sights
    addPart(new THREE.BoxGeometry(0.014, 0.012, 0.01), metalMat, -0.012, 0.068, 0.02, 0, 0, 0, slideMesh);
    addPart(new THREE.BoxGeometry(0.014, 0.012, 0.01), metalMat, 0.012, 0.068, 0.02, 0, 0, 0, slideMesh);
    addPart(new THREE.BoxGeometry(0.008, 0.012, 0.012), sightGlowMat, 0, 0.068, -bLen + 0.01, 0, 0, 0, slideMesh);

    // Inner barrel & muzzle
    addPart(new THREE.CylinderGeometry(0.011, 0.011, bLen + 0.03, 12), metalMat, 0, 0.038, -bLen * 0.5, Math.PI / 2);
    // Angled grip
    addPart(new THREE.BoxGeometry(0.042, 0.145, 0.064), gripMat, 0, -0.075, 0.01, 0.24);
    // Trigger guard & trigger
    addPart(new THREE.BoxGeometry(0.012, 0.008, 0.065), bodyMat, 0, -0.046, -0.05);
    addPart(new THREE.BoxGeometry(0.012, 0.034, 0.008), bodyMat, 0, -0.03, -0.08);
    addPart(new THREE.BoxGeometry(0.008, 0.026, 0.008), metalMat, 0, -0.024, -0.045, 0.3);
    // Removable magazine inside grip
    magMesh = addPart(new THREE.BoxGeometry(0.034, 0.13, 0.05), metalMat, 0, -0.085, 0.013, 0.24);

    muzzleZ = -(bLen + 0.05);
    muzzleY = 0.04;
  } else if (cfg.style === 'shotgun') {
    const bLen = cfg.barrelLength || 0.52;
    // Heavy receiver
    addPart(new THREE.BoxGeometry(0.062, 0.085, 0.28), bodyMat, 0, 0.015, 0.02);
    // Ejection port
    addPart(new THREE.BoxGeometry(0.065, 0.028, 0.085), metalMat, 0, 0.03, -0.01);
    // Main heavy barrel
    addPart(new THREE.CylinderGeometry(0.019, 0.021, bLen, 14), metalMat, 0, 0.042, -0.12 - bLen * 0.5, Math.PI / 2);
    // Under-barrel tubular magazine
    addPart(new THREE.CylinderGeometry(0.016, 0.016, bLen * 0.88, 12), bodyMat, 0, 0.004, -0.12 - bLen * 0.44, Math.PI / 2);
    // Barrel clamp
    addPart(new THREE.BoxGeometry(0.042, 0.062, 0.022), metalMat, 0, 0.022, -0.12 - bLen * 0.8);
    // Pump forend (animated on shot/reload)
    slideMesh = new THREE.Group();
    root.add(slideMesh);
    addPart(new THREE.BoxGeometry(0.062, 0.056, 0.22), accentMat, 0, 0.002, -0.32, 0, 0, 0, slideMesh);
    for (let i = 0; i < 6; i++) {
      addPart(new THREE.BoxGeometry(0.065, 0.052, 0.01), gripMat, 0, 0.002, -0.23 - i * 0.034, 0, 0, 0, slideMesh);
    }
    // Grip & Stock
    addPart(new THREE.BoxGeometry(0.046, 0.13, 0.058), gripMat, 0, -0.072, 0.12, 0.28);
    if (cfg.stock === 'wood') {
      addPart(new THREE.BoxGeometry(0.052, 0.11, 0.28), accentMat, 0, -0.02, 0.28, -0.08);
      addPart(new THREE.BoxGeometry(0.054, 0.12, 0.022), gripMat, 0, -0.032, 0.42);
    } else {
      addPart(new THREE.BoxGeometry(0.046, 0.045, 0.26), bodyMat, 0, 0.01, 0.27);
      addPart(new THREE.BoxGeometry(0.048, 0.13, 0.035), gripMat, 0, -0.02, 0.40);
    }
    // Shell carrier / mag proxy for reload anim
    magMesh = addPart(new THREE.CylinderGeometry(0.011, 0.011, 0.065, 8), new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.4 }), 0, -0.03, -0.02, Math.PI / 2);

    if (cfg.optic === 'holo') {
      _addHoloSight(root, metalMat, sightGlowMat, 0.072, 0.0);
    } else {
      addPart(new THREE.BoxGeometry(0.01, 0.014, 0.012), sightGlowMat, 0, 0.066, -0.12 - bLen + 0.03);
    }
    muzzleZ = -0.14 - bLen;
    muzzleY = 0.042;
  } else {
    // RIFLE / SMG / SNIPER
    const isSniper = cfg.style === 'sniper';
    const isSmg = cfg.style === 'smg';
    const bLen = cfg.barrelLength || 0.44;
    const recLen = isSniper ? 0.34 : isSmg ? 0.26 : 0.30;

    // Upper & Lower Receiver
    addPart(new THREE.BoxGeometry(0.06, 0.088, recLen), bodyMat, 0, 0.015, 0.0);
    // Top Picatinny Rail
    if (cfg.hasRail) {
      addPart(new THREE.BoxGeometry(0.036, 0.014, recLen + bLen * 0.55), metalMat, 0, 0.064, -bLen * 0.22);
    }
    // Handguard / Shroud
    const hgLen = isSniper ? bLen * 0.5 : bLen * 0.62;
    const hgMat = cfg.stock === 'wood' ? accentMat : bodyMat;
    addPart(new THREE.BoxGeometry(0.056, 0.068, hgLen), hgMat, 0, 0.018, -recLen * 0.5 - hgLen * 0.5 + 0.01);
    // Cooling vents / accent strips on handguard
    for (let i = 0; i < 4; i++) {
      addPart(new THREE.BoxGeometry(0.06, 0.014, 0.024), accentMat, 0, 0.025, -recLen * 0.5 - 0.04 - i * (hgLen / 4.8));
    }
    // Barrel
    const barrelStart = -recLen * 0.5;
    addPart(new THREE.CylinderGeometry(0.014, 0.016, bLen, 14), metalMat, 0, 0.028, barrelStart - bLen * 0.5, Math.PI / 2);

    // Muzzle device or Suppressor
    if (cfg.suppressor) {
      addPart(new THREE.CylinderGeometry(0.023, 0.023, 0.16, 16), gripMat, 0, 0.028, barrelStart - bLen - 0.06, Math.PI / 2);
      muzzleZ = barrelStart - bLen - 0.15;
    } else {
      addPart(new THREE.BoxGeometry(0.032, 0.032, 0.058), metalMat, 0, 0.028, barrelStart - bLen - 0.02);
      muzzleZ = barrelStart - bLen - 0.06;
    }
    muzzleY = 0.028;

    // Bolt / Charging handle
    slideMesh = new THREE.Group();
    root.add(slideMesh);
    addPart(new THREE.BoxGeometry(0.036, 0.012, 0.016), metalMat, 0.038, 0.034, -0.02, 0, 0, 0, slideMesh);

    // Pistol Grip
    addPart(new THREE.BoxGeometry(0.042, 0.135, 0.055), gripMat, 0, -0.075, 0.095, 0.25);
    // Trigger guard
    addPart(new THREE.BoxGeometry(0.016, 0.008, 0.075), bodyMat, 0, -0.052, 0.035);

    // Magazine
    if (cfg.stock === 'bullpup') {
      // P90 top translucent horizontal magazine
      magMesh = addPart(new THREE.BoxGeometry(0.052, 0.036, 0.26), accentMat, 0, 0.065, -0.08);
    } else if (cfg.curvedMag) {
      magMesh = new THREE.Group();
      root.add(magMesh);
      addPart(new THREE.BoxGeometry(0.038, 0.11, 0.064), metalMat, 0, -0.075, -0.065, -0.14, 0, 0, magMesh);
      addPart(new THREE.BoxGeometry(0.036, 0.10, 0.062), metalMat, 0, -0.16, -0.09, -0.34, 0, 0, magMesh);
    } else {
      const magH = isSniper ? 0.11 : isSmg ? 0.21 : 0.185;
      const magD = isSmg ? 0.042 : 0.065;
      magMesh = addPart(new THREE.BoxGeometry(0.038, magH, magD), metalMat, 0, -0.03 - magH * 0.45, -0.065, -0.1);
    }

    // Stock
    if (cfg.stock === 'wood') {
      addPart(new THREE.BoxGeometry(0.05, 0.11, 0.28), accentMat, 0, -0.015, recLen * 0.5 + 0.13, -0.06);
      addPart(new THREE.BoxGeometry(0.052, 0.12, 0.02), gripMat, 0, -0.025, recLen * 0.5 + 0.27);
    } else if (cfg.stock === 'wire') {
      addPart(new THREE.CylinderGeometry(0.007, 0.007, 0.22, 8), metalMat, -0.022, 0.01, recLen * 0.5 + 0.10, Math.PI / 2);
      addPart(new THREE.CylinderGeometry(0.007, 0.007, 0.22, 8), metalMat, 0.022, 0.01, recLen * 0.5 + 0.10, Math.PI / 2);
      addPart(new THREE.BoxGeometry(0.052, 0.11, 0.026), gripMat, 0, -0.01, recLen * 0.5 + 0.21);
    } else if (cfg.stock === 'bullpup') {
      addPart(new THREE.BoxGeometry(0.058, 0.13, 0.24), bodyMat, 0, -0.01, recLen * 0.5 + 0.10);
      addPart(new THREE.BoxGeometry(0.06, 0.14, 0.03), gripMat, 0, -0.015, recLen * 0.5 + 0.22);
    } else if (cfg.stock === 'sniper') {
      addPart(new THREE.BoxGeometry(0.054, 0.06, 0.30), bodyMat, 0, -0.01, recLen * 0.5 + 0.14);
      addPart(new THREE.BoxGeometry(0.048, 0.04, 0.14), gripMat, 0, 0.038, recLen * 0.5 + 0.13); // cheek rest
      addPart(new THREE.BoxGeometry(0.056, 0.14, 0.034), gripMat, 0, -0.02, recLen * 0.5 + 0.29);
      // Bipod legs folded forward
      addPart(new THREE.CylinderGeometry(0.008, 0.008, 0.22, 8), metalMat, -0.034, -0.032, -recLen * 0.5 - 0.18, Math.PI / 2.2);
      addPart(new THREE.CylinderGeometry(0.008, 0.008, 0.22, 8), metalMat, 0.034, -0.032, -recLen * 0.5 - 0.18, Math.PI / 2.2);
    } else {
      // Tactical collapsible stock
      addPart(new THREE.CylinderGeometry(0.018, 0.018, 0.24, 10), metalMat, 0, 0.025, recLen * 0.5 + 0.11, Math.PI / 2);
      addPart(new THREE.BoxGeometry(0.048, 0.13, 0.11), bodyMat, 0, -0.01, recLen * 0.5 + 0.22);
      addPart(new THREE.BoxGeometry(0.05, 0.135, 0.022), gripMat, 0, -0.01, recLen * 0.5 + 0.28);
    }

    // Optics
    if (cfg.optic === 'scope') {
      // Sniper Scope
      addPart(new THREE.BoxGeometry(0.026, 0.026, 0.024), metalMat, 0, 0.082, -0.04);
      addPart(new THREE.BoxGeometry(0.026, 0.026, 0.024), metalMat, 0, 0.082, 0.08);
      addPart(new THREE.CylinderGeometry(0.02, 0.02, 0.28, 16), gripMat, 0, 0.105, 0.01, Math.PI / 2);
      addPart(new THREE.CylinderGeometry(0.03, 0.022, 0.08, 16), gripMat, 0, 0.105, -0.16, Math.PI / 2);
      addPart(new THREE.CylinderGeometry(0.025, 0.025, 0.006, 16), sightGlowMat, 0, 0.105, -0.20, Math.PI / 2);
    } else if (cfg.optic === 'holo') {
      _addHoloSight(root, metalMat, sightGlowMat, 0.088, 0.02);
    } else if (cfg.optic === 'reddot') {
      addPart(new THREE.BoxGeometry(0.032, 0.02, 0.05), metalMat, 0, 0.078, 0.01);
      addPart(new THREE.CylinderGeometry(0.022, 0.022, 0.075, 14), gripMat, 0, 0.10, 0.01, Math.PI / 2);
      addPart(new THREE.SphereGeometry(0.005, 8, 8), sightGlowMat, 0, 0.10, 0.01);
    } else {
      // Iron sights
      addPart(new THREE.BoxGeometry(0.024, 0.028, 0.014), metalMat, 0, 0.072, 0.09);
      addPart(new THREE.BoxGeometry(0.012, 0.032, 0.012), metalMat, 0, 0.062, barrelStart - bLen * 0.78);
      addPart(new THREE.BoxGeometry(0.006, 0.008, 0.006), sightGlowMat, 0, 0.078, barrelStart - bLen * 0.78);
    }
  }

  // Muzzle anchor node (used for muzzle flash & shell/tracer origin)
  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.position.set(0, muzzleY, muzzleZ);
  root.add(muzzlePoint);

  // Build volumetric star muzzle flash (hidden by default)
  const flashGroup = new THREE.Group();
  const flashMat = new THREE.MeshBasicMaterial({
    color: 0xffd27d,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const cone1 = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.18, 6), flashMat);
  cone1.rotation.x = -Math.PI / 2;
  cone1.position.z = -0.09;
  const cone2 = new THREE.Mesh(new THREE.OctahedronGeometry(0.055, 0), flashMat);
  flashGroup.add(cone1, cone2);
  flashGroup.visible = false;
  muzzlePoint.add(flashGroup);

  root.userData = {
    weaponId: wep.id,
    muzzlePoint,
    flashGroup,
    magMesh,
    magBaseY: magMesh ? magMesh.position.y : 0,
    slideMesh,
    slideBaseZ: slideMesh ? slideMesh.position.z : 0,
  };

  return root;
}

function _addHoloSight(root, metalMat, glowMat, y, z) {
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.018, 0.08), metalMat);
  base.position.set(0, y - 0.012, z);
  const left = new THREE.Mesh(new THREE.BoxGeometry(0.007, 0.044, 0.055), metalMat);
  left.position.set(-0.02, y + 0.016, z);
  const right = new THREE.Mesh(new THREE.BoxGeometry(0.007, 0.044, 0.055), metalMat);
  right.position.set(0.02, y + 0.016, z);
  const top = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.007, 0.055), metalMat);
  top.position.set(0, y + 0.038, z);
  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.0045, 8, 8), glowMat);
  dot.position.set(0, y + 0.016, z);
  root.add(base, left, right, top, dot);
}

/**
 * Interactive 3D Weapon Showcase Turntable for Main Menu (Weapon Selection, Shop, Inventory)
 */
export class WeaponShowcase {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.25;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(34, 16 / 9, 0.05, 20);
    this.camera.position.set(0, 0.16, 1.05);
    this.camera.lookAt(0, 0.02, 0);

    // Studio lighting
    this.scene.add(new THREE.AmbientLight(0x8899b8, 0.75));
    const key = new THREE.DirectionalLight(0xfff1dc, 2.2);
    key.position.set(2.2, 3.0, 2.5);
    this.scene.add(key);

    const rim = new THREE.DirectionalLight(0x60a5fa, 1.4);
    rim.position.set(-2.5, 1.5, -2.2);
    this.scene.add(rim);

    this.accentLight = new THREE.PointLight(0x38bdf8, 2.2, 5);
    this.accentLight.position.set(0, -0.35, 0.4);
    this.scene.add(this.accentLight);

    // Subtle metallic pedestal ring
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.36, 0.40, 48),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.35, side: THREE.DoubleSide })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = -0.22;
    this.ringMesh = ring;
    this.scene.add(ring);

    this.holder = new THREE.Group();
    this.scene.add(this.holder);
    this.currentModel = null;
    this.currentWeaponId = null;

    this.isDragging = false;
    this.lastX = 0;
    this.rotY = -Math.PI * 0.42;
    this.rotX = 0.06;
    this.active = true;

    this._bindEvents();
    this.resize();
    this._animate();
  }

  _bindEvents() {
    this.canvas.addEventListener('pointerdown', (e) => {
      this.isDragging = true;
      this.lastX = e.clientX;
    });
    window.addEventListener('pointerup', () => { this.isDragging = false; });
    window.addEventListener('pointermove', (e) => {
      if (!this.isDragging) return;
      const dx = e.clientX - this.lastX;
      this.lastX = e.clientX;
      this.rotY += dx * 0.011;
    });
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const w = Math.max(240, parent.clientWidth);
    const h = Math.max(180, parent.clientHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  setWeapon(weaponId) {
    if (this.currentWeaponId === weaponId) return;
    this.currentWeaponId = weaponId;
    if (this.currentModel) {
      this.holder.remove(this.currentModel);
    }
    const model = buildWeaponModel(weaponId);
    // Center bounding box cleanly on turntable
    const box = new THREE.Box3().setFromObject(model);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    model.position.sub(center);
    const maxDim = Math.max(size.x, size.y, size.z);
    const scale = maxDim > 0 ? 0.78 / maxDim : 1;
    model.scale.setScalar(scale);

    this.currentModel = model;
    this.holder.add(model);

    const wep = WEAPONS_BY_ID[weaponId];
    const rColor = new THREE.Color(RARITY_INFO[wep?.rarity]?.color || '#38bdf8');
    this.accentLight.color.copy(rColor);
    this.ringMesh.material.color.copy(rColor);
  }

  setActive(val) {
    this.active = val;
    if (val) this.resize();
  }

  _animate() {
    requestAnimationFrame(() => this._animate());
    if (!this.active) return;
    if (!this.isDragging) {
      this.rotY += 0.0055;
    }
    const t = performance.now() * 0.0018;
    this.holder.rotation.y = this.rotY;
    this.holder.rotation.x = this.rotX;
    this.holder.position.y = Math.sin(t) * 0.018;
    this.renderer.render(this.scene, this.camera);
  }
}
