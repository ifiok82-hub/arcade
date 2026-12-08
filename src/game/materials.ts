import * as THREE from 'three';

export interface ProceduralTextureSet {
  trackTexture: THREE.CanvasTexture;
  hazardTexture: THREE.CanvasTexture;
  coinFaceTexture: THREE.CanvasTexture;
  templeRuneTexture: THREE.CanvasTexture;
  contactShadowTexture: THREE.CanvasTexture;
  dispose: () => void;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  // 1. Track surface texture (3-lane cyber-temple stone + neon lane lines)
  const trackCanvas = document.createElement('canvas');
  trackCanvas.width = 512;
  trackCanvas.height = 512;
  const tCtx = trackCanvas.getContext('2d')!;
  tCtx.fillStyle = '#190D33';
  tCtx.fillRect(0, 0, 512, 512);

  // Subtle stone/circuit grid tiles
  tCtx.strokeStyle = 'rgba(139, 92, 246, 0.22)';
  tCtx.lineWidth = 2;
  for (let y = 0; y < 512; y += 64) {
    tCtx.beginPath();
    tCtx.moveTo(0, y);
    tCtx.lineTo(512, y);
    tCtx.stroke();
  }
  for (let x = 0; x <= 512; x += 128) {
    tCtx.beginPath();
    tCtx.moveTo(x, 0);
    tCtx.lineTo(x, 512);
    tCtx.stroke();
  }

  // Lane divider glowing dashed lines (at 1/3 and 2/3 width)
  const laneX1 = Math.round(512 / 3);
  const laneX2 = Math.round((512 * 2) / 3);
  tCtx.fillStyle = '#06B6D4';
  for (let y = 12; y < 512; y += 64) {
    tCtx.fillRect(laneX1 - 3, y, 6, 36);
    tCtx.fillRect(laneX2 - 3, y, 6, 36);
  }

  // Outer edge neon purple/gold trims
  tCtx.fillStyle = '#FBB03B';
  tCtx.fillRect(4, 0, 8, 512);
  tCtx.fillRect(500, 0, 8, 512);

  const trackTexture = new THREE.CanvasTexture(trackCanvas);
  trackTexture.colorSpace = THREE.SRGBColorSpace;
  trackTexture.wrapS = THREE.RepeatWrapping;
  trackTexture.wrapT = THREE.RepeatWrapping;
  trackTexture.repeat.set(1, 2);
  trackTexture.anisotropy = maxAnisotropy;

  // 2. Hazard stripe texture for barriers
  const hazCanvas = document.createElement('canvas');
  hazCanvas.width = 256;
  hazCanvas.height = 128;
  const hCtx = hazCanvas.getContext('2d')!;
  hCtx.fillStyle = '#1E1035';
  hCtx.fillRect(0, 0, 256, 128);
  hCtx.fillStyle = '#FBB03B';
  for (let i = -128; i < 384; i += 48) {
    hCtx.beginPath();
    hCtx.moveTo(i, 0);
    hCtx.lineTo(i + 24, 0);
    hCtx.lineTo(i + 72, 128);
    hCtx.lineTo(i + 48, 128);
    hCtx.closePath();
    hCtx.fill();
  }
  const hazardTexture = new THREE.CanvasTexture(hazCanvas);
  hazardTexture.colorSpace = THREE.SRGBColorSpace;
  hazardTexture.wrapS = THREE.RepeatWrapping;
  hazardTexture.wrapT = THREE.RepeatWrapping;
  hazardTexture.anisotropy = maxAnisotropy;

  // 3. Coin face texture with Pi glyph
  const coinCanvas = document.createElement('canvas');
  coinCanvas.width = 256;
  coinCanvas.height = 256;
  const cCtx = coinCanvas.getContext('2d')!;
  cCtx.fillStyle = '#3B1D6A';
  cCtx.fillRect(0, 0, 256, 256);
  cCtx.strokeStyle = '#FBB03B';
  cCtx.lineWidth = 14;
  cCtx.beginPath();
  cCtx.arc(128, 128, 108, 0, Math.PI * 2);
  cCtx.stroke();
  cCtx.fillStyle = '#FDE047';
  cCtx.font = 'bold 148px serif';
  cCtx.textAlign = 'center';
  cCtx.textBaseline = 'middle';
  cCtx.fillText('π', 128, 134);
  const coinFaceTexture = new THREE.CanvasTexture(coinCanvas);
  coinFaceTexture.colorSpace = THREE.SRGBColorSpace;
  coinFaceTexture.anisotropy = maxAnisotropy;

  // 4. Temple rune pillar texture
  const runeCanvas = document.createElement('canvas');
  runeCanvas.width = 256;
  runeCanvas.height = 512;
  const rCtx = runeCanvas.getContext('2d')!;
  rCtx.fillStyle = '#21113E';
  rCtx.fillRect(0, 0, 256, 512);
  rCtx.strokeStyle = '#593B8B';
  rCtx.lineWidth = 4;
  rCtx.strokeRect(14, 14, 228, 484);
  rCtx.fillStyle = '#06B6D4';
  for (let y = 44; y < 470; y += 72) {
    rCtx.fillRect(42, y, 172, 6);
    rCtx.fillRect(96, y + 14, 64, 14);
  }
  const templeRuneTexture = new THREE.CanvasTexture(runeCanvas);
  templeRuneTexture.colorSpace = THREE.SRGBColorSpace;
  templeRuneTexture.anisotropy = maxAnisotropy;

  // 5. Soft radial contact shadow
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 128;
  shadowCanvas.height = 128;
  const sCtx = shadowCanvas.getContext('2d')!;
  const grad = sCtx.createRadialGradient(64, 64, 6, 64, 64, 60);
  grad.addColorStop(0, 'rgba(6, 2, 18, 0.72)');
  grad.addColorStop(0.6, 'rgba(6, 2, 18, 0.28)');
  grad.addColorStop(1, 'rgba(6, 2, 18, 0)');
  sCtx.fillStyle = grad;
  sCtx.fillRect(0, 0, 128, 128);
  const contactShadowTexture = new THREE.CanvasTexture(shadowCanvas);
  contactShadowTexture.colorSpace = THREE.SRGBColorSpace;

  return {
    trackTexture,
    hazardTexture,
    coinFaceTexture,
    templeRuneTexture,
    contactShadowTexture,
    dispose: () => {
      trackTexture.dispose();
      hazardTexture.dispose();
      coinFaceTexture.dispose();
      templeRuneTexture.dispose();
      contactShadowTexture.dispose();
    },
  };
}
