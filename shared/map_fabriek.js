// Map Definition: "Verlaten Industrieterrein — Sector 4 (De Schietfabriek)"
// Shared between authoritative server (collisions, raycasts, spawning) and 3D client builder

export const MAP_CONFIG = {
  id: 'fabriek_sector4',
  name: 'Verlaten Industrieterrein — Sector 4',
  size: 112, // playable area from -56 to +56 on X and Z
  halfSize: 56,
  playerSpawnPoints: [
    { x: -3, z: 3 },
    { x: 3, z: 3 },
    { x: -3, z: -3 },
    { x: 3, z: -3 },
  ],
  ammoStations: [
    { id: 'ammo_center', x: -5.5, z: -8.5, label: 'Munitiekist (Centrum)', costPoints: 250 },
    { id: 'ammo_north', x: 0, z: -31, label: 'Munitiekist (Fabriekshal)', costPoints: 250 },
    { id: 'ammo_south', x: -3, z: 31, label: 'Munitiekist (Loods)', costPoints: 250 },
  ],
  zombieSpawns: [
    { id: 'sp_north_west', x: -46, z: -46, label: 'Noordwest Poort' },
    { id: 'sp_north_east', x: 46, z: -46, label: 'Noordoost Poort' },
    { id: 'sp_north_bay',  x: 0,   z: -48, label: 'Achterzijde Fabriekshal' },
    { id: 'sp_east_road',  x: 49,  z: 0,   label: 'Oostelijke Toegangsweg' },
    { id: 'sp_west_road',  x: -49, z: 0,   label: 'Westelijke Toegangsweg' },
    { id: 'sp_south_east', x: 44,  z: 46,  label: 'Zuidoost Containerhek' },
    { id: 'sp_south_west', x: -44, z: 46,  label: 'Zuidwest Opslagpoort' },
    { id: 'sp_south_lane', x: 16,  z: 48,  label: 'Zuidelijke Laan' },
  ],
  // Solid AABB obstacles: { id, x, y, z, w, h, d, material, color?, roof?, noCollide? }
  // x,y,z is center of the box; w=sizeX, h=sizeY, d=sizeZ
  structures: [
    // === PERIMETER WALLS (outer boundary at ±56) ===
    { id: 'perim_n', x: 0, y: 2.6, z: -56, w: 114, h: 5.2, d: 1.4, material: 'concrete' },
    { id: 'perim_s', x: 0, y: 2.6, z: 56,  w: 114, h: 5.2, d: 1.4, material: 'concrete' },
    { id: 'perim_e', x: 56, y: 2.6, z: 0,  w: 1.4, h: 5.2, d: 112, material: 'concrete' },
    { id: 'perim_w', x: -56, y: 2.6, z: 0, w: 1.4, h: 5.2, d: 112, material: 'concrete' },

    // === 1. NORTH FACTORY HALL (walk-in industrial hall: x -24..24, z -40..-18) ===
    // North back wall with center opening (-4..4)
    { id: 'hall_nw', x: -14, y: 4.5, z: -40, w: 20, h: 9, d: 0.9, material: 'concrete' },
    { id: 'hall_ne', x: 14,  y: 4.5, z: -40, w: 20, h: 9, d: 0.9, material: 'concrete' },
    { id: 'hall_n_lintel', x: 0, y: 7.2, z: -40, w: 8, h: 3.6, d: 0.9, material: 'concrete', noCollide: true },
    // South front wall with wide central loading bay (-6..6)
    { id: 'hall_sw', x: -15, y: 4.5, z: -18, w: 18, h: 9, d: 0.9, material: 'concrete' },
    { id: 'hall_se', x: 15,  y: 4.5, z: -18, w: 18, h: 9, d: 0.9, material: 'concrete' },
    { id: 'hall_s_lintel', x: 0, y: 7.0, z: -18, w: 12, h: 4.0, d: 0.9, material: 'concrete', noCollide: true },
    // West & East walls with side access doors (-32..-26)
    { id: 'hall_w1', x: -24, y: 4.5, z: -36, w: 0.9, h: 9, d: 8, material: 'concrete' },
    { id: 'hall_w2', x: -24, y: 4.5, z: -22, w: 0.9, h: 9, d: 8, material: 'concrete' },
    { id: 'hall_w_lintel', x: -24, y: 7.0, z: -29, w: 0.9, h: 4.0, d: 6, material: 'concrete', noCollide: true },
    { id: 'hall_e1', x: 24,  y: 4.5, z: -36, w: 0.9, h: 9, d: 8, material: 'concrete' },
    { id: 'hall_e2', x: 24,  y: 4.5, z: -22, w: 0.9, h: 9, d: 8, material: 'concrete' },
    { id: 'hall_e_lintel', x: 24, y: 7.0, z: -29, w: 0.9, h: 4.0, d: 6, material: 'concrete', noCollide: true },
    // Factory hall roof
    { id: 'hall_roof', x: 0, y: 9.2, z: -29, w: 49.6, h: 0.6, d: 23.6, material: 'metal', noCollide: true },
    // Interior factory pillars & industrial machines
    { id: 'hall_pil1', x: -12, y: 4.5, z: -29, w: 1.2, h: 9, d: 1.2, material: 'metal' },
    { id: 'hall_pil2', x: 12,  y: 4.5, z: -29, w: 1.2, h: 9, d: 1.2, material: 'metal' },
    { id: 'hall_mach1', x: -16, y: 1.2, z: -34, w: 5.5, h: 2.4, d: 2.2, material: 'metal', color: 0x3b484f },
    { id: 'hall_mach2', x: 16,  y: 1.2, z: -24, w: 5.5, h: 2.4, d: 2.2, material: 'metal', color: 0x454a3f },
    { id: 'hall_crate1', x: -7, y: 0.85, z: -34, w: 1.8, h: 1.7, d: 1.8, material: 'crate' },
    { id: 'hall_crate2', x: 8,  y: 0.85, z: -24, w: 2.0, h: 1.7, d: 1.8, material: 'crate' },

    // === 2. SOUTH ABANDONED BRICK BUILDING / LOODS (x -22..14, z 22..40) ===
    // North wall with doorway (-6..0)
    { id: 'bld_n1', x: -14, y: 3.1, z: 22, w: 16, h: 6.2, d: 0.8, material: 'brick' },
    { id: 'bld_n2', x: 7,   y: 3.1, z: 22, w: 14, h: 6.2, d: 0.8, material: 'brick' },
    { id: 'bld_n_lintel', x: -3, y: 5.0, z: 22, w: 6, h: 2.4, d: 0.8, material: 'brick', noCollide: true },
    // South wall with back doorway (-10..-4)
    { id: 'bld_s1', x: -16, y: 3.1, z: 40, w: 12, h: 6.2, d: 0.8, material: 'brick' },
    { id: 'bld_s2', x: 5,   y: 3.1, z: 40, w: 18, h: 6.2, d: 0.8, material: 'brick' },
    { id: 'bld_s_lintel', x: -7, y: 5.0, z: 40, w: 6, h: 2.4, d: 0.8, material: 'brick', noCollide: true },
    // West wall solid & East wall with side door (28..33)
    { id: 'bld_w',  x: -22, y: 3.1, z: 31, w: 0.8, h: 6.2, d: 18.8, material: 'brick' },
    { id: 'bld_e1', x: 14,  y: 3.1, z: 25, w: 0.8, h: 6.2, d: 6.8, material: 'brick' },
    { id: 'bld_e2', x: 14,  y: 3.1, z: 36.5, w: 0.8, h: 6.2, d: 7.4, material: 'brick' },
    { id: 'bld_e_lintel', x: 14, y: 5.0, z: 30.6, w: 0.8, h: 2.4, d: 5.2, material: 'brick', noCollide: true },
    // Roof
    { id: 'bld_roof', x: -4, y: 6.4, z: 31, w: 37.2, h: 0.5, d: 19.2, material: 'concrete', noCollide: true },
    // Interior partition & crates
    { id: 'bld_part', x: -10, y: 2.6, z: 31, w: 0.6, h: 5.2, d: 7.5, material: 'concrete' },
    { id: 'bld_crate1', x: 6, y: 0.9, z: 34, w: 2.2, h: 1.8, d: 2.2, material: 'crate' },
    { id: 'bld_crate2', x: -16, y: 0.9, z: 27, w: 2.0, h: 1.8, d: 2.0, material: 'crate' },

    // === 3. EAST SHIPPING CONTAINER YARD (x 20..44, z -12..24) ===
    { id: 'cnt_1', x: 24, y: 1.45, z: -6,  w: 2.8, h: 2.9, d: 7.8, material: 'container', color: 0x2f535b },
    { id: 'cnt_2', x: 35, y: 1.45, z: -8,  w: 7.8, h: 2.9, d: 2.8, material: 'container', color: 0x6b322b },
    { id: 'cnt_2_top', x: 35, y: 4.35, z: -8, w: 7.8, h: 2.9, d: 2.8, material: 'container', color: 0x3b4d38, noCollide: true },
    { id: 'cnt_3', x: 26, y: 1.45, z: 8,   w: 7.8, h: 2.9, d: 2.8, material: 'container', color: 0x5c4b2b },
    { id: 'cnt_4', x: 39, y: 1.45, z: 5,   w: 2.8, h: 2.9, d: 8.2, material: 'container', color: 0x2b3e52 },
    { id: 'cnt_5', x: 31, y: 1.45, z: 18,  w: 8.0, h: 2.9, d: 2.8, material: 'container', color: 0x5e342d },
    { id: 'cnt_6', x: 24, y: 1.45, z: 30,  w: 2.8, h: 2.9, d: 7.6, material: 'container', color: 0x394b4d },

    // === 4. WEST STORAGE YARD & LOADING DOCK (x -44..-20, z -12..18) ===
    { id: 'west_cnt1', x: -32, y: 1.45, z: -8,  w: 8.0, h: 2.9, d: 2.8, material: 'container', color: 0x3c4b3b },
    { id: 'west_cnt2', x: -38, y: 1.45, z: 6,   w: 2.8, h: 2.9, d: 8.4, material: 'container', color: 0x633b2e },
    { id: 'west_dock', x: -24, y: 1.35, z: 6,   w: 3.6, h: 2.7, d: 6.4, material: 'concrete' },
    { id: 'west_cr1',  x: -29, y: 0.95, z: 13,  w: 2.4, h: 1.9, d: 2.4, material: 'crate' },
    { id: 'west_cr2',  x: -29, y: 2.85, z: 13,  w: 2.0, h: 1.9, d: 2.0, material: 'crate', noCollide: true },
    { id: 'west_cr3',  x: -36, y: 0.95, z: 16,  w: 2.6, h: 1.9, d: 2.2, material: 'crate' },
    { id: 'west_silo1', x: -40, y: 3.5, z: -24, w: 4.2, h: 7.0, d: 4.2, material: 'metal', color: 0x4b4e54 },
    { id: 'west_silo2', x: -40, y: 3.5, z: -32, w: 4.2, h: 7.0, d: 4.2, material: 'metal', color: 0x4e4842 },

    // === 5. CENTRAL YARD TACTICAL COVER (low concrete barriers & supply stacks) ===
    { id: 'cov_1', x: -10, y: 0.65, z: -6, w: 4.5, h: 1.3, d: 0.8, material: 'concrete' },
    { id: 'cov_2', x: 10,  y: 0.65, z: -6, w: 4.5, h: 1.3, d: 0.8, material: 'concrete' },
    { id: 'cov_3', x: -10, y: 0.65, z: 9,  w: 4.5, h: 1.3, d: 0.8, material: 'concrete' },
    { id: 'cov_4', x: 10,  y: 0.65, z: 9,  w: 4.5, h: 1.3, d: 0.8, material: 'concrete' },
    { id: 'cov_5', x: 0,   y: 0.9,  z: 14, w: 2.4, h: 1.8, d: 2.4, material: 'crate' },
    { id: 'cov_6', x: -15, y: 0.9,  z: 1,  w: 2.2, h: 1.8, d: 2.2, material: 'crate' },
    { id: 'cov_7', x: 15,  y: 0.9,  z: 1,  w: 2.2, h: 1.8, d: 2.2, material: 'crate' },

    // === 6. GATEHOUSES NEAR ACCESS ROADS ===
    { id: 'gate_e', x: 42,  y: 2.1, z: -24, w: 5.5, h: 4.2, d: 5.5, material: 'brick' },
    { id: 'gate_w', x: -42, y: 2.1, z: 32,  w: 5.5, h: 4.2, d: 5.5, material: 'brick' },
  ],
  streetLamps: [
    { x: -14, z: -13, color: 0xffb35c, intensity: 28, distance: 32 },
    { x: 14,  z: -13, color: 0xffb35c, intensity: 28, distance: 32 },
    { x: -14, z: 16,  color: 0xffb35c, intensity: 28, distance: 32 },
    { x: 14,  z: 16,  color: 0xffb35c, intensity: 28, distance: 32 },
    { x: 32,  z: 0,   color: 0xffaa44, intensity: 26, distance: 30 },
    { x: -32, z: 0,   color: 0xffaa44, intensity: 26, distance: 30 },
    { x: 0,   z: -29, color: 0xdbeafe, intensity: 30, distance: 34, indoor: true },
    { x: -4,  z: 31,  color: 0xff7755, intensity: 24, distance: 28, indoor: true },
  ],
};

