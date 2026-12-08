import * as THREE from 'three';
import { soundSynth } from './audio';
import { getUpgradeDuration } from './catalog';
import { createStudioContext, ParticleBurstSystem, type StudioContext } from './core3d';
import { createProceduralTextures, type ProceduralTextureSet } from './materials';
import {
  createObstacleMesh,
  createPiCoinMesh,
  createPowerUpMesh,
  createRunnerRig,
  type ObstacleKind,
  type RunnerRig,
} from './models';
import type {
  ActiveRunHUDState,
  GamePhase,
  HoverboardId,
  PowerUpType,
  SkinId,
  UpgradeLevels,
} from '../types/game';

const LANE_X = [-2.6, 0, 2.6];
const TRACK_SEGMENT_LENGTH = 24;
const TRACK_SEGMENT_COUNT = 8;
const BASE_SPEED = 22;
const MAX_SPEED = 52;

const _vec3 = new THREE.Vector3();
const _targetCam = new THREE.Vector3();

interface SpawnedObstacle {
  mesh: THREE.Group;
  lane: number;
  kind: ObstacleKind;
  z: number;
  halfZ: number;
  phase?: number;
  xPos?: number;
}

interface SpawnedCoin {
  mesh: THREE.Group;
  lane: number;
  x: number;
  y: number;
  z: number;
  collected: boolean;
}

interface SpawnedPowerUp {
  mesh: THREE.Group;
  type: PowerUpType;
  lane: number;
  y: number;
  z: number;
  collected: boolean;
}

export interface EngineCallbacks {
  onHudUpdate: (hud: ActiveRunHUDState) => void;
  onCrash: (finalStats: { score: number; coins: number; distance: number; durationMs: number }) => void;
  onContextLost?: () => void;
}

export class PiDashEngine {
  private studio: StudioContext;
  private textures: ProceduralTextureSet;
  private particles: ParticleBurstSystem;
  private runner: RunnerRig;
  private callbacks: EngineCallbacks;
  private contactShadow: THREE.Mesh;
  private keyLightRef!: THREE.DirectionalLight;
  private hemiLightRef!: THREE.HemisphereLight;
  private skyNight = new THREE.Color('#120826');
  private skyDusk = new THREE.Color('#2c1045');
  private skyDawn = new THREE.Color('#19214d');
  private skyWorking = new THREE.Color();

  private trackSegments: THREE.Group[] = [];
  private obstacles: SpawnedObstacle[] = [];
  private coins: SpawnedCoin[] = [];
  private powerUps: SpawnedPowerUp[] = [];
  private speedLines: THREE.LineSegments;

  private phase: GamePhase = 'lobby';
  private upgrades: UpgradeLevels = { magnet: 1, shield: 1, multiplier: 1, jetpack: 1 };
  private equippedSkin: SkinId = 'cyber_pioneer';
  private equippedBoard: HoverboardId = 'none';

  private speed = BASE_SPEED;
  private distance = 0;
  private score = 0;
  private runCoins = 0;
  private coinStreak = 0;
  private coinStreakTimer = 0;
  private runStartMs = 0;

  private targetLane = 1;
  private currentX = 0;
  private runnerY = 0;
  private velocityY = 0;
  private isGrounded = true;
  private slideTimer = 0;
  private trickSpinTimer = 0;
  private trickUsedThisJump = false;
  private trickBanner: string | null = null;
  private trickBannerTimer = 0;
  private invulnTimer = 0;
  private hasHoverboardShield = false;
  private crashFlashTimer = 0;
  private cameraShake = 0;

  private magnetTimer = 0;
  private magnetMax = 10;
  private shieldActive = false;
  private shieldTimer = 0;
  private shieldMax = 12;
  private multiplierTimer = 0;
  private multiplierMax = 15;
  private jetpackTimer = 0;
  private jetpackMax = 7;

  private spawnDistanceAccum = 0;
  private nextWaveSpacing = 20;
  private waveIndex = 0;
  private jetpackCoinAccum = 0;
  private hudEmitAccum = 0;

  private pointerStartX = 0;
  private pointerStartY = 0;
  private pointerActive = false;
  private swipeConsumed = false;

