import * as THREE from 'three';
import { soundSynth } from './audio';
import { createStudioContext, ParticleBurstSystem, type StudioContext } from './core3d';
import { createSculptedHumanoid, type SculptedHumanoidRig } from './sculptedCharacter';
import type { BoxingHUDState } from '../types/game';

export interface BoxingCallbacks {
  onHudUpdate: (hud: BoxingHUDState) => void;
  onFinish: (result: { won: boolean; ko: boolean; score: number; coins: number; durationMs: number }) => void;
  onContextLost?: () => void;
}

export class RingBoxingEngine {
  private studio: StudioContext;
  private particles: ParticleBurstSystem;
  private callbacks: BoxingCallbacks;

  private opponent: SculptedHumanoidRig;
  private playerRig: THREE.Group;
  private leftPlayerGlove: THREE.Group;
  private rightPlayerGlove: THREE.Group;

  private glovePowerMult = 1.0;
  private maxPlayerStamina = 100;
  private matchStartMs = performance.now();

  private round = 1;
  private maxRounds = 3;
  private roundTime = 35;
  private playerHp = 100;
  private playerStamina = 100;
  private opponentHp = 100;
  private opponentStamina = 100;
  private playerScore = 0;
  private opponentScore = 0;
  private comboCount = 0;
  private comboTimer = 0;
  private statusBanner: string | null = 'ROUND 1 · FIGHT!';
  private bannerTimer = 1.6;
  private paused = false;
  private finished = false;

  // Player animation state
  private leftPunchT = 0;
  private rightPunchT = 0;
  private uppercutT = 0;
  private blockTimer = 0;
  private dodgeDir = 0;
  private dodgeTimer = 0;
  private camShake = 0;

  // Opponent AI state
  private oppCooldown = 1.2;
  private oppWindup = 0;
  private oppAttackSide: 'left' | 'right' = 'right';
  private oppPunchT = 0;
  private oppStaggerT = 0;
  private oppStunT = 0;
  private oppBlocking = false;
  private oppDownT = 0;

  private pointerStartX = 0;
  private pointerStartY = 0;
  private pointerDown = false;
  private hudAccum = 0;

