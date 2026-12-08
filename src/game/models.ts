import * as THREE from 'three';
import { HOVERBOARDS, SKINS } from './catalog';
import type { ProceduralTextureSet } from './materials';
import { createSculptedHumanoid, type SculptedHumanoidRig } from './sculptedCharacter';
import type { HoverboardId, PowerUpType, SkinId } from '../types/game';

export interface RunnerRig {
  root: THREE.Group;
  humanoid: SculptedHumanoidRig;
  hoverboardGroup: THREE.Group;
  jetpackGroup: THREE.Group;
  jetpackFlames: THREE.Mesh[];
  shieldMesh: THREE.Mesh;
  magnetHalo: THREE.Mesh;
  boardBodyMat: THREE.MeshPhysicalMaterial;
  boardTrimMat: THREE.MeshStandardMaterial;
  applyCosmetics: (skinId: SkinId, hoverboardId: HoverboardId) => void;
}

export function createRunnerRig(skinId: SkinId, hoverboardId: HoverboardId): RunnerRig {
  const root = new THREE.Group();
  const humanoid = createSculptedHumanoid({
    primaryColor: '#4B2E83',
    secondaryColor: '#1E1035',
    accentColor: '#06B6D4',
    visorColor: '#38BDF8',
    hasVisorHelmet: true,
  });
  root.add(humanoid.root);

  // Sleek Sculpted Jetpack (twin contoured thruster pods)
  const jetpackGroup = new THREE.Group();
  jetpackGroup.position.set(0, 0.36, 0.24);
  jetpackGroup.visible = false;
  const tankMat = new THREE.MeshPhysicalMaterial({
    color: 0xfbb03b,
    metalness: 0.85,
    roughness: 0.2,
    clearcoat: 0.8,
  });
  const flameMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.92 });
  const jetpackFlames: THREE.Mesh[] = [];
  [-0.12, 0.12].forEach((x) => {
    const pod = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.26, 8, 14), tankMat);
    pod.position.set(x, 0, 0);
    jetpackGroup.add(pod);
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.085, 0.1, 14), humanoid.secondaryMat);
    nozzle.position.set(x, -0.2, 0);
    jetpackGroup.add(nozzle);
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.48, 12), flameMat);
    flame.rotation.x = Math.PI;
    flame.position.set(x, -0.46, 0);
    jetpackGroup.add(flame);
    jetpackFlames.push(flame);
  });
  humanoid.torsoPivot.add(jetpackGroup);

  // Sculpted Curved Hoverboard using ExtrudeGeometry
  const hoverboardGroup = new THREE.Group();
  hoverboardGroup.position.set(0, 0.14, 0);
  const boardBodyMat = new THREE.MeshPhysicalMaterial({
    color: 0x4c1d95,
    metalness: 0.8,
    roughness: 0.2,
    clearcoat: 1.0,
  });
  const boardTrimMat = new THREE.MeshStandardMaterial({
    color: 0xfbb03b,
    emissive: 0x06b6d4,
    emissiveIntensity: 1.0,
    metalness: 0.55,
    roughness: 0.2,
  });

  const boardShape = new THREE.Shape();
  boardShape.moveTo(0, -0.95);
  boardShape.quadraticCurveTo(0.38, -0.55, 0.34, 0.1);
  boardShape.quadraticCurveTo(0.32, 0.72, 0, 0.86);
  boardShape.quadraticCurveTo(-0.32, 0.72, -0.34, 0.1);
  boardShape.quadraticCurveTo(-0.38, -0.55, 0, -0.95);

  const deckGeo = new THREE.ExtrudeGeometry(boardShape, {
    depth: 0.06,
    bevelEnabled: true,
    bevelSize: 0.025,
    bevelThickness: 0.02,
    bevelSegments: 3,
  });
  deckGeo.rotateX(Math.PI / 2);
  const deck = new THREE.Mesh(deckGeo, boardBodyMat);
  deck.castShadow = true;
  hoverboardGroup.add(deck);

  // Glowing side ion rails + under-thruster rings
  [-0.31, 0.31].forEach((x) => {
    const rail = new THREE.Mesh(new THREE.CapsuleGeometry(0.028, 1.15, 6, 10), boardTrimMat);
    rail.rotation.x = Math.PI / 2;
    rail.position.set(x, -0.02, 0);
    hoverboardGroup.add(rail);
  });
  const underGlow = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.025, 8, 22), boardTrimMat);
  underGlow.rotation.x = Math.PI / 2;
  underGlow.position.set(0, -0.06, 0.15);
  hoverboardGroup.add(underGlow);
  root.add(hoverboardGroup);

  // Energy Shield geodesic sphere
  const shieldMesh = new THREE.Mesh(
    new THREE.IcosahedronGeometry(1.32, 2),
    new THREE.MeshBasicMaterial({
      color: 0x06b6d4,
      wireframe: true,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    }),
  );
  shieldMesh.position.set(0, 1.05, 0);
  shieldMesh.visible = false;
  root.add(shieldMesh);

  // Magnet Halo ring
  const magnetHalo = new THREE.Mesh(
    new THREE.TorusGeometry(0.88, 0.036, 10, 32),
    new THREE.MeshBasicMaterial({ color: 0xf43f5e, transparent: true, opacity: 0.78 }),
  );
  magnetHalo.rotation.x = Math.PI / 2;
  magnetHalo.position.set(0, 1.15, 0);
  magnetHalo.visible = false;
  root.add(magnetHalo);

  const applyCosmetics = (nextSkin: SkinId, nextBoard: HoverboardId) => {
    const skin = SKINS.find((s) => s.id === nextSkin) || SKINS[0];
    humanoid.primaryMat.color.set(skin.primaryColor);
    humanoid.primaryMat.metalness = skin.metalness;
    humanoid.primaryMat.roughness = skin.roughness;
    humanoid.secondaryMat.color.set(skin.secondaryColor);
    humanoid.accentMat.color.set(skin.accentColor);
    humanoid.accentMat.emissive.set(skin.accentColor);
    humanoid.visorMat.color.set(skin.visorColor);
    humanoid.visorMat.emissive.set(skin.visorColor);

    const board = HOVERBOARDS.find((b) => b.id === nextBoard) || HOVERBOARDS[0];
    hoverboardGroup.visible = board.id !== 'none';
    boardBodyMat.color.set(board.bodyColor);
    boardTrimMat.color.set(board.trimColor);
    boardTrimMat.emissive.set(board.glowColor);
  };

  applyCosmetics(skinId, hoverboardId);

  return {
    root,
    humanoid,
    hoverboardGroup,
    jetpackGroup,
    jetpackFlames,
    shieldMesh,
    magnetHalo,
    boardBodyMat,
    boardTrimMat,
    applyCosmetics,
  };
}

