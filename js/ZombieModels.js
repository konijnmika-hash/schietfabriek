import * as THREE from 'three';
import { ZOMBIE_TYPES } from '../shared/zombies.js';

/**
 * Builds an articulated multi-part 3D Zombie with realistic industrial outfit,
 * glowing eyes, procedural shamble/sprint/attack/death animations, and diegetic health bar.
 */
export class ZombieEntity {
  constructor(data) {
    this.id = data.id;
    this.type = data.t || 'walker';
    this.arch = ZOMBIE_TYPES[this.type] || ZOMBIE_TYPES.walker;

    this.targetX = data.x;
    this.targetZ = data.z;
    this.targetYaw = data.yaw || 0;
    this.hp = data.hp;
    this.maxHp = data.mhp || data.hp;
    this.attacking = !!data.atk;
    this.seed = data.seed || Math.random() * 6.28;

    this.hitFlash = 0;
    this.dead = false;
    this.deathProgress = 0;
    this.deathFallDir = Math.random() < 0.5 ? 1 : -1;
    this.lastGroanAt = performance.now() + 2000 + Math.random() * 7000;

    this.root = new THREE.Group();
    this.root.position.set(data.x, 0, data.z);
    this.root.rotation.y = this.targetYaw;

    this.bodyPivot = new THREE.Group();
    this.root.add(this.bodyPivot);

    this._buildRig();
    this._buildHealthBar();
  }

