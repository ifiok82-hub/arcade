import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export function detectSoftwareWebGL(): boolean {
  try {
    const probe = document.createElement('canvas').getContext('webgl2');
    if (!probe) return true;
    const ext = probe.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
    const gpu = String(probe.getParameter(param));
    probe.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export interface StudioContext {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  isSoftwareGl: boolean;
  contactShadowTexture: THREE.CanvasTexture;
  glowSpriteTexture: THREE.CanvasTexture;
  startLoop: (onFrame: (dt: number, elapsed: number) => void) => void;
  dispose: () => void;
}

export function createGlowSpriteTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.85)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  grad.addColorStop(0, 'rgba(4, 2, 14, 0.78)');
  grad.addColorStop(0.55, 'rgba(4, 2, 14, 0.32)');
  grad.addColorStop(1, 'rgba(4, 2, 14, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createStudioContext(
  container: HTMLElement,
  options: {
    fov?: number;
    bgColor: string;
    fogDensity?: number;
    onContextLost?: () => void;
  },
): StudioContext {
  const isSoftwareGl = detectSoftwareWebGL();
  const renderer = new THREE.WebGLRenderer({
    antialias: !isSoftwareGl,
    powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.18;
  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = !isSoftwareGl;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const w = container.clientWidth || window.innerWidth;
  const h = container.clientHeight || window.innerHeight;
  renderer.setSize(w, h);
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(options.bgColor);
  if (options.fogDensity && options.fogDensity > 0) {
    scene.fog = new THREE.FogExp2(options.bgColor, options.fogDensity);
  }

  const camera = new THREE.PerspectiveCamera(options.fov ?? 55, w / h, 0.1, 220);

  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();

  const contactShadowTexture = createContactShadowTexture();
  const glowSpriteTexture = createGlowSpriteTexture();

  const clock = new THREE.Clock();
  let frameId = 0;
  let disposed = false;

  const onResize = () => {
    if (disposed) return;
    const nw = container.clientWidth || window.innerWidth;
    const nh = container.clientHeight || window.innerHeight;
    camera.aspect = nw / nh;
    camera.updateProjectionMatrix();
    renderer.setSize(nw, nh);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
  };

  const onLost = (e: Event) => {
    e.preventDefault();
    cancelAnimationFrame(frameId);
    clearTimeout(frameId);
    options.onContextLost?.();
  };

  window.addEventListener('resize', onResize);
  renderer.domElement.addEventListener('webglcontextlost', onLost);

  const afterDraw = (cb: () => void) => {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        frameId = window.setTimeout(cb, 80);
      }
    };
    frameId = window.setTimeout(poll, 5);
  };

  const startLoop = (onFrame: (dt: number, elapsed: number) => void) => {
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }
    clock.start();
    const tick = () => {
      if (disposed) return;
      const dt = Math.min(clock.getDelta(), 0.05);
      onFrame(dt, clock.elapsedTime);
      renderer.render(scene, camera);
      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };
    tick();
  };

  const dispose = () => {
    disposed = true;
    cancelAnimationFrame(frameId);
    clearTimeout(frameId);
    window.removeEventListener('resize', onResize);
    renderer.domElement.removeEventListener('webglcontextlost', onLost);
    contactShadowTexture.dispose();
    glowSpriteTexture.dispose();
    scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        m.geometry?.dispose();
        if (Array.isArray(m.material)) m.material.forEach((mat) => mat.dispose());
        else m.material?.dispose();
      }
    });
    renderer.dispose();
    if (renderer.domElement.parentElement === container) {
      container.removeChild(renderer.domElement);
    }
  };

  return {
    renderer,
    scene,
    camera,
    isSoftwareGl,
    contactShadowTexture,
    glowSpriteTexture,
    startLoop,
    dispose,
  };
}

interface ActiveParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  r: number;
  g: number;
  b: number;
}

export class ParticleBurstSystem {
  public points: THREE.Points;
  private pool: ActiveParticle[] = [];
  private maxCount: number;
  private positions: Float32Array;
  private colors: Float32Array;
  private geo: THREE.BufferGeometry;

  constructor(scene: THREE.Scene, spriteTex: THREE.Texture, maxCount = 260) {
    this.maxCount = maxCount;
    this.positions = new Float32Array(maxCount * 3);
    this.colors = new Float32Array(maxCount * 3);
    for (let i = 0; i < maxCount; i++) {
      this.positions[i * 3 + 1] = -999;
      this.pool.push({ x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 1, r: 1, g: 1, b: 1 });
    }
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));

    const mat = new THREE.PointsMaterial({
      size: 0.34,
      map: spriteTex,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(this.geo, mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  public emit(
    origin: { x: number; y: number; z: number },
    colorHex: number,
    count = 16,
    speed = 5,
    upwardBias = 2.5,
  ) {
    const col = new THREE.Color(colorHex);
    let spawned = 0;
    for (let i = 0; i < this.maxCount && spawned < count; i++) {
      const p = this.pool[i];
      if (p.life <= 0) {
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.random() * Math.PI;
        const mag = speed * (0.45 + Math.random() * 0.75);
        p.x = origin.x + (Math.random() - 0.5) * 0.2;
        p.y = origin.y + (Math.random() - 0.5) * 0.2;
        p.z = origin.z + (Math.random() - 0.5) * 0.2;
        p.vx = Math.sin(phi) * Math.cos(theta) * mag;
        p.vy = Math.cos(phi) * mag * 0.65 + upwardBias;
        p.vz = Math.sin(phi) * Math.sin(theta) * mag;
        p.maxLife = 0.35 + Math.random() * 0.45;
        p.life = p.maxLife;
        p.r = col.r;
        p.g = col.g;
        p.b = col.b;
        spawned++;
      }
    }
  }

  public update(dt: number, gravity = 12) {
    let anyChanged = false;
    for (let i = 0; i < this.maxCount; i++) {
      const p = this.pool[i];
      if (p.life > 0) {
        p.life -= dt;
        if (p.life <= 0) {
          this.positions[i * 3 + 1] = -999;
        } else {
          p.vy -= gravity * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.z += p.vz * dt;
          const fade = Math.max(0, p.life / p.maxLife);
          this.positions[i * 3] = p.x;
          this.positions[i * 3 + 1] = p.y;
          this.positions[i * 3 + 2] = p.z;
          this.colors[i * 3] = p.r * fade;
          this.colors[i * 3 + 1] = p.g * fade;
          this.colors[i * 3 + 2] = p.b * fade;
        }
        anyChanged = true;
      }
    }
    if (anyChanged) {
      (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (this.geo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    }
  }
}
