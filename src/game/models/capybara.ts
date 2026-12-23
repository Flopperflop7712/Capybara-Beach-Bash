import * as THREE from 'three';
import { FUR_HEX } from '../../../shared/gameData.ts';
import { CustomizationLoadout } from '../../../shared/types.ts';
import { getFurBumpTexture, getFurTexture, getHawaiianShirtTexture } from '../textures.ts';

export interface CapybaraRig {
  group: THREE.Group;
  bodyPivot: THREE.Group;
  headPivot: THREE.Group;
  earLeft: THREE.Group;
  earRight: THREE.Group;
  pawLeft: THREE.Mesh;
  pawRight: THREE.Mesh;
  animate: (
    time: number,
    speedNorm: number,
    steer: number,
    isAirborne: boolean,
    isBoosting: boolean,
    isVictory: boolean
  ) => void;
}

export function createCapybara(loadout: Partial<CustomizationLoadout>): CapybaraRig {
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const furHex = FUR_HEX[loadout.furColor || 'chestnut'] || '#8b5e3c';
  const furBase = new THREE.Color(furHex);
  const furTex = getFurTexture(furHex);
  const furBump = getFurBumpTexture();

  // Velvet-sheen plush fur with tactile bump depth and natural warm edge highlights
  const furMat = new THREE.MeshPhysicalMaterial({
    map: furTex,
    bumpMap: furBump,
    bumpScale: 0.072,
    roughness: 0.94,
    metalness: 0.0,
    sheen: 0.36,
    sheenRoughness: 0.78,
    sheenColor: furBase.clone().lerp(new THREE.Color('#e6d2b3'), 0.35),
  });

  const snoutMat = new THREE.MeshPhysicalMaterial({
    color: furBase.clone().multiplyScalar(0.68),
    bumpMap: furBump,
    bumpScale: 0.04,
    roughness: 0.88,
    metalness: 0.0,
    sheen: 0.22,
    sheenRoughness: 0.82,
    sheenColor: new THREE.Color('#d9c2a3'),
  });

  const darkMat = new THREE.MeshPhysicalMaterial({
    color: '#120d0b',
    roughness: 0.14,
    metalness: 0.05,
    clearcoat: 0.82,
    clearcoatRoughness: 0.08,
  });

  const noseMat = new THREE.MeshPhysicalMaterial({
    color: '#1e1411',
    roughness: 0.36,
    clearcoat: 0.42,
    clearcoatRoughness: 0.22,
  });

  const cheekMat = new THREE.MeshStandardMaterial({
    color: '#e07a6f',
    roughness: 0.92,
    transparent: true,
    opacity: 0.32,
  });

  const highlightMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  const whiskerMat = new THREE.MeshStandardMaterial({ color: '#2b1e16', roughness: 0.7 });

  // Plump rounded barrel torso with adorable proportions
  const bodyMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.49, 0.56, 16, 26), furMat);
  bodyMesh.rotation.x = Math.PI * 0.5 - 0.2;
  bodyMesh.scale.set(1.11, 1.0, 0.98);
  bodyMesh.position.set(0, 0.54, -0.05);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  bodyPivot.add(bodyMesh);

  // Cute round rump cushion & tiny fluffy tail nub
  const rump = new THREE.Mesh(new THREE.SphereGeometry(0.47, 18, 16), furMat);
  rump.scale.set(1.06, 0.94, 0.96);
  rump.position.set(0, 0.46, -0.35);
  rump.castShadow = true;
  bodyPivot.add(rump);

  const tailNub = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), snoutMat);
  tailNub.scale.set(1.0, 0.85, 1.2);
  tailNub.position.set(0, 0.36, -0.78);
  bodyPivot.add(tailNub);

  // Soft warm plush belly & fluffy chest ruff
  const bellyMat = new THREE.MeshPhysicalMaterial({
    color: furBase.clone().lerp(new THREE.Color('#e3ceb4'), 0.28),
    bumpMap: furBump,
    bumpScale: 0.044,
    roughness: 0.96,
    sheen: 0.28,
    sheenRoughness: 0.82,
    sheenColor: new THREE.Color('#ead9c3'),
  });
  const bellyMesh = new THREE.Mesh(new THREE.SphereGeometry(0.42, 16, 14), bellyMat);
  bellyMesh.scale.set(0.98, 0.84, 1.14);
  bellyMesh.position.set(0, 0.45, 0.04);
  bodyPivot.add(bellyMesh);

  const chest = new THREE.Mesh(new THREE.SphereGeometry(0.36, 16, 14), bellyMat);
  chest.scale.set(1.08, 0.94, 0.74);
  chest.position.set(0, 0.68, 0.34);
  bodyPivot.add(chest);

  // Chunky back legs & sculpted paw pads
  const legGeo = new THREE.CapsuleGeometry(0.155, 0.18, 10, 14);
  for (const sx of [-1, 1]) {
    const leg = new THREE.Mesh(legGeo, snoutMat);
    leg.position.set(sx * 0.39, 0.26, -0.34);
    leg.rotation.x = Math.PI * 0.36;
    leg.castShadow = true;
    bodyPivot.add(leg);
    const pawPad = new THREE.Mesh(new THREE.SphereGeometry(0.135, 12, 10), noseMat);
    pawPad.scale.set(1.12, 0.55, 1.38);
    pawPad.position.set(sx * 0.41, 0.16, -0.18);
    bodyPivot.add(pawPad);
    // Cute toe bumps
    for (let t = -1; t <= 1; t++) {
      const toe = new THREE.Mesh(new THREE.SphereGeometry(0.042, 8, 6), snoutMat);
      toe.position.set(sx * 0.41 + t * 0.06, 0.15, -0.05);
      bodyPivot.add(toe);
    }
  }

  // Front steering paws
  const pawGeo = new THREE.CapsuleGeometry(0.13, 0.29, 10, 14);
  const pawLeft = new THREE.Mesh(pawGeo, snoutMat);
  pawLeft.position.set(-0.37, 0.54, 0.44);
  pawLeft.rotation.x = Math.PI * 0.38;
  pawLeft.rotation.z = -0.25;
  pawLeft.castShadow = true;
  bodyPivot.add(pawLeft);

  const pawRight = new THREE.Mesh(pawGeo, snoutMat);
  pawRight.position.set(0.37, 0.54, 0.44);
  pawRight.rotation.x = Math.PI * 0.38;
  pawRight.rotation.z = 0.25;
  pawRight.castShadow = true;
  bodyPivot.add(pawRight);

  // Outfits
  if (loadout.outfit === 'hawaiian_shirt') {
    const shirtMat = new THREE.MeshStandardMaterial({
      map: getHawaiianShirtTexture(),
      roughness: 0.7,
    });
    const shirt = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.53, 0.59, 22), shirtMat);
    shirt.rotation.x = Math.PI * 0.5 - 0.2;
    shirt.position.set(0, 0.56, 0.0);
    shirt.scale.set(1.11, 1.0, 1.02);
    shirt.castShadow = true;
    bodyPivot.add(shirt);
    const collarMat = new THREE.MeshStandardMaterial({ color: '#fff8e7', roughness: 0.72 });
    for (const sx of [-1, 1]) {
      const collar = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.08, 0.21), collarMat);
      collar.position.set(sx * 0.17, 0.89, 0.26);
      collar.rotation.set(0.42, sx * -0.32, sx * 0.3);
      bodyPivot.add(collar);
    }
  } else if (loadout.outfit === 'captain_vest') {
    const vestMat = new THREE.MeshStandardMaterial({ color: '#1d4ed8', roughness: 0.6 });
    const goldBtnMat = new THREE.MeshStandardMaterial({ color: '#f4c542', metalness: 0.92, roughness: 0.16 });
    const vest = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.53, 0.55, 22), vestMat);
    vest.rotation.x = Math.PI * 0.5 - 0.2;
    vest.position.set(0, 0.56, 0.02);
    vest.scale.set(1.11, 1.0, 1.02);
    bodyPivot.add(vest);
    for (let i = -1; i <= 1; i++) {
      const btn = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 8), goldBtnMat);
      btn.position.set(i * 0.15, 0.9, 0.23);
      bodyPivot.add(btn);
    }
    // Gold epaulettes on shoulders
    for (const sx of [-1, 1]) {
      const ep = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.06, 0.22), goldBtnMat);
      ep.position.set(sx * 0.42, 0.82, 0.16);
      bodyPivot.add(ep);
    }
  } else if (loadout.outfit === 'float_bandana') {
    const scarfMat = new THREE.MeshStandardMaterial({ color: '#ef4444', roughness: 0.66 });
    const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.095, 14, 24), scarfMat);
    scarf.rotation.x = Math.PI * 0.42;
    scarf.position.set(0, 0.86, 0.22);
    bodyPivot.add(scarf);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, 0.44), scarfMat);
    tail.position.set(0.28, 0.84, -0.18);
    tail.rotation.y = 0.45;
    bodyPivot.add(tail);
  }

  // Head pivot
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.99, 0.36);
  bodyPivot.add(headPivot);

  // Soft broad plush head
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.4, 24, 20), furMat);
  skull.scale.set(1.03, 0.92, 1.18);
  skull.position.set(0, 0.11, 0);
  skull.castShadow = true;
  headPivot.add(skull);

  // Rounded chubby cheeks & rosy blush
  for (const sx of [-1, 1]) {
    const puff = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 12), furMat);
    puff.scale.set(0.88, 0.86, 1.1);
    puff.position.set(sx * 0.26, 0.02, 0.19);
    headPivot.add(puff);
    const blush = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), cheekMat);
    blush.scale.set(0.66, 0.58, 1.0);
    blush.position.set(sx * 0.31, 0.1, 0.34);
    headPivot.add(blush);
  }

  // Smooth sculpted capybara muzzle (no harsh boxy corners!)
  const snoutBody = new THREE.Mesh(new THREE.CapsuleGeometry(0.215, 0.24, 12, 20), snoutMat);
  snoutBody.rotation.x = Math.PI * 0.5;
  snoutBody.scale.set(1.12, 1.0, 0.92);
  snoutBody.position.set(0, 0.05, 0.42);
  snoutBody.castShadow = true;
  headPivot.add(snoutBody);

  const muzzlePad = new THREE.Mesh(new THREE.SphereGeometry(0.24, 18, 14), snoutMat);
  muzzlePad.scale.set(1.04, 0.8, 0.72);
  muzzlePad.position.set(0, 0.04, 0.61);
  headPivot.add(muzzlePad);

  // Glossy heart-like nose tip & cute nostrils
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.088, 14, 10), noseMat);
  nose.scale.set(1.38, 0.76, 0.68);
  nose.position.set(0, 0.12, 0.745);
  headPivot.add(nose);

  for (const sx of [-1, 1]) {
    const nost = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 8), darkMat);
    nost.scale.set(1.0, 0.72, 0.7);
    nost.position.set(sx * 0.068, 0.12, 0.785);
    headPivot.add(nost);

    // Delicate whiskers
    for (let w = 0; w < 2; w++) {
      const whisker = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.003, 0.18, 4), whiskerMat);
      whisker.rotation.z = Math.PI * 0.5 + sx * (w === 0 ? -0.14 : 0.08);
      whisker.rotation.y = sx * 0.35;
      whisker.position.set(sx * 0.25, 0.04 - w * 0.04, 0.62);
      headPivot.add(whisker);
    }
  }

  // Cheerful gentle smile + subtle chin tuft
  const mouthL = new THREE.Mesh(new THREE.TorusGeometry(0.062, 0.015, 8, 14, Math.PI), darkMat);
  mouthL.position.set(-0.056, -0.025, 0.74);
  mouthL.rotation.z = Math.PI;
  headPivot.add(mouthL);
  const mouthR = new THREE.Mesh(new THREE.TorusGeometry(0.062, 0.015, 8, 14, Math.PI), darkMat);
  mouthR.position.set(0.056, -0.025, 0.74);
  mouthR.rotation.z = Math.PI;
  headPivot.add(mouthR);

  // Cute layered forehead tuft
  const tuftA = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.18, 8), furMat);
  tuftA.position.set(0, 0.44, 0.12);
  tuftA.rotation.x = 0.42;
  headPivot.add(tuftA);
  const tuftB = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.13, 8), bellyMat);
  tuftB.position.set(0.07, 0.42, 0.15);
  tuftB.rotation.set(0.5, 0, -0.35);
  headPivot.add(tuftB);

  // Expressive glossy eyes with double catchlights & animated brows
  const eyes: THREE.Group[] = [];
  const brows: THREE.Mesh[] = [];
  const eyeGeo = new THREE.SphereGeometry(0.068, 16, 14);
  const catchGeo = new THREE.SphereGeometry(0.024, 8, 8);
  const smallCatchGeo = new THREE.SphereGeometry(0.012, 6, 6);
  for (const sx of [-1, 1]) {
    const eyeGroup = new THREE.Group();
    eyeGroup.position.set(sx * 0.285, 0.23, 0.25);
    eyeGroup.add(new THREE.Mesh(eyeGeo, darkMat));
    const c1 = new THREE.Mesh(catchGeo, highlightMat);
    c1.position.set(sx * -0.015, 0.026, 0.056);
    eyeGroup.add(c1);
    const c2 = new THREE.Mesh(smallCatchGeo, highlightMat);
    c2.position.set(sx * 0.018, -0.018, 0.058);
    eyeGroup.add(c2);
    headPivot.add(eyeGroup);
    eyes.push(eyeGroup);

    const brow = new THREE.Mesh(new THREE.CapsuleGeometry(0.022, 0.085, 6, 8), snoutMat);
    brow.rotation.z = Math.PI * 0.5 + sx * 0.1;
    brow.position.set(sx * 0.275, 0.315, 0.255);
    headPivot.add(brow);
    brows.push(brow);
  }

  // Sculpted two-tone rounded ears with tiny inner tufts
  const earGeo = new THREE.SphereGeometry(0.115, 14, 12);
  const innerEarMat = new THREE.MeshStandardMaterial({ color: '#613c2a', roughness: 0.9 });
  const earLeft = new THREE.Group();
  earLeft.position.set(-0.29, 0.37, -0.14);
  const earLM = new THREE.Mesh(earGeo, furMat);
  earLM.scale.set(0.66, 1.12, 0.86);
  earLM.castShadow = true;
  earLeft.add(earLM);
  const earLI = new THREE.Mesh(new THREE.SphereGeometry(0.066, 8, 8), innerEarMat);
  earLI.position.set(0.02, 0, 0.055);
  earLeft.add(earLI);
  headPivot.add(earLeft);

  const earRight = new THREE.Group();
  earRight.position.set(0.29, 0.37, -0.14);
  const earRM = new THREE.Mesh(earGeo, furMat);
  earRM.scale.set(0.66, 1.12, 0.86);
  earRM.castShadow = true;
  earRight.add(earRM);
  const earRI = new THREE.Mesh(new THREE.SphereGeometry(0.066, 8, 8), innerEarMat);
  earRI.position.set(-0.02, 0, 0.055);
  earRight.add(earRI);
  headPivot.add(earRight);

  // Eyewear accessories
  if (loadout.eyewear === 'sunglasses' || loadout.eyewear === 'aviators' || loadout.eyewear === 'pixel_shades') {
    const glasses = new THREE.Group();
    const frameColor =
      loadout.eyewear === 'aviators' ? '#e5b62c' : loadout.eyewear === 'pixel_shades' ? '#0ea5e9' : '#111827';
    const lensColor =
      loadout.eyewear === 'aviators' ? '#134e4a' : loadout.eyewear === 'pixel_shades' ? '#38bdf8' : '#0b0f17';
    const frameMat = new THREE.MeshStandardMaterial({
      color: frameColor,
      metalness: loadout.eyewear === 'aviators' ? 0.94 : 0.28,
      roughness: loadout.eyewear === 'aviators' ? 0.14 : 0.28,
    });
    const lensMat = new THREE.MeshPhysicalMaterial({
      color: lensColor,
      roughness: 0.04,
      metalness: 0.45,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
    });
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.67, 0.046, 0.056), frameMat);
    bar.position.set(0, 0.275, 0.37);
    glasses.add(bar);

    const lensGeo = loadout.eyewear === 'pixel_shades'
      ? new THREE.BoxGeometry(0.255, 0.135, 0.046)
      : new THREE.CylinderGeometry(0.122, 0.112, 0.046, 18);

    for (const sx of [-1, 1]) {
      const lens = new THREE.Mesh(lensGeo, lensMat);
      lens.position.set(sx * 0.195, 0.23, 0.38);
      if (loadout.eyewear !== 'pixel_shades') lens.rotation.x = Math.PI * 0.5;
      lens.rotation.y = sx * 0.22;
      glasses.add(lens);
      const temple = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.036, 0.3), frameMat);
      temple.position.set(sx * 0.34, 0.265, 0.22);
      glasses.add(temple);
    }
    headPivot.add(glasses);
  }

  // Hat accessories
  if (loadout.hat === 'beach_hat') {
    const hatGroup = new THREE.Group();
    hatGroup.position.set(0, 0.46, -0.02);
    hatGroup.rotation.x = -0.14;
    const strawMat = new THREE.MeshStandardMaterial({ color: '#d4b277', roughness: 0.94 });
    const ribbonMat = new THREE.MeshStandardMaterial({ color: '#d1433d', roughness: 0.68 });
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.59, 0.67, 0.055, 28), strawMat);
    brim.castShadow = true;
    hatGroup.add(brim);
    const dome = new THREE.Mesh(new THREE.CylinderGeometry(0.29, 0.37, 0.24, 22), strawMat);
    dome.position.y = 0.13;
    dome.castShadow = true;
    hatGroup.add(dome);
    const ribbon = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.375, 0.075, 22), ribbonMat);
    ribbon.position.y = 0.065;
    hatGroup.add(ribbon);
    // Cute flower pin on straw hat!
    const pin = new THREE.Mesh(new THREE.SphereGeometry(0.068, 8, 8), new THREE.MeshStandardMaterial({ color: '#fff8e7', roughness: 0.5 }));
    pin.position.set(0.35, 0.09, 0.14);
    hatGroup.add(pin);
    headPivot.add(hatGroup);
  } else if (loadout.hat === 'pirate_hat') {
    const hatGroup = new THREE.Group();
    hatGroup.position.set(0, 0.46, 0.02);
    hatGroup.rotation.x = -0.12;
    const feltMat = new THREE.MeshStandardMaterial({ color: '#261e1b', roughness: 0.82 });
    const goldMat = new THREE.MeshStandardMaterial({ color: '#f4c542', metalness: 0.92, roughness: 0.2 });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.38, 0.24, 16), feltMat);
    base.position.y = 0.12;
    hatGroup.add(base);
    const brimShape = new THREE.Shape();
    brimShape.moveTo(0, 0.6);
    brimShape.quadraticCurveTo(0.48, 0.1, 0.52, -0.34);
    brimShape.quadraticCurveTo(0, -0.18, -0.52, -0.34);
    brimShape.quadraticCurveTo(-0.48, 0.1, 0, 0.6);
    const brim = new THREE.Mesh(
      new THREE.ExtrudeGeometry(brimShape, { depth: 0.065, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02 }),
      feltMat
    );
    brim.rotation.x = Math.PI * 0.5;
    brim.position.y = 0.065;
    hatGroup.add(brim);
    const crest = new THREE.Mesh(
      new THREE.SphereGeometry(0.088, 10, 10),
      new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.36 })
    );
    crest.position.set(0, 0.18, 0.36);
    hatGroup.add(crest);
    const trim = new THREE.Mesh(new THREE.TorusGeometry(0.348, 0.024, 8, 22), goldMat);
    trim.rotation.x = Math.PI * 0.5;
    trim.position.y = 0.075;
    hatGroup.add(trim);
    headPivot.add(hatGroup);
  } else if (loadout.hat === 'crown') {
    const crownGroup = new THREE.Group();
    crownGroup.position.set(0, 0.48, -0.02);
    const goldMat = new THREE.MeshStandardMaterial({ color: '#f4c542', metalness: 0.95, roughness: 0.14 });
    const velvetMat = new THREE.MeshStandardMaterial({ color: '#991b1b', roughness: 0.85 });
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 12), velvetMat);
    cap.position.y = 0.1;
    cap.scale.set(1, 0.65, 1);
    crownGroup.add(cap);
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.285, 0.245, 0.18, 20), goldMat);
    ring.position.y = 0.09;
    crownGroup.add(ring);
    const gemColors = ['#ef4444', '#06b6d4', '#10b981'];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.22, 6), goldMat);
      spike.position.set(Math.cos(a) * 0.26, 0.26, Math.sin(a) * 0.26);
      crownGroup.add(spike);
      const gem = new THREE.Mesh(
        new THREE.SphereGeometry(0.048, 8, 8),
        new THREE.MeshPhysicalMaterial({ color: gemColors[i % 3], roughness: 0.06, clearcoat: 1, emissive: gemColors[i % 3], emissiveIntensity: 0.28 })
      );
      gem.position.set(Math.cos(a) * 0.268, 0.1, Math.sin(a) * 0.268);
      crownGroup.add(gem);
    }
    headPivot.add(crownGroup);
  }

  return {
    group: root,
    bodyPivot,
    headPivot,
    earLeft,
    earRight,
    pawLeft,
    pawRight,
    animate(time, speedNorm, steer, isAirborne, isBoosting, isVictory) {
      // Natural periodic blinking
      const blinkCycle = time % 4.1;
      const blinkScale = blinkCycle > 3.94 ? 0.12 : 1.0;
      for (const e of eyes) e.scale.y = blinkScale;

      // Expressive reactive eyebrows
      const browTilt = isVictory ? -0.18 : isBoosting ? 0.26 : isAirborne ? -0.22 : 0.08;
      brows[0].rotation.z = Math.PI * 0.5 - browTilt;
      brows[1].rotation.z = Math.PI * 0.5 + browTilt;

      if (isVictory) {
        bodyPivot.position.y = Math.abs(Math.sin(time * 8.5)) * 0.36;
        bodyPivot.rotation.z = Math.sin(time * 4.2) * 0.16;
        headPivot.rotation.x = -0.22 + Math.sin(time * 8.5) * 0.16;
        pawLeft.position.y = 0.82 + Math.sin(time * 10) * 0.12;
        pawRight.position.y = 0.82 - Math.sin(time * 10) * 0.12;
        earLeft.rotation.z = Math.sin(time * 14) * 0.3;
        earRight.rotation.z = -Math.sin(time * 14) * 0.3;
        return;
      }

      const bounce = Math.sin(time * (6 + speedNorm * 8.5)) * (0.025 + speedNorm * 0.042);
      bodyPivot.position.y = isAirborne ? 0.11 : bounce;
      bodyPivot.rotation.z = THREE.MathUtils.lerp(bodyPivot.rotation.z, -steer * 0.31, 0.2);
      bodyPivot.rotation.x = THREE.MathUtils.lerp(
        bodyPivot.rotation.x,
        isAirborne ? -0.25 : isBoosting ? 0.2 : speedNorm * 0.06,
        0.16
      );

      headPivot.rotation.y = THREE.MathUtils.lerp(headPivot.rotation.y, steer * 0.38, 0.18);
      headPivot.rotation.x = isBoosting ? -0.16 : Math.sin(time * 4.5) * 0.048;
      pawLeft.position.y = 0.54 + (isAirborne ? 0.18 : steer * 0.055);
      pawRight.position.y = 0.54 + (isAirborne ? 0.18 : -steer * 0.055);

      const earWiggle = Math.sin(time * (5.5 + speedNorm * 14)) * (0.1 + speedNorm * 0.2);
      earLeft.rotation.z = 0.14 + earWiggle;
      earRight.rotation.z = -0.14 - earWiggle * 0.9;
    },
  };
}