  constructor(
    container: HTMLElement,
    initialCosmetics: { skin: SkinId; board: HoverboardId; upgrades: UpgradeLevels },
    callbacks: EngineCallbacks,
  ) {
    this.callbacks = callbacks;
    this.equippedSkin = initialCosmetics.skin;
    this.equippedBoard = initialCosmetics.board;
    this.upgrades = { ...initialCosmetics.upgrades };

    this.studio = createStudioContext(container, {
      fov: (container.clientWidth || window.innerWidth) < (container.clientHeight || window.innerHeight) ? 64 : 56,
      bgColor: '#120826',
      fogDensity: 0.0135,
      onContextLost: callbacks.onContextLost,
    });

    const { scene, camera, renderer } = this.studio;
    camera.position.set(0, 4.4, 7.6);
    camera.lookAt(0, 1.4, -8);

    this.hemiLightRef = new THREE.HemisphereLight(0x93c5fd, 0x2e1065, 0.8);
    scene.add(this.hemiLightRef);

    this.keyLightRef = new THREE.DirectionalLight(0xfff1d6, 1.75);
    this.keyLightRef.position.set(8, 16, 10);
    if (!this.studio.isSoftwareGl) {
      this.keyLightRef.castShadow = true;
      this.keyLightRef.shadow.mapSize.set(1024, 1024);
      this.keyLightRef.shadow.camera.near = 1;
      this.keyLightRef.shadow.camera.far = 45;
      this.keyLightRef.shadow.camera.left = -12;
      this.keyLightRef.shadow.camera.right = 12;
      this.keyLightRef.shadow.camera.top = 12;
      this.keyLightRef.shadow.camera.bottom = -12;
      this.keyLightRef.shadow.bias = -0.0005;
      this.keyLightRef.shadow.normalBias = 0.02;
    }
    scene.add(this.keyLightRef);

    const rimLight = new THREE.DirectionalLight(0x06b6d4, 0.95);
    rimLight.position.set(-6, 6, -14);
    scene.add(rimLight);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    this.textures = createProceduralTextures(maxAniso);
    this.particles = new ParticleBurstSystem(scene, this.studio.glowSpriteTexture, 240);

    this.buildTrackSegments();
    this.buildBackdropCity();
    this.speedLines = this.buildSpeedLines();
    scene.add(this.speedLines);

    this.runner = createRunnerRig(this.equippedSkin, this.equippedBoard);
    scene.add(this.runner.root);

    this.contactShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.8, 1.8),
      new THREE.MeshBasicMaterial({
        map: this.studio.contactShadowTexture,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      }),
    );
    this.contactShadow.rotation.x = -Math.PI / 2;
    this.contactShadow.position.set(0, 0.02, 0);
    scene.add(this.contactShadow);

    this.bindEvents();
    this.studio.startLoop(this.onFrame);
  }

  private buildTrackSegments() {
    const trackMat = new THREE.MeshStandardMaterial({
      map: this.textures.trackTexture,
      roughness: 0.48,
      metalness: 0.35,
    });
    const curbMat = new THREE.MeshPhysicalMaterial({
      color: 0x3b1d6a,
      emissive: 0x4b2e83,
      emissiveIntensity: 0.35,
      metalness: 0.65,
      roughness: 0.28,
      clearcoat: 0.6,
    });
    const neonRailMat = new THREE.MeshStandardMaterial({
      color: 0x06b6d4,
      emissive: 0x06b6d4,
      emissiveIntensity: 1.25,
      roughness: 0.2,
    });
    const pillarMat = new THREE.MeshStandardMaterial({
      map: this.textures.templeRuneTexture,
      roughness: 0.45,
      metalness: 0.4,
    });
    const goldCapMat = new THREE.MeshPhysicalMaterial({
      color: 0xfbb03b,
      emissive: 0x92400e,
      emissiveIntensity: 0.35,
      metalness: 0.88,
      roughness: 0.2,
      clearcoat: 0.8,
    });

    for (let i = 0; i < TRACK_SEGMENT_COUNT; i++) {
      const seg = new THREE.Group();
      seg.position.z = -i * TRACK_SEGMENT_LENGTH + 12;

      const deck = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.5, TRACK_SEGMENT_LENGTH), trackMat);
      deck.position.set(0, -0.25, 0);
      deck.receiveShadow = true;
      seg.add(deck);

      [-4.55, 4.55].forEach((x) => {
        const curb = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.4, TRACK_SEGMENT_LENGTH, 10), curbMat);
        curb.rotation.x = Math.PI / 2;
        curb.position.set(x, 0.14, 0);
        seg.add(curb);

        const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, TRACK_SEGMENT_LENGTH, 8), neonRailMat);
        rail.rotation.x = Math.PI / 2;
        rail.position.set(x > 0 ? x - 0.22 : x + 0.22, 0.48, 0);
        seg.add(rail);
      });

      // Fluted cylindrical ancient cyber-temple columns
      [-6.8, 6.8].forEach((x) => {
        for (const zOff of [-6, 6]) {
          const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.92, 0.9, 12), curbMat);
          pedestal.position.set(x, 0.45, zOff);
          seg.add(pedestal);

          const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.68, 7.6, 14), pillarMat);
          pillar.position.set(x, 4.5, zOff);
          seg.add(pillar);

          const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.65, 0.55, 12), goldCapMat);
          cap.position.set(x, 8.4, zOff);
          seg.add(cap);
        }
      });

      if (i % 2 === 0) {
        const archRing = new THREE.Mesh(
          new THREE.TorusGeometry(6.8, 0.36, 10, 28, Math.PI),
          curbMat,
        );
        archRing.position.set(0, 8.2, 0);
        seg.add(archRing);

        const archTrim = new THREE.Mesh(
          new THREE.TorusGeometry(6.42, 0.1, 8, 28, Math.PI),
          goldCapMat,
        );
        archTrim.position.set(0, 8.2, 0);
        seg.add(archTrim);
      }

      this.studio.scene.add(seg);
      this.trackSegments.push(seg);
    }
  }

  private buildBackdropCity() {
    const towerGeo = new THREE.CylinderGeometry(0.65, 0.95, 1, 8);
    const towerMat = new THREE.MeshStandardMaterial({
      color: 0x1e1038,
      emissive: 0x3b1d6a,
      emissiveIntensity: 0.32,
      roughness: 0.65,
      metalness: 0.38,
    });
    const count = 48;
    const instanced = new THREE.InstancedMesh(towerGeo, towerMat, count);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const x = side * (14 + (i % 5) * 6.5);
      const z = -10 - Math.floor(i / 2) * 7.2;
      const h = 14 + ((i * 17) % 28);
      const w = 2.6 + ((i * 7) % 3);
      dummy.position.set(x, h / 2 - 2, z);
      dummy.scale.set(w, h, w);
      dummy.updateMatrix();
      instanced.setMatrixAt(i, dummy.matrix);
    }
    instanced.instanceMatrix.needsUpdate = true;
    instanced.computeBoundingSphere();
    this.studio.scene.add(instanced);
  }

  private buildSpeedLines(): THREE.LineSegments {
    const lineCount = 42;
    const positions = new Float32Array(lineCount * 6);
    for (let i = 0; i < lineCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const x = side * (4.8 + Math.random() * 6);
      const y = 1.2 + Math.random() * 6;
      const z = -Math.random() * 90;
      positions[i * 6] = x;
      positions[i * 6 + 1] = y;
      positions[i * 6 + 2] = z;
      positions[i * 6 + 3] = x;
      positions[i * 6 + 4] = y;
      positions[i * 6 + 5] = z + 3.2;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.LineBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.35 });
    return new THREE.LineSegments(geo, mat);
  }

  public updateCosmetics(skin: SkinId, board: HoverboardId, upgrades: UpgradeLevels) {
    this.equippedSkin = skin;
    this.equippedBoard = board;
    this.upgrades = { ...upgrades };
    this.runner.applyCosmetics(skin, board);
  }

  public startRun(withScoreBooster = false) {
    soundSynth.unlock();
    this.clearEntities();
    this.phase = 'playing';
    this.runStartMs = performance.now();
    this.speed = BASE_SPEED;
    this.distance = 0;
    this.score = 0;
    this.runCoins = 0;
    this.coinStreak = 0;
    this.coinStreakTimer = 0;
    this.targetLane = 1;
    this.currentX = 0;
    this.runnerY = 0;
    this.velocityY = 0;
    this.isGrounded = true;
    this.slideTimer = 0;
    this.trickSpinTimer = 0;
    this.trickUsedThisJump = false;
    this.trickBanner = null;
    this.trickBannerTimer = 0;
    this.invulnTimer = 0;
    this.crashFlashTimer = 0;
    this.cameraShake = 0;
    this.magnetTimer = 0;
    this.shieldActive = false;
    this.shieldTimer = 0;
    this.multiplierMax = getUpgradeDuration('multiplier', this.upgrades.multiplier);
    this.multiplierTimer = withScoreBooster ? this.multiplierMax : 0;
    this.jetpackTimer = 0;
    this.hasHoverboardShield = this.equippedBoard !== 'none';
    this.spawnDistanceAccum = 0;
    this.nextWaveSpacing = 18;
    this.waveIndex = 0;
    this.emitHud();
  }

  public pauseRun() {
    if (this.phase === 'playing') this.phase = 'paused';
  }

  public resumeRun() {
    if (this.phase === 'paused') this.phase = 'playing';
  }

  public reviveRun() {
    this.phase = 'playing';
    this.invulnTimer = 2.4;
    this.runnerY = 0;
    this.velocityY = 0;
    this.isGrounded = true;
    this.slideTimer = 0;
    this.runner.root.visible = true;
    for (let i = this.obstacles.length - 1; i >= 0; i--) {
      if (this.obstacles[i].z > -24 && this.obstacles[i].z < 8) {
        this.studio.scene.remove(this.obstacles[i].mesh);
        this.obstacles.splice(i, 1);
      }
    }
    this.particles.emit({ x: this.currentX, y: 1.1, z: 0 }, 0x06b6d4, 28, 8, 3);
    soundSynth.playPowerUp('shield');
    this.emitHud();
  }

  public returnToLobby() {
    this.clearEntities();
    this.phase = 'lobby';
    this.targetLane = 1;
    this.currentX = 0;
    this.runnerY = 0;
    this.velocityY = 0;
    this.isGrounded = true;
    this.slideTimer = 0;
    this.magnetTimer = 0;
    this.shieldActive = false;
    this.multiplierTimer = 0;
    this.jetpackTimer = 0;
    this.runner.root.visible = true;
    this.runner.root.position.set(0, 0, 0);
    this.runner.root.rotation.set(0, 0, 0);
    this.runner.jetpackGroup.visible = false;
    this.runner.shieldMesh.visible = false;
    this.runner.magnetHalo.visible = false;
    this.runner.hoverboardGroup.visible = this.equippedBoard !== 'none';
  }

  public moveLeft() {
    if (this.phase !== 'playing') return;
    if (this.targetLane > 0) {
      this.targetLane -= 1;
      soundSynth.playLaneSwitch();
    }
  }

  public moveRight() {
    if (this.phase !== 'playing') return;
    if (this.targetLane < 2) {
      this.targetLane += 1;
      soundSynth.playLaneSwitch();
    }
  }

  public jump() {
    if (this.phase !== 'playing' || this.jetpackTimer > 0) return;
    if (this.isGrounded) {
      this.velocityY = 14.5;
      this.isGrounded = false;
      this.slideTimer = 0;
      this.trickUsedThisJump = false;
      soundSynth.playJump();
      this.particles.emit({ x: this.currentX, y: 0.15, z: 0 }, 0x22d3ee, 10, 3.5, 1.5);
    } else if (!this.trickUsedThisJump && this.runnerY > 0.65) {
      // Mid-air 360 aerial flip trick!
      this.trickUsedThisJump = true;
      this.trickSpinTimer = 0.48;
      this.score += 75 * (this.multiplierTimer > 0 ? 2 : 1);
      this.trickBanner = 'AERIAL 360° +75';
      this.trickBannerTimer = 1.1;
      soundSynth.playPowerUp('multiplier');
      this.particles.emit({ x: this.currentX, y: this.runnerY + 0.9, z: 0 }, 0xfbb03b, 16, 5, 1.5);
    }
  }

  public slide() {
    if (this.phase !== 'playing' || this.jetpackTimer > 0) return;
    if (!this.isGrounded) {
      this.velocityY = Math.min(this.velocityY, -24);
      this.slideTimer = 0.65;
      soundSynth.playSlide();
    } else if (this.slideTimer <= 0.1) {
      this.slideTimer = 0.72;
      soundSynth.playSlide();
    }
  }

  private clearEntities() {
    for (const o of this.obstacles) this.studio.scene.remove(o.mesh);
    for (const c of this.coins) this.studio.scene.remove(c.mesh);
    for (const p of this.powerUps) this.studio.scene.remove(p.mesh);
    this.obstacles = [];
    this.coins = [];
    this.powerUps = [];
  }

  private spawnWave() {
    this.waveIndex += 1;
    const spawnZ = -132;
    const diff = Math.min(1, this.distance / 1800);
    const roll = Math.random();

    if (roll < 0.2) {
      const safeLane = Math.floor(Math.random() * 3);
      for (let lane = 0; lane < 3; lane++) {
        if (lane === safeLane) {
          this.spawnCoinLine(lane, spawnZ, 5, 0.75);
        } else if (Math.random() < 0.55 + diff * 0.35) {
          this.addObstacle('tall', lane, spawnZ);
        }
      }
    } else if (roll < 0.42 && this.waveIndex >= 2) {
      // Patrol hover-drone sweeping across lanes!
      const droneLane = Math.floor(Math.random() * 3);
      this.addObstacle('drone', droneLane, spawnZ);
      this.spawnCoinLine((droneLane + 1) % 3, spawnZ, 4, 0.75);
    } else if (roll < 0.65) {
      if (Math.random() < 0.35) {
        for (let lane = 0; lane < 3; lane++) this.addObstacle('low', lane, spawnZ);
        this.spawnJumpCoinArc(Math.floor(Math.random() * 3), spawnZ);
      } else {
        const openLane = Math.floor(Math.random() * 3);
        for (let lane = 0; lane < 3; lane++) {
          if (lane === openLane) this.spawnCoinLine(lane, spawnZ, 4, 0.75);
          else this.addObstacle(Math.random() < 0.65 ? 'low' : 'tall', lane, spawnZ);
        }
      }
    } else if (roll < 0.86) {
      const highCount = Math.random() < 0.4 ? 3 : 2;
      const openLane = Math.floor(Math.random() * 3);
      for (let lane = 0; lane < 3; lane++) {
        if (highCount === 3 || lane !== openLane) {
          this.addObstacle('high', lane, spawnZ);
          if (Math.random() < 0.5) this.spawnCoinLine(lane, spawnZ, 3, 0.55);
        } else {
          this.spawnCoinLine(lane, spawnZ, 4, 0.75);
        }
      }
    } else {
      const coinLane = Math.floor(Math.random() * 3);
      this.spawnCoinLine(coinLane, spawnZ, 6, 0.75);
      this.addObstacle(Math.random() < 0.5 ? 'low' : 'high', (coinLane + 1) % 3, spawnZ);
    }

    if (this.waveIndex >= 3 && Math.random() < 0.2) {
      const types: PowerUpType[] = ['magnet', 'shield', 'multiplier', 'jetpack'];
      const type = types[Math.floor(Math.random() * types.length)];
      const lane = Math.floor(Math.random() * 3);
      const mesh = createPowerUpMesh(type);
      mesh.position.set(LANE_X[lane], 1.15, spawnZ - 10);
      this.studio.scene.add(mesh);
      this.powerUps.push({ mesh, type, lane, y: 1.15, z: spawnZ - 10, collected: false });
    }

    this.nextWaveSpacing = THREE.MathUtils.lerp(24, 15.5, diff);
  }

  private addObstacle(kind: ObstacleKind, lane: number, z: number) {
    const mesh = createObstacleMesh(kind, this.textures);
    mesh.position.set(LANE_X[lane], 0, z);
    this.studio.scene.add(mesh);
    this.obstacles.push({
      mesh,
      lane,
      kind,
      z,
      halfZ: kind === 'tall' ? 1.4 : 0.45,
      phase: Math.random() * Math.PI * 2,
      xPos: LANE_X[lane],
    });
  }

  private spawnCoinLine(lane: number, startZ: number, count: number, y: number) {
    for (let i = 0; i < count; i++) {
      const z = startZ - i * 2.4;
      const mesh = createPiCoinMesh(this.textures);
      mesh.position.set(LANE_X[lane], y, z);
      this.studio.scene.add(mesh);
      this.coins.push({ mesh, lane, x: LANE_X[lane], y, z, collected: false });
    }
  }

  private spawnJumpCoinArc(lane: number, centerZ: number) {
    const offsets = [-3.2, -1.6, 0, 1.6, 3.2];
    const heights = [1.3, 2.05, 2.35, 2.05, 1.3];
    offsets.forEach((dz, idx) => {
      const mesh = createPiCoinMesh(this.textures);
      mesh.position.set(LANE_X[lane], heights[idx], centerZ + dz);
      this.studio.scene.add(mesh);
      this.coins.push({ mesh, lane, x: LANE_X[lane], y: heights[idx], z: centerZ + dz, collected: false });
    });
  }

  private activatePowerUp(type: PowerUpType) {
    soundSynth.playPowerUp(type);
    this.particles.emit({ x: this.currentX, y: this.runnerY + 1.2, z: 0 }, 0xfbb03b, 22, 6.5, 2);
    const duration = getUpgradeDuration(type, this.upgrades[type]);
    if (type === 'magnet') {
      this.magnetMax = duration;
      this.magnetTimer = duration;
    } else if (type === 'shield') {
      this.shieldMax = duration;
      this.shieldTimer = duration;
      this.shieldActive = true;
    } else if (type === 'multiplier') {
      this.multiplierMax = duration;
      this.multiplierTimer = duration;
    } else if (type === 'jetpack') {
      this.jetpackMax = duration;
      this.jetpackTimer = duration;
      this.slideTimer = 0;
    }
  }

  private handleObstacleHit(obs: SpawnedObstacle, index: number) {
    if (this.invulnTimer > 0) return;

    if (this.shieldActive) {
      this.shieldActive = false;
      this.shieldTimer = 0;
      this.invulnTimer = 1.6;
      this.cameraShake = 0.35;
      this.particles.emit({ x: this.currentX, y: 1.2, z: 0 }, 0x06b6d4, 30, 8, 3);
      soundSynth.playShieldBreak();
      this.studio.scene.remove(obs.mesh);
      this.obstacles.splice(index, 1);
      return;
    }

    if (this.hasHoverboardShield) {
      this.hasHoverboardShield = false;
      this.runner.hoverboardGroup.visible = false;
      this.invulnTimer = 1.6;
      this.cameraShake = 0.35;
      this.particles.emit({ x: this.currentX, y: 0.6, z: 0 }, 0xfbb03b, 28, 7.5, 2.5);
      soundSynth.playShieldBreak();
      this.studio.scene.remove(obs.mesh);
      this.obstacles.splice(index, 1);
      return;
    }

    this.phase = 'gameover';
    this.cameraShake = 0.55;
    this.crashFlashTimer = 0.45;
    this.particles.emit({ x: this.currentX, y: 1.1, z: 0 }, 0xf43f5e, 38, 9, 4);
    soundSynth.playCrash();
    this.emitHud();
    this.callbacks.onCrash({
      score: Math.floor(this.score),
      coins: this.runCoins,
      distance: Math.floor(this.distance),
      durationMs: Math.max(2000, Math.round(performance.now() - this.runStartMs)),
    });
  }

  private emitHud() {
    this.callbacks.onHudUpdate({
      score: Math.floor(this.score),
      coins: this.runCoins,
      distance: Math.floor(this.distance),
      speedMultiplier: Number((this.speed / BASE_SPEED).toFixed(1)),
      multiplierValue: this.multiplierTimer > 0 ? 2 : 1,
      hasHoverboardProtection: this.hasHoverboardShield,
      trickBanner: this.trickBanner,
      powerUps: {
        magnet: Math.max(0, this.magnetTimer),
        magnetMax: this.magnetMax,
        shield: this.shieldActive,
        shieldTimer: Math.max(0, this.shieldTimer),
        shieldMax: this.shieldMax,
        multiplier: Math.max(0, this.multiplierTimer),
        multiplierMax: this.multiplierMax,
        jetpack: Math.max(0, this.jetpackTimer),
        jetpackMax: this.jetpackMax,
      },
    });
  }

  private poseHumanoidRun(cycle: number, isBoard: boolean, isSliding: boolean, isAir: boolean, isJetpack: boolean) {
    const h = this.runner.humanoid;
    if (isSliding) {
      h.hips.position.y = 0.44;
      h.torsoPivot.rotation.set(-0.95, 0, 0);
      h.leftHip.rotation.x = 0.7;
      h.leftKnee.rotation.x = 0.9;
      h.rightHip.rotation.x = -0.35;
      h.rightKnee.rotation.x = 0.3;
      h.leftShoulder.rotation.x = -0.6;
      h.rightShoulder.rotation.x = -0.6;
      h.leftElbow.rotation.x = -0.5;
      h.rightElbow.rotation.x = -0.5;
      return;
    }

    if (isJetpack) {
      h.hips.position.y = 0.95;
      h.torsoPivot.rotation.set(0.35, 0, 0);
      h.leftHip.rotation.x = 0.28;
      h.leftKnee.rotation.x = 0.35;
      h.rightHip.rotation.x = 0.15;
      h.rightKnee.rotation.x = 0.55;
      h.leftShoulder.rotation.x = -0.35;
      h.rightShoulder.rotation.x = -0.35;
      h.leftElbow.rotation.x = -0.4;
      h.rightElbow.rotation.x = -0.4;
      return;
    }

    if (isAir) {
      h.hips.position.y = 0.98;
      h.torsoPivot.rotation.set(0.18, 0, 0);
      h.leftHip.rotation.x = -0.55;
      h.leftKnee.rotation.x = 0.85;
      h.rightHip.rotation.x = 0.38;
      h.rightKnee.rotation.x = 0.45;
      h.leftShoulder.rotation.x = -0.9;
      h.rightShoulder.rotation.x = -0.5;
      h.leftElbow.rotation.x = -0.6;
      h.rightElbow.rotation.x = -0.6;
      return;
    }

    if (isBoard) {
      h.hips.position.y = 1.02 + Math.sin(cycle * 0.6) * 0.04;
      h.torsoPivot.rotation.set(0.1, 0.35, 0);
      h.leftHip.rotation.x = 0.18;
      h.leftKnee.rotation.x = 0.25;
      h.rightHip.rotation.x = -0.18;
      h.rightKnee.rotation.x = 0.22;
      h.leftShoulder.rotation.z = -0.45;
      h.rightShoulder.rotation.z = 0.45;
      h.leftShoulder.rotation.x = 0.15;
      h.rightShoulder.rotation.x = -0.15;
      h.leftElbow.rotation.x = -0.3;
      h.rightElbow.rotation.x = -0.3;
      return;
    }

    // Realistic athletic sprint cycle with knee bend
    const s = Math.sin(cycle);
    const c = Math.cos(cycle);
    h.hips.position.y = 0.92 + Math.abs(s) * 0.08;
    h.torsoPivot.rotation.set(0.18, -s * 0.08, 0);
    h.leftShoulder.rotation.z = -0.08;
    h.rightShoulder.rotation.z = 0.08;
    h.leftHip.rotation.x = s * 0.82;
    h.leftKnee.rotation.x = Math.max(0.08, -c * 0.95);
    h.rightHip.rotation.x = -s * 0.82;
    h.rightKnee.rotation.x = Math.max(0.08, c * 0.95);
    h.leftShoulder.rotation.x = -s * 0.72;
    h.leftElbow.rotation.x = -0.85;
    h.rightShoulder.rotation.x = s * 0.72;
    h.rightElbow.rotation.x = -0.85;
  }

  private updateLobby(dt: number, elapsed: number) {
    for (const seg of this.trackSegments) {
      seg.position.z += 8 * dt;
      if (seg.position.z > TRACK_SEGMENT_LENGTH + 12) {
        seg.position.z -= TRACK_SEGMENT_COUNT * TRACK_SEGMENT_LENGTH;
      }
    }
    const isBoard = this.equippedBoard !== 'none';
    this.runner.hoverboardGroup.visible = isBoard;
    this.poseHumanoidRun(elapsed * 7.5, isBoard, false, false, false);

    const orbitX = Math.sin(elapsed * 0.45) * 1.45;
    _targetCam.set(orbitX, 3.15, 5.4);
    this.studio.camera.position.lerp(_targetCam, 1 - Math.exp(-4 * dt));
    this.studio.camera.lookAt(0, 1.35, -3.5);
    const baseFov = this.studio.camera.aspect < 0.75 ? 60 : 52;
    this.studio.camera.fov = THREE.MathUtils.damp(this.studio.camera.fov, baseFov, 4, dt);
    this.studio.camera.updateProjectionMatrix();

    this.contactShadow.position.set(0, 0.02, 0);
    this.contactShadow.scale.setScalar(1);
    (this.contactShadow.material as THREE.MeshBasicMaterial).opacity = 0.65;
  }

  private updatePlaying(dt: number, elapsed: number) {
    this.speed = Math.min(MAX_SPEED, BASE_SPEED + this.distance * 0.012);
    const activeSpeed = this.jetpackTimer > 0 ? this.speed * 1.35 : this.speed;
    const dz = activeSpeed * dt;
    this.distance += dz;

    const mult = this.multiplierTimer > 0 ? 2 : 1;
    this.score += dz * 1.5 * mult;

    if (this.coinStreakTimer > 0) {
      this.coinStreakTimer -= dt;
      if (this.coinStreakTimer <= 0) this.coinStreak = 0;
    }
    if (this.invulnTimer > 0) this.invulnTimer -= dt;
    if (this.magnetTimer > 0) this.magnetTimer -= dt;
    if (this.multiplierTimer > 0) this.multiplierTimer -= dt;
    if (this.shieldActive) {
      this.shieldTimer -= dt;
      if (this.shieldTimer <= 0) this.shieldActive = false;
    }
    if (this.jetpackTimer > 0) {
      this.jetpackTimer -= dt;
      this.jetpackCoinAccum += dz;
      if (this.jetpackCoinAccum >= 3.2) {
        this.jetpackCoinAccum = 0;
        const lane = Math.floor(Math.random() * 3);
        const mesh = createPiCoinMesh(this.textures);
        mesh.position.set(LANE_X[lane], 4.4, -75);
        this.studio.scene.add(mesh);
        this.coins.push({ mesh, lane, x: LANE_X[lane], y: 4.4, z: -75, collected: false });
      }
    }

    for (const seg of this.trackSegments) {
      seg.position.z += dz;
      if (seg.position.z > TRACK_SEGMENT_LENGTH + 12) {
        seg.position.z -= TRACK_SEGMENT_COUNT * TRACK_SEGMENT_LENGTH;
      }
    }

    const slAttr = this.speedLines.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < slAttr.count; i += 2) {
      let z1 = slAttr.getZ(i) + dz * 1.4;
      if (z1 > 10) z1 -= 100;
      slAttr.setZ(i, z1);
      slAttr.setZ(i + 1, z1 + 3.2);
    }
    slAttr.needsUpdate = true;

    const desiredX = LANE_X[this.targetLane];
    const prevX = this.currentX;
    this.currentX = THREE.MathUtils.damp(this.currentX, desiredX, 15, dt);
    const lateralVel = (this.currentX - prevX) / Math.max(dt, 0.001);

    if (this.jetpackTimer > 0) {
      this.runnerY = THREE.MathUtils.damp(this.runnerY, 4.2, 6, dt);
      this.velocityY = 0;
      this.isGrounded = false;
    } else if (!this.isGrounded || this.runnerY > 0) {
      this.velocityY -= 38 * dt;
      this.runnerY += this.velocityY * dt;
      if (this.runnerY <= 0) {
        this.runnerY = 0;
        this.velocityY = 0;
        this.isGrounded = true;
      }
    }

    const isSliding = this.slideTimer > 0 && this.isGrounded && this.jetpackTimer <= 0;
    if (this.slideTimer > 0) this.slideTimer -= dt;
    if (this.trickBannerTimer > 0) {
      this.trickBannerTimer -= dt;
      if (this.trickBannerTimer <= 0) this.trickBanner = null;
    }

    // Dynamic Day/Night Cyber Cycle
    const cyclePhase = (Math.sin(this.distance * 0.0045) + 1) * 0.5;
    if (cyclePhase < 0.5) {
      this.skyWorking.copy(this.skyNight).lerp(this.skyDusk, cyclePhase * 2);
    } else {
      this.skyWorking.copy(this.skyDusk).lerp(this.skyDawn, (cyclePhase - 0.5) * 2);
    }
    (this.studio.scene.background as THREE.Color).copy(this.skyWorking);
    if (this.studio.scene.fog) {
      (this.studio.scene.fog as THREE.FogExp2).color.copy(this.skyWorking);
    }
    this.keyLightRef.intensity = 1.55 + cyclePhase * 0.45;
    this.hemiLightRef.intensity = 0.75 + cyclePhase * 0.35;

    this.runner.root.position.set(this.currentX, this.runnerY, 0);
    if (this.trickSpinTimer > 0) {
      this.trickSpinTimer = Math.max(0, this.trickSpinTimer - dt);
      const t = 1 - this.trickSpinTimer / 0.48;
      this.runner.root.rotation.x = t * Math.PI * 2;
      this.runner.root.rotation.z = THREE.MathUtils.clamp(-lateralVel * 0.032, -0.35, 0.35);
    } else {
      this.runner.root.rotation.x = 0;
      this.runner.root.rotation.z = THREE.MathUtils.clamp(-lateralVel * 0.032, -0.35, 0.35);
    }
    this.runner.root.visible = this.invulnTimer <= 0 || Math.floor(elapsed * 16) % 2 === 0;

    this.runner.jetpackGroup.visible = this.jetpackTimer > 0;
    if (this.jetpackTimer > 0) {
      this.runner.jetpackFlames.forEach((f, idx) => {
        f.scale.set(1, 0.75 + Math.sin(elapsed * 40 + idx) * 0.35, 1);
      });
    }
    this.runner.shieldMesh.visible = this.shieldActive;
    if (this.shieldActive) {
      this.runner.shieldMesh.rotation.y += dt * 2.2;
      this.runner.shieldMesh.rotation.x += dt * 1.1;
    }
    this.runner.magnetHalo.visible = this.magnetTimer > 0;
    if (this.magnetTimer > 0) {
      this.runner.magnetHalo.rotation.z += dt * 5;
      this.runner.magnetHalo.scale.setScalar(0.95 + Math.sin(elapsed * 8) * 0.08);
    }

    const isBoard = this.hasHoverboardShield && this.equippedBoard !== 'none';
    this.poseHumanoidRun(
      elapsed * (activeSpeed * 0.52),
      isBoard,
      isSliding,
      !this.isGrounded,
      this.jetpackTimer > 0,
    );

    this.contactShadow.position.set(this.currentX, 0.02, 0);
    const heightScale = Math.max(0.35, 1 - this.runnerY * 0.14);
    this.contactShadow.scale.setScalar(heightScale);
    (this.contactShadow.material as THREE.MeshBasicMaterial).opacity = 0.72 * heightScale;

    this.spawnDistanceAccum += dz;
    if (this.spawnDistanceAccum >= this.nextWaveSpacing) {
      this.spawnDistanceAccum = 0;
      this.spawnWave();
    }

    const playerMinY = this.runnerY;
    const playerMaxY = this.runnerY + (isSliding ? 0.95 : 1.95);
    for (let i = this.obstacles.length - 1; i >= 0; i--) {
      const obs = this.obstacles[i];
      obs.z += dz;
      obs.mesh.position.z = obs.z;
      if (obs.kind === 'drone') {
        const patrolX = Math.sin(elapsed * 2.4 + (obs.phase || 0)) * 2.55;
        obs.xPos = patrolX;
        obs.mesh.position.x = patrolX;
        obs.mesh.position.y = Math.sin(elapsed * 6 + (obs.phase || 0)) * 0.14;
      }
      if (obs.z > 12) {
        this.studio.scene.remove(obs.mesh);
        this.obstacles.splice(i, 1);
        continue;
      }
      const obsX = obs.kind === 'drone' ? (obs.xPos ?? LANE_X[obs.lane]) : LANE_X[obs.lane];
      const xDist = Math.abs(this.currentX - obsX);
      if (xDist < 0.95 && Math.abs(obs.z) < obs.halfZ + 0.35) {
        let hit = false;
        if (obs.kind === 'low') hit = playerMinY < 0.92;
        else if (obs.kind === 'drone') hit = playerMinY < 1.3 && playerMaxY > 0.45;
        else if (obs.kind === 'high') hit = playerMaxY > 1.52;
        else hit = playerMinY < 3.05;
        if (hit) {
          this.handleObstacleHit(obs, i);
          if (this.phase !== 'playing') return;
        }
      }
    }

    const magnetOn = this.magnetTimer > 0;
    for (let i = this.coins.length - 1; i >= 0; i--) {
      const coin = this.coins[i];
      coin.z += dz;
      coin.mesh.rotation.y += dt * 4.5;
      if (magnetOn && !coin.collected && coin.z > -26 && coin.z < 3) {
        _vec3.set(this.currentX, this.runnerY + 1.1, 0);
        coin.mesh.position.lerp(_vec3, 1 - Math.exp(-14 * dt));
        coin.x = coin.mesh.position.x;
        coin.y = coin.mesh.position.y;
        coin.z = coin.mesh.position.z;
      } else {
        coin.mesh.position.z = coin.z;
      }

      if (coin.z > 10) {
        this.studio.scene.remove(coin.mesh);
        this.coins.splice(i, 1);
        continue;
      }

      const dx = Math.abs(this.currentX - coin.x);
      const dy = Math.abs(this.runnerY + 1.0 - coin.y);
      if (dx < 1.15 && dy < 1.3 && Math.abs(coin.z) < 1.15) {
        this.runCoins += 1;
        this.score += 10 * mult;
        this.coinStreak += 1;
        this.coinStreakTimer = 0.7;
        this.particles.emit({ x: coin.x, y: coin.y, z: 0 }, 0xfbb03b, 8, 3.8, 1.5);
        soundSynth.playCoin(this.coinStreak);
        this.studio.scene.remove(coin.mesh);
        this.coins.splice(i, 1);
      }
    }

    for (let i = this.powerUps.length - 1; i >= 0; i--) {
      const p = this.powerUps[i];
      p.z += dz;
      p.mesh.position.z = p.z;
      p.mesh.position.y = p.y + Math.sin(elapsed * 4 + i) * 0.18;
      p.mesh.rotation.y += dt * 2.8;
      if (p.z > 10) {
        this.studio.scene.remove(p.mesh);
        this.powerUps.splice(i, 1);
        continue;
      }
      const dx = Math.abs(this.currentX - LANE_X[p.lane]);
      const dy = Math.abs(this.runnerY + 1.0 - p.mesh.position.y);
      if (dx < 1.2 && dy < 1.4 && Math.abs(p.z) < 1.25) {
        this.activatePowerUp(p.type);
        this.studio.scene.remove(p.mesh);
        this.powerUps.splice(i, 1);
      }
    }

    if (this.cameraShake > 0) this.cameraShake = Math.max(0, this.cameraShake - dt * 2.2);
    const shakeX = this.cameraShake > 0 ? (Math.random() - 0.5) * this.cameraShake : 0;
    const shakeY = this.cameraShake > 0 ? (Math.random() - 0.5) * this.cameraShake : 0;

    const camY = 4.2 + this.runnerY * 0.72;
    _targetCam.set(this.currentX * 0.55 + shakeX, camY + shakeY, 7.6);
    this.studio.camera.position.lerp(_targetCam, 1 - Math.exp(-9 * dt));
    this.studio.camera.lookAt(this.currentX * 0.4, 1.35 + this.runnerY * 0.65, -10);

    const baseFov = this.studio.camera.aspect < 0.75 ? 64 : 56;
    const targetFov = baseFov + ((activeSpeed - BASE_SPEED) / (MAX_SPEED - BASE_SPEED)) * 11;
    this.studio.camera.fov = THREE.MathUtils.damp(this.studio.camera.fov, targetFov, 5, dt);
    this.studio.camera.updateProjectionMatrix();

    this.hudEmitAccum += dt;
    if (this.hudEmitAccum >= 0.065) {
      this.hudEmitAccum = 0;
      this.emitHud();
    }
  }

  private onFrame = (dt: number, elapsed: number) => {
    this.particles.update(dt, 10);
    if (this.phase === 'lobby') {
      this.updateLobby(dt, elapsed);
    } else if (this.phase === 'playing') {
      this.updatePlaying(dt, elapsed);
    } else if (this.phase === 'gameover' && this.crashFlashTimer > 0) {
      this.crashFlashTimer -= dt;
      if (this.cameraShake > 0) {
        this.cameraShake = Math.max(0, this.cameraShake - dt * 2.5);
        this.studio.camera.position.x = this.currentX * 0.55 + (Math.random() - 0.5) * this.cameraShake;
      }
    }
  };

  private onKeyDown = (e: KeyboardEvent) => {
    if (this.phase !== 'playing') return;
    switch (e.key) {
      case 'ArrowLeft':
      case 'a':
      case 'A':
        e.preventDefault();
        this.moveLeft();
        break;
      case 'ArrowRight':
      case 'd':
      case 'D':
        e.preventDefault();
        this.moveRight();
        break;
      case 'ArrowUp':
      case 'w':
      case 'W':
      case ' ':
        e.preventDefault();
        this.jump();
        break;
      case 'ArrowDown':
      case 's':
      case 'S':
        e.preventDefault();
        this.slide();
        break;
      case 'Escape':
      case 'p':
      case 'P':
        e.preventDefault();
        this.pauseRun();
        break;
    }
  };

  private onPointerDown = (e: PointerEvent) => {
    if (this.phase !== 'playing') return;
    this.pointerStartX = e.clientX;
    this.pointerStartY = e.clientY;
    this.pointerActive = true;
    this.swipeConsumed = false;
  };

  private onPointerMove = (e: PointerEvent) => {
    if (!this.pointerActive || this.swipeConsumed || this.phase !== 'playing') return;
    const dx = e.clientX - this.pointerStartX;
    const dy = e.clientY - this.pointerStartY;
    if (Math.abs(dx) < 24 && Math.abs(dy) < 24) return;
    this.swipeConsumed = true;
    if (Math.abs(dx) > Math.abs(dy)) {
      if (dx < 0) this.moveLeft();
      else this.moveRight();
    } else {
      if (dy < 0) this.jump();
      else this.slide();
    }
  };

  private onPointerUp = () => {
    this.pointerActive = false;
    this.swipeConsumed = false;
  };

  private bindEvents() {
    window.addEventListener('keydown', this.onKeyDown);
    const canvas = this.studio.renderer.domElement;
    canvas.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
  }

  public dispose() {
    window.removeEventListener('keydown', this.onKeyDown);
    const canvas = this.studio.renderer.domElement;
    canvas.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    this.clearEntities();
    this.textures.dispose();
    this.studio.dispose();
  }
}
