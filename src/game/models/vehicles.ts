import * as THREE from 'three';
import { VEHICLE_MAP } from '../../../shared/gameData.ts';
import { CustomizationLoadout, VehicleId } from '../../../shared/types.ts';
import {
  getSoftCircleTexture,
  getVehiclePatternTexture,
  getVinylBumpTexture,
  getWakeFoamTexture,
  getWoodBumpTexture,
  getWoodPlankTexture,
} from '../textures.ts';
import { CapybaraRig, createCapybara } from './capybara.ts';

export interface VehicleRig {
  group: THREE.Group;
  tiltGroup: THREE.Group;
  capybara: CapybaraRig;
  boostMeshes: THREE.Group[];
  wakeMesh: THREE.Mesh;
  foamRing: THREE.Mesh;
  shadowDisc: THREE.Mesh;
  animate: (
    time: number,
    speedNorm: number,
    steer: number,
    isAirborne: boolean,
    isBoosting: boolean,
    isVictory: boolean
  ) => void;
}

function getBoostColor(boostEffect?: string): string {
  if (boostEffect === 'sunflare') return '#fbbf24';
  if (boostEffect === 'ice_nova') return '#67e8f9';
  if (boostEffect === 'fire_plume') return '#ff4d2d';
  if (boostEffect === 'gold_jets') return '#facc15';
  return '#22d3ee';
}

function addDeckDecor(parent: THREE.Group, decor: string | undefined, offset: THREE.Vector3) {
  if (!decor || decor === 'none') return;
  const g = new THREE.Group();
  g.position.copy(offset);

  if (decor === 'mini_duck') {
    const yellow = new THREE.MeshPhysicalMaterial({ color: '#ffd43b', roughness: 0.14, clearcoat: 1.0 });
    const orange = new THREE.MeshStandardMaterial({ color: '#ff8a00', roughness: 0.28 });
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 10), yellow);
    body.scale.set(1, 0.8, 1.25);
    g.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 10), yellow);
    head.position.set(0, 0.16, 0.12);
    g.add(head);
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.12, 8), orange);
    beak.rotation.x = Math.PI * 0.5;
    beak.position.set(0, 0.15, 0.24);
    g.add(beak);
  } else if (decor === 'umbrella') {
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.025, 0.95, 6),
      new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.45 })
    );
    pole.position.y = 0.45;
    pole.rotation.z = -0.25;
    g.add(pole);
    const canopy = new THREE.Mesh(
      new THREE.ConeGeometry(0.46, 0.2, 10),
      new THREE.MeshStandardMaterial({ color: '#ec4899', roughness: 0.45 })
    );
    canopy.position.set(0.12, 0.88, 0);
    canopy.rotation.z = -0.25;
    g.add(canopy);
  } else if (decor === 'flag') {
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.022, 1.15, 6),
      new THREE.MeshStandardMaterial({ color: '#f8fafc', metalness: 0.72, roughness: 0.22 })
    );
    pole.position.y = 0.57;
    g.add(pole);
    const flag = new THREE.Mesh(
      new THREE.BoxGeometry(0.03, 0.3, 0.54),
      new THREE.MeshStandardMaterial({ color: '#ff6b6b', roughness: 0.58 })
    );
    flag.position.set(0, 0.94, -0.27);
    g.add(flag);
  } else if (decor === 'tiki_torch') {
    const stick = new THREE.Mesh(
      new THREE.CylinderGeometry(0.04, 0.03, 0.86, 8),
      new THREE.MeshStandardMaterial({ color: '#7c4d25', roughness: 0.85 })
    );
    stick.position.y = 0.43;
    g.add(stick);
    const cup = new THREE.Mesh(
      new THREE.CylinderGeometry(0.1, 0.05, 0.18, 8),
      new THREE.MeshStandardMaterial({ color: '#5b3617', roughness: 0.8 })
    );
    cup.position.y = 0.86;
    g.add(cup);
    const flame = new THREE.Mesh(
      new THREE.ConeGeometry(0.085, 0.28, 8),
      new THREE.MeshBasicMaterial({ color: '#ffb703' })
    );
    flame.position.y = 1.06;
    g.add(flame);
  }

  parent.add(g);
}

