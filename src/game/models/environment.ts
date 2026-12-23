import * as THREE from 'three';
import {
  SampledTrack,
  findClosestOnTrack,
  isPointInShortcut,
  sampleTrackAt,
} from '../../../shared/trackMath.ts';
import { TrackObstacle } from '../../../shared/types.ts';
import {
  getBeachBallTexture,
  getCheckerBannerTexture,
  getCurrentArrowTexture,
  getFootprintTexture,
  getIslandGroundTexture,
  getLavaTexture,
  getPalmBarkTexture,
  getPalmFrondTexture,
  getRampChevronTexture,
  getRockBumpTexture,
  getSandBumpTexture,
  getSplashDropletTexture,
  getWaterfallTexture,
  getWoodBumpTexture,
  getWoodPlankTexture,
} from '../textures.ts';

export interface OrbInstance {
  id: number;
  x: number;
  y: number;
  z: number;
  mesh: THREE.Group;
  cooldown: number;
}

export interface ObstacleInstance {
  def: TrackObstacle;
  baseX: number;
  baseZ: number;
  rightX: number;
  rightZ: number;
  x: number;
  z: number;
  mesh: THREE.Group;
}

export interface LandmassCollider {
  id: string;
  x: number;
  z: number;
  baseRadius: number;
  maxHeight: number;
  seed: number;
  wobbleAmp: number;
  solidInnerFrac: number;
}

export interface SolidPropCollider {
  x: number;
  z: number;
  radius: number;
}

export interface TerrainQuery {
  height: number;
  onLand: boolean;
  isWall: boolean;
  nx: number;
  nz: number;
  surface: 'water' | 'wet_sand' | 'dry_sand' | 'cliff';
  landmass: LandmassCollider | null;
}

export interface BuiltEnvironment {
  group: THREE.Group;
  landmasses: LandmassCollider[];
  solidProps: SolidPropCollider[];
  waterUniforms: {
    uTime: { value: number };
    uWaveHeight: { value: number };
    uGiantInterval: { value: number };
    uGiantHeight: { value: number };
  };
  startLightMeshes: THREE.Mesh[];
  orbs: OrbInstance[];
  obstacles: ObstacleInstance[];
  currentTextures: THREE.CanvasTexture[];
  waterfallTextures: THREE.CanvasTexture[];
  palmCrowns: THREE.Group[];
  birds: Array<{ group: THREE.Group; angle: number; radius: number; height: number; speed: number; wingL: THREE.Mesh; wingR: THREE.Mesh }>;
  update: (time: number, dt: number) => void;
  setStartLights: (phase: 'off' | 'red1' | 'red2' | 'red3' | 'green') => void;
}

// Single source of truth contour function shared by BOTH 3D beach mesh generation AND physics collision!
export function getIslandContourRadius(lm: LandmassCollider, angle: number): number {
  const wobble =
    Math.sin(angle * 3 + lm.seed * 1.7) * 0.55 +
    Math.cos(angle * 5 - lm.seed * 2.3) * 0.3 +
    Math.sin(angle * 7 + lm.seed * 3.1) * 0.15;
  return lm.baseRadius * (1 + wobble * lm.wobbleAmp);
}

// Exact height of a single landmass at world (x, z), matching the rendered geometry vertex-for-vertex
export function evaluateSingleIslandHeight(
  lm: LandmassCollider,
  x: number,
  z: number
): { height: number; frac: number; nx: number; nz: number } {
  const dx = x - lm.x;
  const dz = z - lm.z;
  const dist = Math.hypot(dx, dz);
  const angle = Math.atan2(dz, dx);
  const outerR = getIslandContourRadius(lm, angle);
  const frac = dist / Math.max(0.001, outerR);
  const nx = dist > 0.001 ? dx / dist : 1;
  const nz = dist > 0.001 ? dz / dist : 0;

  if (frac >= 1.18) {
    return { height: -2.2, frac, nx, nz };
  }
  if (frac >= 1.0) {
    const u = (frac - 1.0) / 0.18;
    return { height: -2.2 * u * u, frac, nx, nz };
  }
  const shoreT = 1.0 - frac;
  const h = lm.maxHeight * Math.pow(shoreT, 0.72) * (0.68 + 0.32 * Math.sin(shoreT * Math.PI * 0.5));
  return { height: h, frac, nx, nz };
}

export function evaluateTerrainAt(
  landmasses: LandmassCollider[],
  x: number,
  z: number
): TerrainQuery {
  let bestHeight = -2.2;
  let bestFrac = 2;
  let bestNx = 0;
  let bestNz = 0;
  let bestLm: LandmassCollider | null = null;

  for (let i = 0; i < landmasses.length; i++) {
    const lm = landmasses[i];
    const quickDistSq = (x - lm.x) * (x - lm.x) + (z - lm.z) * (z - lm.z);
    const maxR = lm.baseRadius * (1 + lm.wobbleAmp) * 1.2;
    if (quickDistSq > maxR * maxR) continue;
    const res = evaluateSingleIslandHeight(lm, x, z);
    if (res.height > bestHeight) {
      bestHeight = res.height;
      bestFrac = res.frac;
      bestNx = res.nx;
      bestNz = res.nz;
      bestLm = lm;
    }
  }

  if (!bestLm || bestHeight <= 0.05) {
    return { height: bestHeight, onLand: false, isWall: false, nx: bestNx, nz: bestNz, surface: 'water', landmass: bestLm };
  }
  const isWall = bestFrac <= bestLm.solidInnerFrac;
  const surface =
    bestHeight < 0.75 ? 'wet_sand' : bestFrac <= bestLm.solidInnerFrac ? 'cliff' : 'dry_sand';
  return { height: bestHeight, onLand: true, isWall, nx: bestNx, nz: bestNz, surface, landmass: bestLm };
}

function minDistanceToTrackAndShortcuts(track: SampledTrack, x: number, z: number): number {
  const closest = findClosestOnTrack(track, x, z);
  let minD = Math.sqrt(closest.distSq) - track.def.trackWidth * 0.5;
  for (const sc of track.def.shortcuts) {
    const pts = sc.controlPoints;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const abx = b.x - a.x;
      const abz = b.z - a.z;
      const lenSq = abx * abx + abz * abz || 1;
      const u = Math.max(0, Math.min(1, ((x - a.x) * abx + (z - a.z) * abz) / lenSq));
      const d = Math.hypot(x - (a.x + abx * u), z - (a.z + abz * u)) - sc.width * 0.55;
      if (d < minD) minD = d;
    }
  }
  return minD;
}

