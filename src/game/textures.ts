import * as THREE from 'three';
import { VehiclePatternId } from '../../shared/types.ts';

const textureCache = new Map<string, THREE.CanvasTexture>();

function finalize(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
  isColor = true
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

function hash2(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

export function getVehiclePatternTexture(
  baseColor: string,
  pattern: VehiclePatternId,
  accent = '#ffffff'
): THREE.CanvasTexture {
  const key = `pat3_${baseColor}_${pattern}_${accent}`;
  const hit = textureCache.get(key);
  if (hit) return hit;

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, 512, 512);

  // Glossy vinyl micro-gradient sheen & subtle inflated ribbing shading
  for (let x = 0; x < 512; x += 64) {
    const rib = ctx.createLinearGradient(x, 0, x + 64, 0);
    rib.addColorStop(0, 'rgba(0,0,0,0.08)');
    rib.addColorStop(0.5, 'rgba(255,255,255,0.09)');
    rib.addColorStop(1, 'rgba(0,0,0,0.08)');
    ctx.fillStyle = rib;
    ctx.fillRect(x, 0, 64, 512);
  }

  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, 'rgba(255,255,255,0.16)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.0)');
  grad.addColorStop(1, 'rgba(0,0,0,0.16)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  if (pattern === 'stripes') {
    ctx.fillStyle = accent;
    for (let x = 0; x < 512; x += 128) {
      ctx.fillRect(x, 0, 56, 512);
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.fillRect(x + 2, 0, 5, 512);
      ctx.fillStyle = accent;
    }
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    for (let x = 0; x < 512; x += 128) {
      ctx.fillRect(x - 3, 0, 3, 512);
      ctx.fillRect(x + 56, 0, 3, 512);
    }
  } else if (pattern === 'polka') {
    ctx.fillStyle = accent;
    for (let y = 40; y < 512; y += 112) {
      for (let x = 40; x < 512; x += 112) {
        const cx = x + (Math.floor(y / 112) % 2) * 56;
        ctx.beginPath();
        ctx.arc(cx, y, 30, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.4)';
        ctx.lineWidth = 4;
        ctx.stroke();
      }
    }
  } else if (pattern === 'tropical') {
    for (let i = 0; i < 24; i++) {
      const cx = hash2(i, 1) * 512;
      const cy = hash2(i, 2) * 512;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(hash2(i, 3) * Math.PI);
      ctx.fillStyle = '#15966f';
      ctx.beginPath();
      ctx.ellipse(0, 0, 58, 19, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#4be3b0';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(-50, 0);
      ctx.lineTo(50, 0);
      ctx.stroke();
      ctx.restore();
    }
    for (let i = 0; i < 11; i++) {
      const cx = hash2(i, 4) * 512;
      const cy = hash2(i, 5) * 512;
      ctx.fillStyle = '#fff9ec';
      for (let p = 0; p < 5; p++) {
        const a = (p / 5) * Math.PI * 2;
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a) * 14, cy + Math.sin(a) * 14, 10, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#ffd43b';
      ctx.beginPath();
      ctx.arc(cx, cy, 8, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (pattern === 'racing') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(184, 0, 52, 512);
    ctx.fillRect(276, 0, 52, 512);
    ctx.fillStyle = accent;
    ctx.fillRect(172, 0, 12, 512);
    ctx.fillRect(328, 0, 12, 512);
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(236, 0, 4, 512);
    ctx.fillRect(272, 0, 4, 512);
  }

  // Heat-welded vinyl seams with stitched dotted highlights
  for (const sy of [128, 256, 384]) {
    ctx.strokeStyle = sy === 256 ? 'rgba(0,0,0,0.18)' : 'rgba(0,0,0,0.08)';
    ctx.lineWidth = sy === 256 ? 6 : 3;
    ctx.beginPath();
    ctx.moveTo(0, sy);
    ctx.lineTo(512, sy);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, sy - 4);
    ctx.lineTo(512, sy - 4);
    ctx.stroke();
  }

  const tex = finalize(canvas, 2, 1, true);
  textureCache.set(key, tex);
  return tex;
}

export function getVinylBumpTexture(): THREE.CanvasTexture {
  const key = 'vinyl_bump2';
  const hit = textureCache.get(key);
  if (hit) return hit;

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 512, 512);

  for (let x = 0; x < 512; x += 64) {
    const g = ctx.createLinearGradient(x, 0, x + 64, 0);
    g.addColorStop(0, '#4f4f4f');
    g.addColorStop(0.5, '#c2c2c2');
    g.addColorStop(1, '#4f4f4f');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, 64, 512);
  }
  // Welded seam channels
  for (const sy of [128, 256, 384]) {
    ctx.fillStyle = '#2d2d2d';
    ctx.fillRect(0, sy - 4, 512, 8);
    ctx.fillStyle = '#d0d0d0';
    ctx.fillRect(0, sy + 4, 512, 3);
  }
  // Tiny micro-grain so glossy specular catches realistic vinyl skin
  for (let i = 0; i < 3200; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)';
    ctx.fillRect(hash2(i, 9) * 512, hash2(i, 19) * 512, 2, 2);
  }

  const tex = finalize(canvas, 2, 1, false);
  textureCache.set(key, tex);
  return tex;
}