// Precomputed collision boxes for fast cylinder-vs-AABB resolution & ray-vs-AABB occlusion
export const COLLIDERS = MAP_CONFIG.structures
  .filter((s) => !s.noCollide)
  .map((s) => ({
    id: s.id,
    minX: s.x - s.w / 2,
    maxX: s.x + s.w / 2,
    minY: s.y - s.h / 2,
    maxY: s.y + s.h / 2,
    minZ: s.z - s.d / 2,
    maxZ: s.z + s.d / 2,
  }));

/**
 * Push a circle (x, z, radius) out of all map AABB colliders and keep within map bounds.
 */
export function resolveCircleMapCollision(x, z, radius = 0.45) {
  let nx = x;
  let nz = z;
  const bound = MAP_CONFIG.halfSize - 1.2 - radius;
  if (nx < -bound) nx = -bound;
  if (nx > bound) nx = bound;
  if (nz < -bound) nz = -bound;
  if (nz > bound) nz = bound;

  for (let iter = 0; iter < 2; iter++) {
    for (let i = 0; i < COLLIDERS.length; i++) {
      const b = COLLIDERS[i];
      if (b.minY > 2.2) continue;
      const closestX = Math.max(b.minX, Math.min(nx, b.maxX));
      const closestZ = Math.max(b.minZ, Math.min(nz, b.maxZ));
      const dx = nx - closestX;
      const dz = nz - closestZ;
      const distSq = dx * dx + dz * dz;
      if (distSq < radius * radius) {
        if (distSq > 0.000001) {
          const dist = Math.sqrt(distSq);
          const overlap = radius - dist;
          nx += (dx / dist) * overlap;
          nz += (dz / dist) * overlap;
        } else {
          // Inside box: push out along nearest edge
          const penLeft = Math.abs(nx - b.minX);
          const penRight = Math.abs(b.maxX - nx);
          const penTop = Math.abs(nz - b.minZ);
          const penBottom = Math.abs(b.maxZ - nz);
          const m = Math.min(penLeft, penRight, penTop, penBottom);
          if (m === penLeft) nx = b.minX - radius;
          else if (m === penRight) nx = b.maxX + radius;
          else if (m === penTop) nz = b.minZ - radius;
          else nz = b.maxZ + radius;
        }
      }
    }
  }
  return { x: nx, z: nz };
}