function buildSculptedIslandMesh(
  lm: LandmassCollider,
  sandTex: THREE.CanvasTexture,
  sandBump: THREE.CanvasTexture,
  wetSandHex: string,
  drySandHex: string,
  topBiomeHex: string
): THREE.Mesh {
  const radialSegs = 48;
  const ringSegs = 14;
  const positions: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const cWet = new THREE.Color(wetSandHex);
  const cDry = new THREE.Color(drySandHex);
  const cTop = new THREE.Color(topBiomeHex);
  const cWarm = cDry.clone().offsetHSL(0.01, 0.08, 0.03);
  const cTmp = new THREE.Color();

  for (let ri = 0; ri <= ringSegs; ri++) {
    const frac = (ri / ringSegs) * 1.18;
    for (let ai = 0; ai <= radialSegs; ai++) {
      const angle = (ai / radialSegs) * Math.PI * 2;
      const outerR = getIslandContourRadius(lm, angle);
      const r = frac * outerR;
      const lx = Math.cos(angle) * r;
      const lz = Math.sin(angle) * r;
      const wx = lm.x + lx;
      const wz = lm.z + lz;
      const { height } = evaluateSingleIslandHeight(lm, wx, wz);

      positions.push(lx, height, lz);
      uvs.push(lx * 0.04, lz * 0.04);

      if (height < 0.78) {
        cTmp.copy(cWet).lerp(cDry, Math.max(0, height / 0.78));
      } else if (frac > 0.5) {
        const patch = Math.sin(angle * 4 + lm.seed) * 0.5 + 0.5;
        cTmp.copy(cDry).lerp(cWarm, patch * 0.35);
      } else {
        cTmp.copy(cDry).lerp(cTop, Math.min(1, (0.5 - frac) / 0.25));
      }
      colors.push(cTmp.r, cTmp.g, cTmp.b);
    }
  }

  const stride = radialSegs + 1;
  for (let ri = 0; ri < ringSegs; ri++) {
    for (let ai = 0; ai < radialSegs; ai++) {
      const a = ri * stride + ai;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    map: sandTex,
    bumpMap: sandBump,
    bumpScale: 0.38,
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.01,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(lm.x, 0, lm.z);
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  return mesh;
}

function createSkyDome(topColor: string, horizonColor: string, sunColor: string, sunDir: THREE.Vector3, isAurora: boolean): THREE.Mesh {
  const geo = new THREE.SphereGeometry(680, 32, 20);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uTop: { value: new THREE.Color(topColor) },
      uHorizon: { value: new THREE.Color(horizonColor) },
      uSunColor: { value: new THREE.Color(sunColor) },
      uSunDir: { value: sunDir.clone().normalize() },
      uTime: { value: 0 },
      uAurora: { value: isAurora ? 1.0 : 0.0 },
    },
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uTop;
      uniform vec3 uHorizon;
      uniform vec3 uSunColor;
      uniform vec3 uSunDir;
      uniform float uTime;
      uniform float uAurora;
      varying vec3 vWorldDir;
      void main() {
        float h = clamp(vWorldDir.y, 0.0, 1.0);
        vec3 col = mix(uHorizon, uTop, pow(h, 0.52));

        // Subtle atmospheric horizon scattering band (balanced, never blown out)
        float band = pow(1.0 - h, 4.5);
        col = mix(col, uHorizon * 0.96 + uSunColor * 0.06, band * 0.55);

        // Soft restrained sun corona & crisp disc
        float sDot = max(dot(vWorldDir, uSunDir), 0.0);
        float haloBroad = pow(sDot, 10.0) * 0.18;
        float haloTight = pow(sDot, 110.0) * 0.36;
        float disc = smoothstep(0.9968, 0.9985, sDot) * 0.72;
        col += uSunColor * (haloBroad + haloTight + disc);

        // Subtle wispy sky clouds baked smoothly into upper dome
        if (vWorldDir.y > 0.04) {
          vec2 cuv = vWorldDir.xz / (vWorldDir.y + 0.35);
          float cl = sin(cuv.x * 1.7 + uTime * 0.02) * cos(cuv.y * 1.4 - uTime * 0.015);
          cl += sin((cuv.x + cuv.y) * 2.9 + uTime * 0.03) * 0.5;
          float cloudMask = smoothstep(0.45, 1.15, cl) * smoothstep(0.04, 0.25, h) * (1.0 - smoothstep(0.65, 0.95, h));
          col = mix(col, mix(vec3(0.84, 0.86, 0.89), uSunColor, 0.24), cloudMask * 0.2);
        }

        // Restrained Arctic Aurora ribbon on Frozen Lagoon
        if (uAurora > 0.5 && h > 0.16 && h < 0.72) {
          float wave = sin(vWorldDir.x * 7.5 + uTime * 0.35) * 0.08 + cos(vWorldDir.z * 6.0 - uTime * 0.25) * 0.06;
          float ribbon = exp(-pow((h - 0.42 - wave) * 11.0, 2.0));
          vec3 aurCol = mix(vec3(0.16, 0.68, 0.56), vec3(0.32, 0.44, 0.78), sin(vWorldDir.x * 4.0 + uTime * 0.5) * 0.5 + 0.5);
          col += aurCol * ribbon * 0.26;
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  return new THREE.Mesh(geo, mat);
}

// Curved feathered palm frond geometry (zero boxy/conical look!)
function buildArchedFrondGeo(length: number, width: number, droop: number): THREE.BufferGeometry {
  const segs = 6;
  const geo = new THREE.PlaneGeometry(width, length, 2, segs);
  geo.translate(0, length * 0.5, 0);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const t = y / length;
    // Arch upward slightly near base then droop gracefully downward
    const archY = Math.sin(t * Math.PI * 0.85) * length * 0.18 - t * t * droop * length;
    const zPos = y * 0.92;
    // Gentle V-fold along center rib for realistic 3D lighting
    const vFold = Math.abs(x) * 0.22;
    pos.setXYZ(i, x, archY + vFold, zPos);
  }
  geo.computeVertexNormals();
  return geo;
}

function createDetailedPalmTree(
  isSnowy: boolean,
  trunkMat: THREE.MeshStandardMaterial,
  frondMat: THREE.MeshStandardMaterial,
  frondGeoOuter: THREE.BufferGeometry,
  frondGeoInner: THREE.BufferGeometry
): { tree: THREE.Group; crown: THREE.Group } {
  const tree = new THREE.Group();

  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.55, 3.0, 0.2),
    new THREE.Vector3(1.35, 6.4, 0.35),
    new THREE.Vector3(1.75, 9.6, 0.2),
  ]);
  const trunk = new THREE.Mesh(new THREE.TubeGeometry(curve, 14, 0.36, 9, false), trunkMat);
  trunk.castShadow = true;
  trunk.receiveShadow = true;
  tree.add(trunk);

  const crown = new THREE.Group();
  crown.position.set(1.75, 9.6, 0.2);
  tree.add(crown);

  // Outer sweeping feathered fronds + inner sunlit canopy crown
  for (let i = 0; i < 7; i++) {
    const f = new THREE.Mesh(frondGeoOuter, frondMat);
    f.rotation.y = (i / 7) * Math.PI * 2;
    f.rotation.x = 0.28 + (i % 2) * 0.12;
    f.castShadow = true;
    crown.add(f);
  }
  for (let i = 0; i < 5; i++) {
    const f = new THREE.Mesh(frondGeoInner, frondMat);
    f.rotation.y = (i / 5) * Math.PI * 2 + 0.35;
    f.rotation.x = -0.22;
    f.castShadow = true;
    crown.add(f);
  }

  // Textured fibrous crownshaft collar directly beneath the fronds
  const shaft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.48, 0.34, 1.15, 10),
    trunkMat
  );
  shaft.position.y = -0.35;
  crown.add(shaft);

  if (isSnowy) {
    const cap = new THREE.Mesh(
      new THREE.SphereGeometry(1.15, 10, 8),
      new THREE.MeshStandardMaterial({ color: '#c8dce8', roughness: 0.92 })
    );
    cap.scale.set(1.3, 0.45, 1.3);
    cap.position.y = 0.48;
    crown.add(cap);
  } else {
    const cocoMat = new THREE.MeshStandardMaterial({ color: '#452a14', roughness: 0.88 });
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const coco = new THREE.Mesh(new THREE.SphereGeometry(0.32, 8, 8), cocoMat);
      coco.position.set(Math.cos(a) * 0.46, -0.36, Math.sin(a) * 0.46);
      crown.add(coco);
    }
  }
  return { tree, crown };
}

function createTikiHut(): THREE.Group {
  const g = new THREE.Group();
  const woodMat = new THREE.MeshStandardMaterial({
    map: getWoodPlankTexture('#8c5830'),
    bumpMap: getWoodBumpTexture(),
    bumpScale: 0.08,
    roughness: 0.85,
  });
  const thatchMat = new THREE.MeshStandardMaterial({ color: '#d8b468', roughness: 0.96 });
  const deck = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.65, 6.2), woodMat);
  deck.position.y = 2.1;
  deck.castShadow = true;
  deck.receiveShadow = true;
  g.add(deck);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 6.4, 8), woodMat);
      post.position.set(sx * 3.0, 2.8, sz * 2.5);
      post.castShadow = true;
      g.add(post);
    }
  }
  const roof = new THREE.Mesh(new THREE.ConeGeometry(6.2, 4.2, 8), thatchMat);
  roof.position.y = 7.4;
  roof.rotation.y = Math.PI * 0.125;
  roof.castShadow = true;
  g.add(roof);
  const lantern = new THREE.Mesh(
    new THREE.SphereGeometry(0.38, 10, 10),
    new THREE.MeshBasicMaterial({ color: '#fde047' })
  );
  lantern.position.set(0, 4.7, 2.4);
  g.add(lantern);
  return g;
}

function createBeachUmbrella(color: string): THREE.Group {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, 0.12, 4.4, 8),
    new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.45 })
  );
  pole.position.y = 2.1;
  pole.rotation.z = 0.12;
  g.add(pole);
  const top = new THREE.Mesh(
    new THREE.ConeGeometry(2.6, 1.0, 10),
    new THREE.MeshStandardMaterial({ color, roughness: 0.55 })
  );
  top.position.set(-0.24, 4.1, 0);
  top.rotation.z = 0.12;
  top.castShadow = true;
  g.add(top);
  return g;
}

function createSeaCaveArch(mat: THREE.MeshStandardMaterial, glowColor: string): THREE.Group {
  const g = new THREE.Group();
  const arch = new THREE.Mesh(new THREE.TorusGeometry(6.2, 2.5, 10, 18, Math.PI), mat);
  arch.castShadow = true;
  arch.receiveShadow = true;
  g.add(arch);
  const recess = new THREE.Mesh(
    new THREE.CircleGeometry(4.4, 14, 0, Math.PI),
    new THREE.MeshBasicMaterial({ color: '#0c1620', side: THREE.DoubleSide })
  );
  recess.position.z = -1.2;
  g.add(recess);
  const lantern = new THREE.Mesh(
    new THREE.SphereGeometry(0.65, 10, 10),
    new THREE.MeshBasicMaterial({ color: glowColor })
  );
  lantern.position.set(0, 2.1, -0.5);
  g.add(lantern);
  return g;
}

function createSailboat(sailColor: string): THREE.Group {
  const g = new THREE.Group();
  const hullMat = new THREE.MeshStandardMaterial({
    map: getWoodPlankTexture('#7d4f2a'),
    roughness: 0.65,
  });
  const hull = new THREE.Mesh(new THREE.BoxGeometry(4.2, 1.8, 10.5), hullMat);
  hull.position.y = 0.6;
  g.add(hull);
  const bow = new THREE.Mesh(new THREE.ConeGeometry(2.4, 4.0, 4), hullMat);
  bow.rotation.x = Math.PI * 0.5;
  bow.rotation.y = Math.PI * 0.25;
  bow.scale.set(1.2, 1, 0.55);
  bow.position.set(0, 0.7, 6.6);
  g.add(bow);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 13, 8), hullMat);
  mast.position.set(0, 7.0, 0.5);
  g.add(mast);
  const sailShape = new THREE.Shape();
  sailShape.moveTo(0, 0);
  sailShape.lineTo(0, 10.5);
  sailShape.quadraticCurveTo(3.2, 5.2, 5.6, 0.6);
  sailShape.closePath();
  const sail = new THREE.Mesh(
    new THREE.ShapeGeometry(sailShape),
    new THREE.MeshStandardMaterial({ color: sailColor, side: THREE.DoubleSide, roughness: 0.72 })
  );
  sail.position.set(0.2, 2.2, 0.5);
  sail.rotation.y = Math.PI * 0.5;
  g.add(sail);
  return g;
}

function createHotAirBalloon(colorA: string, colorB: string): THREE.Group {
  const g = new THREE.Group();
  const env = new THREE.Mesh(
    new THREE.SphereGeometry(6.8, 18, 14),
    new THREE.MeshStandardMaterial({ color: colorA, roughness: 0.72 })
  );
  env.scale.set(1, 1.18, 1);
  g.add(env);
  const band = new THREE.Mesh(
    new THREE.TorusGeometry(6.75, 0.65, 8, 22),
    new THREE.MeshStandardMaterial({ color: colorB, roughness: 0.68 })
  );
  band.rotation.x = Math.PI * 0.5;
  g.add(band);
  const basket = new THREE.Mesh(
    new THREE.BoxGeometry(2.8, 2.2, 2.8),
    new THREE.MeshStandardMaterial({ color: '#8f5a30', roughness: 0.9 })
  );
  basket.position.y = -10.5;
  g.add(basket);
  return g;
}