export function getFurTexture(baseHex: string): THREE.CanvasTexture {
  const key = `fur3_${baseHex}`;
  const hit = textureCache.get(key);
  if (hit) return hit;

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const baseCol = new THREE.Color(baseHex);
  const darkCol = baseCol.clone().multiplyScalar(0.68).getStyle();
  const midCol = baseCol.clone().multiplyScalar(0.92).getStyle();
  const lightCol = baseCol.clone().lerp(new THREE.Color('#fff2dd'), 0.34).getStyle();

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 512, 512);

  // Soft mottled undercoat shading
  for (let i = 0; i < 95; i++) {
    const px = hash2(i, 10) * 512;
    const py = hash2(i, 11) * 512;
    const r = 20 + hash2(i, 12) * 38;
    const g = ctx.createRadialGradient(px, py, 2, px, py, r);
    g.addColorStop(0, i % 2 === 0 ? 'rgba(255,244,225,0.11)' : 'rgba(30,14,6,0.12)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(px - r, py - r, r * 2, r * 2);
  }

  // Rich directional layered plush fur strokes
  for (let i = 0; i < 5200; i++) {
    const px = hash2(i, 21) * 512;
    const py = hash2(i, 22) * 512;
    const len = 9 + hash2(i, 23) * 16;
    const sway = (hash2(i, 24) - 0.5) * 6.5;
    ctx.strokeStyle = i % 4 === 0 ? lightCol : i % 3 === 0 ? midCol : darkCol;
    ctx.globalAlpha = 0.16 + hash2(i, 25) * 0.2;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.quadraticCurveTo(px + sway * 0.65, py + len * 0.5, px + sway, py + len);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  const tex = finalize(canvas, 1, 1, true);
  textureCache.set(key, tex);
  return tex;
}

export function getFurBumpTexture(): THREE.CanvasTexture {
  const key = 'fur_bump2';
  const hit = textureCache.get(key);
  if (hit) return hit;

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#707070';
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 4200; i++) {
    const px = hash2(i, 31) * 512;
    const py = hash2(i, 32) * 512;
    ctx.strokeStyle = i % 2 === 0 ? '#c4c4c4' : '#303030';
    ctx.globalAlpha = 0.36;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px + (hash2(i, 33) - 0.5) * 4, py + 9);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  const tex = finalize(canvas, 2, 2, false);
  textureCache.set(key, tex);
  return tex;
}

