import * as THREE from 'three';
import { soundSynth } from './audio';
import { createStudioContext, ParticleBurstSystem, type StudioContext } from './core3d';
import { createSculptedHumanoid, type SculptedHumanoidRig } from './sculptedCharacter';
import type { FootballHUDState } from '../types/game';

export interface FootballCallbacks {
  onHudUpdate: (hud: FootballHUDState) => void;
  onFinish: (result: { score: number; coins: number; goals: number; shots: number; durationMs: number }) => void;
  onContextLost?: () => void;
}

function createPitchTexture(anisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#14532d' : '#166534';
    ctx.fillRect(0, i * 64, 512, 64);
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.88)';
  ctx.lineWidth = 6;
  ctx.strokeRect(24, 16, 464, 480);
  // Penalty box
  ctx.strokeRect(110, 16, 292, 160);
  // 6-yard box
  ctx.strokeRect(184, 16, 144, 62);
  // Penalty spot
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(256, 128, 6, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

function createBallTexture(golden: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = golden ? '#fbbf24' : '#f8fafc';
  ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = golden ? '#4b2e83' : '#1e293b';
  for (let y = 16; y < 128; y += 36) {
    for (let x = 16; x < 256; x += 48) {
      ctx.beginPath();
      ctx.arc(x + ((y / 36) % 2) * 24, y, 11, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class FootballProEngine {
  private studio: StudioContext;
  private particles: ParticleBurstSystem;
  private callbacks: FootballCallbacks;

  private ball: THREE.Mesh;
  private ballShadow: THREE.Mesh;
  private ballMat: THREE.MeshPhysicalMaterial;
  private keeper: SculptedHumanoidRig;
  private wallGroup: THREE.Group;
  private crowdGroup: THREE.Group | null = null;
  private crowdJumpT = 0;
  private targets: Array<{ mesh: THREE.Mesh; x: number; y: number; active: boolean }> = [];
  private aimArrow: THREE.Mesh;

  private mode: 'match' | 'freekick' | 'shootout' = 'match';
  private matchStartMs = performance.now();
  private equippedStadium = 'stadium_cyber';
  private equippedJersey = 'jersey_violet';
  private equippedBall = 'ball_classic';

  private score = 0;
  private goals = 0;
  private shotsTaken = 0;
  private maxShots = 5;
  private timeLeft = 90;
  private windX = 0;
  private streak = 0;
  private coinsEarned = 0;
  private lastOutcome: string | null = null;
  private finished = false;
  private paused = false;

  // Ball physics
  private ballPos = new THREE.Vector3(0, 0.24, 11);
  private ballVel = new THREE.Vector3();
  private ballSpinX = 0;
  private shotInFlight = false;
  private resetTimer = 0;
  private shotResolved = false;

  // Keeper AI
  private keeperX = 0;
  private keeperTargetX = 0;
  private keeperDive = 0; // -1 left, 0 center, 1 right
  private wallX = 0;
  private wallActive = false;

  // Swipe input
  private pointerDown = false;
  private swipePoints: Array<{ x: number; y: number; t: number }> = [];

  constructor(
    container: HTMLElement,
    cosmetics: { stadium: string; jersey: string; ball: string },
    callbacks: FootballCallbacks,
  ) {
    this.callbacks = callbacks;
    this.equippedStadium = cosmetics.stadium;
    this.equippedJersey = cosmetics.jersey;
    this.equippedBall = cosmetics.ball;

    this.studio = createStudioContext(container, {
      fov: 52,
      bgColor: this.equippedStadium === 'stadium_gold_dome' ? '#1b102c' : '#090d1f',
      fogDensity: 0.0085,
      onContextLost: callbacks.onContextLost,
    });

    const { scene, camera, renderer } = this.studio;
    camera.position.set(0, 3.2, 17.5);
    camera.lookAt(0, 1.4, -2);

    const isGoldDome = this.equippedStadium === 'stadium_gold_dome';
    const isFloodlight = this.equippedStadium === 'stadium_floodlight';

    const hemi = new THREE.HemisphereLight(
      isFloodlight ? 0xa5f3fc : 0xe2e8f0,
      0x14532d,
      0.85,
    );
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(isGoldDome ? 0xffe4b5 : 0xffffff, 1.8);
    keyLight.position.set(10, 18, 12);
    if (!this.studio.isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.left = -14;
      keyLight.shadow.camera.right = 14;
      keyLight.shadow.camera.top = 14;
      keyLight.shadow.camera.bottom = -14;
    }
    scene.add(keyLight);

    const rim = new THREE.DirectionalLight(isGoldDome ? 0xfbb03b : 0x22d3ee, 0.9);
    rim.position.set(-10, 8, -14);
    scene.add(rim);

    this.particles = new ParticleBurstSystem(scene, this.studio.glowSpriteTexture, 220);

    // Pitch
    const pitchTex = createPitchTexture(renderer.capabilities.getMaxAnisotropy());
    const pitch = new THREE.Mesh(
      new THREE.PlaneGeometry(32, 34),
      new THREE.MeshStandardMaterial({ map: pitchTex, roughness: 0.78, metalness: 0.05 }),
    );
    pitch.rotation.x = -Math.PI / 2;
    pitch.receiveShadow = true;
    scene.add(pitch);

    // Goal Frame (7.32m wide, 2.44m tall)
    this.buildGoalFrame(scene, isGoldDome ? 0xfbb03b : 0xf8fafc);

    // Stadium Tiered Stands & Floodlight Towers
    this.buildStadiumBowl(scene, isGoldDome, isFloodlight);

    // Target Bonus Rings inside goal corners
    const targetMat = new THREE.MeshStandardMaterial({
      color: 0xfbb03b,
      emissive: 0xfbb03b,
      emissiveIntensity: 0.9,
      metalness: 0.7,
      roughness: 0.2,
    });
    [
      { x: -2.6, y: 1.85 },
      { x: 2.6, y: 1.85 },
    ].forEach((pos) => {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.48, 0.06, 12, 24), targetMat.clone());
      ring.position.set(pos.x, pos.y, -4.65);
      scene.add(ring);
      this.targets.push({ mesh: ring, x: pos.x, y: pos.y, active: true });
    });

    // Goalkeeper
    const keeperJersey =
      this.equippedJersey === 'jersey_gold'
        ? '#d97706'
        : this.equippedJersey === 'jersey_cyan'
          ? '#0891b2'
          : '#4b2e83';
    this.keeper = createSculptedHumanoid({
      primaryColor: keeperJersey,
      secondaryColor: '#0f172a',
      accentColor: '#22d3ee',
      hasVisorHelmet: false,
      hasBoxingGloves: true,
      gloveColor: '#f8fafc',
      scale: 1.05,
    });
    this.keeper.root.position.set(0, 0, -4.2);
    scene.add(this.keeper.root);

    // Moving Free-Kick Wall (3 sculpted defenders)
    this.wallGroup = new THREE.Group();
    [-1.1, 0, 1.1].forEach((x) => {
      const def = createSculptedHumanoid({
        primaryColor: '#dc2626',
        secondaryColor: '#1e293b',
        accentColor: '#fbbf24',
        hasVisorHelmet: false,
        scale: 0.96,
      });
      def.root.position.set(x, 0, 0);
      this.wallGroup.add(def.root);
    });
    this.wallGroup.position.set(0, 0, 3.2);
    this.wallGroup.visible = false;
    scene.add(this.wallGroup);

    // Soccer Ball
    const isGoldenBall = this.equippedBall === 'ball_golden_curve';
    this.ballMat = new THREE.MeshPhysicalMaterial({
      map: createBallTexture(isGoldenBall),
      metalness: isGoldenBall ? 0.85 : 0.15,
      roughness: isGoldenBall ? 0.18 : 0.32,
      clearcoat: 0.75,
      clearcoatRoughness: 0.15,
    });
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(0.24, 24, 20), this.ballMat);
    this.ball.castShadow = true;
    this.ball.position.copy(this.ballPos);
    scene.add(this.ball);

    this.ballShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(0.85, 0.85),
      new THREE.MeshBasicMaterial({
        map: this.studio.contactShadowTexture,
        transparent: true,
        opacity: 0.65,
        depthWrite: false,
      }),
    );
    this.ballShadow.rotation.x = -Math.PI / 2;
    this.ballShadow.position.set(0, 0.02, this.ballPos.z);
    scene.add(this.ballShadow);

    // Subtle ground aim indicator arrow
    this.aimArrow = new THREE.Mesh(
      new THREE.ConeGeometry(0.22, 0.75, 12),
      new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.55 }),
    );
    this.aimArrow.rotation.x = -Math.PI / 2;
    this.aimArrow.position.set(0, 0.06, this.ballPos.z - 1.1);
    scene.add(this.aimArrow);

    this.bindEvents();
    this.prepareNextShot();
    this.studio.startLoop(this.onFrame);
  }

  private buildGoalFrame(scene: THREE.Scene, postColor: number) {
    const postMat = new THREE.MeshPhysicalMaterial({
      color: postColor,
      metalness: 0.8,
      roughness: 0.2,
      clearcoat: 0.7,
    });
    const leftPost = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2.55, 14), postMat);
    leftPost.position.set(-3.66, 1.275, -4.8);
    leftPost.castShadow = true;
    const rightPost = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2.55, 14), postMat);
    rightPost.position.set(3.66, 1.275, -4.8);
    rightPost.castShadow = true;
    const crossbar = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 7.48, 14), postMat);
    crossbar.rotation.z = Math.PI / 2;
    crossbar.position.set(0, 2.55, -4.8);
    crossbar.castShadow = true;
    scene.add(leftPost, rightPost, crossbar);

    // Back net frame & mesh
    const netMat = new THREE.MeshBasicMaterial({
      color: 0xe2e8f0,
      wireframe: true,
      transparent: true,
      opacity: 0.24,
    });
    const backNet = new THREE.Mesh(new THREE.PlaneGeometry(7.32, 2.55, 18, 8), netMat);
    backNet.position.set(0, 1.275, -6.2);
    const topNet = new THREE.Mesh(new THREE.PlaneGeometry(7.32, 1.4, 18, 4), netMat);
    topNet.rotation.x = Math.PI / 2;
    topNet.position.set(0, 2.55, -5.5);
    const leftNet = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 2.55, 4, 8), netMat);
    leftNet.rotation.y = Math.PI / 2;
    leftNet.position.set(-3.66, 1.275, -5.5);
    const rightNet = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 2.55, 4, 8), netMat);
    rightNet.rotation.y = Math.PI / 2;
    rightNet.position.set(3.66, 1.275, -5.5);
    scene.add(backNet, topNet, leftNet, rightNet);
  }

  private buildStadiumBowl(scene: THREE.Scene, goldDome: boolean, floodlight: boolean) {
    const tierMat = new THREE.MeshStandardMaterial({
      color: goldDome ? 0x2e1a47 : 0x1e293b,
      roughness: 0.7,
      metalness: 0.25,
    });
    const backStand = new THREE.Mesh(new THREE.CylinderGeometry(24, 19, 10, 32, 1, true, Math.PI * 0.72, Math.PI * 0.56), tierMat);
    backStand.material.side = THREE.BackSide;
    backStand.position.set(0, 4.5, -2);
    scene.add(backStand);

    const glowMat = new THREE.MeshBasicMaterial({
      color: goldDome ? 0xfbb03b : floodlight ? 0x22d3ee : 0x8b5cf6,
    });
    [-11, 11].forEach((x) => {
      const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.42, 15, 12), tierMat);
      tower.position.set(x, 7.5, -9);
      scene.add(tower);
      const lampBar = new THREE.Mesh(new THREE.CapsuleGeometry(0.45, 2.6, 8, 12), glowMat);
      lampBar.rotation.z = Math.PI / 2;
      lampBar.position.set(x, 14.8, -9);
      scene.add(lampBar);
    });

    // 3D Animated Stadium Crowd (Instanced Spectators)
    this.crowdGroup = new THREE.Group();
    const specGeo = new THREE.CapsuleGeometry(0.22, 0.38, 4, 8);
    const specMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 });
    const crowdCount = 120;
    const crowdMesh = new THREE.InstancedMesh(specGeo, specMat, crowdCount);
    const dummy = new THREE.Object3D();
    const palette = [new THREE.Color('#fbb03b'), new THREE.Color('#22d3ee'), new THREE.Color('#7c3aed'), new THREE.Color('#e2e8f0')];
    for (let i = 0; i < crowdCount; i++) {
      const row = i % 3;
      const frac = Math.floor(i / 3) / Math.floor(crowdCount / 3);
      const angle = Math.PI * (0.76 + frac * 0.48);
      const radius = 17.5 + row * 1.65;
      dummy.position.set(Math.cos(angle) * radius, 1.3 + row * 1.45, Math.sin(angle) * radius - 2);
      dummy.updateMatrix();
      crowdMesh.setMatrixAt(i, dummy.matrix);
      crowdMesh.setColorAt(i, palette[i % palette.length]);
    }
    crowdMesh.instanceMatrix.needsUpdate = true;
    if (crowdMesh.instanceColor) crowdMesh.instanceColor.needsUpdate = true;
    crowdMesh.computeBoundingSphere();
    this.crowdGroup.add(crowdMesh);
    scene.add(this.crowdGroup);
  }

  public startNewGame(mode: 'match' | 'freekick' | 'shootout') {
    soundSynth.unlock();
    this.mode = mode;
    this.matchStartMs = performance.now();
    this.score = 0;
    this.goals = 0;
    this.shotsTaken = 0;
    this.maxShots = 5;
    this.timeLeft = 90;
    this.streak = 0;
    this.coinsEarned = 0;
    this.lastOutcome = null;
    this.finished = false;
    this.paused = false;
    this.prepareNextShot();
    this.emitHud();
  }

  public setPaused(p: boolean) {
    this.paused = p;
  }

  private prepareNextShot() {
    const startX = this.mode === 'shootout' ? 0 : (Math.random() - 0.5) * 4.4;
    const startZ = this.mode === 'shootout' ? 8.5 : this.mode === 'freekick' ? 12.2 + Math.random() * 2.2 : 10.5 + Math.random() * 2.5;
    this.ballPos.set(startX, 0.24, startZ);
    this.ballVel.set(0, 0, 0);
    this.ballSpinX = 0;
    this.shotInFlight = false;
    this.shotResolved = false;
    this.resetTimer = 0;
    this.keeperDive = 0;
    this.keeperTargetX = 0;
    this.windX = this.mode === 'shootout' ? 0 : Number(((Math.random() - 0.5) * 5.2).toFixed(1));
    this.wallActive = this.mode === 'freekick' || (this.mode === 'match' && this.shotsTaken >= 1);
    this.wallGroup.visible = this.wallActive;
    this.wallX = startX * 0.45;
    this.wallGroup.position.set(this.wallX, 0, startZ - 5.2);

    this.ball.position.copy(this.ballPos);
    this.aimArrow.visible = true;
    this.aimArrow.position.set(startX, 0.06, startZ - 1.1);
    this.aimArrow.rotation.z = 0;

    // Reset bonus targets periodically
    if (this.targets.every((t) => !t.active)) {
      this.targets.forEach((t) => {
        t.active = true;
        t.mesh.visible = true;
      });
    }
  }

  private launchShot(aimX: number, power: number, curve: number) {
    if (this.shotInFlight || this.finished || this.paused) return;
    soundSynth.playKick();
    this.shotInFlight = true;
    this.shotResolved = false;
    this.aimArrow.visible = false;
    this.shotsTaken += 1;

    const isGoldenBall = this.equippedBall === 'ball_golden_curve';
    const curveMult = isGoldenBall ? 1.25 : 1.0;

    const targetZ = -4.8;
    const distZ = this.ballPos.z - targetZ;
    const speedZ = 22 + power * 10;
    const flightTime = distZ / speedZ;

    this.ballVel.set(
      (aimX - this.ballPos.x) / flightTime - curve * 3.4 * curveMult,
      2.6 + power * 3.1,
      -speedZ,
    );
    this.ballSpinX = curve * 14 * curveMult;

    // Keeper guesses slightly after kick
    this.keeperTargetX = THREE.MathUtils.clamp(aimX * 0.82 + (Math.random() - 0.5) * 1.4, -3.1, 3.1);
    this.keeperDive = Math.abs(this.keeperTargetX - this.keeperX) > 0.7 ? Math.sign(this.keeperTargetX - this.keeperX) : 0;

    this.particles.emit({ x: this.ballPos.x, y: 0.3, z: this.ballPos.z }, 0x22d3ee, 14, 4, 2);
  }

  private resolveShot(outcome: 'GOAL' | 'CORNER 2X' | 'SAVED' | 'BLOCKED' | 'MISS') {
    if (this.shotResolved) return;
    this.shotResolved = true;
    this.resetTimer = 1.45;
    this.lastOutcome = outcome;

    if (outcome === 'GOAL' || outcome === 'CORNER 2X') {
      const mult = outcome === 'CORNER 2X' ? 2 : 1;
      this.goals += 1;
      this.streak += 1;
      this.crowdJumpT = 1.6;
      const pts = (150 + this.streak * 35) * mult;
      const coins = (this.equippedBall === 'ball_golden_curve' ? 20 : 12) * mult;
      this.score += pts;
      this.coinsEarned += coins;
      soundSynth.playGoalCheer();
      this.particles.emit({ x: this.ballPos.x, y: 1.5, z: -4.8 }, 0xfbb03b, 38, 8.5, 4);
    } else {
      this.streak = 0;
      soundSynth.playBlock();
    }

    if ((this.mode === 'shootout' || this.mode === 'freekick') && this.shotsTaken >= this.maxShots) {
      this.resetTimer = 1.1;
    }
    this.emitHud();
  }

  private emitHud() {
    this.callbacks.onHudUpdate({
      mode: this.mode,
      score: this.score,
      goals: this.goals,
      shotsTaken: this.shotsTaken,
      maxShots: this.maxShots,
      timeLeft: Math.max(0, Math.ceil(this.timeLeft)),
      windX: this.windX,
      streak: this.streak,
      coinsEarned: this.coinsEarned,
      lastOutcome: this.lastOutcome,
    });
  }

  private onFrame = (dt: number, elapsed: number) => {
    this.particles.update(dt, 9.8);
    if (this.paused || this.finished) return;

    if (this.crowdGroup) {
      if (this.crowdJumpT > 0) {
        this.crowdJumpT = Math.max(0, this.crowdJumpT - dt);
        this.crowdGroup.position.y = Math.abs(Math.sin(elapsed * 14)) * 0.35;
      } else {
        this.crowdGroup.position.y = Math.sin(elapsed * 2.5) * 0.05;
      }
    }

    if (this.mode === 'match') {
      this.timeLeft -= dt;
      if (this.timeLeft <= 0) {
        this.timeLeft = 0;
        this.finished = true;
        this.emitHud();
        this.callbacks.onFinish({
          score: this.score,
          coins: this.coinsEarned,
          goals: this.goals,
          shots: this.shotsTaken,
          durationMs: Math.max(2000, Math.round(performance.now() - this.matchStartMs)),
        });
        return;
      }
    }

    // Animate Keeper & Wall
    if (!this.shotInFlight) {
      this.keeperTargetX = Math.sin(elapsed * 2.1) * 1.9;
      this.keeperX = THREE.MathUtils.damp(this.keeperX, this.keeperTargetX, 5, dt);
      this.keeper.root.position.set(this.keeperX, 0, -4.2);
      this.keeper.root.rotation.set(0, 0, 0);
      this.keeper.leftShoulder.rotation.set(-0.9, 0, -0.5);
      this.keeper.rightShoulder.rotation.set(-0.9, 0, 0.5);
    } else {
      this.keeperX = THREE.MathUtils.damp(this.keeperX, this.keeperTargetX, 7.5, dt);
      this.keeper.root.position.set(this.keeperX, Math.abs(this.keeperDive) * 0.45, -4.2);
      this.keeper.root.rotation.z = THREE.MathUtils.damp(this.keeper.root.rotation.z, -this.keeperDive * 0.95, 9, dt);
      this.keeper.leftShoulder.rotation.set(-1.7, 0, -0.4);
      this.keeper.rightShoulder.rotation.set(-1.7, 0, 0.4);
    }

    if (this.wallActive) {
      this.wallGroup.position.x = this.wallX + Math.sin(elapsed * 2.4) * 1.1;
    }

    // Ball Flight Physics
    if (this.shotInFlight) {
      this.ballVel.x += (this.ballSpinX + this.windX * 0.45) * dt;
      this.ballVel.y -= 9.8 * dt;
      this.ballPos.addScaledVector(this.ballVel, dt);
      this.ball.rotation.y += this.ballSpinX * dt * 2;
      this.ball.rotation.x -= 12 * dt;

      if (this.ballPos.y < 0.24) {
        this.ballPos.y = 0.24;
        this.ballVel.y *= -0.52;
      }

      // Wall deflection check
      if (
        !this.shotResolved &&
        this.wallActive &&
        Math.abs(this.ballPos.z - this.wallGroup.position.z) < 0.55 &&
        Math.abs(this.ballPos.x - this.wallGroup.position.x) < 1.65 &&
        this.ballPos.y < 1.95
      ) {
        this.ballVel.z *= -0.45;
        this.ballVel.x += (Math.random() - 0.5) * 4;
        this.resolveShot('BLOCKED');
      }

      // Keeper save check
      if (
        !this.shotResolved &&
        Math.abs(this.ballPos.z - -4.2) < 0.6 &&
        Math.abs(this.ballPos.x - this.keeperX) < 0.95 &&
        this.ballPos.y < 2.15
      ) {
        this.ballVel.z *= -0.5;
        this.ballVel.x += Math.sign(this.ballPos.x - this.keeperX || 1) * 4;
        this.resolveShot('SAVED');
      }

      // Goal line check
      if (!this.shotResolved && this.ballPos.z <= -4.8) {
        const insideWidth = Math.abs(this.ballPos.x) < 3.45;
        const insideHeight = this.ballPos.y < 2.42;
        if (insideWidth && insideHeight) {
          let hitCorner = false;
          for (const t of this.targets) {
            if (t.active && Math.hypot(this.ballPos.x - t.x, this.ballPos.y - t.y) < 0.82) {
              t.active = false;
              t.mesh.visible = false;
              hitCorner = true;
            }
          }
          this.resolveShot(hitCorner ? 'CORNER 2X' : 'GOAL');
          this.ballVel.multiplyScalar(0.35);
        } else {
          this.resolveShot('MISS');
        }
      }

      if (this.shotResolved) {
        this.resetTimer -= dt;
        if (this.resetTimer <= 0) {
          if ((this.mode === 'shootout' || this.mode === 'freekick') && this.shotsTaken >= this.maxShots) {
            this.finished = true;
            this.callbacks.onFinish({
              score: this.score,
              coins: this.coinsEarned,
              goals: this.goals,
              shots: this.shotsTaken,
              durationMs: Math.max(2000, Math.round(performance.now() - this.matchStartMs)),
            });
            return;
          }
          this.prepareNextShot();
        }
      }
    }

    this.ball.position.copy(this.ballPos);
    this.ballShadow.position.set(this.ballPos.x, 0.02, this.ballPos.z);
    const s = Math.max(0.35, 1 - (this.ballPos.y - 0.24) * 0.16);
    this.ballShadow.scale.setScalar(s);

    // Camera gently tracks ball flight
    const targetCamX = this.shotInFlight ? this.ballPos.x * 0.35 : this.ballPos.x * 0.25;
    const targetCamZ = this.shotInFlight ? Math.max(6.5, this.ballPos.z + 7.5) : this.ballPos.z + 6.5;
    this.studio.camera.position.x = THREE.MathUtils.damp(this.studio.camera.position.x, targetCamX, 5, dt);
    this.studio.camera.position.z = THREE.MathUtils.damp(this.studio.camera.position.z, targetCamZ, 4, dt);
    this.studio.camera.lookAt(this.ballPos.x * 0.4, 1.35, -4.5);

    if (this.mode === 'match') {
      this.emitHud();
    }
  };

  private onPointerDown = (e: PointerEvent) => {
    if (this.shotInFlight || this.paused || this.finished) return;
    this.pointerDown = true;
    this.swipePoints = [{ x: e.clientX, y: e.clientY, t: performance.now() }];
  };

  private onPointerMove = (e: PointerEvent) => {
    if (!this.pointerDown) return;
    this.swipePoints.push({ x: e.clientX, y: e.clientY, t: performance.now() });
  };

  private onPointerUp = (e: PointerEvent) => {
    if (!this.pointerDown) return;
    this.pointerDown = false;
    this.swipePoints.push({ x: e.clientX, y: e.clientY, t: performance.now() });

    const first = this.swipePoints[0];
    const last = this.swipePoints[this.swipePoints.length - 1];
    const dy = first.y - last.y;
    const dx = last.x - first.x;

    // Support both swipe-up kick & quick tap kick toward pointer X!
    if (dy > 28) {
      const mid = this.swipePoints[Math.floor(this.swipePoints.length / 2)];
      const bend = ((mid.x - (first.x + last.x) * 0.5) / Math.max(window.innerWidth, 320)) * 4.5;
      const aimX = THREE.MathUtils.clamp((dx / Math.max(window.innerWidth * 0.45, 180)) * 3.8, -3.5, 3.5);
      const power = THREE.MathUtils.clamp(dy / 260, 0.35, 1.0);
      this.launchShot(aimX, power, bend);
    } else if (Math.abs(dy) < 18 && Math.abs(dx) < 18) {
      // Tap aim: convert screen X to goal X
      const normX = (e.clientX / Math.max(window.innerWidth, 1)) * 2 - 1;
      const aimX = THREE.MathUtils.clamp(normX * 3.4, -3.3, 3.3);
      this.launchShot(aimX, 0.72, -normX * 0.45);
    }
  };

  private bindEvents() {
    const canvas = this.studio.renderer.domElement;
    canvas.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
  }

  public dispose() {
    const canvas = this.studio.renderer.domElement;
    canvas.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    this.studio.dispose();
  }
}
