// Extensible Zombie Archetypes & Wave Scaling Configuration
// Shared between authoritative server and 3D browser client

export const ZOMBIE_TYPES = {
  walker: {
    id: 'walker',
    name: 'Besmette Arbeider',
    baseHp: 90,
    speed: 3.15,
    damage: 14,
    attackRange: 1.75,
    attackCooldown: 1.15,
    points: 100,
    moneyReward: 22,
    xpReward: 18,
    radius: 0.45,
    height: 1.85,
    scale: 1.0,
    skinColor: 0x5f6b58,
    clothColor: 0x2c343d,
    pantsColor: 0x1e2228,
    eyeColor: 0xd9462f,
  },
  runner: {
    id: 'runner',
    name: 'Sprinter',
    baseHp: 68,
    speed: 5.15,
    damage: 12,
    attackRange: 1.65,
    attackCooldown: 0.85,
    points: 135,
    moneyReward: 30,
    xpReward: 24,
    radius: 0.4,
    height: 1.78,
    scale: 0.94,
    skinColor: 0x6f5a52,
    clothColor: 0x452222,
    pantsColor: 0x1b1a1c,
    eyeColor: 0xf59e0b,
  },
  brute: {
    id: 'brute',
    name: 'Fabrieksbeul',
    baseHp: 310,
    speed: 2.35,
    damage: 28,
    attackRange: 2.15,
    attackCooldown: 1.55,
    points: 300,
    moneyReward: 75,
    xpReward: 55,
    radius: 0.68,
    height: 2.35,
    scale: 1.32,
    skinColor: 0x4f594c,
    clothColor: 0x3b3328,
    pantsColor: 0x201e1c,
    eyeColor: 0xef4444,
    hasHardhat: true,
  },
  toxic: {
    id: 'toxic',
    name: 'Chemische Mutatie',
    baseHp: 165,
    speed: 3.65,
    damage: 20,
    attackRange: 1.9,
    attackCooldown: 1.05,
    points: 200,
    moneyReward: 48,
    xpReward: 38,
    radius: 0.48,
    height: 1.92,
    scale: 1.05,
    skinColor: 0x4b6e44,
    clothColor: 0x5c5c26,
    pantsColor: 0x252a20,
    eyeColor: 0x4ade80,
    isToxic: true,
  },
};

export function getWaveConfig(waveNumber, playerCount = 1) {
  const coopScale = 1 + (Math.max(1, playerCount) - 1) * 0.42;
  const totalZombies = Math.round((7 + waveNumber * 4.2) * coopScale);
  const maxConcurrent = Math.min(36, Math.round((10 + waveNumber * 2.5) * (1 + (playerCount - 1) * 0.25)));
  const hpMult = 1 + (waveNumber - 1) * 0.16;
  const speedMult = Math.min(1.42, 1 + (waveNumber - 1) * 0.035);
  const damageMult = 1 + (waveNumber - 1) * 0.1;
  const spawnIntervalMs = Math.max(480, 1850 - waveNumber * 125);
  const waveClearBonusMoney = 120 + waveNumber * 65;
  const waveClearBonusPoints = 250 + waveNumber * 100;
  const waveClearXp = 60 + waveNumber * 35;

  return {
    wave: waveNumber,
    totalZombies,
    maxConcurrent,
    hpMult,
    speedMult,
    damageMult,
    spawnIntervalMs,
    waveClearBonusMoney,
    waveClearBonusPoints,
    waveClearXp,
  };
}

export function pickZombieTypeForWave(waveNumber) {
  const r = Math.random();
  if (waveNumber === 1) return 'walker';
  if (waveNumber === 2) return r < 0.72 ? 'walker' : 'runner';
  if (waveNumber === 3) {
    if (r < 0.55) return 'walker';
    if (r < 0.86) return 'runner';
    return 'brute';
  }
  if (r < 0.38) return 'walker';
  if (r < 0.66) return 'runner';
  if (r < 0.84) return 'toxic';
  return 'brute';
}
