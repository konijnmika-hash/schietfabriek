import * as THREE from 'three';
import { buildWeaponModel } from './WeaponModels.js';

/**
 * 3D Tactical Operator model for Co-op Teammates with live weapon model,
 * walking animation, downed state + pulsing revive ring, and nametag/HP sprite.
 */
export class PlayerAvatar {
  constructor(data) {
    this.id = data.id;
    this.username = data.u || 'Teamgenoot';
    this.targetX = data.x || 0;
    this.targetY = data.y || 0;
    this.targetZ = data.z || 0;
    this.targetYaw = data.yaw || 0;
    this.hp = data.hp ?? 100;
    this.alive = data.alive ?? true;
    this.downed = data.downed ?? false;
    this.weaponId = null;

    this.root = new THREE.Group();
    this.root.position.set(this.targetX, this.targetY, this.targetZ);

    this.bodyGroup = new THREE.Group();
    this.root.add(this.bodyGroup);

    this._buildOperator();
    this._buildTag();
    this.setWeapon(data.wep || 'm4a1_carbine');
  }

  _buildOperator() {
    const suitMat = new THREE.MeshStandardMaterial({ color: 0x2c363f, roughness: 0.78, metalness: 0.15 });
    const vestMat = new THREE.MeshStandardMaterial({ color: 0x1e252c, roughness: 0.72, metalness: 0.25 });
    const helmetMat = new THREE.MeshStandardMaterial({ color: 0x252d36, roughness: 0.5, metalness: 0.35 });
    const visorMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 1.1,
      roughness: 0.2,
      metalness: 0.8,
    });

    // Legs
    this.leftLeg = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.78, 0.18), suitMat);
    this.leftLeg.position.set(-0.12, 0.4, 0);
    this.leftLeg.castShadow = true;
    this.rightLeg = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.78, 0.18), suitMat);
    this.rightLeg.position.set(0.12, 0.4, 0);
    this.rightLeg.castShadow = true;
    this.bodyGroup.add(this.leftLeg, this.rightLeg);

    // Torso & armored tactical rig
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.62, 0.28), suitMat);
    torso.position.y = 1.1;
    torso.castShadow = true;
    const vest = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.48, 0.33), vestMat);
    vest.position.y = 1.12;
    vest.castShadow = true;
    this.bodyGroup.add(torso, vest);

    // Head + Tactical Helmet + Glowing Cyan Visor
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.28, 0.26), helmetMat);
    head.position.y = 1.58;
    head.castShadow = true;
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.08, 0.05), visorMat);
    visor.position.set(0, 1.59, -0.12);
    this.bodyGroup.add(head, visor);

    // Weapon hand mount (facing -Z)
    this.weaponMount = new THREE.Group();
    this.weaponMount.position.set(0.24, 1.15, -0.25);
    this.bodyGroup.add(this.weaponMount);

    // Arms
    const lArm = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.46, 0.13), suitMat);
    lArm.position.set(-0.28, 1.16, -0.15);
    lArm.rotation.x = 1.1;
    const rArm = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.46, 0.13), suitMat);
    rArm.position.set(0.28, 1.16, -0.15);
    rArm.rotation.x = 1.1;
    this.bodyGroup.add(lArm, rArm);

    // Pulsing Co-op Revive Ring (visible when teammate is downed)
    this.reviveRing = new THREE.Mesh(
      new THREE.RingGeometry(0.7, 0.95, 32),
      new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
      })
    );
    this.reviveRing.rotation.x = -Math.PI / 2;
    this.reviveRing.position.y = 0.08;
    this.reviveRing.visible = false;
    this.root.add(this.reviveRing);
  }

  _buildTag() {
    this.tagCanvas = document.createElement('canvas');
    this.tagCanvas.width = 256;
    this.tagCanvas.height = 64;
    this.tagCtx = this.tagCanvas.getContext('2d');
    this.tagTex = new THREE.CanvasTexture(this.tagCanvas);
    const mat = new THREE.SpriteMaterial({ map: this.tagTex, transparent: true, depthTest: false });
    this.tagSprite = new THREE.Sprite(mat);
    this.tagSprite.scale.set(1.9, 0.48, 1);
    this.tagSprite.position.y = 2.18;
    this.root.add(this.tagSprite);
    this._redrawTag();
  }

  _redrawTag() {
    const ctx = this.tagCtx;
    ctx.clearRect(0, 0, 256, 64);
    ctx.fillStyle = this.downed ? 'rgba(180, 30, 30, 0.82)' : 'rgba(12, 16, 24, 0.74)';
    ctx.fillRect(10, 6, 236, 52);
    ctx.strokeStyle = this.downed ? '#f59e0b' : '#38bdf8';
    ctx.lineWidth = 2;
    ctx.strokeRect(10, 6, 236, 52);

    ctx.font = 'bold 20px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = this.downed ? '#fde68a' : '#f1f5f9';
    ctx.fillText(this.downed ? `[E] REVIVE ${this.username}` : this.username, 128, 30);

    // Health bar
    const ratio = Math.max(0, Math.min(1, this.hp / 100));
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(26, 40, 204, 10);
    ctx.fillStyle = this.downed ? '#f59e0b' : ratio > 0.35 ? '#4ade80' : '#ef4444';
    ctx.fillRect(26, 40, Math.round(204 * ratio), 10);
    this.tagTex.needsUpdate = true;
  }

  setWeapon(weaponId) {
    if (this.weaponId === weaponId) return;
    this.weaponId = weaponId;
    while (this.weaponMount.children.length) {
      this.weaponMount.remove(this.weaponMount.children[0]);
    }
    const model = buildWeaponModel(weaponId);
    model.scale.setScalar(0.9);
    this.weaponMount.add(model);
    this.weaponModel = model;
  }

  triggerMuzzleFlash() {
    if (this.weaponModel?.userData?.flashGroup) {
      this.weaponModel.userData.flashGroup.visible = true;
      setTimeout(() => {
        if (this.weaponModel?.userData?.flashGroup) {
          this.weaponModel.userData.flashGroup.visible = false;
        }
      }, 55);
    }
  }

  applySnapshot(data) {
    this.targetX = data.x;
    this.targetY = data.y || 0;
    this.targetZ = data.z;
    this.targetYaw = data.yaw;
    const needTag = this.hp !== data.hp || this.downed !== data.downed || this.username !== data.u;
    this.username = data.u || this.username;
    this.hp = data.hp;
    this.alive = data.alive;
    this.downed = data.downed;
    this.root.visible = this.alive;
    if (data.wep) this.setWeapon(data.wep);
    if (needTag) this._redrawTag();
  }

  update(dt, timeSec) {
    if (!this.alive) return;
    const lerp = Math.min(1, dt * 14);
    const prevX = this.root.position.x;
    const prevZ = this.root.position.z;
    this.root.position.x += (this.targetX - this.root.position.x) * lerp;
    this.root.position.y += (this.targetY - this.root.position.y) * lerp;
    this.root.position.z += (this.targetZ - this.root.position.z) * lerp;

    let dYaw = this.targetYaw - this.bodyGroup.rotation.y;
    while (dYaw > Math.PI) dYaw -= Math.PI * 2;
    while (dYaw < -Math.PI) dYaw += Math.PI * 2;
    this.bodyGroup.rotation.y += dYaw * lerp;

    const speed = Math.hypot(this.root.position.x - prevX, this.root.position.z - prevZ) / Math.max(0.001, dt);
    if (this.downed) {
      this.bodyGroup.position.y = -0.58;
      this.bodyGroup.rotation.x = -0.6;
      this.reviveRing.visible = true;
      const pulse = 1 + Math.sin(timeSec * 6) * 0.14;
      this.reviveRing.scale.setScalar(pulse);
    } else {
      this.bodyGroup.position.y = 0;
      this.bodyGroup.rotation.x = 0;
      this.reviveRing.visible = false;
      const swing = Math.sin(timeSec * 10) * Math.min(0.6, speed * 0.12);
      this.leftLeg.rotation.x = swing;
      this.rightLeg.rotation.x = -swing;
    }
  }

  dispose() {
    this.tagTex.dispose();
  }
}
