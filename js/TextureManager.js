import * as THREE from 'three';

const TEXTURE_PATHS = {
  asphalt: './assets/textures/asphalt.jpg',
  concrete: './assets/textures/concrete_wall.jpg',
  container: './assets/textures/container_metal.jpg',
  brick: './assets/textures/brick_wall.jpg',
  crate: './assets/textures/wood_crate.jpg',
};

export class TextureManager {
  constructor(renderer) {
    this.loader = new THREE.TextureLoader();
    this.maxAnisotropy = renderer ? renderer.capabilities.getMaxAnisotropy() : 4;
    this.baseTextures = {};
    this._preload();
  }

  _preload() {
    for (const [key, url] of Object.entries(TEXTURE_PATHS)) {
      const tex = this.loader.load(url);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.anisotropy = this.maxAnisotropy;
      this.baseTextures[key] = tex;
    }
  }

  /**
   * Returns a cloned texture with exact UV tiling so surfaces stay sharp at any wall size.
   */
  getTiledTexture(key, repeatX = 1, repeatY = 1) {
    const base = this.baseTextures[key] || this.baseTextures.concrete;
    const tex = base.clone();
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(Math.max(1, repeatX), Math.max(1, repeatY));
    tex.anisotropy = this.maxAnisotropy;
    tex.needsUpdate = true;
    return tex;
  }

  createMaterial(type, repeatX = 1, repeatY = 1, tintColor = null) {
    switch (type) {
      case 'asphalt': {
        const map = this.getTiledTexture('asphalt', repeatX, repeatY);
        return new THREE.MeshStandardMaterial({
          map,
          bumpMap: map,
          bumpScale: 0.04,
          roughness: 0.72,
          metalness: 0.08,
        });
      }
      case 'concrete': {
        const map = this.getTiledTexture('concrete', repeatX, repeatY);
        return new THREE.MeshStandardMaterial({
          map,
          bumpMap: map,
          bumpScale: 0.05,
          color: tintColor ?? 0xd8dce0,
          roughness: 0.88,
          metalness: 0.06,
        });
      }
      case 'brick': {
        const map = this.getTiledTexture('brick', repeatX, repeatY);
        return new THREE.MeshStandardMaterial({
          map,
          bumpMap: map,
          bumpScale: 0.06,
          color: tintColor ?? 0xcfc4be,
          roughness: 0.86,
          metalness: 0.05,
        });
      }
      case 'container': {
        const map = this.getTiledTexture('container', repeatX, repeatY);
        return new THREE.MeshStandardMaterial({
          map,
          bumpMap: map,
          bumpScale: 0.07,
          color: tintColor ?? 0x8da1a8,
          roughness: 0.58,
          metalness: 0.42,
        });
      }
      case 'metal': {
        const map = this.getTiledTexture('container', repeatX, repeatY);
        return new THREE.MeshStandardMaterial({
          map,
          bumpMap: map,
          bumpScale: 0.04,
          color: tintColor ?? 0x5c646e,
          roughness: 0.48,
          metalness: 0.62,
        });
      }
      case 'crate': {
        const map = this.getTiledTexture('crate', repeatX, repeatY);
        return new THREE.MeshStandardMaterial({
          map,
          bumpMap: map,
          bumpScale: 0.05,
          color: tintColor ?? 0xd6c7b2,
          roughness: 0.82,
          metalness: 0.12,
        });
      }
      default:
        return new THREE.MeshStandardMaterial({
          color: tintColor ?? 0x6b7280,
          roughness: 0.75,
          metalness: 0.2,
        });
    }
  }
}