export function createPiCoinMesh(textures: ProceduralTextureSet): THREE.Group {
  const group = new THREE.Group();
  const rimMat = new THREE.MeshPhysicalMaterial({
    color: 0xfbb03b,
    emissive: 0x92400e,
    emissiveIntensity: 0.25,
    metalness: 0.9,
    roughness: 0.16,
    clearcoat: 0.8,
  });
  const faceMat = new THREE.MeshStandardMaterial({
    map: textures.coinFaceTexture,
    metalness: 0.6,
    roughness: 0.25,
    emissive: 0x4b2e83,
    emissiveIntensity: 0.28,
  });

  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.08, 14, 28), rimMat);
  group.add(rim);

  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.1, 24), [rimMat, faceMat, faceMat]);
  core.rotation.x = Math.PI / 2;
  group.add(core);

  return group;
}

export type ObstacleKind = 'low' | 'high' | 'tall' | 'drone';

export function createObstacleMesh(kind: ObstacleKind, textures: ProceduralTextureSet): THREE.Group {
  const group = new THREE.Group();
  const darkMetal = new THREE.MeshPhysicalMaterial({
    color: 0x1a0e32,
    metalness: 0.72,
    roughness: 0.28,
    clearcoat: 0.5,
  });
  const hazardMat = new THREE.MeshStandardMaterial({
    map: textures.hazardTexture,
    roughness: 0.35,
    metalness: 0.3,
  });
  const neonLaser = new THREE.MeshStandardMaterial({
    color: 0xf43f5e,
    emissive: 0xf43f5e,
    emissiveIntensity: 1.4,
    roughness: 0.15,
  });

  if (kind === 'low') {
    // Low cyber-energy hurdle with tapered cylindrical emitters & glowing plasma tubes
    [-0.95, 0.95].forEach((x) => {
      const basePod = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 0.32, 16), darkMetal);
      basePod.position.set(x, 0.16, 0);
      basePod.castShadow = true;
      group.add(basePod);

      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 0.95, 14), darkMetal);
      post.position.set(x, 0.55, 0);
      group.add(post);

      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 12), neonLaser);
      cap.position.set(x, 1.06, 0);
      group.add(cap);
    });

    const shieldBar = new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 1.65, 8, 14), hazardMat);
    shieldBar.rotation.z = Math.PI / 2;
    shieldBar.position.set(0, 0.46, 0);
    shieldBar.castShadow = true;
    group.add(shieldBar);

    const laserBar = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.9, 12), neonLaser);
    laserBar.rotation.z = Math.PI / 2;
    laserBar.position.set(0, 0.94, 0);
    group.add(laserBar);
  } else if (kind === 'high') {
    // Sculpted overhead temple gate arch — Slide underneath!
    [-1.02, 1.02].forEach((x) => {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.2, 3.1, 14), darkMetal);
      col.position.set(x, 1.55, 0);
      col.castShadow = true;
      group.add(col);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.04, 8, 16), neonLaser);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(x, 1.75, 0);
      group.add(ring);
    });

    const archBeam = new THREE.Mesh(new THREE.CapsuleGeometry(0.45, 1.65, 10, 16), hazardMat);
    archBeam.rotation.z = Math.PI / 2;
    archBeam.position.set(0, 2.35, 0);
    archBeam.castShadow = true;
    group.add(archBeam);

    const bottomLaser = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.05, 12), neonLaser);
    bottomLaser.rotation.z = Math.PI / 2;
    bottomLaser.position.set(0, 1.72, 0);
    group.add(bottomLaser);
  } else if (kind === 'drone') {
    // Sculpted Cyber Patrol Hover-Drone with twin side rotors and glowing scanner lens
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.44, 16, 14), darkMetal);
    core.scale.set(1.25, 0.72, 1.15);
    core.position.set(0, 0.92, 0);
    core.castShadow = true;
    group.add(core);

    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 10), neonLaser);
    eye.position.set(0, 0.9, 0.44);
    group.add(eye);

    const cyanRingMat = new THREE.MeshStandardMaterial({
      color: 0x22d3ee,
      emissive: 0x06b6d4,
      emissiveIntensity: 1.2,
      roughness: 0.2,
    });
    [-0.78, 0.78].forEach((x) => {
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.75, 8), darkMetal);
      arm.rotation.z = Math.PI / 2;
      arm.position.set(x * 0.5, 0.96, 0);
      group.add(arm);

      const shroud = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.05, 8, 18), cyanRingMat);
      shroud.rotation.x = Math.PI / 2;
      shroud.position.set(x, 0.98, 0);
      group.add(shroud);
    });
  } else {
    // Sleek cyber-monorail pod (aerodynamic nose + beveled roof + headlights)
    const hull = new THREE.Mesh(new THREE.CapsuleGeometry(0.95, 1.85, 10, 18), darkMetal);
    hull.rotation.x = Math.PI / 2;
    hull.scale.set(1.0, 1.0, 1.35);
    hull.position.set(0, 1.45, 0);
    hull.castShadow = true;
    hull.receiveShadow = true;
    group.add(hull);

    const lowerSkirt = new THREE.Mesh(new THREE.CylinderGeometry(1.02, 1.08, 0.8, 16), hazardMat);
    lowerSkirt.scale.set(0.96, 1, 1.4);
    lowerSkirt.position.set(0, 0.42, 0);
    group.add(lowerSkirt);

    const visorStrip = new THREE.Mesh(
      new THREE.TorusGeometry(0.96, 0.06, 8, 22, Math.PI),
      neonLaser,
    );
    visorStrip.position.set(0, 1.85, 1.15);
    group.add(visorStrip);

    [-0.55, 0.55].forEach((x) => {
      const headlight = new THREE.Mesh(
        new THREE.SphereGeometry(0.16, 12, 10),
        new THREE.MeshStandardMaterial({
          color: 0xfde047,
          emissive: 0xfbb03b,
          emissiveIntensity: 1.6,
        }),
      );
      headlight.position.set(x, 0.72, 1.42);
      group.add(headlight);
    });
  }

  return group;
}

