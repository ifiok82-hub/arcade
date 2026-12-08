import * as THREE from 'three';
import { soundSynth } from './audio';
import { createStudioContext, ParticleBurstSystem, type StudioContext } from './core3d';
import { createSculptedHumanoid, type SculptedHumanoidRig } from './sculptedCharacter';
import type { FighterHUDState } from '../types/game';

export interface FightersCallbacks {
  onHudUpdate: (hud: FighterHUDState) => void;
  onFinish: (result: { won: boolean; score: number; coins: number; roundsWon: number; durationMs: number }) => void;
  onContextLost?: () => void;
}

export class FuryFightersEngine {
  private studio: StudioContext;
  private particles: ParticleBurstSystem;
  private callbacks: FightersCallbacks;

  private player: SculptedHumanoidRig;
  private opponent: SculptedHumanoidRig;
  private furyWave: THREE.Mesh;
  private auraColor = 0x22d3ee;
  private furyGainMult = 1.0;
  private matchStartMs = performance.now();

  private round = 1;
  private playerRoundsWon = 0;
  private opponentRoundsWon = 0;
  private roundTime = 45;
  private playerHp = 100;
  private opponentHp = 100;
  private furyMeter = 0;
  private comboCount = 0;
  private comboTimer = 0;
  private score = 0;
  private slowMoTimer = 0;
  private statusBanner: string | null = 'ROUND 1 · FIGHT!';
  private bannerTimer = 1.5;
  private paused = false;
  private finished = false;

  private playerX = -2.0;
  private opponentX = 2.0;
  private moveDir = 0;
  private playerPunchT = 0;
  private playerKickT = 0;
  private playerBlockT = 0;
  private playerFuryT = 0;
  private oppPunchT = 0;
  private oppKickT = 0;
  private oppCooldown = 1.0;
  private oppStaggerT = 0;
  private playerStaggerT = 0;
  private hudAccum = 0;

  constructor(
    container: HTMLElement,
    cosmetics: { fighter: string; weapon: string; aura: string },
    callbacks: FightersCallbacks,
  ) {
    this.callbacks = callbacks;

    const isGrandmaster = cosmetics.fighter === 'fighter_grandmaster';
    const isValkyrie = cosmetics.fighter === 'fighter_valkyrie';
    this.furyGainMult = isGrandmaster ? 1.2 : 1.0;
    this.auraColor = cosmetics.aura === 'aura_solar_flare' ? 0xfbb03b : 0x22d3ee;

    this.studio = createStudioContext(container, {
      fov: 48,
      bgColor: '#100720',
      fogDensity: 0.014,
      onContextLost: callbacks.onContextLost,
    });

    const { scene, camera } = this.studio;
    camera.position.set(0, 2.35, 8.2);
    camera.lookAt(0, 1.25, 0);

    const hemi = new THREE.HemisphereLight(0xc4b5fd, 0x1e1035, 0.75);
    scene.add(hemi);
    const key = new THREE.DirectionalLight(0xffe8c2, 1.8);
    key.position.set(6, 12, 8);
    if (!this.studio.isSoftwareGl) {
      key.castShadow = true;
      key.shadow.mapSize.set(1024, 1024);
    }
    scene.add(key);
    const rim = new THREE.DirectionalLight(this.auraColor, 1.15);
    rim.position.set(-5, 5, -6);
    scene.add(rim);

    this.particles = new ParticleBurstSystem(scene, this.studio.glowSpriteTexture, 240);
    this.buildDojoArena(scene);

    // Player Fighter
    this.player = createSculptedHumanoid({
      primaryColor: isGrandmaster ? '#d97706' : isValkyrie ? '#0891b2' : '#4b2e83',
      secondaryColor: '#0f172a',
      accentColor: cosmetics.aura === 'aura_solar_flare' ? '#fbbf24' : '#22d3ee',
      hasVisorHelmet: false,
      hasPlasmaBlades: cosmetics.weapon === 'weapon_plasma_blades',
    });
    this.player.root.position.set(this.playerX, 0, 0);
    this.player.root.rotation.y = -Math.PI / 2;
    scene.add(this.player.root);

    // Opponent Fighter
    this.opponent = createSculptedHumanoid({
      primaryColor: '#9f1239',
      secondaryColor: '#18181b',
      accentColor: '#f43f5e',
      hasVisorHelmet: false,
    });
    this.opponent.root.position.set(this.opponentX, 0, 0);
    this.opponent.root.rotation.y = Math.PI / 2;
    scene.add(this.opponent.root);

    // Special Pi Fury Shockwave Torus
    this.furyWave = new THREE.Mesh(
      new THREE.TorusGeometry(0.65, 0.14, 12, 28),
      new THREE.MeshBasicMaterial({ color: this.auraColor, transparent: true, opacity: 0.9 }),
    );
    this.furyWave.visible = false;
    scene.add(this.furyWave);

    this.bindEvents();
    soundSynth.playBell();
    this.emitHud();
    this.studio.startLoop(this.onFrame);
  }