function createLighthouse(): { group: THREE.Group; beamPivot: THREE.Group } {
  const g = new THREE.Group();
  const tower = new THREE.Mesh(
    new THREE.CylinderGeometry(2.2, 3.6, 22, 16),
    new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.62 })
  );
  tower.position.y = 11;
  tower.castShadow = true;
  g.add(tower);
  const stripeMat = new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.62 });
  for (const hy of [6.5, 14.5]) {
    const s = new THREE.Mesh(new THREE.CylinderGeometry(2.9 - hy * 0.04, 3.1 - hy * 0.04, 3.2, 16), stripeMat);
    s.position.y = hy;
    g.add(s);
  }
  const roof = new THREE.Mesh(new THREE.ConeGeometry(2.8, 3.4, 14), stripeMat);
  roof.position.y = 25.5;
  g.add(roof);
  const lamp = new THREE.Mesh(
    new THREE.CylinderGeometry(1.4, 1.4, 2.4, 12),
    new THREE.MeshBasicMaterial({ color: '#fef08a' })
  );
  lamp.position.y = 23.0;
  g.add(lamp);

  const beamPivot = new THREE.Group();
  beamPivot.position.y = 23.0;
  const beam = new THREE.Mesh(
    new THREE.ConeGeometry(9.5, 48, 14, 1, true),
    new THREE.MeshBasicMaterial({ color: '#fef08a', transparent: true, opacity: 0.14, depthWrite: false, side: THREE.DoubleSide })
  );
  beam.rotation.z = -Math.PI * 0.5;
  beam.position.x = 24;
  beamPivot.add(beam);
  g.add(beamPivot);
  return { group: g, beamPivot };
}

function createTropicalFlowerBush(accent: string): THREE.Group {
  const g = new THREE.Group();
  const leafMat = new THREE.MeshStandardMaterial({ color: '#228b3b', roughness: 0.72 });
  const flowerMat = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.42 });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.58, 1.7, 5), leafMat);
    leaf.position.set(Math.cos(a) * 0.48, 0.56, Math.sin(a) * 0.48);
    leaf.rotation.z = Math.cos(a) * -0.58;
    leaf.rotation.x = Math.sin(a) * 0.58;
    g.add(leaf);
  }
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    const bloom = new THREE.Mesh(new THREE.SphereGeometry(0.25, 8, 6), flowerMat);
    bloom.scale.set(1.25, 0.55, 1.25);
    bloom.position.set(Math.cos(a) * 0.56, 0.98 + (i % 2) * 0.14, Math.sin(a) * 0.56);
    g.add(bloom);
  }
  return g;
}

function createStarfish(color: string): THREE.Group {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.62 });
  for (let i = 0; i < 5; i++) {
    const arm = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.68, 5), mat);
    arm.rotation.z = -Math.PI * 0.5;
    arm.position.set(Math.cos((i / 5) * Math.PI * 2) * 0.25, 0.08, Math.sin((i / 5) * Math.PI * 2) * 0.25);
    arm.rotation.y = -(i / 5) * Math.PI * 2;
    g.add(arm);
  }
  return g;
}

function createGiantRubberDuckObstacle(): THREE.Group {
  const g = new THREE.Group();
  const yMat = new THREE.MeshPhysicalMaterial({ color: '#ffd43b', roughness: 0.12, clearcoat: 1.0 });
  const oMat = new THREE.MeshStandardMaterial({ color: '#ff8a00', roughness: 0.26 });
  const dMat = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.12 });

  const body = new THREE.Mesh(new THREE.SphereGeometry(2.4, 24, 16), yMat);
  body.scale.set(1, 0.72, 1.25);
  body.position.y = 0.8;
  body.castShadow = true;
  g.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(1.36, 18, 16), yMat);
  head.position.set(0, 2.75, 1.4);
  head.castShadow = true;
  g.add(head);
  const beak = new THREE.Mesh(new THREE.SphereGeometry(0.76, 12, 8), oMat);
  beak.scale.set(1.0, 0.45, 1.25);
  beak.position.set(0, 2.55, 2.65);
  g.add(beak);
  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), dMat);
    eye.position.set(sx * 0.62, 3.05, 2.48);
    g.add(eye);
  }
  return g;
}

function createObstacleMesh(kind: TrackObstacle['kind'], radius: number): THREE.Group {
  const g = new THREE.Group();
  if (kind === 'beach_ball') {
    const ball = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 24, 18),
      new THREE.MeshPhysicalMaterial({ map: getBeachBallTexture(), roughness: 0.12, clearcoat: 1.0 })
    );
    ball.position.y = radius * 0.72;
    ball.castShadow = true;
    g.add(ball);
  } else if (kind === 'buoy') {
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.8, radius * 0.95, 1.2, 16),
      new THREE.MeshPhysicalMaterial({ color: '#ff4d4f', roughness: 0.25, clearcoat: 0.7 })
    );
    base.position.y = 0.5;
    base.castShadow = true;
    g.add(base);
    const tower = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.28, radius * 0.5, 2.2, 12),
      new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.28 })
    );
    tower.position.y = 1.9;
    g.add(tower);
    const light = new THREE.Mesh(
      new THREE.SphereGeometry(0.4, 10, 10),
      new THREE.MeshBasicMaterial({ color: '#fde047' })
    );
    light.position.y = 3.2;
    g.add(light);
  } else if (kind === 'barrel') {
    const wood = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.72, radius * 0.68, 2.6, 14),
      new THREE.MeshStandardMaterial({ map: getWoodPlankTexture('#8c5327'), bumpMap: getWoodBumpTexture(), bumpScale: 0.06, roughness: 0.7 })
    );
    wood.position.y = 1.05;
    wood.castShadow = true;
    g.add(wood);
    const hoopMat = new THREE.MeshStandardMaterial({ color: '#334155', metalness: 0.84, roughness: 0.24 });
    for (const hy of [0.5, 1.6]) {
      const hoop = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.73, 0.1, 8, 18), hoopMat);
      hoop.rotation.x = Math.PI * 0.5;
      hoop.position.y = hy;
      g.add(hoop);
    }
  } else if (kind === 'log') {
    const log = new THREE.Mesh(
      new THREE.CylinderGeometry(0.85, 0.92, radius * 2.5, 12),
      new THREE.MeshStandardMaterial({ color: '#6b4226', roughness: 0.88 })
    );
    log.rotation.z = Math.PI * 0.5;
    log.position.y = 0.55;
    log.castShadow = true;
    g.add(log);
    const moss = new THREE.Mesh(
      new THREE.BoxGeometry(radius * 1.2, 0.25, 0.9),
      new THREE.MeshStandardMaterial({ color: '#2f9e44', roughness: 0.92 })
    );
    moss.position.y = 1.32;
    g.add(moss);
  } else if (kind === 'giant_duck') {
    return createGiantRubberDuckObstacle();
  } else if (kind === 'moving_platform') {
    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(radius * 2.0, 0.95, 4.2),
      new THREE.MeshStandardMaterial({ map: getWoodPlankTexture('#b07d4f'), bumpMap: getWoodBumpTexture(), bumpScale: 0.06, roughness: 0.65 })
    );
    deck.position.y = 0.5;
    deck.castShadow = true;
    g.add(deck);
    const bumper = new THREE.Mesh(
      new THREE.BoxGeometry(radius * 2.1, 0.4, 4.35),
      new THREE.MeshStandardMaterial({ color: '#ff6b6b', roughness: 0.34 })
    );
    bumper.position.y = 0.95;
    g.add(bumper);
    const post = new THREE.Mesh(
      new THREE.CylinderGeometry(0.12, 0.14, 1.8, 8),
      new THREE.MeshStandardMaterial({ color: '#334155', metalness: 0.58 })
    );
    post.position.y = 1.8;
    g.add(post);
    const lamp = new THREE.Mesh(
      new THREE.SphereGeometry(0.32, 10, 10),
      new THREE.MeshBasicMaterial({ color: '#fde047' })
    );
    lamp.position.y = 2.85;
    g.add(lamp);
  }
  return g;
}

