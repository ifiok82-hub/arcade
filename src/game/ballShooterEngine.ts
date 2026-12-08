import * as THREE from 'three';
import { soundSynth } from './audio';
import { createStudioContext, ParticleBurstSystem, type StudioContext } from './core3d';
import type { BallShooterHUDState } from '../types/game';

export interface BallShooterCallbacks {
  onHudUpdate: (hud: BallShooterHUDState) => void;
  onFinish: (result: { score: number; coins: number; wave: number; durationMs: number }) => void;
  onContextLost?: () => void;
}

interface Projectile {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
}

interface ArenaTarget {
  mesh: THREE.Group;
  kind: 'bullseye' | 'hoop' | 'crystal';
  basePos: THREE.Vector3;
  vel: THREE.Vector3;
  moveAmpX: number;
  moveAmpY: number;
  moveFreq: number;
  phase: number;
  radius: number;
  falling: boolean;
  hit: boolean;
}

export class BallShooterEngine {
  private studio: StudioContext;
  private particles: ParticleBurstSystem;
  private callbacks: BallShooterCallbacks;

  private cannonGroup: THREE.Group;
  private laserBeam: THREE.Mesh;
  private reticleRing: THREE.Mesh;

  private multiBallActive = false;
  private laserSightLevel = 1;
  private cameraMode: 'shoulder' | 'first_person' = 'shoulder';
  private matchStartMs = performance.now();

  private projectiles: Projectile[] = [];
  private targets: ArenaTarget[] = [];

  private score = 0;
  private timeLeft = 45;
  private wave = 1;
  private combo = 0;
  private comboTimer = 0;
  private coinsEarned = 0;
  private cannonShots = 0;
  private paused = false;
  private finished = false;