  constructor(
    container: HTMLElement,
    cosmetics: { gloves: string; boxer: string },
    callbacks: BoxingCallbacks,
  ) {
    this.callbacks = callbacks;

    const gloveColor =
      cosmetics.gloves === 'gloves_gold_champ'
        ? '#fbbf24'
        : cosmetics.gloves === 'gloves_crimson'
          ? '#e11d48'
          : '#38bdf8';
    this.glovePowerMult =
      cosmetics.gloves === 'gloves_gold_champ' ? 1.24 : cosmetics.gloves === 'gloves_crimson' ? 1.12 : 1.0;
    this.maxPlayerStamina = cosmetics.boxer === 'boxer_pro_titan' ? 125 : 100;
    this.playerStamina = this.maxPlayerStamina;

    this.studio = createStudioContext(container, {
      fov: 58,
      bgColor: '#0b0618',
      fogDensity: 0.015,
      onContextLost: callbacks.onContextLost,
    });

    const { scene, camera } = this.studio;
    camera.position.set(0, 2.25, 2.55);
    camera.lookAt(0, 1.55, -1.2);

    const hemi = new THREE.HemisphereLight(0xa5f3fc, 0x2e1065, 0.65);
    scene.add(hemi);

    const spot = new THREE.SpotLight(0xfff5e0, 55, 24, Math.PI / 4, 0.55, 1.4);
    spot.position.set(0, 9.5, 1.5);
    if (!this.studio.isSoftwareGl) {
      spot.castShadow = true;
      spot.shadow.mapSize.set(1024, 1024);
    }
    scene.add(spot);

    const rim = new THREE.DirectionalLight(0x22d3ee, 1.1);
    rim.position.set(-4, 4, -6);
    scene.add(rim);

    this.particles = new ParticleBurstSystem(scene, this.studio.glowSpriteTexture, 200);
    this.buildBoxingRing(scene);

    // Sculpted Opponent Boxer
    this.opponent = createSculptedHumanoid({
      primaryColor: '#be123c',
      secondaryColor: '#1e1b4b',
      accentColor: '#fbbf24',
      skinTone: '#b67d5b',
      hasVisorHelmet: false,
      hasBoxingGloves: true,
      gloveColor: '#dc2626',
      scale: 1.08,
    });
    this.opponent.root.position.set(0, 0, -0.85);
    scene.add(this.opponent.root);

    // Over-the-shoulder Player Gloves rig
    this.playerRig = new THREE.Group();
    scene.add(this.playerRig);
    const makePlayerGlove = (side: -1 | 1) => {
      const g = new THREE.Group();
      const mat = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(gloveColor),
        metalness: cosmetics.gloves === 'gloves_gold_champ' ? 0.72 : 0.2,
        roughness: 0.25,
        clearcoat: 0.85,
      });
      const sleeveMat = new THREE.MeshStandardMaterial({ color: 0x1e1035, roughness: 0.6 });
      const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.34, 8, 12), sleeveMat);
      forearm.rotation.x = Math.PI / 2;
      forearm.position.set(0, -0.05, 0.24);
      g.add(forearm);
      const fist = new THREE.Mesh(new THREE.SphereGeometry(0.145, 18, 16), mat);
      fist.scale.set(0.95, 1.1, 1.15);
      g.add(fist);
      g.position.set(side * 0.42, 1.48, 1.65);
      this.playerRig.add(g);
      return g;
    };
    this.leftPlayerGlove = makePlayerGlove(-1);
    this.rightPlayerGlove = makePlayerGlove(1);

    this.bindEvents();
    soundSynth.playBell();
    this.emitHud();
    this.studio.startLoop(this.onFrame);
  }

  private buildBoxingRing(scene: THREE.Scene) {
    const matTex = (() => {
      const c = document.createElement('canvas');
      c.width = 512;
      c.height = 512;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#1e1b4b';
      ctx.fillRect(0, 0, 512, 512);
      ctx.strokeStyle = '#fbb03b';
      ctx.lineWidth = 10;
      ctx.strokeRect(24, 24, 464, 464);
      ctx.beginPath();
      ctx.arc(256, 256, 95, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#fbb03b';
      ctx.font = 'bold 120px serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('π', 256, 260);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    })();

    const ringFloor = new THREE.Mesh(
      new THREE.BoxGeometry(7.2, 0.6, 7.2),
      new THREE.MeshStandardMaterial({ map: matTex, roughness: 0.65, metalness: 0.1 }),
    );
    ringFloor.position.set(0, -0.3, -0.3);
    ringFloor.receiveShadow = true;
    scene.add(ringFloor);

    // Corner turnbuckles & ropes
    const corners = [
      [-3.4, -3.7, 0xe11d48],
      [3.4, -3.7, 0x06b6d4],
      [-3.4, 3.1, 0x4b2e83],
      [3.4, 3.1, 0x4b2e83],
    ];
    corners.forEach(([x, z, color]) => {
      const post = new THREE.Mesh(
        new THREE.CylinderGeometry(0.14, 0.16, 1.75, 14),
        new THREE.MeshPhysicalMaterial({ color, metalness: 0.4, roughness: 0.3, clearcoat: 0.6 }),
      );
      post.position.set(x, 0.87, z);
      scene.add(post);
    });

    const ropeMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 });
    [0.6, 1.0, 1.4].forEach((y) => {
      const backRope = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 6.8, 8), ropeMat);
      backRope.rotation.z = Math.PI / 2;
      backRope.position.set(0, y, -3.7);
      const leftRope = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 6.8, 8), ropeMat);
      leftRope.rotation.x = Math.PI / 2;
      leftRope.position.set(-3.4, y, -0.3);
      const rightRope = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 6.8, 8), ropeMat);
      rightRope.rotation.x = Math.PI / 2;
      rightRope.position.set(3.4, y, -0.3);
      scene.add(backRope, leftRope, rightRope);
    });

    // Crowd silhouette amphitheater
    const crowdGeo = new THREE.SphereGeometry(0.32, 8, 8);
    const crowdMat = new THREE.MeshStandardMaterial({ color: 0x1e1633, roughness: 0.8 });
    const crowd = new THREE.InstancedMesh(crowdGeo, crowdMat, 90);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < 90; i++) {
      const angle = (i / 90) * Math.PI * 2;
      const radius = 6.5 + (i % 3) * 1.4;
      dummy.position.set(Math.cos(angle) * radius, 0.2 + (i % 3) * 0.6, Math.sin(angle) * radius - 0.5);
      dummy.updateMatrix();
      crowd.setMatrixAt(i, dummy.matrix);
    }
    crowd.instanceMatrix.needsUpdate = true;
    crowd.computeBoundingSphere();
    scene.add(crowd);
  }

  public throwPunch(type: 'left' | 'right' | 'uppercut') {
    if (this.paused || this.finished || this.oppDownT > 0) return;
    const cost = type === 'uppercut' ? 22 : 12;
    if (this.playerStamina < cost) {
      this.statusBanner = 'LOW STAMINA · BLOCK/RECOVER';
      this.bannerTimer = 0.8;
      return;
    }
    this.playerStamina = Math.max(0, this.playerStamina - cost);
    this.blockTimer = 0;

    if (type === 'left') this.leftPunchT = 0.24;
    else if (type === 'right') this.rightPunchT = 0.26;
    else this.uppercutT = 0.34;

    const isCounter = this.oppWindup > 0;
    const isStunned = this.oppStunT > 0;
    const baseDmg = type === 'uppercut' ? 19 : type === 'right' ? 12 : 9;
    const blockedByOpp = this.oppBlocking && type !== 'uppercut' && !isCounter && !isStunned;

    if (blockedByOpp) {
      soundSynth.playBlock();
      this.opponentHp = Math.max(0, this.opponentHp - baseDmg * 0.2);
      this.opponentStamina = Math.max(0, this.opponentStamina - 10);
      this.comboCount = 0;
    } else {
      const dmg = baseDmg * this.glovePowerMult * (isCounter ? 1.5 : 1.0) * (isStunned ? 1.45 : 1.0);
      this.opponentHp = Math.max(0, this.opponentHp - dmg);
      this.opponentStamina = Math.max(0, this.opponentStamina - (isCounter ? 26 : 14));
      this.comboCount += 1;
      this.comboTimer = 1.6;
      const pts = Math.round(dmg * 12 * (1 + this.comboCount * 0.1));
      this.playerScore += pts;
      this.oppStaggerT = type === 'uppercut' ? 0.45 : 0.22;
      this.camShake = type === 'uppercut' ? 0.28 : 0.14;
      this.particles.emit({ x: 0, y: 1.72, z: -0.65 }, isCounter || isStunned ? 0xfbb03b : 0x22d3ee, 18, 5, 1.5);
      soundSynth.playPunch(type === 'uppercut' || isCounter);
      if (this.opponentStamina <= 0 && this.oppStunT <= 0) {
        this.oppStunT = 2.4;
        this.opponentStamina = 100;
        this.statusBanner = 'OPPONENT STUNNED · UNLOAD!';
        this.bannerTimer = 1.5;
      } else if (isCounter) {
        this.statusBanner = 'COUNTER HIT!';
        this.bannerTimer = 0.85;
        this.oppWindup = 0;
      }
      if (this.opponentHp <= 0) {
        this.triggerKO(true);
      }
    }
    this.emitHud();
  }

  public block() {
    if (this.paused || this.finished) return;
    this.blockTimer = 0.65;
    soundSynth.playBlock();
  }

  public dodge(dir: -1 | 1) {
    if (this.paused || this.finished) return;
    this.dodgeDir = dir;
    this.dodgeTimer = 0.42;
    soundSynth.playLaneSwitch();
  }

  public useStaminaBoost() {
    if (this.paused || this.finished) return;
    this.playerStamina = this.maxPlayerStamina;
    this.playerHp = Math.min(100, this.playerHp + 25);
    this.statusBanner = 'ADRENALINE BOOST!';
    this.bannerTimer = 1.1;
    this.particles.emit({ x: 0, y: 1.5, z: 1.2 }, 0x10b981, 20, 4, 2);
    soundSynth.playUnlock();
    this.emitHud();
  }

  public setPaused(p: boolean) {
    this.paused = p;
  }

  private triggerKO(playerWon: boolean) {
    this.finished = true;
    this.oppDownT = playerWon ? 1.5 : 0;
    this.statusBanner = playerWon ? 'KNOCKOUT VICTORY!' : 'KNOCKED DOWN!';
    soundSynth.playBell();
    this.emitHud();
    const coins = playerWon ? 45 + Math.round(this.playerScore / 120) : 15;
    setTimeout(() => {
      this.callbacks.onFinish({
        won: playerWon,
        ko: true,
        score: this.playerScore,
        coins,
        durationMs: Math.max(2000, Math.round(performance.now() - this.matchStartMs)),
      });
    }, 1100);
  }

  private emitHud() {
    this.callbacks.onHudUpdate({
      round: this.round,
      maxRounds: this.maxRounds,
      roundTime: Math.max(0, Math.ceil(this.roundTime)),
      playerHp: Math.round(this.playerHp),
      playerStamina: Math.round(this.playerStamina),
      opponentHp: Math.round(this.opponentHp),
      opponentStamina: Math.round(this.opponentStamina),
      opponentStunned: this.oppStunT > 0,
      playerScore: this.playerScore,
      opponentScore: this.opponentScore,
      comboCount: this.comboCount,
      statusBanner: this.statusBanner,
    });
  }

  private onFrame = (dt: number, elapsed: number) => {
    this.particles.update(dt, 9);
    if (this.paused) return;

    if (this.oppDownT > 0) {
      this.opponent.root.rotation.x = THREE.MathUtils.damp(this.opponent.root.rotation.x, -Math.PI / 2.2, 5, dt);
      this.opponent.root.position.y = THREE.MathUtils.damp(this.opponent.root.position.y, 0.2, 5, dt);
      return;
    }

    if (this.finished) return;

    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.statusBanner = null;
    }
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.comboCount = 0;
    }

    // Round Timer
    this.roundTime -= dt;
    if (this.roundTime <= 0) {
      if (this.round < this.maxRounds) {
        this.round += 1;
        this.roundTime = 35;
        this.playerHp = Math.min(100, this.playerHp + 20);
        this.opponentHp = Math.min(100, this.opponentHp + 20);
        this.playerStamina = this.maxPlayerStamina;
        this.statusBanner = `ROUND ${this.round} · FIGHT!`;
        this.bannerTimer = 1.6;
        soundSynth.playBell();
      } else {
        this.finished = true;
        const won = this.playerScore >= this.opponentScore && this.playerHp >= this.opponentHp * 0.8;
        this.statusBanner = won ? 'DECISION VICTORY!' : 'DECISION LOSS';
        soundSynth.playBell();
        this.callbacks.onFinish({
          won,
          ko: false,
          score: this.playerScore,
          coins: won ? 35 : 15,
          durationMs: Math.max(2000, Math.round(performance.now() - this.matchStartMs)),
        });
        return;
      }
    }

    // Stamina regen
    this.playerStamina = Math.min(this.maxPlayerStamina, this.playerStamina + (this.blockTimer > 0 ? 12 : 24) * dt);

    // Player glove animations
    if (this.leftPunchT > 0) this.leftPunchT = Math.max(0, this.leftPunchT - dt);
    if (this.rightPunchT > 0) this.rightPunchT = Math.max(0, this.rightPunchT - dt);
    if (this.uppercutT > 0) this.uppercutT = Math.max(0, this.uppercutT - dt);
    if (this.blockTimer > 0) this.blockTimer = Math.max(0, this.blockTimer - dt);
    if (this.dodgeTimer > 0) this.dodgeTimer = Math.max(0, this.dodgeTimer - dt);

    const bobY = Math.sin(elapsed * 5.2) * 0.03;
    const isBlocking = this.blockTimer > 0;
    const leftExt = Math.sin((this.leftPunchT / 0.24) * Math.PI);
    const rightExt = Math.sin((this.rightPunchT / 0.26) * Math.PI);
    const upperExt = Math.sin((this.uppercutT / 0.34) * Math.PI);

    this.leftPlayerGlove.position.set(
      isBlocking ? -0.18 : -0.42 + leftExt * 0.22,
      (isBlocking ? 1.68 : 1.48 + bobY) + leftExt * 0.14,
      1.65 - leftExt * 1.15,
    );
    this.rightPlayerGlove.position.set(
      isBlocking ? 0.18 : 0.42 - (rightExt + upperExt) * 0.24,
      (isBlocking ? 1.68 : 1.48 + bobY) + upperExt * 0.45 + rightExt * 0.12,
      1.65 - Math.max(rightExt, upperExt) * 1.18,
    );

    // Sweat-sheen PBR clearcoat intensity increases as match intensity rises
    const sweatFactor = Math.min(1, (100 - this.opponentHp) / 70 + (this.round - 1) * 0.25);
    this.opponent.primaryMat.clearcoat = 0.4 + sweatFactor * 0.6;
    this.opponent.primaryMat.clearcoatRoughness = Math.max(0.08, 0.35 - sweatFactor * 0.25);

    if (this.oppStunT > 0) {
      this.oppStunT = Math.max(0, this.oppStunT - dt);
      this.opponent.root.position.x = Math.sin(elapsed * 18) * 0.08;
      this.opponent.torsoPivot.rotation.x = 0.22;
      this.opponent.headGroup.rotation.z = Math.sin(elapsed * 12) * 0.18;
    } else if (this.oppStaggerT > 0) {
      this.oppStaggerT -= dt;
      this.opponent.torsoPivot.rotation.x = -0.32;
      this.opponent.headGroup.rotation.x = -0.35;
    } else {
      this.opponent.torsoPivot.rotation.x = THREE.MathUtils.damp(this.opponent.torsoPivot.rotation.x, 0.1, 8, dt);
      this.opponent.headGroup.rotation.x = THREE.MathUtils.damp(this.opponent.headGroup.rotation.x, 0, 8, dt);
      this.opponent.headGroup.rotation.z = THREE.MathUtils.damp(this.opponent.headGroup.rotation.z, 0, 8, dt);
    }

    this.oppCooldown -= dt;
    if (this.oppStunT <= 0 && this.oppCooldown <= 0 && this.oppWindup <= 0 && this.oppPunchT <= 0) {
      if (Math.random() < 0.72) {
        this.oppWindup = 0.52;
        this.oppAttackSide = Math.random() < 0.5 ? 'left' : 'right';
        this.oppBlocking = false;
      } else {
        this.oppBlocking = true;
        this.oppCooldown = 1.0;
      }
    }

    if (this.oppStunT <= 0 && this.oppWindup > 0) {
      this.oppWindup -= dt;
      // Telegraphing pull-back
      if (this.oppAttackSide === 'left') this.opponent.leftShoulder.rotation.x = 0.45;
      else this.opponent.rightShoulder.rotation.x = 0.45;
      if (this.oppWindup <= 0) {
        this.oppPunchT = 0.28;
        const dodged = this.dodgeTimer > 0;
        const blocked = this.blockTimer > 0;
        if (dodged) {
          this.statusBanner = 'CLEAN DODGE!';
          this.bannerTimer = 0.7;
          this.playerScore += 45;
        } else if (blocked) {
          this.playerHp = Math.max(0, this.playerHp - 3);
          this.opponentScore += 20;
          soundSynth.playBlock();
        } else {
          this.playerHp = Math.max(0, this.playerHp - 13);
          this.opponentScore += 80;
          this.comboCount = 0;
          this.camShake = 0.35;
          soundSynth.playPunch(true);
          if (this.playerHp <= 0) {
            this.triggerKO(false);
            return;
          }
        }
      }
    } else if (this.oppPunchT > 0) {
      this.oppPunchT -= dt;
      const ext = Math.sin((this.oppPunchT / 0.28) * Math.PI);
      if (this.oppAttackSide === 'left') this.opponent.leftShoulder.rotation.x = -1.65 * ext;
      else this.opponent.rightShoulder.rotation.x = -1.65 * ext;
    } else if (this.oppStunT <= 0) {
      // Guard pose & weave
      this.opponent.root.position.x = Math.sin(elapsed * 2.1) * 0.28;
      this.opponent.leftShoulder.rotation.set(-1.15, 0, this.oppBlocking ? 0.35 : -0.15);
      this.opponent.leftElbow.rotation.set(-1.35, 0, 0);
      this.opponent.rightShoulder.rotation.set(-1.15, 0, this.oppBlocking ? -0.35 : 0.15);
      this.opponent.rightElbow.rotation.set(-1.35, 0, 0);
      if (this.oppCooldown <= -0.6) {
        this.oppCooldown = 0.9 + Math.random() * 0.9;
      }
    }

    // Dynamic Camera angle: dodge lean, uppercut zoom & hit shake
    if (this.camShake > 0) this.camShake = Math.max(0, this.camShake - dt * 1.8);
    const dodgeOffset = this.dodgeTimer > 0 ? this.dodgeDir * 0.52 : Math.sin(elapsed * 0.7) * 0.12;
    const punchZoom = this.uppercutT > 0 ? 2.28 : 2.55;
    const shakeX = this.camShake > 0 ? (Math.random() - 0.5) * this.camShake : 0;
    this.studio.camera.position.x = THREE.MathUtils.damp(this.studio.camera.position.x, dodgeOffset, 12, dt) + shakeX;
    this.studio.camera.position.z = THREE.MathUtils.damp(this.studio.camera.position.z, punchZoom, 8, dt);
    this.studio.camera.lookAt(0, 1.55, -0.85);

    this.hudAccum += dt;
    if (this.hudAccum >= 0.08) {
      this.hudAccum = 0;
      this.emitHud();
    }
  };

  private onKeyDown = (e: KeyboardEvent) => {
    if (this.paused || this.finished) return;
    switch (e.key) {
      case 'a':
      case 'A':
      case 'ArrowLeft':
        this.throwPunch('left');
        break;
      case 'd':
      case 'D':
      case 'ArrowRight':
        this.throwPunch('right');
        break;
      case 'w':
      case 'W':
      case 'ArrowUp':
      case ' ':
        e.preventDefault();
        this.throwPunch('uppercut');
        break;
      case 's':
      case 'S':
      case 'ArrowDown':
        this.block();
        break;
    }
  };

  private onPointerDown = (e: PointerEvent) => {
    if (this.paused || this.finished) return;
    this.pointerDown = true;
    this.pointerStartX = e.clientX;
    this.pointerStartY = e.clientY;
  };

  private onPointerUp = (e: PointerEvent) => {
    if (!this.pointerDown) return;
    this.pointerDown = false;
    const dx = e.clientX - this.pointerStartX;
    const dy = e.clientY - this.pointerStartY;
    if (Math.abs(dy) > 32 && dy < 0) {
      this.throwPunch('uppercut');
    } else if (Math.abs(dy) > 32 && dy > 0) {
      this.block();
    } else if (Math.abs(dx) > 38) {
      this.dodge(dx < 0 ? -1 : 1);
    } else {
      this.throwPunch(e.clientX < window.innerWidth * 0.5 ? 'left' : 'right');
    }
  };

  private bindEvents() {
    window.addEventListener('keydown', this.onKeyDown);
    const canvas = this.studio.renderer.domElement;
    canvas.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointerup', this.onPointerUp);
  }

  public dispose() {
    window.removeEventListener('keydown', this.onKeyDown);
    const canvas = this.studio.renderer.domElement;
    canvas.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointerup', this.onPointerUp);
    this.studio.dispose();
  }
}