  _buildRig() {
    const a = this.arch;
    const s = a.scale || 1.0;
    this.bodyPivot.scale.setScalar(s);

    this.skinMat = new THREE.MeshStandardMaterial({
      color: a.skinColor,
      roughness: 0.85,
      metalness: 0.05,
    });
    this.clothMat = new THREE.MeshStandardMaterial({
      color: a.clothColor,
      roughness: 0.9,
      metalness: 0.08,
    });
    const pantsMat = new THREE.MeshStandardMaterial({
      color: a.pantsColor,
      roughness: 0.92,
    });
    const bootMat = new THREE.MeshStandardMaterial({ color: 0x16171a, roughness: 0.85 });
    const bloodMat = new THREE.MeshStandardMaterial({
      color: 0x5c0c0c,
      roughness: 0.45,
      metalness: 0.1,
    });
    const eyeMat = new THREE.MeshStandardMaterial({
      color: a.eyeColor,
      emissive: a.eyeColor,
      emissiveIntensity: 2.5,
    });

    // Pelvis
    const pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.2, 0.26), pantsMat);
    pelvis.position.y = 0.86;
    pelvis.castShadow = true;
    this.bodyPivot.add(pelvis);

    // Upper Torso (hunched forward)
    this.torso = new THREE.Group();
    this.torso.position.set(0, 0.96, 0);
    this.torso.rotation.x = this.type === 'runner' ? 0.34 : 0.16;
    this.bodyPivot.add(this.torso);

    const chest = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.56, 0.28), this.clothMat);
    chest.position.y = 0.28;
    chest.castShadow = true;
    chest.receiveShadow = true;
    this.torso.add(chest);

    // Blood / grime chest stain
    const stain = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.26, 0.295), bloodMat);
    stain.position.set(0.04, 0.24, 0.01);
    this.torso.add(stain);

    // Industrial Brute shoulder armor & vest
    if (a.hasHardhat) {
      const armorMat = new THREE.MeshStandardMaterial({ color: 0x4b4436, roughness: 0.65, metalness: 0.4 });
      const vest = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.44, 0.34), armorMat);
      vest.position.y = 0.28;
      vest.castShadow = true;
      this.torso.add(vest);
    }

    // Toxic glowing canister on back + glowing veins
    if (a.isToxic) {
      const toxMat = new THREE.MeshStandardMaterial({
        color: 0x4ade80,
        emissive: 0x22c55e,
        emissiveIntensity: 2.0,
        roughness: 0.3,
      });
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.42, 10), toxMat);
      tank.position.set(0, 0.30, -0.2);
      this.torso.add(tank);
      const glowChest = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.22, 0.30), toxMat);
      glowChest.position.set(-0.08, 0.32, 0.01);
      this.torso.add(glowChest);
    }

    // Head + Jaw + Glowing Eyes
    this.headGroup = new THREE.Group();
    this.headGroup.position.set(0, 0.62, 0.05);
    this.torso.add(this.headGroup);

    const skull = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.29, 0.27), this.skinMat);
    skull.position.y = 0.14;
    skull.castShadow = true;
    this.headGroup.add(skull);

    // Open bloody jaw
    const jaw = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.07, 0.16), bloodMat);
    jaw.position.set(0, 0.04, 0.09);
    this.headGroup.add(jaw);

    // Glowing eyes
    const leftEye = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.032, 0.02), eyeMat);
    leftEye.position.set(-0.065, 0.17, 0.135);
    const rightEye = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.032, 0.02), eyeMat);
    rightEye.position.set(0.065, 0.17, 0.135);
    this.headGroup.add(leftEye, rightEye);

    if (a.hasHardhat) {
      const hatMat = new THREE.MeshStandardMaterial({ color: 0xca8a04, roughness: 0.45, metalness: 0.15 });
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.19, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), hatMat);
      dome.position.y = 0.21;
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.025, 12), hatMat);
      brim.position.set(0, 0.21, 0.02);
      this.headGroup.add(dome, brim);
    }

    // Arms (outstretched zombie reach!)
    this.leftArm = new THREE.Group();
    this.leftArm.position.set(-0.31, 0.48, 0.02);
    this.torso.add(this.leftArm);
    const lUpper = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.36, 0.14), this.clothMat);
    lUpper.position.set(0, -0.15, 0);
    lUpper.castShadow = true;
    const lFore = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.34, 0.12), this.skinMat);
    lFore.position.set(0, -0.44, 0.08);
    lFore.rotation.x = -0.35;
    lFore.castShadow = true;
    this.leftArm.add(lUpper, lFore);
    this.leftArm.rotation.x = -1.25;

    this.rightArm = new THREE.Group();
    this.rightArm.position.set(0.31, 0.48, 0.02);
    this.torso.add(this.rightArm);
    const rUpper = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.36, 0.14), this.clothMat);
    rUpper.position.set(0, -0.15, 0);
    rUpper.castShadow = true;
    const rFore = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.34, 0.12), this.skinMat);
    rFore.position.set(0, -0.44, 0.08);
    rFore.rotation.x = -0.35;
    rFore.castShadow = true;
    this.rightArm.add(rUpper, rFore);
    this.rightArm.rotation.x = -1.18;

    // Legs
    this.leftLeg = new THREE.Group();
    this.leftLeg.position.set(-0.12, 0.82, 0);
    this.bodyPivot.add(this.leftLeg);
    const lThigh = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.72, 0.17), pantsMat);
    lThigh.position.y = -0.36;
    lThigh.castShadow = true;
    const lBoot = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.14, 0.24), bootMat);
    lBoot.position.set(0, -0.75, 0.04);
    this.leftLeg.add(lThigh, lBoot);

    this.rightLeg = new THREE.Group();
    this.rightLeg.position.set(0.12, 0.82, 0);
    this.bodyPivot.add(this.rightLeg);
    const rThigh = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.72, 0.17), pantsMat);
    rThigh.position.y = -0.36;
    rThigh.castShadow = true;
    const rBoot = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.14, 0.24), bootMat);
    rBoot.position.set(0, -0.75, 0.04);
    this.rightLeg.add(rThigh, rBoot);
  }

  _buildHealthBar() {
    this.hbCanvas = document.createElement('canvas');
    this.hbCanvas.width = 128;
    this.hbCanvas.height = 18;
    this.hbCtx = this.hbCanvas.getContext('2d');
    this.hbTex = new THREE.CanvasTexture(this.hbCanvas);
    const mat = new THREE.SpriteMaterial({ map: this.hbTex, transparent: true, depthTest: false });
    this.hbSprite = new THREE.Sprite(mat);
    this.hbSprite.scale.set(1.15, 0.16, 1);
    this.hbSprite.position.y = this.arch.height + 0.35;
    this.hbSprite.visible = false;
    this.root.add(this.hbSprite);
  }

  _redrawHealthBar() {
    if (this.dead || this.hp >= this.maxHp) {
      this.hbSprite.visible = false;
      return;
    }
    this.hbSprite.visible = true;
    const ctx = this.hbCtx;
    const ratio = Math.max(0, Math.min(1, this.hp / Math.max(1, this.maxHp)));
    ctx.clearRect(0, 0, 128, 18);
    ctx.fillStyle = 'rgba(10,12,16,0.82)';
    ctx.fillRect(0, 0, 128, 18);
    ctx.fillStyle = ratio > 0.45 ? '#ef4444' : '#f59e0b';
    ctx.fillRect(3, 3, Math.round(122 * ratio), 12);
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, 126, 16);
    this.hbTex.needsUpdate = true;
  }

  applySnapshot(data) {
    this.targetX = data.x;
    this.targetZ = data.z;
    this.targetYaw = data.yaw;
    if (data.hp !== this.hp) {
      this.hp = data.hp;
      this.maxHp = data.mhp || this.maxHp;
      this._redrawHealthBar();
    }
    this.attacking = !!data.atk;
  }

  triggerHit(hpLeft, maxHp) {
    this.hitFlash = 1.0;
    this.hp = hpLeft;
    if (maxHp) this.maxHp = maxHp;
    this._redrawHealthBar();
  }

  triggerDeath() {
    this.dead = true;
    this.hbSprite.visible = false;
  }

  update(dt, timeSec) {
    if (this.dead) {
      this.deathProgress = Math.min(1, this.deathProgress + dt * 2.6);
      // Smooth topple onto the ground
      const ease = 1 - Math.pow(1 - this.deathProgress, 3);
      this.bodyPivot.rotation.x = -ease * (Math.PI / 2) * this.deathFallDir;
      this.bodyPivot.position.y = ease * 0.14;
      this.leftArm.rotation.x = -1.25 + ease * 0.8;
      this.rightArm.rotation.x = -1.18 + ease * 0.8;
      return this.deathProgress < 1;
    }

    // Smooth network interpolation
    const lerp = Math.min(1, dt * 13);
    const prevX = this.root.position.x;
    const prevZ = this.root.position.z;
    this.root.position.x += (this.targetX - this.root.position.x) * lerp;
    this.root.position.z += (this.targetZ - this.root.position.z) * lerp;

    // Shortest-angle yaw interpolation
    let dYaw = this.targetYaw - this.root.rotation.y;
    while (dYaw > Math.PI) dYaw -= Math.PI * 2;
    while (dYaw < -Math.PI) dYaw += Math.PI * 2;
    this.root.rotation.y += dYaw * lerp;

    const moveSpeed = Math.hypot(this.root.position.x - prevX, this.root.position.z - prevZ) / Math.max(0.001, dt);
    const gaitRate = this.type === 'runner' ? 12.5 : this.type === 'brute' ? 5.8 : 7.8;
    const phase = timeSec * gaitRate + this.seed;
    const moveBlend = Math.min(1, moveSpeed / 2.2);

    // Limb swing & industrial zombie shamble
    this.leftLeg.rotation.x = Math.sin(phase) * 0.65 * moveBlend;
    this.rightLeg.rotation.x = -Math.sin(phase) * 0.65 * moveBlend;
    this.bodyPivot.position.y = Math.abs(Math.sin(phase)) * 0.06 * moveBlend;
    this.torso.rotation.z = Math.sin(phase * 0.5) * 0.08 * moveBlend;
    this.headGroup.rotation.z = Math.sin(timeSec * 2.4 + this.seed) * 0.14;

    if (this.attacking) {
      // Aggressive lunge swipe
      const swipe = Math.sin(timeSec * 22) * 0.55;
      this.leftArm.rotation.x = -1.75 + swipe;
      this.rightArm.rotation.x = -1.75 - swipe;
      this.torso.rotation.x = 0.42;
    } else {
      this.leftArm.rotation.x = -1.25 + Math.cos(phase) * 0.22 * moveBlend;
      this.rightArm.rotation.x = -1.18 - Math.cos(phase) * 0.22 * moveBlend;
      this.torso.rotation.x = this.type === 'runner' ? 0.34 : 0.16;
    }

    // Hit flash feedback
    if (this.hitFlash > 0) {
      this.hitFlash = Math.max(0, this.hitFlash - dt * 6.5);
      this.skinMat.emissive.setRGB(this.hitFlash * 0.65, this.hitFlash * 0.1, this.hitFlash * 0.1);
      this.clothMat.emissive.setRGB(this.hitFlash * 0.5, this.hitFlash * 0.08, this.hitFlash * 0.08);
    } else {
      this.skinMat.emissive.setRGB(0, 0, 0);
      this.clothMat.emissive.setRGB(0, 0, 0);
    }
    return true;
  }

  dispose() {
    this.hbTex.dispose();
  }
}