export function createPowerUpMesh(type: PowerUpType): THREE.Group {
  const group = new THREE.Group();
  const baseRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.55, 0.05, 12, 28),
    new THREE.MeshStandardMaterial({
      color: 0xfbb03b,
      emissive: 0xfbb03b,
      emissiveIntensity: 0.75,
      metalness: 0.75,
      roughness: 0.2,
    }),
  );
  group.add(baseRing);

  if (type === 'magnet') {
    const uMat = new THREE.MeshPhysicalMaterial({ color: 0xf43f5e, emissive: 0x9f1239, emissiveIntensity: 0.5, metalness: 0.65, roughness: 0.22, clearcoat: 0.8 });
    const tipMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.92, roughness: 0.14 });
    const arc = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.09, 12, 24, Math.PI), uMat);
    arc.rotation.z = Math.PI;
    arc.position.set(0, 0.04, 0);
    group.add(arc);
    [-0.28, 0.28].forEach((x) => {
      const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.24, 12), tipMat);
      tip.position.set(x, 0.16, 0);
      group.add(tip);
    });
  } else if (type === 'shield') {
    const buckler = new THREE.Mesh(
      new THREE.CylinderGeometry(0.36, 0.28, 0.14, 18),
      new THREE.MeshPhysicalMaterial({
        color: 0x06b6d4,
        emissive: 0x0891b2,
        emissiveIntensity: 0.9,
        metalness: 0.75,
        roughness: 0.18,
        clearcoat: 1.0,
      }),
    );
    buckler.rotation.x = Math.PI / 2;
    group.add(buckler);
  } else if (type === 'multiplier') {
    const prism = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.38, 1),
      new THREE.MeshPhysicalMaterial({
        color: 0xfde047,
        emissive: 0xd97706,
        emissiveIntensity: 0.85,
        metalness: 0.88,
        roughness: 0.14,
        clearcoat: 1.0,
      }),
    );
    group.add(prism);
  } else {
    const packMat = new THREE.MeshPhysicalMaterial({
      color: 0xa855f7,
      emissive: 0x6b21a8,
      emissiveIntensity: 0.8,
      metalness: 0.75,
      roughness: 0.22,
      clearcoat: 0.8,
    });
    [-0.14, 0.14].forEach((x) => {
      const cyl = new THREE.Mesh(new THREE.CapsuleGeometry(0.095, 0.28, 8, 12), packMat);
      cyl.position.set(x, 0, 0);
      group.add(cyl);
    });
  }

  return group;
}
