import * as THREE from 'three';
import { MAP_CONFIG } from '../shared/map_fabriek.js';

/**
 * Builds the detailed dark atmospheric "Verlaten Industrieterrein — Sector 4" 3D map
 * using Google AI-generated PBR textures, realistic industrial lighting, shadows, and landmarks.
 */
export function buildIndustrialMap(scene, texManager) {
  const mapGroup = new THREE.Group();
  const animatedElements = {
    flickerLights: [],
    spawnBeacons: [],
    ammoStations: [],
    ashParticles: null,
  };

  // 1. Atmospheric Dark Night Sky & Exponential Fog
  scene.background = new THREE.Color(0x090d14);
  scene.fog = new THREE.FogExp2(0x0b111b, 0.0175);

  // Subtle starry industrial night dome
  const skyGeo = new THREE.SphereGeometry(185, 24, 16);
  const skyMat = new THREE.MeshBasicMaterial({
    color: 0x0c1320,
    side: THREE.BackSide,
    fog: false,
  });
  mapGroup.add(new THREE.Mesh(skyGeo, skyMat));

  // Moon disc in the sky
  const moon = new THREE.Mesh(
    new THREE.CircleGeometry(7.5, 24),
    new THREE.MeshBasicMaterial({ color: 0xcbd5e1, fog: false })
  );
  moon.position.set(-70, 82, -95);
  moon.lookAt(0, 0, 0);
  mapGroup.add(moon);

  // 2. Realistic Lighting Rig (Moonlight + Hemisphere + Industrial Floodlights)
  const hemi = new THREE.HemisphereLight(0x526b94, 0x1b1c1f, 0.72);
  mapGroup.add(hemi);

  const moonLight = new THREE.DirectionalLight(0x9cb8e8, 0.95);
  moonLight.position.set(-42, 62, -48);
  moonLight.castShadow = true;
  moonLight.shadow.mapSize.set(2048, 2048);
  moonLight.shadow.camera.near = 10;
  moonLight.shadow.camera.far = 170;
  const d = 64;
  moonLight.shadow.camera.left = -d;
  moonLight.shadow.camera.right = d;
  moonLight.shadow.camera.top = d;
  moonLight.shadow.camera.bottom = -d;
  moonLight.shadow.bias = -0.0005;
  mapGroup.add(moonLight);

  // 3. Textured Wet Asphalt Ground & Access Road Markings
  const groundSize = MAP_CONFIG.size + 12;
  const groundMat = texManager.createMaterial('asphalt', 22, 22);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(groundSize, groundSize), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  mapGroup.add(ground);

  // Main East-West & North-South access road stripes
  const stripeMat = new THREE.MeshStandardMaterial({
    color: 0xb59b4c,
    roughness: 0.75,
    metalness: 0.05,
  });
  for (let x = -48; x <= 48; x += 6) {
    const dash = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 0.22), stripeMat);
    dash.rotation.x = -Math.PI / 2;
    dash.position.set(x, 0.015, 0);
    dash.receiveShadow = true;
    mapGroup.add(dash);
  }
  // Factory floor concrete pad inside North Factory Hall
  const hallFloorMat = texManager.createMaterial('concrete', 10, 5, 0x7c828a);
  const hallFloor = new THREE.Mesh(new THREE.PlaneGeometry(48, 22), hallFloorMat);
  hallFloor.rotation.x = -Math.PI / 2;
  hallFloor.position.set(0, 0.02, -29);
  hallFloor.receiveShadow = true;
  mapGroup.add(hallFloor);

  // Hazard yellow-black threshold strips at factory entrances
  const hazardMat = new THREE.MeshStandardMaterial({ color: 0xd99b26, roughness: 0.65 });
  const bayStrip = new THREE.Mesh(new THREE.PlaneGeometry(12, 0.7), hazardMat);
  bayStrip.rotation.x = -Math.PI / 2;
  bayStrip.position.set(0, 0.025, -18);
  mapGroup.add(bayStrip);

  // Wet reflective oil/rain puddles around central yard
  const puddleMat = new THREE.MeshStandardMaterial({
    color: 0x0e141f,
    roughness: 0.08,
    metalness: 0.75,
    transparent: true,
    opacity: 0.7,
  });
  const puddleCoords = [
    [-6, 4, 3.2], [9, -2, 2.5], [18, 12, 3.0], [-18, -11, 2.8], [4, -26, 2.6],
  ];
  for (const [px, pz, rad] of puddleCoords) {
    const p = new THREE.Mesh(new THREE.CircleGeometry(rad, 16), puddleMat);
    p.rotation.x = -Math.PI / 2;
    p.position.set(px, 0.02, pz);
    mapGroup.add(p);
  }

  // 4. Build All Map Structures (Factory Hall, Brick Building, Containers, Crates, Barriers)
  for (const s of MAP_CONFIG.structures) {
    const repX = Math.max(1, Math.round(Math.max(s.w, s.d) / 3.8));
    const repY = Math.max(1, Math.round(s.h / 3.2));
    const mat = texManager.createMaterial(s.material, repX, repY, s.color ?? null);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(s.w, s.h, s.d), mat);
    mesh.position.set(s.x, s.y, s.z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mapGroup.add(mesh);
  }

  // Industrial steel roof trusses & overhead lamps inside North Factory Hall
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x2a2f36, roughness: 0.5, metalness: 0.75 });
  for (let x = -18; x <= 18; x += 9) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.55, 22), steelMat);
    beam.position.set(x, 8.6, -29);
    mapGroup.add(beam);
  }
  // Distant industrial smokestacks outside perimeter for atmospheric skyline
  const stackMat = texManager.createMaterial('concrete', 2, 8, 0x454a52);
  const stackPositions = [[-36, -64, 28], [-26, -64, 24], [38, -62, 32], [58, 30, 22]];
  for (const [sx, sz, sh] of stackPositions) {
    const stack = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 2.4, sh, 12), stackMat);
    stack.position.set(sx, sh / 2, sz);
    mapGroup.add(stack);
    // Red aviation obstruction beacon at top
    const beacon = new THREE.Mesh(
      new THREE.SphereGeometry(0.42, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0xef4444, fog: false })
    );
    beacon.position.set(sx, sh + 0.5, sz);
    mapGroup.add(beacon);
    animatedElements.spawnBeacons.push(beacon);
  }

  // 5. Industrial Street Lamps & Interior Factory Lights
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x262a30, roughness: 0.5, metalness: 0.7 });
  for (const lamp of MAP_CONFIG.streetLamps) {
    const light = new THREE.PointLight(lamp.color, lamp.intensity, lamp.distance, 1.5);
    if (lamp.indoor) {
      light.position.set(lamp.x, 5.4, lamp.z);
      const tube = new THREE.Mesh(
        new THREE.BoxGeometry(2.6, 0.14, 0.25),
        new THREE.MeshBasicMaterial({ color: lamp.color })
      );
      tube.position.set(lamp.x, 5.7, lamp.z);
      mapGroup.add(tube);
    } else {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.16, 7.6, 8), poleMat);
      pole.position.set(lamp.x, 3.8, lamp.z);
      pole.castShadow = true;
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.2, 0.45), poleMat);
      head.position.set(lamp.x, 7.65, lamp.z);
      const bulb = new THREE.Mesh(
        new THREE.BoxGeometry(0.55, 0.08, 0.32),
        new THREE.MeshBasicMaterial({ color: lamp.color })
      );
      bulb.position.set(lamp.x, 7.52, lamp.z);
      // Translucent volumetric cone glow
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(4.2, 7.5, 14, 1, true),
        new THREE.MeshBasicMaterial({
          color: lamp.color,
          transparent: true,
          opacity: 0.055,
          side: THREE.DoubleSide,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      );
      cone.position.set(lamp.x, 3.75, lamp.z);
      mapGroup.add(pole, head, bulb, cone);
      light.position.set(lamp.x, 7.2, lamp.z);
    }
    mapGroup.add(light);
    animatedElements.flickerLights.push({
      light,
      baseIntensity: lamp.intensity,
      seed: Math.random() * 100,
    });
  }

  // 6. Zombie Spawn Location Hazard Beacons
  const spawnBeaconMat = new THREE.MeshBasicMaterial({ color: 0xdc2626 });
  for (const sp of MAP_CONFIG.zombieSpawns) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2.2, 8), poleMat);
    post.position.set(sp.x, 1.1, sp.z);
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 10), spawnBeaconMat.clone());
    orb.position.set(sp.x, 2.3, sp.z);
    mapGroup.add(post, orb);
    animatedElements.spawnBeacons.push(orb);
  }

  // 7. Interactive Munitiekisten (Ammo Resupply Stations)
  for (const st of MAP_CONFIG.ammoStations) {
    const grp = new THREE.Group();
    grp.position.set(st.x, 0, st.z);

    const crateMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1.45, 0.85, 0.85),
      texManager.createMaterial('crate', 1, 1, 0x5c736b)
    );
    crateMesh.position.y = 0.425;
    crateMesh.castShadow = true;
    crateMesh.receiveShadow = true;
    grp.add(crateMesh);

    // Glowing cyan LED strip on top
    const led = new THREE.Mesh(
      new THREE.BoxGeometry(1.48, 0.08, 0.88),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
    );
    led.position.y = 0.86;
    grp.add(led);

    const stLight = new THREE.PointLight(0x38bdf8, 6, 8);
    stLight.position.y = 1.35;
    grp.add(stLight);

    // Floating holographic label
    const c = document.createElement('canvas');
    c.width = 256; c.height = 72;
    const ctx = c.getContext('2d');
    ctx.fillStyle = 'rgba(8, 18, 30, 0.84)';
    ctx.fillRect(4, 4, 248, 64);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 3;
    ctx.strokeRect(4, 4, 248, 64);
    ctx.font = 'bold 21px "Segoe UI", sans-serif';
    ctx.fillStyle = '#38bdf8';
    ctx.textAlign = 'center';
    ctx.fillText('MUNITIEKIST', 128, 31);
    ctx.font = '600 17px "Segoe UI", sans-serif';
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText(`[E] Aanvullen • ${st.costPoints} PT`, 128, 55);
    const labelTex = new THREE.CanvasTexture(c);
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTex, transparent: true }));
    sprite.scale.set(2.2, 0.62, 1);
    sprite.position.y = 1.75;
    grp.add(sprite);

    mapGroup.add(grp);
    animatedElements.ammoStations.push({ grp, sprite, baseY: 1.75 });
  }

  // 8. Drifting Industrial Ash / Dust Particles
  const ashCount = 320;
  const ashPos = new Float32Array(ashCount * 3);
  for (let i = 0; i < ashCount; i++) {
    ashPos[i * 3] = (Math.random() - 0.5) * 105;
    ashPos[i * 3 + 1] = 0.4 + Math.random() * 14;
    ashPos[i * 3 + 2] = (Math.random() - 0.5) * 105;
  }
  const ashGeo = new THREE.BufferGeometry();
  ashGeo.setAttribute('position', new THREE.BufferAttribute(ashPos, 3));
  const ashMat = new THREE.PointsMaterial({
    color: 0xd4c8b8,
    size: 0.14,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
  });
  const ashPoints = new THREE.Points(ashGeo, ashMat);
  mapGroup.add(ashPoints);
  animatedElements.ashParticles = ashPoints;

  scene.add(mapGroup);

  return {
    mapGroup,
    update(dt, timeSec) {
      // Subtle industrial lamp flicker
      for (const fl of animatedElements.flickerLights) {
        const n = Math.sin(timeSec * 3.1 + fl.seed) * 0.04 + (Math.sin(timeSec * 23 + fl.seed) > 0.96 ? -0.18 : 0);
        fl.light.intensity = Math.max(4, fl.baseIntensity * (1 + n));
      }
      // Pulsing red zombie spawn beacons
      const pulse = 0.45 + 0.55 * Math.abs(Math.sin(timeSec * 2.8));
      for (const b of animatedElements.spawnBeacons) {
        b.scale.setScalar(0.85 + pulse * 0.35);
      }
      // Floating ammo station labels
      for (const st of animatedElements.ammoStations) {
        st.sprite.position.y = st.baseY + Math.sin(timeSec * 2.5) * 0.08;
      }
      // Drifting ash
      const posAttr = animatedElements.ashParticles.geometry.attributes.position;
      for (let i = 0; i < posAttr.count; i++) {
        let y = posAttr.getY(i) - dt * 0.32;
        let x = posAttr.getX(i) + Math.sin(timeSec * 0.5 + i) * dt * 0.25;
        if (y < 0.2) y = 14;
        posAttr.setXY(i, x, y);
      }
      posAttr.needsUpdate = true;
    },
  };
}