export function buildTrackEnvironment(
  track: SampledTrack,
  graphicsQuality: 'low' | 'medium' | 'high' = 'high'
): BuiltEnvironment {
  const def = track.def;
  const group = new THREE.Group();
  const landmasses: LandmassCollider[] = [];
  const solidProps: SolidPropCollider[] = [];
  const palmCrowns: THREE.Group[] = [];
  const waterfallTextures: THREE.CanvasTexture[] = [];
  const lavaTextures: THREE.CanvasTexture[] = [];
  const mistRings: THREE.Mesh[] = [];
  const smokePuffs: Array<{ mesh: THREE.Mesh; baseY: number; phase: number }> = [];
  const sailboats: Array<{ group: THREE.Group; angle: number; radius: number; speed: number }> = [];
  const balloons: Array<{ group: THREE.Group; baseY: number; phase: number; radius: number; angle: number }> = [];
  let lighthouseBeam: THREE.Group | null = null;
  let lavaLight: THREE.PointLight | null = null;

  // Match sky dome & ocean sun direction identically across every biome
  const sunDir = def.id === 'sunset_shore'
    ? new THREE.Vector3(-0.55, 0.28, -0.78).normalize()
    : def.hasVolcano
      ? new THREE.Vector3(-0.42, 0.36, -0.82).normalize()
      : new THREE.Vector3(-0.48, 0.58, -0.66).normalize();

  const skyDome = createSkyDome(def.skyTopColor, def.skyHorizonColor, def.sunColor, sunDir, def.hasIce);
  const skyUniforms = (skyDome.material as THREE.ShaderMaterial).uniforms;
  group.add(skyDome);

  // Natural 3D low-horizon clouds framing the vista (softly shaded, not glowing white)
  const cloudMat = new THREE.MeshStandardMaterial({
    color: def.hasVolcano ? '#9e7a72' : def.id === 'sunset_shore' ? '#d4c3b4' : def.hasIce ? '#b8ccd9' : '#c8d4db',
    roughness: 0.98,
    metalness: 0,
  });
  for (let i = 0; i < 16; i++) {
    const cloud = new THREE.Group();
    const angle = (i / 16) * Math.PI * 2;
    const dist = 285 + (i % 3) * 80;
    cloud.position.set(110 + Math.cos(angle) * dist, 78 + (i % 4) * 19, Math.sin(angle) * dist);
    for (let p = 0; p < 5; p++) {
      const puff = new THREE.Mesh(new THREE.SphereGeometry(11 + (p === 2 ? 8 : 0), 10, 8), cloudMat);
      puff.scale.set(1.6, 0.62, 1.0);
      puff.position.set((p - 2) * 12.5, p === 2 ? 4.5 : 0, (p % 2) * 3.5);
      cloud.add(puff);
    }
    group.add(cloud);
  }

  // ===== PLACE LANDMASSES WITH GUARANTEED TRACK & SHORTCUT CLEARANCE =====
  const cx = 104;
  const cz = -18;
  const centerClear = minDistanceToTrackAndShortcuts(track, cx, cz);
  const centerSafeR = Math.max(22, Math.min(44, centerClear - 6));
  landmasses.push({
    id: 'central_island',
    x: cx,
    z: cz,
    baseRadius: centerSafeR,
    maxHeight: def.hasVolcano ? 7.5 : 5.6,
    seed: 1.4,
    wobbleAmp: 0.08,
    solidInnerFrac: 0.56,
  });

  const outerCount = 12;
  for (let i = 0; i < outerCount; i++) {
    const a = (i / outerCount) * Math.PI * 2 + 0.14;
    let dist = 235 + (i % 2) * 34;
    let ix = 108 + Math.cos(a) * dist;
    let iz = Math.sin(a) * dist;
    let clear = minDistanceToTrackAndShortcuts(track, ix, iz);
    if (clear < 28) {
      dist += 48;
      ix = 108 + Math.cos(a) * dist;
      iz = Math.sin(a) * dist;
      clear = minDistanceToTrackAndShortcuts(track, ix, iz);
    }
    const baseR = Math.max(16, Math.min(44 + (i % 3) * 8, clear - 7));
    landmasses.push({
      id: `outer_island_${i}`,
      x: ix,
      z: iz,
      baseRadius: baseR,
      maxHeight: 4.8 + (i % 3) * 1.4,
      seed: i * 1.9 + 3.1,
      wobbleAmp: 0.11,
      solidInnerFrac: 0.54,
    });
  }

  // ===== DISTANT MOUNTAIN & VOLCANIC HORIZON SILHOUETTES (ZERO EMPTY BACKGROUNDS!) =====
  const rockBump = getRockBumpTexture();
  const distantMat = new THREE.MeshStandardMaterial({
    color: def.hasIce ? '#8ebfd6' : def.hasVolcano ? '#463331' : '#3d7b74',
    bumpMap: rockBump,
    bumpScale: 0.35,
    roughness: 0.94,
  });
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + 0.08;
    const d = 420 + (i % 3) * 58;
    const h = 42 + (i % 4) * 26;
    const r = 46 + (i % 3) * 20;
    const peak = new THREE.Mesh(new THREE.ConeGeometry(r, h, 7), distantMat);
    peak.position.set(108 + Math.cos(a) * d, h * 0.38 - 6, Math.sin(a) * d);
    peak.rotation.y = a * 2;
    group.add(peak);
  }

  // ===== ISLAND UNIFORMS FOR AUTOMATIC SHORELINE FOAM & SHALLOW GLOW =====
  const islandUniforms: THREE.Vector4[] = [];
  for (let i = 0; i < 16; i++) {
    const lm = landmasses[i];
    if (lm) islandUniforms.push(new THREE.Vector4(lm.x, lm.z, lm.baseRadius, 1.0));
    else islandUniforms.push(new THREE.Vector4(9999, 9999, 1.0, 0.0));
  }

  // ===== REDESIGNED GERSTNER-INSPIRED OCEAN SHADER =====
  const waterUniforms = {
    uTime: { value: 0 },
    uWaveHeight: { value: def.waveHeight },
    uGiantInterval: { value: def.giantWaveInterval },
    uGiantHeight: { value: def.giantWaveHeight },
  };

  const oceanSegs = graphicsQuality === 'low' ? 76 : graphicsQuality === 'medium' ? 112 : 148;
  const oceanGeo = new THREE.PlaneGeometry(1380, 1380, oceanSegs, oceanSegs);
  oceanGeo.rotateX(-Math.PI * 0.5);
  const oceanMat = new THREE.ShaderMaterial({
    uniforms: {
      ...waterUniforms,
      uShallow: { value: new THREE.Color(def.waterColor).lerp(new THREE.Color('#2fb5ad'), 0.22) },
      uMid: { value: new THREE.Color(def.waterColor) },
      uDeep: { value: new THREE.Color(def.deepWaterColor) },
      uSkyTop: { value: new THREE.Color(def.skyTopColor) },
      uSkyHorizon: { value: new THREE.Color(def.skyHorizonColor) },
      uFoam: { value: new THREE.Color(def.hasIce ? '#d6e5ee' : '#e0ecee') },
      uSunDir: { value: sunDir },
      uSunColor: { value: new THREE.Color(def.sunColor) },
      uFogColor: { value: new THREE.Color(def.fogColor) },
      uFogNear: { value: def.fogNear },
      uFogFar: { value: def.fogFar },
      uIslands: { value: islandUniforms },
    },
    vertexShader: `
      uniform float uTime;
      uniform float uWaveHeight;
      uniform float uGiantInterval;
      uniform float uGiantHeight;
      varying vec3 vWorldPos;
      varying float vWaveY;
      varying float vGiant;
      varying vec2 vSlope;
      void main() {
        vec3 p = position;
        float t = uTime;
        // 4 layered directional wave trains with slightly sharpened Gerstner-like crests
        float ph1 = p.x * 0.085 + p.z * 0.045 + t * 1.65;
        float ph2 = p.x * -0.06 + p.z * 0.115 - t * 1.38;
        float ph3 = (p.x * 0.15 - p.z * 0.12) + t * 2.15;
        float ph4 = (p.x + p.z) * 0.23 + t * 2.85;

        float w1 = sin(ph1) * 0.48 + pow(sin(ph1) * 0.5 + 0.5, 2.0) * 0.16;
        float w2 = cos(ph2) * 0.42;
        float w3 = sin(ph3) * 0.26;
        float w4 = sin(ph4) * 0.14;

        float cycle = mod(t, uGiantInterval);
        float giant = 0.0;
        if (cycle < 9.0) {
          float wavePos = -260.0 + cycle * 65.0;
          float coord = p.x * 0.65 + p.z * 0.76;
          float dist = abs(coord - wavePos);
          if (dist < 24.0) {
            float bell = cos((dist / 24.0) * 1.5707963);
            giant = bell * bell * uGiantHeight;
          }
        }
        float wy = (w1 + w2 + w3 + w4) * uWaveHeight + giant;
        p.y += wy;
        vWaveY = wy;
        vGiant = giant;
        vSlope = vec2(
          (cos(ph1) * 0.042 + sin(ph2) * 0.025 + cos(ph3) * 0.039) * uWaveHeight,
          (cos(ph1) * 0.022 - sin(ph2) * 0.048 - cos(ph3) * 0.031) * uWaveHeight
        );
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uShallow;
      uniform vec3 uMid;
      uniform vec3 uDeep;
      uniform vec3 uSkyTop;
      uniform vec3 uSkyHorizon;
      uniform vec3 uFoam;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uFogColor;
      uniform float uFogNear;
      uniform float uFogFar;
      uniform float uTime;
      uniform vec4 uIslands[16];
      varying vec3 vWorldPos;
      varying float vWaveY;
      varying float vGiant;
      varying vec2 vSlope;

      void main() {
        float minShoreDist = 999.0;
        for (int i = 0; i < 16; i++) {
          vec4 isl = uIslands[i];
          if (isl.w < 0.5) continue;
          float d = length(vWorldPos.xz - isl.xy) - isl.z;
          minShoreDist = min(minShoreDist, d);
        }

        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        // Distorted dual-layer animated micro-ripples for crisp living specular sparkle
        float r1 = sin(vWorldPos.x * 0.34 + uTime * 2.4 + cos(vWorldPos.z * 0.28 - uTime * 1.9));
        float r2 = cos(vWorldPos.z * 0.42 - uTime * 2.2 + sin(vWorldPos.x * 0.31 + uTime * 2.1));
        vec3 nrm = normalize(vec3(
          -vSlope.x * 1.8 + r1 * 0.075,
          1.0,
          -vSlope.y * 1.8 + r2 * 0.075
        ));

        // Schlick Fresnel sky reflection
        float ndotv = max(dot(viewDir, nrm), 0.0);
        float fresnel = 0.04 + 0.96 * pow(1.0 - ndotv, 4.0);
        vec3 reflDir = reflect(-viewDir, nrm);
        vec3 skyRefl = mix(uSkyHorizon, uSkyTop, pow(clamp(reflDir.y, 0.0, 1.0), 0.65));

        // Scrolling caustic shimmer
        vec2 cUv = vWorldPos.xz * 0.14 + vec2(r1, r2) * 0.18;
        float caustic = sin(cUv.x * 1.3 + uTime * 1.5) * cos(cUv.y * 1.3 - uTime * 1.25) * 0.5 + 0.5;
        caustic = pow(caustic, 1.8);

        // Deep rich Beer-Lambert depth absorption near sandy shorelines
        float shallowMask = 1.0 - smoothstep(0.0, 28.0, max(0.0, minShoreDist));
        vec3 waterBody = mix(uDeep, uMid, clamp(0.28 + vWaveY * 0.42, 0.0, 1.0));
        waterBody = mix(waterBody, uShallow, shallowMask * 0.62 + caustic * 0.07);

        // Subtle subsurface light filtering through tall wave crests
        float sss = pow(max(dot(viewDir, -uSunDir), 0.0), 3.4) * smoothstep(0.15, 1.4, vWaveY + vGiant * 0.8);
        waterBody += uShallow * sss * 0.22;

        // Balanced Fresnel sky reflection without washing out water depth
        vec3 col = mix(waterBody, skyRefl, clamp(fresnel * 0.48, 0.0, 0.58));

        // Crisp double-band lapping surf foam washing onto beaches
        float surf1 = sin(minShoreDist * 0.72 - uTime * 3.0 + r1 * 0.4) * 0.5 + 0.5;
        float surf2 = sin(minShoreDist * 1.15 - uTime * 2.2) * 0.5 + 0.5;
        float shoreEdge = (1.0 - smoothstep(0.0, 4.8, abs(minShoreDist))) * 0.84;
        float shoreWash = (1.0 - smoothstep(1.2, 12.5, max(0.0, minShoreDist))) * smoothstep(0.66, 0.97, surf1 * 0.7 + surf2 * 0.3) * 0.54;

        // Restrained crest & giant wave whitecap foam
        float crestFoam = smoothstep(0.48, 1.05, vWaveY * 0.55 + vGiant * 0.52 + caustic * 0.16) * 0.45;
        float foam = clamp(shoreEdge + shoreWash + crestFoam, 0.0, 0.88);
        col = mix(col, uFoam, foam);

        // Natural restrained twin-lobe sun specular reflection path
        vec3 halfVec = normalize(uSunDir + viewDir);
        float specTight = pow(max(dot(nrm, halfVec), 0.0), 180.0);
        float specBroad = pow(max(dot(nrm, halfVec), 0.0), 26.0);
        col += uSunColor * (specTight * 0.72 + specBroad * 0.12);

        float depth = length(cameraPosition - vWorldPos);
        float fogFactor = smoothstep(uFogNear, uFogFar, depth);
        col = mix(col, uFogColor, fogFactor);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
  oceanMesh.position.set(110, 0, 0);
  group.add(oceanMesh);

  // ===== SHARED HIGH-RES MATERIALS FOR PALMS, ISLANDS, GRASS & SHELLS =====
  const sandTex = getIslandGroundTexture(
    def.sandColor,
    def.hasVolcano ? '#3a2b26' : def.hasIce ? '#9dcce6' : '#c6954f'
  );
  const sandBump = getSandBumpTexture();
  const footprintTex = getFootprintTexture();
  const footprintMat = new THREE.MeshBasicMaterial({
    map: footprintTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.72,
  });

  const wetSandHex = def.hasVolcano ? '#2f2522' : def.hasIce ? '#7ea0b5' : '#967245';
  const topBiomeHex = def.hasVolcano ? '#3c2e29' : def.hasIce ? '#aec6d4' : '#3f7c46';
  const cliffMat = new THREE.MeshStandardMaterial({
    color: def.hasIce ? '#6ea3bf' : def.hasVolcano ? '#322926' : '#635b52',
    bumpMap: rockBump,
    bumpScale: 0.62,
    roughness: 0.92,
  });

  const trunkMat = new THREE.MeshStandardMaterial({
    map: getPalmBarkTexture(def.hasIce),
    bumpMap: rockBump,
    bumpScale: 0.22,
    roughness: 0.92,
  });
  const frondMat = new THREE.MeshStandardMaterial({
    map: getPalmFrondTexture(def.hasIce),
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.78,
  });
  const frondGeoOuter = buildArchedFrondGeo(5.8, 2.55, 0.36);
  const frondGeoInner = buildArchedFrondGeo(4.1, 2.0, 0.18);

  const flowerAccent = def.hasIce ? '#7dbfe0' : def.hasVolcano ? '#d95f18' : '#d64572';
  const grassPerIsland = graphicsQuality === 'low' ? 10 : graphicsQuality === 'medium' ? 22 : 36;
  const maxGrass = landmasses.length * grassPerIsland;
  const grassGeo = new THREE.ConeGeometry(0.45, 1.45, 4);
  grassGeo.translate(0, 0.7, 0);
  const grassMat = new THREE.MeshStandardMaterial({
    color: def.hasIce ? '#6e9eb5' : def.hasVolcano ? '#4d3a2f' : '#2f7a38',
    roughness: 0.88,
  });
  const grassInst = new THREE.InstancedMesh(grassGeo, grassMat, maxGrass);
  let grassIdx = 0;

  const shellGeo = new THREE.SphereGeometry(0.32, 8, 6);
  shellGeo.scale(1.2, 0.45, 1.0);
  const shellMat = new THREE.MeshPhysicalMaterial({ color: '#d8c5b2', roughness: 0.48, clearcoat: 0.28 });
  const shellInst = new THREE.InstancedMesh(shellGeo, shellMat, landmasses.length * 10);
  let shellIdx = 0;

  const dummy = new THREE.Object3D();

  landmasses.forEach((lm, lmIdx) => {
    const mesh = buildSculptedIslandMesh(lm, sandTex, sandBump, wetSandHex, def.sandColor, topBiomeHex);
    group.add(mesh);

    // Central hero landmark per biome
    if (lmIdx === 0) {
      if (def.hasVolcano) {
        const volR = Math.min(24, lm.baseRadius * 0.56);
        const volcano = new THREE.Mesh(new THREE.ConeGeometry(volR, 44, 22), cliffMat);
        volcano.position.set(lm.x, 22, lm.z);
        volcano.castShadow = true;
        group.add(volcano);

        const lavaTex = getLavaTexture();
        lavaTextures.push(lavaTex);
        const lavaMat = new THREE.MeshBasicMaterial({ map: lavaTex });
        const lavaPool = new THREE.Mesh(new THREE.CylinderGeometry(volR * 0.26, volR * 0.3, 2, 16), lavaMat);
        lavaPool.position.set(lm.x, 43.2, lm.z);
        group.add(lavaPool);

        const lavaRiver = new THREE.Mesh(new THREE.BoxGeometry(3.8, 38, 2.2), lavaMat);
        lavaRiver.position.set(lm.x, 22, lm.z + volR * 0.52);
        lavaRiver.rotation.x = -0.52;
        group.add(lavaRiver);

        // Controlled warm magma glow casting subtle bounce onto volcanic cliffs
        lavaLight = new THREE.PointLight('#e85d1a', 2.4, 115, 1.6);
        lavaLight.position.set(lm.x, 38, lm.z + 6);
        group.add(lavaLight);

        // Rising smoke puffs from volcano caldera
        const smokeMat = new THREE.MeshStandardMaterial({ color: '#3b3230', roughness: 1, transparent: true, opacity: 0.46 });
        for (let s = 0; s < 5; s++) {
          const puff = new THREE.Mesh(new THREE.SphereGeometry(5 + s * 1.4, 10, 8), smokeMat);
          puff.position.set(lm.x + (s - 2) * 2.5, 48 + s * 7, lm.z);
          group.add(puff);
          smokePuffs.push({ mesh: puff, baseY: 46, phase: s * 1.3 });
        }

        solidProps.push({ x: lm.x, z: lm.z, radius: volR * 0.72 });
      } else if (def.hasIce) {
        const iceMat = new THREE.MeshPhysicalMaterial({ color: '#78b8d6', roughness: 0.22, clearcoat: 0.58, transmission: 0.14, thickness: 2 });
        for (let i = 0; i < 5; i++) {
          const spire = new THREE.Mesh(new THREE.ConeGeometry(6 + i * 1.2, 20 + (i % 2) * 14, 6), iceMat);
          spire.position.set(lm.x + (i - 2) * 6.0, 12 + (i % 2) * 5, lm.z + ((i % 2) - 0.5) * 7);
          group.add(spire);
        }
        const iceLight = new THREE.PointLight('#4ca1cc', 1.5, 95, 1.6);
        iceLight.position.set(lm.x, 18, lm.z);
        group.add(iceLight);
        solidProps.push({ x: lm.x, z: lm.z, radius: lm.baseRadius * 0.48 });
      } else {
        const bluff = new THREE.Mesh(
          new THREE.DodecahedronGeometry(lm.baseRadius * 0.4, 1),
          new THREE.MeshStandardMaterial({ color: '#45a15e', bumpMap: rockBump, bumpScale: 0.3, roughness: 0.9 })
        );
        bluff.scale.set(1.15, 0.9, 1.05);
        bluff.position.set(lm.x, 8.2, lm.z);
        bluff.castShadow = true;
        group.add(bluff);

        if (def.hasPirateDecor) {
          const lh = createLighthouse();
          lh.group.position.set(lm.x, 12.5, lm.z);
          group.add(lh.group);
          lighthouseBeam = lh.beamPivot;
        } else {
          // Charming thatched Tiki beach hut on Sunset Shore's central island!
          const hut = createTikiHut();
          hut.position.set(lm.x + 2, 12.6, lm.z + 2);
          hut.rotation.y = 0.55;
          group.add(hut);
        }
        solidProps.push({ x: lm.x, z: lm.z, radius: lm.baseRadius * 0.42 });
      }
    } else {
      const rockR = Math.max(6, lm.baseRadius * 0.36);
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(rockR, 1), cliffMat);
      rock.position.set(lm.x, lm.maxHeight + rockR * 0.55, lm.z);
      rock.scale.set(1.2, 1.2 + (lmIdx % 2) * 0.45, 1.0);
      rock.castShadow = true;
      rock.receiveShadow = true;
      group.add(rock);

      // Secondary stratified rock ledge for fuller coastal cliff silhouettes
      const shelf = new THREE.Mesh(new THREE.DodecahedronGeometry(rockR * 0.68, 0), cliffMat);
      shelf.position.set(lm.x + Math.cos(lmIdx) * rockR * 0.72, lm.maxHeight + rockR * 0.16, lm.z + Math.sin(lmIdx) * rockR * 0.72);
      shelf.scale.set(1.3, 0.55, 1.15);
      shelf.castShadow = true;
      shelf.receiveShadow = true;
      group.add(shelf);

      // Hidden sea caves / rock arches on select outer islands facing the lagoon
      if (lmIdx % 4 === 2 && !def.hasVolcano) {
        const cave = createSeaCaveArch(cliffMat, def.hasIce ? '#38bdf8' : '#fde047');
        const ca = Math.atan2(-lm.z, 108 - lm.x);
        const cd = getIslandContourRadius(lm, ca) * 0.62;
        cave.position.set(lm.x + Math.cos(ca) * cd, evaluateSingleIslandHeight(lm, lm.x + Math.cos(ca) * cd, lm.z + Math.sin(ca) * cd).height - 0.5, lm.z + Math.sin(ca) * cd);
        cave.lookAt(108, 3, 0);
        group.add(cave);
      }

      // Tropical beach hut on select sunny outer islands
      if (!def.hasIce && !def.hasVolcano && lmIdx % 5 === 0) {
        const hut = createTikiHut();
        const ha = Math.atan2(-lm.z, 108 - lm.x) + 0.35;
        const hd = getIslandContourRadius(lm, ha) * 0.64;
        const hx = lm.x + Math.cos(ha) * hd;
        const hz = lm.z + Math.sin(ha) * hd;
        hut.position.set(hx, evaluateSingleIslandHeight(lm, hx, hz).height - 0.4, hz);
        hut.scale.setScalar(0.82);
        hut.lookAt(108, hut.position.y, 0);
        group.add(hut);
      }

      // Animated multi-layered waterfall + billowing mist pool at base
      if (def.hasWaterfalls && lmIdx % 3 === 1) {
        const wfTex = getWaterfallTexture().clone();
        wfTex.needsUpdate = true;
        waterfallTextures.push(wfTex);
        const fallMat = new THREE.MeshBasicMaterial({ map: wfTex, transparent: true, opacity: 0.88, side: THREE.DoubleSide });
        const fall = new THREE.Mesh(new THREE.PlaneGeometry(8.5, 22), fallMat);
        fall.position.set(lm.x, 9.5, lm.z);
        fall.lookAt(108, 9.5, 0);
        fall.translateZ(rockR * 0.88);
        group.add(fall);

        const mist = new THREE.Mesh(
          new THREE.RingGeometry(1.2, 6.2, 18),
          new THREE.MeshBasicMaterial({ color: '#ecfeff', transparent: true, opacity: 0.52, depthWrite: false, side: THREE.DoubleSide })
        );
        mist.rotation.x = -Math.PI * 0.5;
        mist.position.copy(fall.position);
        mist.position.y = 0.25;
        group.add(mist);
        mistRings.push(mist);
      }
    }

    // Feathered swaying palm trees placed flush on terrain height
    const palmCount = lmIdx === 0 ? 8 : 4;
    for (let i = 0; i < palmCount; i++) {
      const a = (i / palmCount) * Math.PI * 2 + lmIdx * 0.7;
      const frac = 0.52 + (i % 2) * 0.14;
      const dist = getIslandContourRadius(lm, a) * frac;
      const px = lm.x + Math.cos(a) * dist;
      const pz = lm.z + Math.sin(a) * dist;
      const py = evaluateSingleIslandHeight(lm, px, pz).height;
      const { tree, crown } = createDetailedPalmTree(def.hasIce, trunkMat, frondMat, frondGeoOuter, frondGeoInner);
      tree.position.set(px, py - 0.18, pz);
      tree.scale.setScalar(0.84 + ((i + lmIdx) % 3) * 0.22);
      tree.rotation.y = a + 1.1;
      group.add(tree);
      palmCrowns.push(crown);
    }

    // Instanced beach grass tufts scattered organically
    for (let i = 0; i < grassPerIsland; i++) {
      const a = (i / grassPerIsland) * Math.PI * 2 + Math.sin(i * 7.1 + lmIdx) * 0.35;
      const frac = 0.45 + ((i * 13) % 40) / 100;
      const dist = getIslandContourRadius(lm, a) * frac;
      const gx = lm.x + Math.cos(a) * dist;
      const gz = lm.z + Math.sin(a) * dist;
      const gy = evaluateSingleIslandHeight(lm, gx, gz).height;
      if (gy < 0.35) continue;
      dummy.position.set(gx, gy - 0.08, gz);
      dummy.rotation.set(0, a * 2, (Math.sin(i) * 0.16));
      const sc = 0.65 + ((i * 3) % 10) * 0.09;
      dummy.scale.set(sc, sc * 1.15, sc);
      dummy.updateMatrix();
      grassInst.setMatrixAt(grassIdx++, dummy.matrix);
    }

    // Instanced seashells & coastal pebbles near wet/dry shoreline
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + lmIdx * 0.91;
      const frac = 0.72 + (i % 3) * 0.07;
      const dist = getIslandContourRadius(lm, a) * frac;
      const sx = lm.x + Math.cos(a) * dist;
      const sz = lm.z + Math.sin(a) * dist;
      const sy = evaluateSingleIslandHeight(lm, sx, sz).height;
      if (sy < 0.12) continue;
      dummy.position.set(sx, sy + 0.04, sz);
      dummy.rotation.set(0, a * 3, 0);
      dummy.scale.setScalar(0.8 + (i % 4) * 0.35);
      dummy.updateMatrix();
      shellInst.setMatrixAt(shellIdx++, dummy.matrix);
    }

    // Rocks, flower bushes, umbrellas, driftwood, starfish & capybara footprints
    const detailCount = lmIdx === 0 ? 10 : 6;
    for (let i = 0; i < detailCount; i++) {
      const a = (i / detailCount) * Math.PI * 2 + lmIdx * 1.13;
      const frac = 0.64 + ((i * 3) % 5) * 0.06;
      const dist = getIslandContourRadius(lm, a) * frac;
      const px = lm.x + Math.cos(a) * dist;
      const pz = lm.z + Math.sin(a) * dist;
      const py = evaluateSingleIslandHeight(lm, px, pz).height;
      if (py < 0.22) continue;

      if (i % 5 === 0) {
        const bR = 1.45 + (i % 3) * 0.68;
        const boulder = new THREE.Mesh(new THREE.DodecahedronGeometry(bR, 0), cliffMat);
        boulder.scale.set(1.2, 0.72, 1.0);
        boulder.position.set(px, py + bR * 0.22, pz);
        boulder.castShadow = true;
        group.add(boulder);
      } else if (i % 5 === 1) {
        const bush = createTropicalFlowerBush(flowerAccent);
        bush.position.set(px, py - 0.08, pz);
        bush.scale.setScalar(0.95 + (i % 2) * 0.35);
        group.add(bush);
      } else if (i % 5 === 2 && !def.hasIce && !def.hasVolcano) {
        const umb = createBeachUmbrella(i % 2 === 0 ? '#ff6b6b' : '#38bdf8');
        umb.position.set(px, py - 0.05, pz);
        group.add(umb);
      } else if (i % 5 === 3) {
        const log = new THREE.Mesh(
          new THREE.CylinderGeometry(0.28, 0.36, 3.2, 7),
          new THREE.MeshStandardMaterial({ color: '#9c7f61', roughness: 0.92 })
        );
        log.position.set(px, py + 0.16, pz);
        log.rotation.z = Math.PI * 0.5;
        log.rotation.y = a;
        group.add(log);
      } else {
        const star = createStarfish(i % 2 === 0 ? '#ff6b6b' : '#ffa94d');
        star.position.set(px, py + 0.06, pz);
        group.add(star);
        if (!def.hasIce && !def.hasVolcano) {
          const print = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 1.15), footprintMat);
          print.rotation.x = -Math.PI * 0.5;
          print.rotation.z = a;
          print.position.set(px + 1.1, py + 0.09, pz + 0.6);
          group.add(print);
        }
      }
    }
  });

  grassInst.count = grassIdx;
  grassInst.instanceMatrix.needsUpdate = true;
  grassInst.computeBoundingSphere();
  group.add(grassInst);

  shellInst.count = shellIdx;
  shellInst.instanceMatrix.needsUpdate = true;
  shellInst.computeBoundingSphere();
  group.add(shellInst);

  // ===== BACKGROUND SAILBOATS & HOT AIR BALLOONS =====
  const sailColors = ['#ffffff', '#ff6b6b', '#fde047'];
  for (let i = 0; i < 3; i++) {
    const sb = createSailboat(sailColors[i]);
    group.add(sb);
    sailboats.push({ group: sb, angle: (i / 3) * Math.PI * 2 + 0.5, radius: 315 + i * 24, speed: 0.045 + i * 0.01 });
  }
  const balColors = [
    ['#ff6b6b', '#fde047'],
    ['#38bdf8', '#f8fafc'],
  ];
  for (let i = 0; i < 2; i++) {
    const b = createHotAirBalloon(balColors[i][0], balColors[i][1]);
    group.add(b);
    balloons.push({ group: b, baseY: 56 + i * 16, phase: i * 2.1, radius: 225 + i * 42, angle: i * Math.PI + 0.7 });
  }

  // ===== AMBIENT DRIFTING LEAVES / EMBERS / SNOWFLAKES =====
  const ambCount = graphicsQuality === 'low' ? 36 : graphicsQuality === 'medium' ? 72 : 110;
  const ambMat = new THREE.PointsMaterial({
    map: getSplashDropletTexture(),
    color: def.hasIce ? '#ffffff' : def.hasVolcano ? '#ff922b' : '#ffe066',
    size: def.hasIce ? 1.55 : def.hasVolcano ? 1.35 : 1.15,
    transparent: true,
    opacity: def.hasIce ? 0.85 : 0.65,
    depthWrite: false,
  });
  const ambPos = new Float32Array(ambCount * 3);
  for (let i = 0; i < ambCount; i++) {
    ambPos[i * 3] = 108 + (Math.random() - 0.5) * 460;
    ambPos[i * 3 + 1] = 4 + Math.random() * 62;
    ambPos[i * 3 + 2] = (Math.random() - 0.5) * 460;
  }
  const ambGeo = new THREE.BufferGeometry();
  ambGeo.setAttribute('position', new THREE.BufferAttribute(ambPos, 3));
  const ambientParticles = new THREE.Points(ambGeo, ambMat);
  group.add(ambientParticles);

  // ===== RACING LANE BUOYS =====
  const laneCount = track.samples.length;
  const buoyGeo = new THREE.CylinderGeometry(0.65, 0.82, 1.55, 12);
  const buoyMatA = new THREE.MeshPhysicalMaterial({ color: def.accentColor, roughness: 0.22, clearcoat: 0.8 });
  const buoyMatB = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.25, clearcoat: 0.7 });
  const buoyInstA = new THREE.InstancedMesh(buoyGeo, buoyMatA, laneCount);
  const buoyInstB = new THREE.InstancedMesh(buoyGeo, buoyMatB, laneCount);
  const halfW = def.trackWidth * 0.5 + 1.5;

  let idxA = 0;
  let idxB = 0;
  for (let i = 0; i < laneCount; i += 3) {
    const s = track.samples[i];
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.position.set(s.point.x - s.right.x * halfW, 0.52, s.point.z - s.right.z * halfW);
    dummy.updateMatrix();
    if (i % 6 === 0) buoyInstA.setMatrixAt(idxA++, dummy.matrix);
    else buoyInstB.setMatrixAt(idxB++, dummy.matrix);

    dummy.position.set(s.point.x + s.right.x * halfW, 0.52, s.point.z + s.right.z * halfW);
    dummy.updateMatrix();
    if (i % 6 === 0) buoyInstB.setMatrixAt(idxB++, dummy.matrix);
    else buoyInstA.setMatrixAt(idxA++, dummy.matrix);
  }
  buoyInstA.count = idxA;
  buoyInstB.count = idxB;
  buoyInstA.instanceMatrix.needsUpdate = true;
  buoyInstB.instanceMatrix.needsUpdate = true;
  buoyInstA.computeBoundingSphere();
  buoyInstB.computeBoundingSphere();
  group.add(buoyInstA, buoyInstB);

  // Ice drift sheets on Frozen Lagoon
  if (def.hasIce) {
    const iceMat = new THREE.MeshPhysicalMaterial({
      color: '#dcf5ff',
      roughness: 0.05,
      metalness: 0.08,
      clearcoat: 1.0,
      transparent: true,
      opacity: 0.72,
    });
    for (let i = 0; i < 12; i++) {
      const s = track.samples[(i * 23) % laneCount];
      const sheet = new THREE.Mesh(new THREE.CylinderGeometry(8 + (i % 3) * 3, 9, 0.25, 10), iceMat);
      sheet.position.set(
        s.point.x + s.right.x * ((i % 2 === 0 ? -1 : 1) * 4),
        0.14,
        s.point.z + s.right.z * ((i % 2 === 0 ? -1 : 1) * 4)
      );
      group.add(sheet);
    }
  }

  // ===== START/FINISH ARCH + WORKING 3D STARTING LIGHTS =====
  const startSample = sampleTrackAt(track, 0);
  const archGroup = new THREE.Group();
  archGroup.position.set(startSample.point.x, 0, startSample.point.z);
  archGroup.rotation.y = Math.atan2(startSample.tangent.x, startSample.tangent.z);

  const postMat = new THREE.MeshStandardMaterial({
    map: getWoodPlankTexture(def.hasIce ? '#8eb8d0' : '#7c4d25'),
    bumpMap: getWoodBumpTexture(),
    bumpScale: 0.08,
    roughness: 0.75,
  });
  for (const sx of [-1, 1]) {
    const pxLocal = sx * (def.trackWidth * 0.5 + 1.8);
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.5, 14, 12), postMat);
    pillar.position.set(pxLocal, 6.5, 0);
    pillar.castShadow = true;
    archGroup.add(pillar);
    const plinth = new THREE.Mesh(
      new THREE.CylinderGeometry(2.6, 3.2, 1.6, 12),
      new THREE.MeshStandardMaterial({ color: def.sandColor, roughness: 0.9 })
    );
    plinth.position.set(pxLocal, 0.3, 0);
    archGroup.add(plinth);
  }
  // Overhead structural crossbeams & timber gussets framing the start/finish banner
  const beamMat = new THREE.MeshStandardMaterial({ color: '#3b2c20', roughness: 0.85 });
  const topBeam = new THREE.Mesh(new THREE.BoxGeometry(def.trackWidth + 6.4, 0.7, 1.5), beamMat);
  topBeam.position.set(0, 14.1, 0);
  topBeam.castShadow = true;
  archGroup.add(topBeam);
  for (const sx of [-1, 1]) {
    const brace = new THREE.Mesh(new THREE.BoxGeometry(0.65, 3.6, 0.75), postMat);
    brace.position.set(sx * (def.trackWidth * 0.5 + 0.1), 11.4, 0);
    brace.rotation.z = sx * -0.78;
    archGroup.add(brace);
  }
  const banner = new THREE.Mesh(
    new THREE.BoxGeometry(def.trackWidth + 5.2, 2.8, 1.1),
    new THREE.MeshStandardMaterial({ map: getCheckerBannerTexture(), roughness: 0.62 })
  );
  banner.position.set(0, 12.6, 0);
  archGroup.add(banner);

  const lineStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(def.trackWidth, 2.4),
    new THREE.MeshBasicMaterial({ map: getCheckerBannerTexture(), transparent: true, opacity: 0.78, side: THREE.DoubleSide })
  );
  lineStrip.rotation.x = -Math.PI * 0.5;
  lineStrip.position.set(0, 0.28, 0);
  archGroup.add(lineStrip);

  const startLightMeshes: THREE.Mesh[] = [];
  const podBox = new THREE.Mesh(
    new THREE.BoxGeometry(6.8, 1.9, 1.4),
    new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.32, metalness: 0.65 })
  );
  podBox.position.set(0, 10.2, -0.4);
  archGroup.add(podBox);
  for (let i = 0; i < 3; i++) {
    const bulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.62, 14, 12),
      new THREE.MeshBasicMaterial({ color: '#334155' })
    );
    bulb.position.set((i - 1) * 2.1, 10.2, -1.0);
    archGroup.add(bulb);
    startLightMeshes.push(bulb);
  }
  group.add(archGroup);

  // Ramps
  const rampMat = new THREE.MeshStandardMaterial({ map: getRampChevronTexture(), roughness: 0.26, metalness: 0.14 });
  for (const r of def.ramps) {
    const s = sampleTrackAt(track, r.t);
    const rx = s.point.x + s.right.x * (r.lateral * def.trackWidth * 0.5);
    const rz = s.point.z + s.right.z * (r.lateral * def.trackWidth * 0.5);
    const rampGroup = new THREE.Group();
    rampGroup.position.set(rx, 0, rz);
    rampGroup.rotation.y = Math.atan2(s.tangent.x, s.tangent.z);

    const shape = new THREE.Shape();
    shape.moveTo(-r.length * 0.5, -0.4);
    shape.lineTo(r.length * 0.5, -0.4);
    shape.lineTo(r.length * 0.5, r.height);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: r.width, bevelEnabled: false });
    geo.translate(0, 0, -r.width * 0.5);
    geo.rotateY(-Math.PI * 0.5);
    const wedge = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: '#1b3b4b', roughness: 0.52 }));
    wedge.castShadow = true;
    wedge.receiveShadow = true;
    rampGroup.add(wedge);

    const slopeLen = Math.hypot(r.length, r.height);
    const topDeck = new THREE.Mesh(new THREE.PlaneGeometry(r.width, slopeLen), rampMat);
    topDeck.rotation.x = -Math.PI * 0.5 - Math.atan2(r.height, r.length);
    topDeck.position.set(0, r.height * 0.5 + 0.08, 0);
    rampGroup.add(topDeck);
    group.add(rampGroup);
  }

  // Water Currents
  const currentTextures: THREE.CanvasTexture[] = [];
  for (const cur of def.currents) {
    const tex = getCurrentArrowTexture().clone();
    tex.needsUpdate = true;
    currentTextures.push(tex);
    const curMat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const steps = 8;
    for (let i = 0; i < steps; i++) {
      const u0 = cur.tStart + ((cur.tEnd - cur.tStart) * i) / steps;
      const s = sampleTrackAt(track, u0);
      const patch = new THREE.Mesh(new THREE.PlaneGeometry(cur.width * 0.75, 11), curMat);
      patch.position.set(
        s.point.x + s.right.x * (cur.lateral * def.trackWidth * 0.5),
        0.38,
        s.point.z + s.right.z * (cur.lateral * def.trackWidth * 0.5)
      );
      patch.rotation.y = Math.atan2(s.tangent.x, s.tangent.z);
      patch.rotateX(-Math.PI * 0.5);
      group.add(patch);
    }
  }

  // Shortcut golden gates
  for (const sc of def.shortcuts) {
    if (sc.controlPoints.length >= 2) {
      const a = sc.controlPoints[0];
      const b = sc.controlPoints[1];
      const yaw = Math.atan2(b.x - a.x, b.z - a.z);
      const scGate = new THREE.Group();
      scGate.position.set(a.x, 0, a.z);
      scGate.rotation.y = yaw;
      const pillarMat = new THREE.MeshStandardMaterial({ color: '#f59e0b', roughness: 0.3, metalness: 0.45 });
      for (const sx of [-1, 1]) {
        const p = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.55, 7, 10), pillarMat);
        p.position.set(sx * (sc.width * 0.5), 3.2, 0);
        scGate.add(p);
        const flame = new THREE.Mesh(new THREE.SphereGeometry(0.62, 10, 10), new THREE.MeshBasicMaterial({ color: '#fef08a' }));
        flame.position.set(sx * (sc.width * 0.5), 7.1, 0);
        scGate.add(flame);
      }
      group.add(scGate);
    }
  }

  // Boost Orbs with subtle bloom-ready glow
  const orbs: OrbInstance[] = [];
  const orbCoreGeo = new THREE.SphereGeometry(1.06, 18, 14);
  const orbRingGeo = new THREE.TorusGeometry(1.52, 0.14, 10, 24);
  const orbCoreMat = new THREE.MeshPhysicalMaterial({
    color: '#1eb4cf',
    emissive: '#0891b2',
    emissiveIntensity: 0.58,
    roughness: 0.16,
    clearcoat: 0.72,
  });
  const orbRingMat = new THREE.MeshBasicMaterial({ color: '#fef08a' });
  def.orbPositions.forEach((op, idx) => {
    const s = sampleTrackAt(track, op.t);
    const ox = s.point.x + s.right.x * (op.lateral * def.trackWidth * 0.5);
    const oz = s.point.z + s.right.z * (op.lateral * def.trackWidth * 0.5);
    const og = new THREE.Group();
    const core = new THREE.Mesh(orbCoreGeo, orbCoreMat);
    const halo = new THREE.Mesh(orbRingGeo, orbRingMat);
    halo.rotation.x = Math.PI * 0.35;
    og.add(core, halo);
    og.position.set(ox, 1.85, oz);
    group.add(og);
    orbs.push({ id: idx, x: ox, y: 1.85, z: oz, mesh: og, cooldown: 0 });
  });

  // Obstacles
  const obstacles: ObstacleInstance[] = [];
  for (const ob of def.obstacles) {
    const s = sampleTrackAt(track, ob.t);
    const baseX = s.point.x + s.right.x * (ob.lateral * def.trackWidth * 0.5);
    const baseZ = s.point.z + s.right.z * (ob.lateral * def.trackWidth * 0.5);
    const mesh = createObstacleMesh(ob.kind, ob.radius);
    mesh.position.set(baseX, 0, baseZ);
    group.add(mesh);
    obstacles.push({ def: ob, baseX, baseZ, rightX: s.right.x, rightZ: s.right.z, x: baseX, z: baseZ, mesh });
  }

  // Pirate shipwreck safely outside lane with solid collider
  if (def.hasPirateDecor) {
    const wx = 148;
    const wz = -108;
    if (!isPointInShortcut(track, wx, wz)) {
      const wreck = new THREE.Group();
      wreck.position.set(wx, 1.6, wz);
      wreck.rotation.set(0.18, 0.85, 0.25);
      const wMat = new THREE.MeshStandardMaterial({ map: getWoodPlankTexture('#6b4226'), bumpMap: getWoodBumpTexture(), bumpScale: 0.08, roughness: 0.82 });
      wreck.add(new THREE.Mesh(new THREE.BoxGeometry(7.5, 5, 17), wMat));
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.62, 15, 8), wMat);
      mast.position.set(0, 8.5, -2);
      wreck.add(mast);
      const sail = new THREE.Mesh(
        new THREE.PlaneGeometry(8.5, 5.5),
        new THREE.MeshStandardMaterial({ color: '#1e293b', side: THREE.DoubleSide, roughness: 0.9 })
      );
      sail.position.set(0, 10.5, -1.5);
      wreck.add(sail);
      group.add(wreck);
      solidProps.push({ x: wx, z: wz, radius: 7.5 });
    }
  }

  // Soaring seagulls
  const birds: BuiltEnvironment['birds'] = [];
  const birdMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.62 });
  for (let i = 0; i < 8; i++) {
    const bg = new THREE.Group();
    const body = new THREE.Mesh(new THREE.ConeGeometry(0.32, 1.25, 6), birdMat);
    body.rotation.x = Math.PI * 0.5;
    bg.add(body);
    const wingL = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.08, 0.45), birdMat);
    wingL.position.x = -0.85;
    const wingR = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.08, 0.45), birdMat);
    wingR.position.x = 0.85;
    bg.add(wingL, wingR);
    group.add(bg);
    birds.push({
      group: bg,
      angle: (i / 8) * Math.PI * 2,
      radius: 85 + i * 16,
      height: 30 + (i % 4) * 10,
      speed: 0.16 + (i % 3) * 0.05,
      wingL,
      wingR,
    });
  }

  return {
    group,
    landmasses,
    solidProps,
    waterUniforms,
    startLightMeshes,
    orbs,
    obstacles,
    currentTextures,
    waterfallTextures,
    palmCrowns,
    birds,
    update(time, dt) {
      waterUniforms.uTime.value = time;
      skyUniforms.uTime.value = time;
      for (const ct of currentTextures) ct.offset.y -= dt * 1.5;
      for (const wt of waterfallTextures) wt.offset.y -= dt * 2.4;
      for (const lt of lavaTextures) lt.offset.y -= dt * 0.55;

      // Billowing mist splash rings at waterfall bases
      for (let i = 0; i < mistRings.length; i++) {
        const s = 0.85 + ((time * 0.75 + i * 0.4) % 1.0) * 0.8;
        mistRings[i].scale.setScalar(s);
        (mistRings[i].material as THREE.MeshBasicMaterial).opacity = 0.58 * (1.0 - (s - 0.85) / 0.8);
      }

      // Controlled volcano flickering glow & rising caldera smoke
      if (lavaLight) {
        lavaLight.intensity = 2.2 + Math.sin(time * 6.5) * 0.45;
      }
      for (const sp of smokePuffs) {
        const cycle = ((time * 0.14 + sp.phase) % 1.0);
        sp.mesh.position.y = sp.baseY + cycle * 42;
        sp.mesh.scale.setScalar(0.8 + cycle * 1.5);
      }

      // Rotating Pirate Cove lighthouse beam
      if (lighthouseBeam) {
        lighthouseBeam.rotation.y = time * 0.85;
      }

      // Cruising distant sailboats & bobbing balloons
      for (const sb of sailboats) {
        sb.angle += sb.speed * dt;
        sb.group.position.set(108 + Math.cos(sb.angle) * sb.radius, Math.sin(time * 2 + sb.angle) * 0.35, Math.sin(sb.angle) * sb.radius);
        sb.group.rotation.y = -sb.angle;
        sb.group.rotation.z = Math.sin(time * 1.6 + sb.radius) * 0.05;
      }
      for (const bal of balloons) {
        bal.angle += 0.025 * dt;
        bal.group.position.set(
          108 + Math.cos(bal.angle) * bal.radius,
          bal.baseY + Math.sin(time * 0.65 + bal.phase) * 5.0,
          Math.sin(bal.angle) * bal.radius
        );
      }

      // Gentle ambient falling snow / leaves / rising volcanic embers
      const posAttr = ambientParticles.geometry.attributes.position as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const vy = def.hasVolcano ? 5.5 : def.hasIce ? -4.8 : -2.2;
      for (let i = 0; i < ambCount; i++) {
        arr[i * 3 + 1] += vy * dt;
        arr[i * 3] += Math.sin(time * 0.8 + i) * 1.4 * dt;
        if (arr[i * 3 + 1] < 2) arr[i * 3 + 1] = 62;
        if (arr[i * 3 + 1] > 66) arr[i * 3 + 1] = 4;
      }
      posAttr.needsUpdate = true;

      // Swaying feathered palm crowns
      for (let i = 0; i < palmCrowns.length; i++) {
        palmCrowns[i].rotation.z = Math.sin(time * 1.5 + i * 0.9) * 0.065;
        palmCrowns[i].rotation.x = Math.cos(time * 1.15 + i * 1.3) * 0.045;
      }

      // Soaring seagulls
      for (const b of birds) {
        b.angle += b.speed * dt;
        const bx = 108 + Math.cos(b.angle) * b.radius;
        const bz = Math.sin(b.angle) * b.radius;
        b.group.position.set(bx, b.height + Math.sin(time * 1.8 + b.angle) * 2.2, bz);
        b.group.rotation.y = -b.angle;
        const flap = Math.sin(time * 6.5 + b.radius) * 0.42;
        b.wingL.rotation.z = flap;
        b.wingR.rotation.z = -flap;
      }

      for (const orb of orbs) {
        if (orb.cooldown > 0) {
          orb.cooldown = Math.max(0, orb.cooldown - dt);
          orb.mesh.visible = orb.cooldown === 0;
        } else {
          orb.mesh.rotation.y = time * 2.4 + orb.id;
          orb.mesh.position.y = orb.y + Math.sin(time * 3.5 + orb.id) * 0.35;
        }
      }

      for (const ob of obstacles) {
        const d = ob.def;
        if (d.moveAmp && d.moveSpeed) {
          const offset = Math.sin(time * d.moveSpeed + (d.phase || 0)) * d.moveAmp;
          ob.x = ob.baseX + ob.rightX * offset;
          ob.z = ob.baseZ + ob.rightZ * offset;
        } else {
          ob.x = ob.baseX;
          ob.z = ob.baseZ;
        }
        ob.mesh.position.x = ob.x;
        ob.mesh.position.z = ob.z;
        ob.mesh.position.y = Math.sin(time * 2.6 + d.t * 20) * 0.18;
        if (d.kind === 'beach_ball') ob.mesh.rotation.z = time * 0.9;
        else if (d.kind === 'giant_duck') ob.mesh.rotation.y = Math.sin(time * 0.7 + d.t * 10) * 0.45;
      }
    },
    setStartLights(phase) {
      const m0 = startLightMeshes[0].material as THREE.MeshBasicMaterial;
      const m1 = startLightMeshes[1].material as THREE.MeshBasicMaterial;
      const m2 = startLightMeshes[2].material as THREE.MeshBasicMaterial;
      const off = '#334155', red = '#ef4444', green = '#22c55e';
      if (phase === 'off') { m0.color.set(off); m1.color.set(off); m2.color.set(off); }
      else if (phase === 'red1') { m0.color.set(red); m1.color.set(off); m2.color.set(off); }
      else if (phase === 'red2') { m0.color.set(red); m1.color.set(red); m2.color.set(off); }
      else if (phase === 'red3') { m0.color.set(red); m1.color.set(red); m2.color.set(red); }
      else { m0.color.set(green); m1.color.set(green); m2.color.set(green); }
    },
  };
}