export function getHawaiianShirtTexture(): THREE.CanvasTexture {
  const key = 'hawaiian_shirt3';
  const hit = textureCache.get(key);
  if (hit) return hit;

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ff4365';
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 24; i++) {
    const x = hash2(i, 41) * 256;
    const y = hash2(i, 42) * 256;
    ctx.fillStyle = '#2ec4b6';
    ctx.beginPath();
    ctx.ellipse(x + 12, y + 6, 20, 7, 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff9ec';
    for (let p = 0; p < 5; p++) {
      const a = (p / 5) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(x + Math.cos(a) * 9, y + Math.sin(a) * 9, 6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#ffb703';
    ctx.beginPath();
    ctx.arc(x, y, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = finalize(canvas, 1, 1, true);
  textureCache.set(key, tex);
  return tex;
}

export function getWoodPlankTexture(base = '#8f5932'): THREE.CanvasTexture {
  const key = `wood3_${base}`;
  const hit = textureCache.get(key);
  if (hit) return hit;

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 512, 512);

  for (let y = 0; y < 512; y += 64) {
    ctx.fillStyle = (y / 64) % 2 === 0 ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.11)';
    ctx.fillRect(0, y, 512, 60);
    ctx.fillStyle = 'rgba(0,0,0,0.38)';
    ctx.fillRect(0, y + 60, 512, 4);
    ctx.fillStyle = 'rgba(255,235,205,0.12)';
    ctx.fillRect(0, y + 2, 512, 2);
    // Iron rivet nail dots
    ctx.fillStyle = 'rgba(22,16,12,0.58)';
    for (const nx of [24, 488]) {
      ctx.beginPath();
      ctx.arc(nx, y + 16, 4, 0, Math.PI * 2);
      ctx.arc(nx, y + 46, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  for (let i = 0; i < 180; i++) {
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(0,0,0,0.11)' : 'rgba(255,230,190,0.07)';
    ctx.lineWidth = 1.6;
    const py = hash2(i, 51) * 512;
    ctx.beginPath();
    ctx.moveTo(0, py);
    ctx.bezierCurveTo(170, py + 7, 340, py - 7, 512, py);
    ctx.stroke();
  }

  const tex = finalize(canvas, 2, 2, true);
  textureCache.set(key, tex);
  return tex;
}

export function getWoodBumpTexture(): THREE.CanvasTexture {
  const key = 'wood_bump';
  const hit = textureCache.get(key);
  if (hit) return hit;

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 32) {
    ctx.fillStyle = '#252525';
    ctx.fillRect(0, y + 30, 256, 2);
    for (let i = 0; i < 18; i++) {
      ctx.strokeStyle = i % 2 === 0 ? '#a8a8a8' : '#585858';
      ctx.globalAlpha = 0.25;
      ctx.beginPath();
      ctx.moveTo(0, y + i * 1.6);
      ctx.lineTo(256, y + i * 1.6 + (hash2(i, y) - 0.5) * 4);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
  const tex = finalize(canvas, 2, 2, false);
  textureCache.set(key, tex);
  return tex;
}

export function getPalmBarkTexture(isSnowy = false): THREE.CanvasTexture {
  const key = `palm_bark_${isSnowy ? 'snow' : 'trop'}`;
  const hit = textureCache.get(key);
  if (hit) return hit;

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = isSnowy ? '#695c55' : '#8b5e36';
  ctx.fillRect(0, 0, 256, 512);

  for (let y = 0; y < 512; y += 22) {
    const g = ctx.createLinearGradient(0, y, 0, y + 22);
    g.addColorStop(0, 'rgba(30,18,8,0.42)');
    g.addColorStop(0.28, 'rgba(255,225,180,0.16)');
    g.addColorStop(1, 'rgba(30,18,8,0.22)');
    ctx.fillStyle = g;
    ctx.fillRect(0, y, 256, 22);
  }
  for (let i = 0; i < 320; i++) {
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(0,0,0,0.14)' : 'rgba(255,235,200,0.1)';
    ctx.beginPath();
    const x = hash2(i, 7) * 256;
    ctx.moveTo(x, hash2(i, 8) * 512);
    ctx.lineTo(x + (hash2(i, 12) - 0.5) * 14, hash2(i, 8) * 512 + 24);
    ctx.stroke();
  }
  if (isSnowy) {
    ctx.fillStyle = 'rgba(235,248,255,0.42)';
    for (let y = 0; y < 512; y += 44) {
      ctx.fillRect(0, y, 256, 7);
    }
  }

  const tex = finalize(canvas, 1, 2, true);
  textureCache.set(key, tex);
  return tex;
}

export function getPalmFrondTexture(isSnowy = false): THREE.CanvasTexture {
  const key = `palm_frond_${isSnowy ? 'snow' : 'trop'}`;
  const hit = textureCache.get(key);
  if (hit) return hit;

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 512);

  // Feathered individual serrated palm leaflets on BOTH sides of the central rib
  const baseGreen = isSnowy ? '#3e928f' : '#26a644';
  const tipGreen = isSnowy ? '#74c2bf' : '#58cf44';
  const darkGreen = isSnowy ? '#266664' : '#187531';

  for (let i = 0; i < 20; i++) {
    const t = i / 19; // 0 = base near trunk, 1 = tip
    const y = 490 - t * 470;
    const span = Math.sin(Math.pow(t, 0.72) * Math.PI) * 116 + 10;
    for (const side of [-1, 1]) {
      const grad = ctx.createLinearGradient(128, y, 128 + side * span, y - 24);
      grad.addColorStop(0, darkGreen);
      grad.addColorStop(0.55, baseGreen);
      grad.addColorStop(1, tipGreen);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(128, y + 6);
      ctx.quadraticCurveTo(128 + side * span * 0.6, y - 18, 128 + side * span, y - 4);
      ctx.quadraticCurveTo(128 + side * span * 0.55, y + 12, 128, y - 7);
      ctx.closePath();
      ctx.fill();
    }
  }
  // Central golden-green spine rib
  const spineGrad = ctx.createLinearGradient(0, 512, 0, 0);
  spineGrad.addColorStop(0, '#5a7a26');
  spineGrad.addColorStop(1, isSnowy ? '#bfe8eb' : '#9ee356');
  ctx.strokeStyle = spineGrad;
  ctx.lineWidth = 10;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(128, 506);
  ctx.lineTo(128, 14);
  ctx.stroke();

  if (isSnowy) {
    ctx.fillStyle = 'rgba(242, 250, 255, 0.55)';
    for (let i = 0; i < 14; i++) {
      const y = 440 - i * 28;
      ctx.beginPath();
      ctx.ellipse(128, y, 24 + (i % 3) * 16, 7, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  textureCache.set(key, tex);
  return tex;
}

export function getCheckerBannerTexture(): THREE.CanvasTexture {
  const key = 'checker_banner2';
  const hit = textureCache.get(key);
  if (hit) return hit;

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const size = 32;
  for (let y = 0; y < 128; y += size) {
    for (let x = 0; x < 512; x += size) {
      ctx.fillStyle = (x / size + y / size) % 2 === 0 ? '#ffffff' : '#0f2735';
      ctx.fillRect(x, y, size, size);
    }
  }
  ctx.fillStyle = '#ff5a5f';
  ctx.fillRect(0, 0, 512, 12);
  ctx.fillRect(0, 116, 512, 12);

  const tex = finalize(canvas, 1, 1, true);
  textureCache.set(key, tex);
  return tex;
}

export function getRampChevronTexture(): THREE.CanvasTexture {
  const key = 'ramp_chevron3';
  const hit = textureCache.get(key);
  if (hit) return hit;

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#0ea5c6');
  grad.addColorStop(1, '#083a4a');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  for (let y = -32; y < 288; y += 64) {
    ctx.fillStyle = '#ffd43b';
    ctx.beginPath();
    ctx.moveTo(22, y + 48);
    ctx.lineTo(128, y + 10);
    ctx.lineTo(234, y + 48);
    ctx.lineTo(234, y + 26);
    ctx.lineTo(128, y - 12);
    ctx.lineTo(22, y + 26);
    ctx.closePath();
    ctx.fill();
  }
  ctx.strokeStyle = '#ff6b6b';
  ctx.lineWidth = 14;
  ctx.strokeRect(0, 0, 256, 256);

  const tex = finalize(canvas, 1, 1, true);
  textureCache.set(key, tex);
  return tex;
}

export function getCurrentArrowTexture(): THREE.CanvasTexture {
  const key = 'current_arrow';
  const hit = textureCache.get(key);
  if (hit) return hit;

  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 256);

  for (let y = 0; y < 256; y += 64) {
    const grad = ctx.createLinearGradient(0, y, 0, y + 64);
    grad.addColorStop(0, 'rgba(165, 243, 252, 0.0)');
    grad.addColorStop(0.5, 'rgba(224, 247, 250, 0.95)');
    grad.addColorStop(1, 'rgba(165, 243, 252, 0.0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(16, y + 52);
    ctx.lineTo(64, y + 12);
    ctx.lineTo(112, y + 52);
    ctx.lineTo(112, y + 36);
    ctx.lineTo(64, y - 4);
    ctx.lineTo(16, y + 36);
    ctx.closePath();
    ctx.fill();
  }

  const tex = finalize(canvas, 1, 4, true);
  textureCache.set(key, tex);
  return tex;
}

export function getBeachBallTexture(): THREE.CanvasTexture {
  const key = 'beach_ball';
  const hit = textureCache.get(key);
  if (hit) return hit;

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const colors = ['#ff4d4f', '#ffffff', '#ffd43b', '#00bcd4', '#ffffff', '#ff70a6'];
  const w = 256 / colors.length;
  colors.forEach((c, idx) => {
    ctx.fillStyle = c;
    ctx.fillRect(idx * w, 0, w + 1, 128);
  });
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 256, 16);
  ctx.fillRect(0, 112, 256, 16);

  const tex = finalize(canvas, 1, 1, true);
  textureCache.set(key, tex);
  return tex;
}

export function getIslandGroundTexture(
  baseColor: string,
  detailColor: string
): THREE.CanvasTexture {
  const key = `ground3_${baseColor}_${detailColor}`;
  const hit = textureCache.get(key);
  if (hit) return hit;

  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, 1024, 1024);

  // Subtle organic tonal variation patches (no flat color look!)
  for (let i = 0; i < 65; i++) {
    const px = hash2(i, 3) * 1024;
    const py = hash2(i, 5) * 1024;
    const r = 60 + hash2(i, 7) * 140;
    const g = ctx.createRadialGradient(px, py, 8, px, py, r);
    g.addColorStop(0, i % 2 === 0 ? 'rgba(255,255,255,0.1)' : 'rgba(90,55,20,0.09)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(px - r, py - r, r * 2, r * 2);
  }

  // Sweeping wind-carved sand ripple waves
  for (let y = 0; y < 1024; y += 34) {
    ctx.strokeStyle = 'rgba(255,255,255,0.17)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    for (let x = 0; x <= 1024; x += 48) {
      const py = y + Math.sin(x * 0.016 + y * 0.04) * 9;
      if (x === 0) ctx.moveTo(x, py);
      else ctx.lineTo(x, py);
    }
    ctx.stroke();

    ctx.strokeStyle = 'rgba(0,0,0,0.075)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    for (let x = 0; x <= 1024; x += 48) {
      const py = y + 9 + Math.sin(x * 0.016 + y * 0.04) * 9;
      if (x === 0) ctx.moveTo(x, py);
      else ctx.lineTo(x, py);
    }
    ctx.stroke();
  }

  // Dense fine sand grains, quartz glints & micro shell chips
  for (let i = 0; i < 6500; i++) {
    const px = hash2(i, 61) * 1024;
    const py = hash2(i, 62) * 1024;
    const r = 1 + hash2(i, 63) * 2.8;
    ctx.fillStyle = i % 6 === 0 ? 'rgba(255,255,255,0.48)' : i % 11 === 0 ? '#ffe5c4' : detailColor;
    ctx.globalAlpha = i % 6 === 0 ? 0.36 : 0.24;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  const tex = finalize(canvas, 4, 4, true);
  textureCache.set(key, tex);
  return tex;
}

export function getSandBumpTexture(): THREE.CanvasTexture {
  const key = 'sand_bump2';
  const hit = textureCache.get(key);
  if (hit) return hit;

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 512, 512);

  for (let y = 0; y < 512; y += 24) {
    const g = ctx.createLinearGradient(0, y, 0, y + 24);
    g.addColorStop(0, '#4f4f4f');
    g.addColorStop(0.5, '#c4c4c4');
    g.addColorStop(1, '#4f4f4f');
    ctx.fillStyle = g;
    ctx.fillRect(0, y, 512, 24);
  }
  for (let i = 0; i < 3200; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#dadada' : '#3d3d3d';
    ctx.globalAlpha = 0.28;
    ctx.fillRect(hash2(i, 71) * 512, hash2(i, 72) * 512, 2, 2);
  }
  ctx.globalAlpha = 1;

  const tex = finalize(canvas, 4, 4, false);
  textureCache.set(key, tex);
  return tex;
}

export function getRockBumpTexture(): THREE.CanvasTexture {
  const key = 'rock_bump2';
  const hit = textureCache.get(key);
  if (hit) return hit;

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#757575';
  ctx.fillRect(0, 0, 512, 512);

  // Horizontal cliff strata + fractured stone relief
  for (let y = 0; y < 512; y += 36) {
    ctx.fillStyle = y % 72 === 0 ? 'rgba(220,220,220,0.22)' : 'rgba(30,30,30,0.26)';
    ctx.fillRect(0, y, 512, 16);
  }
  for (let i = 0; i < 200; i++) {
    const x = hash2(i, 81) * 512;
    const y = hash2(i, 82) * 512;
    const r = 14 + hash2(i, 83) * 34;
    ctx.fillStyle = i % 2 === 0 ? '#bababa' : '#343434';
    ctx.globalAlpha = 0.28;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  const tex = finalize(canvas, 2, 2, false);
  textureCache.set(key, tex);
  return tex;
}

export function getLavaTexture(): THREE.CanvasTexture {
  const key = 'volcano_lava';
  const hit = textureCache.get(key);
  if (hit) return hit;

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 256, 0);
  grad.addColorStop(0, '#c2410c');
  grad.addColorStop(0.5, '#fde047');
  grad.addColorStop(1, '#c2410c');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 512);

  for (let i = 0; i < 55; i++) {
    const x = hash2(i, 12) * 256;
    const y = hash2(i, 15) * 512;
    const r = 8 + hash2(i, 18) * 18;
    ctx.fillStyle = i % 3 === 0 ? '#fef08a' : '#7c2d12';
    ctx.globalAlpha = i % 3 === 0 ? 0.65 : 0.45;
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * 2.2, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  const tex = finalize(canvas, 1, 2, true);
  textureCache.set(key, tex);
  return tex;
}

export function getFootprintTexture(): THREE.CanvasTexture {
  const key = 'capy_footprint';
  const hit = textureCache.get(key);
  if (hit) return hit;

  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);
  ctx.fillStyle = 'rgba(130, 92, 48, 0.44)';
  ctx.beginPath();
  ctx.ellipse(64, 76, 20, 18, 0, 0, Math.PI * 2);
  ctx.fill();
  for (const [tx, ty] of [
    [40, 44],
    [64, 34],
    [88, 44],
  ]) {
    ctx.beginPath();
    ctx.ellipse(tx, ty, 9, 13, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  textureCache.set(key, tex);
  return tex;
}

export function getWaterfallTexture(): THREE.CanvasTexture {
  const key = 'waterfall_foam2';
  const hit = textureCache.get(key);
  if (hit) return hit;

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 256, 0);
  grad.addColorStop(0, 'rgba(165, 240, 255, 0.0)');
  grad.addColorStop(0.14, 'rgba(180, 244, 255, 0.72)');
  grad.addColorStop(0.5, 'rgba(242, 253, 255, 0.96)');
  grad.addColorStop(0.86, 'rgba(180, 244, 255, 0.72)');
  grad.addColorStop(1, 'rgba(165, 240, 255, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 512);

  for (let i = 0; i < 68; i++) {
    const x = 18 + hash2(i, 91) * 220;
    const y = hash2(i, 92) * 512;
    const h = 48 + hash2(i, 93) * 120;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.85)' : 'rgba(95,215,245,0.48)';
    ctx.fillRect(x, y, 4 + (i % 7), h);
  }
  const tex = finalize(canvas, 1, 2, true);
  textureCache.set(key, tex);
  return tex;
}

export function getWakeFoamTexture(): THREE.CanvasTexture {
  const key = 'wake_foam2';
  const hit = textureCache.get(key);
  if (hit) return hit;

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);

  // Sculpted bubbly V-shaped wake trails with inner turbulence
  for (const side of [-1, 1]) {
    const grad = ctx.createLinearGradient(128, 0, 128, 256);
    grad.addColorStop(0, 'rgba(255,255,255,0.92)');
    grad.addColorStop(0.55, 'rgba(220,250,255,0.52)');
    grad.addColorStop(1, 'rgba(220,250,255,0.0)');
    ctx.strokeStyle = grad;
    ctx.lineWidth = 22;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(128 + side * 20, 14);
    ctx.quadraticCurveTo(128 + side * 64, 128, 128 + side * 112, 248);
    ctx.stroke();

    // Inner bright foam crest line
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(128 + side * 18, 16);
    ctx.quadraticCurveTo(128 + side * 56, 120, 128 + side * 98, 238);
    ctx.stroke();
  }
  // Frothy center propeller wash
  for (let i = 0; i < 45; i++) {
    const bx = 128 + (hash2(i, 3) - 0.5) * (26 + i * 2.2);
    const by = 22 + hash2(i, 5) * 190;
    const br = 3 + hash2(i, 7) * 9;
    ctx.fillStyle = `rgba(255,255,255,${Math.max(0.08, 0.65 - by / 290)})`;
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  textureCache.set(key, tex);
  return tex;
}

export function getSoftCircleTexture(): THREE.CanvasTexture {
  const key = 'soft_circle';
  const hit = textureCache.get(key);
  if (hit) return hit;

  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 62);
  grad.addColorStop(0, 'rgba(0,0,0,0.52)');
  grad.addColorStop(0.58, 'rgba(0,0,0,0.2)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  textureCache.set(key, tex);
  return tex;
}

export function getSplashDropletTexture(): THREE.CanvasTexture {
  const key = 'splash_droplet';
  const hit = textureCache.get(key);
  if (hit) return hit;

  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(54, 48, 4, 64, 64, 58);
  grad.addColorStop(0, 'rgba(255,255,255,1.0)');
  grad.addColorStop(0.45, 'rgba(235,252,255,0.85)');
  grad.addColorStop(1, 'rgba(200,245,255,0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  textureCache.set(key, tex);
  return tex;
}