export function createVehicle(loadout: Partial<CustomizationLoadout>, showWake = true): VehicleRig {
  const vehicleId: VehicleId = loadout.vehicleId && VEHICLE_MAP[loadout.vehicleId] ? loadout.vehicleId : 'pool_float';
  const def = VEHICLE_MAP[vehicleId];
  const primaryColor = loadout.vehicleColor || def.defaultColor;
  const patternTex = getVehiclePatternTexture(primaryColor, loadout.vehiclePattern || 'stripes', def.accentColor);
  const vinylBump = getVinylBumpTexture();
  const woodBump = getWoodBumpTexture();

  const group = new THREE.Group();
  const tiltGroup = new THREE.Group();
  group.add(tiltGroup);

  const vinylMat = new THREE.MeshPhysicalMaterial({
    map: patternTex,
    bumpMap: vinylBump,
    bumpScale: 0.062,
    roughness: 0.28,
    metalness: 0.04,
    clearcoat: 0.56,
    clearcoatRoughness: 0.16,
  });

  const trimMat = new THREE.MeshPhysicalMaterial({
    color: def.accentColor,
    roughness: 0.34,
    metalness: 0.2,
    clearcoat: 0.45,
  });

  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: '#1b2430',
    roughness: 0.42,
    metalness: 0.28,
  });

  const ropeMat = new THREE.MeshStandardMaterial({
    color: '#f5ead2',
    roughness: 0.9,
  });

  const cheekMat = new THREE.MeshStandardMaterial({
    color: '#ff7b89',
    roughness: 0.65,
    transparent: true,
    opacity: 0.58,
  });

  const seatOffset = new THREE.Vector3(0, 0.36, -0.05);
  const decorOffset = new THREE.Vector3(0.62, 0.56, -0.78);
  const boostPositions: THREE.Vector3[] = [new THREE.Vector3(0, 0.45, -1.65)];

  if (vehicleId === 'pool_float') {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.14, 0.49, 26, 44), vinylMat);
    ring.rotation.x = Math.PI * 0.5;
    ring.position.y = 0.45;
    ring.castShadow = true;
    ring.receiveShadow = true;
    tiltGroup.add(ring);

    const innerPiping = new THREE.Mesh(new THREE.TorusGeometry(0.71, 0.08, 12, 32), trimMat);
    innerPiping.rotation.x = Math.PI * 0.5;
    innerPiping.position.y = 0.7;
    tiltGroup.add(innerPiping);

    // Outer perimeter braided safety rope loop with corner cleats
    const rope = new THREE.Mesh(new THREE.TorusGeometry(1.63, 0.038, 8, 36), ropeMat);
    rope.rotation.x = Math.PI * 0.5;
    rope.position.y = 0.45;
    tiltGroup.add(rope);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      const cleat = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.08, 0.11, 8), trimMat);
      cleat.position.set(Math.cos(a) * 1.6, 0.45, Math.sin(a) * 1.6);
      cleat.rotation.z = -Math.cos(a) * Math.PI * 0.5;
      cleat.rotation.x = Math.sin(a) * Math.PI * 0.5;
      tiltGroup.add(cleat);
    }

    const floor = new THREE.Mesh(
      new THREE.CylinderGeometry(0.88, 0.88, 0.15, 28),
      new THREE.MeshPhysicalMaterial({ color: '#0ea5e9', bumpMap: vinylBump, bumpScale: 0.03, roughness: 0.25, clearcoat: 0.65 })
    );
    floor.position.y = 0.25;
    tiltGroup.add(floor);

    for (const sx of [-1, 1]) {
      const handle = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.052, 12, 16), trimMat);
      handle.position.set(sx * 1.2, 0.79, 0.28);
      handle.rotation.y = Math.PI * 0.5;
      tiltGroup.add(handle);
    }
    const valve = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.095, 0.14, 12), trimMat);
    valve.position.set(-0.56, 0.92, -0.95);
    tiltGroup.add(valve);
    const bolster = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.86, 12, 18), trimMat);
    bolster.rotation.z = Math.PI * 0.5;
    bolster.position.set(0, 0.9, -1.08);
    tiltGroup.add(bolster);
    seatOffset.set(0, 0.28, -0.02);
  } else if (vehicleId === 'rubber_duck') {
    const yellowMat = new THREE.MeshPhysicalMaterial({
      color: primaryColor,
      bumpMap: vinylBump,
      bumpScale: 0.036,
      roughness: 0.26,
      clearcoat: 0.58,
      clearcoatRoughness: 0.16,
    });
    const orangeMat = new THREE.MeshPhysicalMaterial({ color: '#e67a00', roughness: 0.3, clearcoat: 0.48 });

    const hull = new THREE.Mesh(new THREE.SphereGeometry(1.18, 30, 22), yellowMat);
    hull.scale.set(1.07, 0.58, 1.38);
    hull.position.set(0, 0.45, -0.1);
    hull.castShadow = true;
    hull.receiveShadow = true;
    tiltGroup.add(hull);

    // Subtle heat-welded waist seam ring around duck float
    const seam = new THREE.Mesh(new THREE.TorusGeometry(1.22, 0.025, 8, 36), orangeMat);
    seam.rotation.x = Math.PI * 0.5;
    seam.scale.set(1.02, 1.28, 1);
    seam.position.set(0, 0.46, -0.1);
    tiltGroup.add(seam);

    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.59, 0.79, 22), yellowMat);
    neck.position.set(0, 0.98, 1.05);
    neck.rotation.x = 0.18;
    neck.castShadow = true;
    tiltGroup.add(neck);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.57, 24, 20), yellowMat);
    head.position.set(0, 1.5, 1.15);
    head.castShadow = true;
    tiltGroup.add(head);

    const beak = new THREE.Mesh(new THREE.SphereGeometry(0.34, 18, 14), orangeMat);
    beak.scale.set(1.08, 0.46, 1.38);
    beak.position.set(0, 1.4, 1.64);
    tiltGroup.add(beak);

    for (const sx of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.092, 12, 12), darkTrimMat);
      eye.position.set(sx * 0.31, 1.58, 1.6);
      tiltGroup.add(eye);
      const gleam = new THREE.Mesh(new THREE.SphereGeometry(0.032, 6, 6), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
      gleam.position.set(sx * 0.33, 1.61, 1.67);
      tiltGroup.add(gleam);
      const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 8), cheekMat);
      cheek.scale.set(1, 0.65, 0.6);
      cheek.position.set(sx * 0.42, 1.4, 1.47);
      tiltGroup.add(cheek);
      const wing = new THREE.Mesh(new THREE.SphereGeometry(0.58, 18, 14), yellowMat);
      wing.scale.set(0.35, 0.56, 1.3);
      wing.position.set(sx * 1.15, 0.62, -0.15);
      wing.rotation.z = sx * 0.25;
      tiltGroup.add(wing);
    }

    const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.28, 8), yellowMat);
    tuft.position.set(0, 2.08, 1.05);
    tuft.rotation.x = -0.35;
    tiltGroup.add(tuft);

    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.45, 0.78, 14), yellowMat);
    tail.rotation.x = -0.9;
    tail.position.set(0, 0.85, -1.52);
    tiltGroup.add(tail);
    seatOffset.set(0, 0.76, -0.12);
    decorOffset.set(0.7, 0.75, -0.85);
    boostPositions[0].set(0, 0.45, -1.8);
  } else if (vehicleId === 'jet_ski') {
    const hullMat = new THREE.MeshPhysicalMaterial({
      map: patternTex,
      roughness: 0.24,
      metalness: 0.22,
      clearcoat: 0.62,
      clearcoatRoughness: 0.14,
    });
    const hull = new THREE.Mesh(new THREE.BoxGeometry(1.44, 0.52, 3.16), hullMat);
    hull.position.set(0, 0.38, -0.05);
    hull.castShadow = true;
    tiltGroup.add(hull);

    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.88, 1.54, 4), hullMat);
    nose.rotation.x = Math.PI * 0.5;
    nose.rotation.y = Math.PI * 0.25;
    nose.scale.set(1.12, 1, 0.52);
    nose.position.set(0, 0.42, 1.88);
    nose.castShadow = true;
    tiltGroup.add(nose);

    for (const sx of [-1, 1]) {
      const sponson = new THREE.Mesh(new THREE.CapsuleGeometry(0.255, 2.38, 12, 16), trimMat);
      sponson.rotation.x = Math.PI * 0.5;
      sponson.position.set(sx * 0.82, 0.28, -0.1);
      sponson.castShadow = true;
      tiltGroup.add(sponson);

      const intake = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 0.55), darkTrimMat);
      intake.position.set(sx * 0.74, 0.58, 0.65);
      tiltGroup.add(intake);

      const jetNozzle = new THREE.Mesh(
        new THREE.CylinderGeometry(0.19, 0.24, 0.34, 14),
        new THREE.MeshStandardMaterial({ color: '#475569', metalness: 0.9, roughness: 0.18 })
      );
      jetNozzle.rotation.x = Math.PI * 0.5;
      jetNozzle.position.set(sx * 0.34, 0.36, -1.7);
      tiltGroup.add(jetNozzle);

      const glowRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.18, 0.025, 8, 16),
        new THREE.MeshBasicMaterial({ color: '#38bdf8' })
      );
      glowRing.position.set(sx * 0.34, 0.36, -1.87);
      tiltGroup.add(glowRing);
    }

    const seat = new THREE.Mesh(new THREE.CapsuleGeometry(0.34, 1.2, 12, 16), darkTrimMat);
    seat.rotation.x = Math.PI * 0.5;
    seat.position.set(0, 0.68, -0.2);
    tiltGroup.add(seat);

    const consoleM = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.56, 0.64), darkTrimMat);
    consoleM.position.set(0, 0.86, 0.85);
    consoleM.rotation.x = -0.3;
    tiltGroup.add(consoleM);

    const visor = new THREE.Mesh(
      new THREE.BoxGeometry(0.78, 0.44, 0.08),
      new THREE.MeshPhysicalMaterial({ color: '#bae6fd', roughness: 0.04, clearcoat: 1, transparent: true, opacity: 0.74 })
    );
    visor.position.set(0, 1.18, 1.06);
    visor.rotation.x = -0.55;
    tiltGroup.add(visor);

    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 1.3, 12), trimMat);
    bar.rotation.z = Math.PI * 0.5;
    bar.position.set(0, 1.07, 0.66);
    tiltGroup.add(bar);

    seatOffset.set(0, 0.74, -0.2);
    decorOffset.set(0.55, 0.7, -1.25);
    boostPositions.length = 0;
    boostPositions.push(new THREE.Vector3(-0.34, 0.38, -1.88), new THREE.Vector3(0.34, 0.38, -1.88));
  } else if (vehicleId === 'flamingo') {
    const pinkMat = new THREE.MeshPhysicalMaterial({
      color: primaryColor,
      bumpMap: vinylBump,
      bumpScale: 0.048,
      roughness: 0.28,
      clearcoat: 0.55,
      clearcoatRoughness: 0.16,
    });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.18, 0.47, 24, 42), pinkMat);
    ring.rotation.x = Math.PI * 0.5;
    ring.position.y = 0.45;
    ring.castShadow = true;
    tiltGroup.add(ring);

    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.86, 0.86, 0.15, 24), pinkMat);
    base.position.y = 0.25;
    tiltGroup.add(base);

    const neckCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.55, 1.15),
      new THREE.Vector3(0, 1.35, 1.5),
      new THREE.Vector3(0, 2.08, 1.25),
      new THREE.Vector3(0, 2.28, 1.44),
    ]);
    const neck = new THREE.Mesh(new THREE.TubeGeometry(neckCurve, 26, 0.245, 16, false), pinkMat);
    neck.castShadow = true;
    tiltGroup.add(neck);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.32, 18, 16), pinkMat);
    head.position.set(0, 2.28, 1.49);
    tiltGroup.add(head);

    const beakWhite = new THREE.Mesh(new THREE.ConeGeometry(0.165, 0.44, 14), new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.26 }));
    beakWhite.rotation.x = Math.PI * 0.68;
    beakWhite.position.set(0, 2.18, 1.83);
    tiltGroup.add(beakWhite);

    const beakTip = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.23, 12), darkTrimMat);
    beakTip.rotation.x = Math.PI * 0.82;
    beakTip.position.set(0, 2.0, 1.93);
    tiltGroup.add(beakTip);

    for (const sx of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.058, 10, 10), darkTrimMat);
      eye.position.set(sx * 0.22, 2.34, 1.67);
      tiltGroup.add(eye);
      const wing = new THREE.Mesh(new THREE.SphereGeometry(0.66, 18, 14), pinkMat);
      wing.scale.set(0.36, 0.56, 1.38);
      wing.position.set(sx * 1.26, 0.72, -0.15);
      tiltGroup.add(wing);
    }
    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.46, 0.86, 14), pinkMat);
    tail.rotation.x = -0.8;
    tail.position.set(0, 0.92, -1.35);
    tiltGroup.add(tail);

    seatOffset.set(0, 0.32, -0.05);
    decorOffset.set(0.75, 0.75, -0.78);
    boostPositions[0].set(0, 0.46, -1.72);
  } else if (vehicleId === 'shark') {
    const sharkMat = new THREE.MeshPhysicalMaterial({
      color: primaryColor,
      bumpMap: vinylBump,
      bumpScale: 0.04,
      roughness: 0.28,
      metalness: 0.12,
      clearcoat: 0.55,
    });
    const bellyMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.26 });

    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.8, 2.18, 18, 28), sharkMat);
    body.rotation.x = Math.PI * 0.5;
    body.scale.set(1.13, 1.0, 0.8);
    body.position.set(0, 0.46, 0.1);
    body.castShadow = true;
    tiltGroup.add(body);

    const belly = new THREE.Mesh(new THREE.CapsuleGeometry(0.7, 1.94, 14, 20), bellyMat);
    belly.rotation.x = Math.PI * 0.5;
    belly.scale.set(1.06, 0.95, 0.45);
    belly.position.set(0, 0.26, 0.12);
    tiltGroup.add(belly);

    const finShape = new THREE.Shape();
    finShape.moveTo(0, 0);
    finShape.quadraticCurveTo(0.28, 0.82, -0.24, 1.04);
    finShape.quadraticCurveTo(-0.48, 0.42, -0.68, 0);
    finShape.closePath();
    const dorsal = new THREE.Mesh(
      new THREE.ExtrudeGeometry(finShape, { depth: 0.16, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.04 }),
      sharkMat
    );
    dorsal.rotation.y = Math.PI * 0.5;
    dorsal.position.set(-0.08, 0.86, -0.78);
    tiltGroup.add(dorsal);

    for (const sx of [-1, 1]) {
      const pec = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.12, 0.76), sharkMat);
      pec.position.set(sx * 1.17, 0.35, 0.42);
      pec.rotation.y = sx * -0.4;
      pec.rotation.z = sx * -0.18;
      tiltGroup.add(pec);
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.095, 10, 10), darkTrimMat);
      eye.position.set(sx * 0.69, 0.65, 1.21);
      tiltGroup.add(eye);
      for (let g = 0; g < 3; g++) {
        const gill = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.28, 0.055), darkTrimMat);
        gill.position.set(sx * 0.87, 0.52, 0.84 - g * 0.15);
        tiltGroup.add(gill);
      }
    }

    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.72, 1.16, 4), sharkMat);
    tail.scale.set(0.22, 1.24, 1.0);
    tail.rotation.x = -0.3;
    tail.position.set(0, 0.78, -1.8);
    tiltGroup.add(tail);

    seatOffset.set(0, 0.86, 0.08);
    decorOffset.set(0.65, 0.6, -0.95);
    boostPositions[0].set(0, 0.45, -2.0);
  } else if (vehicleId === 'pirate_ship') {
    const woodTex = getWoodPlankTexture(primaryColor);
    const woodMat = new THREE.MeshStandardMaterial({
      map: woodTex,
      bumpMap: woodBump,
      bumpScale: 0.08,
      roughness: 0.66,
      metalness: 0.06,
    });
    const goldMat = new THREE.MeshStandardMaterial({ color: '#f5b041', metalness: 0.92, roughness: 0.18 });

    const hull = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.88, 3.24), woodMat);
    hull.position.set(0, 0.44, -0.05);
    hull.castShadow = true;
    tiltGroup.add(hull);

    const bow = new THREE.Mesh(new THREE.ConeGeometry(1.1, 1.48, 4), woodMat);
    bow.rotation.x = Math.PI * 0.5;
    bow.rotation.y = Math.PI * 0.25;
    bow.scale.set(1.22, 1.0, 0.62);
    bow.position.set(0, 0.48, 1.98);
    bow.castShadow = true;
    tiltGroup.add(bow);

    const sprit = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.14, 1.32, 10), woodMat);
    sprit.rotation.x = Math.PI * 0.42;
    sprit.position.set(0, 0.96, 2.4);
    tiltGroup.add(sprit);

    const stern = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.52, 0.92), woodMat);
    stern.position.set(0, 1.06, -1.25);
    tiltGroup.add(stern);

    // Glowing stern brass lantern + housing
    const lanternCap = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.1, 8), goldMat);
    lanternCap.position.set(0, 1.66, -1.68);
    tiltGroup.add(lanternCap);
    const lantern = new THREE.Mesh(
      new THREE.SphereGeometry(0.18, 12, 10),
      new THREE.MeshBasicMaterial({ color: '#fef08a' })
    );
    lantern.position.set(0, 1.48, -1.68);
    tiltGroup.add(lantern);

    for (const sx of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.24, 3.24), goldMat);
      rail.position.set(sx * 0.94, 0.94, -0.05);
      tiltGroup.add(rail);
      const cannon = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.135, 0.52, 12), darkTrimMat);
      cannon.rotation.z = Math.PI * 0.5;
      cannon.position.set(sx * 1.08, 0.68, 0.3);
      tiltGroup.add(cannon);
      // Mast rigging stays
      const stay = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 2.2, 4), ropeMat);
      stay.position.set(sx * 0.52, 1.85, 0.85);
      stay.rotation.z = sx * 0.42;
      tiltGroup.add(stay);
    }

    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.115, 2.45, 10), woodMat);
    mast.position.set(0, 1.76, 1.05);
    tiltGroup.add(mast);

    const sail = new THREE.Mesh(
      new THREE.PlaneGeometry(1.62, 1.12),
      new THREE.MeshStandardMaterial({
        map: getVehiclePatternTexture('#f8fafc', 'stripes', '#ef4444'),
        side: THREE.DoubleSide,
        roughness: 0.72,
      })
    );
    sail.position.set(0, 2.04, 1.16);
    tiltGroup.add(sail);

    seatOffset.set(0, 0.85, -0.1);
    decorOffset.set(0.75, 1.28, -1.35);
    boostPositions[0].set(0, 0.55, -1.9);
  } else if (vehicleId === 'golden_swan') {
    const goldMat = new THREE.MeshPhysicalMaterial({
      color: primaryColor,
      metalness: 0.88,
      roughness: 0.22,
      clearcoat: 0.62,
      clearcoatRoughness: 0.12,
    });
    const ivoryMat = new THREE.MeshPhysicalMaterial({ color: '#e8dfc2', roughness: 0.36, metalness: 0.16, clearcoat: 0.45 });

    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.19, 0.48, 26, 44), goldMat);
    ring.rotation.x = Math.PI * 0.5;
    ring.position.y = 0.46;
    ring.castShadow = true;
    tiltGroup.add(ring);

    const cushion = new THREE.Mesh(new THREE.CylinderGeometry(0.88, 0.88, 0.22, 26), ivoryMat);
    cushion.position.y = 0.3;
    tiltGroup.add(cushion);

    const neckCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.58, 1.18),
      new THREE.Vector3(0, 1.48, 1.58),
      new THREE.Vector3(0, 2.12, 1.18),
      new THREE.Vector3(0, 2.25, 1.44),
    ]);
    const neck = new THREE.Mesh(new THREE.TubeGeometry(neckCurve, 26, 0.245, 18, false), goldMat);
    neck.castShadow = true;
    tiltGroup.add(neck);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.32, 18, 16), goldMat);
    head.position.set(0, 2.25, 1.49);
    tiltGroup.add(head);

    const crown = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.34, 6), ivoryMat);
    crown.position.set(0, 2.58, 1.46);
    tiltGroup.add(crown);

    for (const sx of [-1, 1]) {
      for (let f = 0; f < 5; f++) {
        const feather = new THREE.Mesh(new THREE.SphereGeometry(0.46 - f * 0.05, 14, 12), f % 2 === 1 ? ivoryMat : goldMat);
        feather.scale.set(0.3, 0.55, 1.28);
        feather.position.set(sx * (1.28 + f * 0.08), 0.72 + f * 0.09, -0.05 - f * 0.3);
        feather.rotation.x = 0.24;
        tiltGroup.add(feather);
      }
    }

    seatOffset.set(0, 0.36, -0.05);
    decorOffset.set(0.68, 0.85, -0.92);
    boostPositions.length = 0;
    boostPositions.push(new THREE.Vector3(-0.4, 0.48, -1.7), new THREE.Vector3(0.4, 0.48, -1.7));
  } else if (vehicleId === 'rocket_float') {
    const bodyMat = new THREE.MeshPhysicalMaterial({
      map: patternTex,
      roughness: 0.24,
      metalness: 0.42,
      clearcoat: 0.62,
    });
    const redMat = new THREE.MeshPhysicalMaterial({ color: '#e0482b', roughness: 0.28, metalness: 0.22, clearcoat: 0.52 });
    const metalMat = new THREE.MeshStandardMaterial({ color: '#475569', metalness: 0.92, roughness: 0.18 });

    const fuselage = new THREE.Mesh(new THREE.CapsuleGeometry(0.78, 2.12, 18, 28), bodyMat);
    fuselage.rotation.x = Math.PI * 0.5;
    fuselage.position.set(0, 0.52, -0.05);
    fuselage.castShadow = true;
    tiltGroup.add(fuselage);

    const nosecone = new THREE.Mesh(new THREE.ConeGeometry(0.8, 1.32, 26), redMat);
    nosecone.rotation.x = Math.PI * 0.5;
    nosecone.position.set(0, 0.52, 2.0);
    nosecone.castShadow = true;
    tiltGroup.add(nosecone);

    for (const sx of [-1, 1]) {
      const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.33, 1.72, 18), metalMat);
      pod.rotation.x = Math.PI * 0.5;
      pod.position.set(sx * 0.9, 0.46, -0.9);
      pod.castShadow = true;
      tiltGroup.add(pod);

      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.058, 12, 18), redMat);
      ring.position.set(sx * 0.9, 0.46, -1.75);
      tiltGroup.add(ring);

      const coreGlow = new THREE.Mesh(
        new THREE.CircleGeometry(0.22, 14),
        new THREE.MeshBasicMaterial({ color: '#bae6fd' })
      );
      coreGlow.rotation.y = Math.PI;
      coreGlow.position.set(sx * 0.9, 0.46, -1.78);
      tiltGroup.add(coreGlow);

      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.1, 1.02), redMat);
      fin.position.set(sx * 1.18, 0.48, -0.9);
      fin.rotation.y = sx * -0.35;
      tiltGroup.add(fin);
    }

    const finTop = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.78, 0.86), redMat);
    finTop.position.set(0, 1.26, -1.25);
    tiltGroup.add(finTop);

    seatOffset.set(0, 0.96, 0.1);
    decorOffset.set(0.72, 0.8, -0.3);
    boostPositions.length = 0;
    boostPositions.push(new THREE.Vector3(-0.9, 0.46, -1.94), new THREE.Vector3(0.9, 0.46, -1.94));
  }

  addDeckDecor(tiltGroup, loadout.deckDecor, decorOffset);

  // Dual-layer glowing plasma boost cones (bright white inner core + colored outer flame)
  const boostColor = getBoostColor(loadout.boostEffect);
  const boostMeshes: THREE.Group[] = [];
  for (const pos of boostPositions) {
    const flameGroup = new THREE.Group();
    flameGroup.position.copy(pos).add(new THREE.Vector3(0, 0, -0.7));
    const outer = new THREE.Mesh(
      new THREE.ConeGeometry(0.4, 2.0, 12),
      new THREE.MeshBasicMaterial({ color: boostColor, transparent: true, opacity: 0.78 })
    );
    outer.rotation.x = -Math.PI * 0.5;
    flameGroup.add(outer);
    const inner = new THREE.Mesh(
      new THREE.ConeGeometry(0.19, 1.25, 10),
      new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.96 })
    );
    inner.rotation.x = -Math.PI * 0.5;
    inner.position.z = 0.28;
    flameGroup.add(inner);
    flameGroup.visible = false;
    tiltGroup.add(flameGroup);
    boostMeshes.push(flameGroup);
  }

  // Soft grounded contact shadow disc (especially crisp on jumps & beach sand)
  const shadowDisc = new THREE.Mesh(
    new THREE.PlaneGeometry(3.9, 4.5),
    new THREE.MeshBasicMaterial({ map: getSoftCircleTexture(), transparent: true, depthWrite: false, opacity: 0.64 })
  );
  shadowDisc.rotation.x = -Math.PI * 0.5;
  shadowDisc.position.y = 0.05;
  group.add(shadowDisc);

  // Subtle grounded contact shadow directly beneath the capybara inside the float
  const riderShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.55, 1.75),
    new THREE.MeshBasicMaterial({ map: getSoftCircleTexture(), transparent: true, depthWrite: false, opacity: 0.44 })
  );
  riderShadow.rotation.x = -Math.PI * 0.5;
  riderShadow.position.copy(seatOffset).add(new THREE.Vector3(0, 0.06, -0.02));
  tiltGroup.add(riderShadow);

  // Waterline contact foam collar (restrained off-white)
  const foamRing = new THREE.Mesh(
    new THREE.RingGeometry(1.36, 1.98, 32),
    new THREE.MeshBasicMaterial({ color: '#dcecef', transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide })
  );
  foamRing.rotation.x = -Math.PI * 0.5;
  foamRing.position.y = 0.08;
  group.add(foamRing);

  // Upgraded V-shaped bubbly wake ribbon
  const wakeMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(5.6, 11.4),
    new THREE.MeshBasicMaterial({
      map: getWakeFoamTexture(),
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  wakeMesh.rotation.x = -Math.PI * 0.5;
  wakeMesh.rotation.z = Math.PI;
  wakeMesh.position.set(0, 0.07, -6.1);
  wakeMesh.visible = showWake;
  group.add(wakeMesh);

  const capybara = createCapybara(loadout);
  capybara.group.position.copy(seatOffset);
  tiltGroup.add(capybara.group);

  return {
    group,
    tiltGroup,
    capybara,
    boostMeshes,
    wakeMesh,
    foamRing,
    shadowDisc,
    animate(time, speedNorm, steer, isAirborne, isBoosting, isVictory) {
      const bob = isAirborne ? 0 : Math.sin(time * (4.2 + speedNorm * 2.6)) * 0.06;
      tiltGroup.position.y = bob;
      tiltGroup.rotation.z = THREE.MathUtils.lerp(tiltGroup.rotation.z, -steer * 0.25, 0.18);
      tiltGroup.rotation.x = THREE.MathUtils.lerp(
        tiltGroup.rotation.x,
        isAirborne ? -0.2 : isBoosting ? -0.11 : -speedNorm * 0.05,
        0.16
      );

      shadowDisc.scale.setScalar(isAirborne ? 0.72 : 1.0);
      (shadowDisc.material as THREE.MeshBasicMaterial).opacity = isAirborne ? 0.34 : 0.62;

      foamRing.visible = !isAirborne;
      if (!isAirborne) {
        const ringPulse = 0.96 + Math.sin(time * 6) * 0.065 + speedNorm * 0.16;
        foamRing.scale.setScalar(ringPulse);
        (foamRing.material as THREE.MeshBasicMaterial).opacity = 0.26 + speedNorm * 0.26;
      }

      if (showWake) {
        wakeMesh.visible = !isAirborne && speedNorm > 0.08;
        if (wakeMesh.visible) {
          const wMat = wakeMesh.material as THREE.MeshBasicMaterial;
          wMat.opacity = Math.min(0.76, speedNorm * (isBoosting ? 1.02 : 0.72));
          wakeMesh.scale.set(0.84 + speedNorm * 0.48, 0.74 + speedNorm * (isBoosting ? 0.95 : 0.58), 1);
          wakeMesh.rotation.z = Math.PI + steer * 0.16;
        }
      }

      for (const fm of boostMeshes) {
        fm.visible = isBoosting;
        if (isBoosting) {
          const pulse = 0.86 + Math.sin(time * 48) * 0.26;
          fm.scale.set(0.92 + pulse * 0.2, pulse * 1.35, 0.92 + pulse * 0.2);
        }
      }

      capybara.animate(time, speedNorm, steer, isAirborne, isBoosting, isVictory);
    },
  };
}