/**
 * Ray vs AABB slab intersection. Returns nearest hit distance <= maxDist or null.
 */
export function raycastMapDistance(ox, oy, oz, dx, dy, dz, maxDist) {
  let closest = maxDist;
  for (let i = 0; i < COLLIDERS.length; i++) {
    const b = COLLIDERS[i];
    let tmin = 0;
    let tmax = closest;

    // X slab
    if (Math.abs(dx) < 1e-8) {
      if (ox < b.minX || ox > b.maxX) continue;
    } else {
      let t1 = (b.minX - ox) / dx;
      let t2 = (b.maxX - ox) / dx;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) continue;
    }

    // Y slab
    if (Math.abs(dy) < 1e-8) {
      if (oy < b.minY || oy > b.maxY) continue;
    } else {
      let t1 = (b.minY - oy) / dy;
      let t2 = (b.maxY - oy) / dy;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) continue;
    }

    // Z slab
    if (Math.abs(dz) < 1e-8) {
      if (oz < b.minZ || oz > b.maxZ) continue;
    } else {
      let t1 = (b.minZ - oz) / dz;
      let t2 = (b.maxZ - oz) / dz;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) continue;
    }

    if (tmin > 0 && tmin < closest) {
      closest = tmin;
    }
  }
  return closest;
}