  private buildDojoArena(scene: THREE.Scene) {
    // Octagonal martial arts dojo floor with engraved rings
    const stageMat = new THREE.MeshPhysicalMaterial({
      color: 0x1e1038,
      metalness: 0.45,
      roughness: 0.35,
      clearcoat: 0.4,
    });
    const stage = new THREE.Mesh(new THREE.CylinderGeometry(7.2, 7.8, 0.6, 8), stageMat);
    stage.position.set(0, -0.3, 0);
    stage.receiveShadow = true;
    scene.add(stage);

    const ringGlow = new THREE.Mesh(
      new THREE.TorusGeometry(4.6, 0.06, 10, 48),
      new THREE.MeshBasicMaterial({ color: 0xfbb03b }),
    );
    ringGlow.rotation.x = Math.PI / 2;
    ringGlow.position.y = 0.02;
    scene.add(ringGlow);

    // Sculpted Temple Lanterns at back corners
    [-5.5, 5.5].forEach((x) => {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.25, 3.2, 12), stageMat);
      post.position.set(x, 1.6, -3.5);
      scene.add(post);
      const orb = new THREE.Mesh(
        new THREE.SphereGeometry(0.32, 14, 12),
        new THREE.MeshBasicMaterial({ color: this.auraColor }),
      );
      orb.position.set(x, 3.35, -3.5);
      scene.add(orb);
    });
  }

  public setMove(dir: -1 | 0 | 1) {
    this.moveDir = dir;
  }

  public strike(kind: 'punch' | 'kick') {
    if (this.paused || this.finished || this.playerStaggerT > 0) return;
    if (kind === 'punch' && this.playerPunchT <= 0) {
      this.playerPunchT = 0.24;
      this.checkPlayerHit(10, 1.9, false);
    } else if (kind === 'kick' && this.playerKickT <= 0) {
      this.playerKickT = 0.36;
      this.checkPlayerHit(16, 2.25, true);
    }
  }

  public block() {
    if (this.paused || this.finished) return;
    this.playerBlockT = 0.58;
    soundSynth.playBlock();
  }

  public unleashFury() {
    if (this.paused || this.finished || this.furyMeter < 100) return;
    this.furyMeter = 0;
    this.playerFuryT = 0.9;
    this.slowMoTimer = 0.95;
    this.statusBanner = 'PI FURY UNLEASHED!';
    this.bannerTimer = 1.2;
    this.furyWave.visible = true;
    this.furyWave.position.set(this.playerX + 0.5, 1.15, 0);
    this.furyWave.rotation.y = Math.PI / 2;
    this.furyWave.scale.setScalar(1);
    soundSynth.playGoalCheer();
    this.particles.emit({ x: this.playerX, y: 1.2, z: 0 }, this.auraColor, 42, 9, 3);

    if (Math.abs(this.opponentX - this.playerX) < 4.5) {
      this.opponentHp = Math.max(0, this.opponentHp - 34);
      this.oppStaggerT = 0.65;
      this.score += 320;
      this.comboCount += 3;
      this.comboTimer = 2.0;
      if (this.opponentHp <= 0) this.endRound(true);
    }
    this.emitHud();
  }

  private checkPlayerHit(dmg: number, range: number, heavy: boolean) {
    const dist = Math.abs(this.opponentX - this.playerX);
    if (dist <= range) {
      this.opponentHp = Math.max(0, this.opponentHp - dmg);
      this.comboCount += 1;
      this.comboTimer = 1.6;
      this.furyMeter = Math.min(100, this.furyMeter + (heavy ? 24 : 16) * this.furyGainMult);
      this.score += dmg * 10 * (1 + this.comboCount * 0.15);
      this.oppStaggerT = heavy ? 0.35 : 0.18;
      this.opponentX = Math.min(4.8, this.opponentX + (heavy ? 0.48 : 0.22));
      this.particles.emit({ x: this.opponentX, y: 1.25, z: 0 }, this.auraColor, heavy ? 22 : 12, 5.5, 2);
      soundSynth.playPunch(heavy);
      if (this.opponentHp <= 0) {
        this.slowMoTimer = 0.85;
        this.endRound(true);
      }
    } else {
      soundSynth.playLaneSwitch();
    }
    this.emitHud();
  }

  private endRound(playerWon: boolean) {
    if (playerWon) this.playerRoundsWon += 1;
    else this.opponentRoundsWon += 1;

    if (this.playerRoundsWon >= 2 || this.opponentRoundsWon >= 2) {
      this.finished = true;
      const won = this.playerRoundsWon > this.opponentRoundsWon;
      this.statusBanner = won ? 'ARENA CHAMPION!' : 'DEFEATED';
      soundSynth.playBell();
      const coins = won ? 50 + Math.round(this.score / 150) : 15;
      setTimeout(() => {
        this.callbacks.onFinish({
          won,
          score: Math.round(this.score),
          coins,
          roundsWon: this.playerRoundsWon,
          durationMs: Math.max(2000, Math.round(performance.now() - this.matchStartMs)),
        });
      }, 1050);
    } else {
      this.round += 1;
      this.roundTime = 45;
      this.playerHp = 100;
      this.opponentHp = 100;
      this.playerX = -2.0;
      this.opponentX = 2.0;
      this.statusBanner = `ROUND ${this.round} · FIGHT!`;
      this.bannerTimer = 1.4;
      soundSynth.playBell();
    }
  }

  public setPaused(p: boolean) {
    this.paused = p;
  }

  private emitHud() {
    this.callbacks.onHudUpdate({
      round: this.round,
      playerRoundsWon: this.playerRoundsWon,
      opponentRoundsWon: this.opponentRoundsWon,
      roundTime: Math.max(0, Math.ceil(this.roundTime)),
      playerHp: Math.round(this.playerHp),
      opponentHp: Math.round(this.opponentHp),
      furyMeter: Math.round(this.furyMeter),
      comboCount: this.comboCount,
      slowMoActive: this.slowMoTimer > 0,
      statusBanner: this.statusBanner,
    });
  }

  private onFrame = (rawDt: number, elapsed: number) => {
    const timeScale = this.slowMoTimer > 0 ? 0.35 : 1.0;
    if (this.slowMoTimer > 0) this.slowMoTimer = Math.max(0, this.slowMoTimer - rawDt);
    const dt = rawDt * timeScale;

    this.particles.update(dt, 9);
    if (this.paused || this.finished) return;

    if (this.bannerTimer > 0) {
      this.bannerTimer -= rawDt;
      if (this.bannerTimer <= 0) this.statusBanner = null;
    }
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.comboCount = 0;
    }

    this.roundTime -= dt;
    if (this.roundTime <= 0) {
      this.endRound(this.playerHp >= this.opponentHp);
      return;
    }

    // Player movement
    this.playerX = THREE.MathUtils.clamp(this.playerX + this.moveDir * 4.4 * dt, -5.0, this.opponentX - 1.05);
    this.player.root.position.x = this.playerX;

    // Player combat pose
    if (this.playerPunchT > 0) {
      this.playerPunchT = Math.max(0, this.playerPunchT - dt);
      const ext = Math.sin((this.playerPunchT / 0.24) * Math.PI);
      this.player.rightShoulder.rotation.set(-1.55 * ext, 0, 0);
      this.player.rightElbow.rotation.set(-0.2, 0, 0);
    } else if (this.playerKickT > 0) {
      this.playerKickT = Math.max(0, this.playerKickT - dt);
      const ext = Math.sin((this.playerKickT / 0.36) * Math.PI);
      this.player.rightHip.rotation.x = -1.65 * ext;
      this.player.rightKnee.rotation.x = 0.2;
      this.player.torsoPivot.rotation.x = -0.35 * ext;
    } else if (this.playerBlockT > 0) {
      this.playerBlockT = Math.max(0, this.playerBlockT - dt);
      this.player.leftShoulder.rotation.set(-1.3, 0, 0.35);
      this.player.rightShoulder.rotation.set(-1.3, 0, -0.35);
      this.player.leftElbow.rotation.x = -1.4;
      this.player.rightElbow.rotation.x = -1.4;
    } else {
      const idle = Math.sin(elapsed * 5) * 0.08;
      this.player.rightShoulder.rotation.set(-1.0 + idle, 0, 0.12);
      this.player.leftShoulder.rotation.set(-1.0 - idle, 0, -0.12);
      this.player.leftElbow.rotation.x = -1.2;
      this.player.rightElbow.rotation.x = -1.2;
      this.player.rightHip.rotation.x = 0;
      this.player.torsoPivot.rotation.x = 0.08;
    }

    // Fury energy wave projection
    if (this.playerFuryT > 0) {
      this.playerFuryT -= dt;
      this.furyWave.position.x += 12 * dt;
      this.furyWave.scale.addScalar(dt * 2.5);
      if (this.playerFuryT <= 0) this.furyWave.visible = false;
    }

    // Opponent AI
    const dist = this.opponentX - this.playerX;
    if (this.oppStaggerT > 0) {
      this.oppStaggerT -= dt;
      this.opponent.torsoPivot.rotation.x = -0.35;
    } else {
      this.opponent.torsoPivot.rotation.x = 0.08;
      if (dist > 1.85) {
        this.opponentX -= 2.4 * dt;
      } else {
        this.oppCooldown -= dt;
        if (this.oppCooldown <= 0) {
          this.oppCooldown = 1.05 + Math.random() * 0.85;
          if (Math.random() < 0.55) this.oppPunchT = 0.28;
          else this.oppKickT = 0.36;

          if (dist < 2.2) {
            const parried = this.playerBlockT > 0.34;
            const blocked = this.playerBlockT > 0;
            if (parried) {
              this.oppStaggerT = 0.95;
              this.furyMeter = Math.min(100, this.furyMeter + 28 * this.furyGainMult);
              this.score += 120;
              this.statusBanner = 'PERFECT PARRY!';
              this.bannerTimer = 0.9;
              this.particles.emit({ x: this.playerX + 0.6, y: 1.35, z: 0 }, 0x22d3ee, 22, 6, 2);
              soundSynth.playUnlock();
            } else if (blocked) {
              this.playerHp = Math.max(0, this.playerHp - 2);
              soundSynth.playBlock();
            } else {
              this.playerHp = Math.max(0, this.playerHp - 10);
              this.playerStaggerT = 0.16;
              this.furyMeter = Math.min(100, this.furyMeter + 10);
              soundSynth.playPunch(false);
              if (this.playerHp <= 0) {
                this.endRound(false);
                return;
              }
            }
          }
        }
      }
    }

    if (this.playerStaggerT > 0) this.playerStaggerT -= dt;
    this.opponent.root.position.x = this.opponentX;

    if (this.oppPunchT > 0) {
      this.oppPunchT -= dt;
      this.opponent.leftShoulder.rotation.set(-1.55 * Math.sin((this.oppPunchT / 0.28) * Math.PI), 0, 0);
    } else if (this.oppKickT > 0) {
      this.oppKickT -= dt;
      this.opponent.leftHip.rotation.x = -1.5 * Math.sin((this.oppKickT / 0.36) * Math.PI);
    } else {
      this.opponent.leftShoulder.rotation.set(-1.05, 0, -0.12);
      this.opponent.rightShoulder.rotation.set(-1.05, 0, 0.12);
      this.opponent.leftElbow.rotation.x = -1.25;
      this.opponent.rightElbow.rotation.x = -1.25;
      this.opponent.leftHip.rotation.x = 0;
    }

    // Dynamic camera framing midpoint + slow-mo zoom
    const midX = (this.playerX + this.opponentX) * 0.5;
    const targetZ = this.slowMoTimer > 0 ? 5.6 : 7.8;
    this.studio.camera.position.x = THREE.MathUtils.damp(this.studio.camera.position.x, midX, 6, rawDt);
    this.studio.camera.position.z = THREE.MathUtils.damp(this.studio.camera.position.z, targetZ, 5, rawDt);
    this.studio.camera.lookAt(midX, 1.25, 0);

    this.hudAccum += rawDt;
    if (this.hudAccum >= 0.08) {
      this.hudAccum = 0;
      this.emitHud();
    }
  };

  private onKeyDown = (e: KeyboardEvent) => {
    if (this.paused || this.finished) return;
    if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') this.setMove(-1);
    else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') this.setMove(1);
    else if (e.key === 'j' || e.key === 'J' || e.key === ' ') this.strike('punch');
    else if (e.key === 'k' || e.key === 'K' || e.key === 'ArrowUp') this.strike('kick');
    else if (e.key === 's' || e.key === 'S' || e.key === 'ArrowDown') this.block();
    else if (e.key === 'f' || e.key === 'F') this.unleashFury();
  };

  private onKeyUp = (e: KeyboardEvent) => {
    if (['ArrowLeft', 'ArrowRight', 'a', 'A', 'd', 'D'].includes(e.key)) {
      this.setMove(0);
    }
  };

  private bindEvents() {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
  }

  public dispose() {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    this.studio.dispose();
  }
}