  private raycaster = new THREE.Raycaster();
  private aimPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 10);
  private aimWorld = new THREE.Vector3(0, 2.5, -10);
  private hudAccum = 0;

  constructor(
    container: HTMLElement,
    cosmetics: { cannon: string; sight: string },
    callbacks: BallShooterCallbacks,
  ) {
    this.callbacks = callbacks;
    this.multiBallActive = cosmetics.cannon === 'cannon_multi_ball';
    this.laserSightLevel = cosmetics.sight === 'sight_laser_holo' ? 2 : 1;

    this.studio = createStudioContext(container, {
      fov: 54,
      bgColor: '#070b1c',
      fogDensity: 0.012,
      onContextLost: callbacks.onContextLost,
    });

    const { scene, camera } = this.studio;
    camera.position.set(0, 2.6, 8.5);
    camera.lookAt(0, 2.2, -10);

    const hemi = new THREE.HemisphereLight(0x67e8f9, 0x1e1035, 0.85);
    scene.add(hemi);
    const key = new THREE.DirectionalLight(0xffffff, 1.75);
    key.position.set(6, 14, 10);
    if (!this.studio.isSoftwareGl) {
      key.castShadow = true;
      key.shadow.mapSize.set(1024, 1024);
    }
    scene.add(key);

    this.particles = new ParticleBurstSystem(scene, this.studio.glowSpriteTexture, 260);
    this.buildArena(scene);

    // Sculpted Plasma Cannon Turret
    this.cannonGroup = new THREE.Group();
    this.cannonGroup.position.set(0, 0.65, 5.2);
    const turretMat = new THREE.MeshPhysicalMaterial({
      color: 0x4b2e83,
      metalness: 0.8,
      roughness: 0.22,
      clearcoat: 0.9,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0x10b981,
      emissive: 0x10b981,
      emissiveIntensity: 0.9,
    });
    const baseDome = new THREE.Mesh(new THREE.SphereGeometry(0.42, 18, 14), turretMat);
    this.cannonGroup.add(baseDome);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.2, 1.25, 16), turretMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.08, -0.55);
    this.cannonGroup.add(barrel);
    const muzzleRing = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.035, 10, 20), trimMat);
    muzzleRing.position.set(0, 0.08, -1.16);
    this.cannonGroup.add(muzzleRing);
    scene.add(this.cannonGroup);

    // Laser Sight & Reticle
    this.laserBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.018, 16, 8),
      new THREE.MeshBasicMaterial({
        color: this.laserSightLevel > 1 ? 0x22d3ee : 0x10b981,
        transparent: true,
        opacity: this.laserSightLevel > 1 ? 0.55 : 0.22,
      }),
    );
    this.laserBeam.rotation.x = Math.PI / 2;
    this.laserBeam.position.set(0, 0.08, -9);
    this.cannonGroup.add(this.laserBeam);

    this.reticleRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.45, 0.04, 10, 24),
      new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.8 }),
    );
    this.reticleRing.visible = this.laserSightLevel > 1;
    scene.add(this.reticleRing);

    this.spawnWave(1);
    this.bindEvents();
    this.emitHud();
    this.studio.startLoop(this.onFrame);
  }

  private buildArena(scene: THREE.Scene) {
    const floorMat = new THREE.MeshPhysicalMaterial({
      color: 0x0f172a,
      metalness: 0.55,
      roughness: 0.35,
      clearcoat: 0.4,
    });
    const floor = new THREE.Mesh(new THREE.CylinderGeometry(18, 18, 0.4, 36), floorMat);
    floor.position.set(0, -0.2, -6);
    floor.receiveShadow = true;
    scene.add(floor);

    const grid = new THREE.GridHelper(32, 24, 0x22d3ee, 0x3b1d6a);
    grid.position.set(0, 0.02, -6);
    scene.add(grid);

    // Distant arch ribs
    const ribMat = new THREE.MeshStandardMaterial({
      color: 0x1e1035,
      emissive: 0x4b2e83,
      emissiveIntensity: 0.35,
    });
    [-8, -14, -20].forEach((z) => {
      const arch = new THREE.Mesh(new THREE.TorusGeometry(9.5, 0.16, 8, 32, Math.PI), ribMat);
      arch.position.set(0, 0, z);
      scene.add(arch);
    });
  }

  private spawnWave(waveNum: number) {
    for (const t of this.targets) this.studio.scene.remove(t.mesh);
    this.targets = [];

    const crystalMat = new THREE.MeshPhysicalMaterial({
      color: 0x67e8f9,
      metalness: 0.25,
      roughness: 0.12,
      transmission: this.studio.isSoftwareGl ? 0 : 0.72,
      transparent: true,
      opacity: this.studio.isSoftwareGl ? 0.55 : 0.92,
      clearcoat: 1.0,
    });
    const bullseyeRingMat = new THREE.MeshPhysicalMaterial({
      color: 0xfbb03b,
      emissive: 0xd97706,
      emissiveIntensity: 0.45,
      metalness: 0.85,
      roughness: 0.2,
    });
    const hoopMat = new THREE.MeshStandardMaterial({
      color: 0xa855f7,
      emissive: 0x7e22ce,
      emissiveIntensity: 0.85,
    });

    // Moving Bullseye targets + Hoops
    const targetCount = Math.min(8, 4 + waveNum);
    for (let i = 0; i < targetCount; i++) {
      const kind: ArenaTarget['kind'] = i % 3 === 0 ? 'hoop' : 'bullseye';
      const group = new THREE.Group();

      if (kind === 'bullseye') {
        const outer = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.11, 12, 24), bullseyeRingMat);
        const core = new THREE.Mesh(
          new THREE.SphereGeometry(0.36, 16, 14),
          new THREE.MeshStandardMaterial({ color: 0xf43f5e, emissive: 0xe11d48, emissiveIntensity: 0.75 }),
        );
        group.add(outer, core);
      } else {
        const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.82, 0.1, 12, 26), hoopMat);
        const coreGem = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.32, 0),
          new THREE.MeshStandardMaterial({ color: 0x22d3ee, emissive: 0x06b6d4, emissiveIntensity: 1.0 }),
        );
        group.add(hoop, coreGem);
      }

      const bx = ((i / Math.max(1, targetCount - 1)) - 0.5) * 9.5;
      const by = 2.0 + (i % 3) * 1.4;
      const bz = -9 - (i % 3) * 2.8;
      group.position.set(bx, by, bz);
      this.studio.scene.add(group);

      this.targets.push({
        mesh: group,
        kind,
        basePos: new THREE.Vector3(bx, by, bz),
        vel: new THREE.Vector3(),
        moveAmpX: 1.2 + waveNum * 0.25,
        moveAmpY: 0.55,
        moveFreq: 1.1 + (i % 3) * 0.35 + waveNum * 0.12,
        phase: i * 1.1,
        radius: 0.92,
        falling: false,
        hit: false,
      });
    }

    // Cascading Glass Crystal Tower in center-back
    [-2.4, 2.4].forEach((tx, idx) => {
      for (let row = 0; row < 2; row++) {
        const group = new THREE.Group();
        const prism = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 1.1, 6), crystalMat);
        group.add(prism);
        const cap = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 0), bullseyeRingMat);
        cap.position.y = 0.72;
        group.add(cap);

        const pos = new THREE.Vector3(tx, 0.55 + row * 1.15, -11.5);
        group.position.copy(pos);
        this.studio.scene.add(group);
        this.targets.push({
          mesh: group,
          kind: 'crystal',
          basePos: pos,
          vel: new THREE.Vector3(),
          moveAmpX: 0,
          moveAmpY: 0,
          moveFreq: 0,
          phase: idx,
          radius: 0.78,
          falling: false,
          hit: false,
        });
      }
    });
  }

  public fireAt(worldTarget: THREE.Vector3) {
    if (this.paused || this.finished) return;
    soundSynth.unlock();
    soundSynth.playBlasterShot();
    this.cannonShots += 1;

    const origin = new THREE.Vector3(0, 0.75, 4.1);
    const dir = worldTarget.clone().sub(origin).normalize();
    const angles = this.multiBallActive ? [-0.08, 0, 0.08] : [0];

    angles.forEach((yaw) => {
      const shotDir = dir.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
      const sphere = new THREE.Mesh(
        new THREE.SphereGeometry(0.24, 16, 14),
        new THREE.MeshPhysicalMaterial({
          color: 0x22d3ee,
          emissive: 0x06b6d4,
          emissiveIntensity: 1.2,
          metalness: 0.3,
          roughness: 0.1,
          clearcoat: 1.0,
        }),
      );
      sphere.position.copy(origin);
      this.studio.scene.add(sphere);
      this.projectiles.push({
        mesh: sphere,
        vel: shotDir.multiplyScalar(32),
        life: 1.8,
      });
    });

    this.particles.emit({ x: origin.x, y: origin.y, z: origin.z }, 0x22d3ee, 8, 3, 1);
    this.emitHud();
  }

  public addExtraTime(seconds = 15) {
    if (this.finished) return;
    this.timeLeft += seconds;
    soundSynth.playUnlock();
    this.particles.emit({ x: 0, y: 1.2, z: 4 }, 0xfbb03b, 20, 5, 2);
    this.emitHud();
  }

  public setCameraMode(mode: 'shoulder' | 'first_person') {
    this.cameraMode = mode;
    this.emitHud();
  }

  public setPaused(p: boolean) {
    this.paused = p;
  }

  private emitHud() {
    const remaining = this.targets.filter((t) => !t.hit).length;
    this.callbacks.onHudUpdate({
      score: this.score,
      timeLeft: Math.max(0, Math.ceil(this.timeLeft)),
      targetsRemaining: remaining,
      wave: this.wave,
      combo: this.combo,
      coinsEarned: this.coinsEarned,
      cannonShots: this.cannonShots,
      laserSightLevel: this.laserSightLevel,
      multiBallActive: this.multiBallActive,
      cameraMode: this.cameraMode,
    });
  }

  private onFrame = (dt: number, elapsed: number) => {
    this.particles.update(dt, 10);
    if (this.paused || this.finished) return;

    const targetCamPos =
      this.cameraMode === 'first_person'
        ? new THREE.Vector3(0, 1.45, 4.4)
        : new THREE.Vector3(0, 2.6, 8.5);
    this.studio.camera.position.lerp(targetCamPos, 1 - Math.exp(-8 * dt));
    this.studio.camera.lookAt(this.aimWorld.x * 0.25, 2.1, -10);

    this.timeLeft -= dt;
    if (this.timeLeft <= 0) {
      this.timeLeft = 0;
      this.finished = true;
      this.emitHud();
      this.callbacks.onFinish({
        score: this.score,
        coins: this.coinsEarned,
        wave: this.wave,
        durationMs: Math.max(2000, Math.round(performance.now() - this.matchStartMs)),
      });
      return;
    }

    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.combo = 0;
    }

    this.cannonGroup.lookAt(this.aimWorld);
    if (this.laserSightLevel > 1) {
      this.reticleRing.position.copy(this.aimWorld);
      this.reticleRing.rotation.z += dt * 3;
    }

    // Update targets
    for (const t of this.targets) {
      if (t.hit) continue;
      if (t.kind !== 'crystal') {
        t.mesh.position.x = t.basePos.x + Math.sin(elapsed * t.moveFreq + t.phase) * t.moveAmpX;
        t.mesh.position.y = t.basePos.y + Math.cos(elapsed * t.moveFreq * 0.8 + t.phase) * t.moveAmpY;
        t.mesh.rotation.y += dt * 1.4;
      } else {
        t.mesh.rotation.y += dt * 0.8;
      }
    }

    // Update projectiles & collisions
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      p.vel.y -= 5.5 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);

      let removed = false;
      for (const t of this.targets) {
        if (t.hit) continue;
        if (p.mesh.position.distanceTo(t.mesh.position) < t.radius + 0.25) {
          t.hit = true;
          this.studio.scene.remove(t.mesh);
          this.combo += 1;
          this.comboTimer = 2.4;
          const basePts = t.kind === 'hoop' ? 140 : t.kind === 'crystal' ? 110 : 100;
          this.score += basePts * Math.min(5, this.combo);
          this.coinsEarned += t.kind === 'hoop' ? 12 : 8;
          this.particles.emit(
            { x: t.mesh.position.x, y: t.mesh.position.y, z: t.mesh.position.z },
            t.kind === 'crystal' ? 0x67e8f9 : 0xfbb03b,
            24,
            7,
            2.5,
          );
          soundSynth.playShatter(this.combo);

          // Explosive chain reaction on crystal towers
          if (t.kind === 'crystal') {
            for (const other of this.targets) {
              if (!other.hit && other.mesh.position.distanceTo(t.mesh.position) < 2.4) {
                other.hit = true;
                this.studio.scene.remove(other.mesh);
                this.score += 90 * Math.min(5, this.combo);
                this.coinsEarned += 6;
                this.particles.emit(
                  { x: other.mesh.position.x, y: other.mesh.position.y, z: other.mesh.position.z },
                  0xfbb03b,
                  14,
                  6,
                  2,
                );
              }
            }
          }

          this.studio.scene.remove(p.mesh);
          this.projectiles.splice(i, 1);
          removed = true;
          break;
        }
      }

      if (!removed && (p.life <= 0 || p.mesh.position.y < 0)) {
        this.studio.scene.remove(p.mesh);
        this.projectiles.splice(i, 1);
      }
    }

    // Advance wave if all targets cleared
    if (this.targets.every((t) => t.hit)) {
      this.wave += 1;
      this.timeLeft += 12;
      this.score += 250;
      this.coinsEarned += 20;
      soundSynth.playGoalCheer();
      this.spawnWave(this.wave);
    }

    this.hudAccum += dt;
    if (this.hudAccum >= 0.08) {
      this.hudAccum = 0;
      this.emitHud();
    }
  };

  private updateAimFromClient(clientX: number, clientY: number) {
    const rect = this.studio.renderer.domElement.getBoundingClientRect();
    const ndcX = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    const ndcY = -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.studio.camera);
    this.raycaster.ray.intersectPlane(this.aimPlane, this.aimWorld);
    this.aimWorld.x = THREE.MathUtils.clamp(this.aimWorld.x, -7.5, 7.5);
    this.aimWorld.y = THREE.MathUtils.clamp(this.aimWorld.y, 0.5, 6.2);
  }

  private onPointerMove = (e: PointerEvent) => {
    this.updateAimFromClient(e.clientX, e.clientY);
  };

  private onPointerDown = (e: PointerEvent) => {
    this.updateAimFromClient(e.clientX, e.clientY);
    this.fireAt(this.aimWorld);
  };

  private bindEvents() {
    const canvas = this.studio.renderer.domElement;
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerdown', this.onPointerDown);
  }

  public dispose() {
    const canvas = this.studio.renderer.domElement;
    canvas.removeEventListener('pointermove', this.onPointerMove);
    canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.studio.dispose();
  }
}
