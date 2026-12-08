import * as THREE from 'three';

export interface SculptedHumanoidOptions {
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  visorColor?: string;
  skinTone?: string;
  metalness?: number;
  roughness?: number;
  hasVisorHelmet?: boolean;
  hasBoxingGloves?: boolean;
  gloveColor?: string;
  hasPlasmaBlades?: boolean;
  scale?: number;
}

export interface SculptedHumanoidRig {
  root: THREE.Group;
  hips: THREE.Group;
  torsoPivot: THREE.Group;
  headGroup: THREE.Group;
  leftShoulder: THREE.Group;
  leftElbow: THREE.Group;
  rightShoulder: THREE.Group;
  rightElbow: THREE.Group;
  leftHip: THREE.Group;
  leftKnee: THREE.Group;
  rightHip: THREE.Group;
  rightKnee: THREE.Group;
  leftGlove?: THREE.Group;
  rightGlove?: THREE.Group;
  leftBlade?: THREE.Mesh;
  rightBlade?: THREE.Mesh;
  primaryMat: THREE.MeshPhysicalMaterial;
  secondaryMat: THREE.MeshStandardMaterial;
  accentMat: THREE.MeshStandardMaterial;
  visorMat: THREE.MeshPhysicalMaterial;
  gloveMat?: THREE.MeshPhysicalMaterial;
}

/**
 * Builds an anatomically contoured, articulated 3D humanoid character using
 * LatheGeometry, CapsuleGeometry, SphereGeometry, and curved Extrude/Cylinder meshes
 * with zero boxy/blocky placeholders.
 */
export function createSculptedHumanoid(opts: SculptedHumanoidOptions): SculptedHumanoidRig {
  const root = new THREE.Group();
  if (opts.scale) root.scale.setScalar(opts.scale);

  const primaryMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(opts.primaryColor),
    metalness: opts.metalness ?? 0.55,
    roughness: opts.roughness ?? 0.3,
    clearcoat: 0.65,
    clearcoatRoughness: 0.18,
  });

  const secondaryMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(opts.secondaryColor),
    metalness: 0.25,
    roughness: 0.62,
  });

  const accentMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(opts.accentColor),
    emissive: new THREE.Color(opts.accentColor),
    emissiveIntensity: 0.8,
    metalness: 0.65,
    roughness: 0.22,
  });

  const visorMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(opts.visorColor ?? '#38BDF8'),
    emissive: new THREE.Color(opts.visorColor ?? '#38BDF8'),
    emissiveIntensity: 0.95,
    metalness: 0.85,
    roughness: 0.1,
    clearcoat: 1.0,
  });

  const skinMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(opts.skinTone ?? '#d4a383'),
    metalness: 0.05,
    roughness: 0.58,
  });

  // Hips / Pelvis pivot at y = 0.92
  const hips = new THREE.Group();
  hips.position.set(0, 0.92, 0);
  root.add(hips);

  const pelvis = new THREE.Mesh(new THREE.SphereGeometry(0.24, 18, 14), secondaryMat);
  pelvis.scale.set(1.15, 0.75, 0.85);
  pelvis.castShadow = true;
  hips.add(pelvis);

  const beltRing = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.036, 10, 24), accentMat);
  beltRing.rotation.x = Math.PI / 2;
  beltRing.scale.set(1.12, 0.82, 1);
  beltRing.position.y = 0.06;
  hips.add(beltRing);

  // Torso Pivot (waist -> athletic V-tapered chest via LatheGeometry)
  const torsoPivot = new THREE.Group();
  torsoPivot.position.set(0, 0.06, 0);
  hips.add(torsoPivot);

  const torsoProfile = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.20, 0.04),
    new THREE.Vector2(0.22, 0.22),
    new THREE.Vector2(0.29, 0.44),
    new THREE.Vector2(0.28, 0.58),
    new THREE.Vector2(0.14, 0.66),
    new THREE.Vector2(0.0, 0.68),
  ];
  const torsoGeo = new THREE.LatheGeometry(torsoProfile, 20);
  const torsoMesh = new THREE.Mesh(torsoGeo, primaryMat);
  torsoMesh.scale.set(1.08, 1, 0.72);
  torsoMesh.castShadow = true;
  torsoPivot.add(torsoMesh);

  // Sculpted pectoral chest trim + glowing core emblem
  const coreRing = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.02, 10, 20), accentMat);
  coreRing.position.set(0, 0.44, -0.19);
  torsoPivot.add(coreRing);

  const spineStrip = new THREE.Mesh(new THREE.CapsuleGeometry(0.032, 0.36, 6, 10), accentMat);
  spineStrip.position.set(0, 0.36, 0.18);
  torsoPivot.add(spineStrip);

  // Neck & Head Group
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.095, 0.14, 14), secondaryMat);
  neck.position.set(0, 0.7, 0);
  torsoPivot.add(neck);

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.78, 0);
  torsoPivot.add(headGroup);

  const headBaseMat = opts.hasVisorHelmet ? primaryMat : skinMat;
  const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.185, 22, 18), headBaseMat);
  cranium.scale.set(0.92, 1.08, 1.02);
  cranium.position.set(0, 0.15, 0);
  cranium.castShadow = true;
  headGroup.add(cranium);

  if (opts.hasVisorHelmet !== false) {
    // Sleek curved visor wrap
    const visorArc = new THREE.Mesh(
      new THREE.CylinderGeometry(0.192, 0.185, 0.11, 20, 1, true, Math.PI * 0.68, Math.PI * 0.64),
      visorMat,
    );
    visorArc.position.set(0, 0.15, -0.01);
    headGroup.add(visorArc);

    // Swept helmet fin
    const finShape = new THREE.Shape();
    finShape.moveTo(0, 0);
    finShape.lineTo(0.24, 0.02);
    finShape.lineTo(0.16, 0.12);
    finShape.lineTo(-0.04, 0.08);
    finShape.closePath();
    const finGeo = new THREE.ExtrudeGeometry(finShape, {
      depth: 0.04,
      bevelEnabled: true,
      bevelSize: 0.01,
      bevelThickness: 0.01,
      bevelSegments: 2,
    });
    finGeo.center();
    const fin = new THREE.Mesh(finGeo, accentMat);
    fin.rotation.y = Math.PI / 2;
    fin.position.set(0, 0.34, 0.04);
    headGroup.add(fin);
  } else {
    // Athletic headband / jaw contour for boxer/fighter
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.175, 0.024, 8, 22), accentMat);
    band.rotation.x = Math.PI / 2;
    band.position.set(0, 0.22, 0);
    headGroup.add(band);
  }

  // Arms (Shoulder -> Upper Arm -> Elbow -> Forearm -> Hand/Glove)
  let gloveMat: THREE.MeshPhysicalMaterial | undefined;
  if (opts.hasBoxingGloves) {
    gloveMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(opts.gloveColor ?? '#ef4444'),
      metalness: 0.2,
      roughness: 0.28,
      clearcoat: 0.8,
      clearcoatRoughness: 0.2,
    });
  }

  const buildArm = (side: -1 | 1) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.34, 0.56, 0);
    torsoPivot.add(shoulder);

    const deltoid = new THREE.Mesh(new THREE.SphereGeometry(0.105, 14, 12), accentMat);
    deltoid.castShadow = true;
    shoulder.add(deltoid);

    const upperArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.22, 8, 12), primaryMat);
    upperArm.position.set(0, -0.15, 0);
    upperArm.castShadow = true;
    shoulder.add(upperArm);

    const elbow = new THREE.Group();
    elbow.position.set(0, -0.31, 0);
    shoulder.add(elbow);

    const elbowJoint = new THREE.Mesh(new THREE.SphereGeometry(0.062, 12, 10), secondaryMat);
    elbow.add(elbowJoint);

    const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.058, 0.21, 8, 12), secondaryMat);
    forearm.position.set(0, -0.14, 0);
    forearm.castShadow = true;
    elbow.add(forearm);

    let gloveGroup: THREE.Group | undefined;
    let bladeMesh: THREE.Mesh | undefined;

    if (opts.hasBoxingGloves && gloveMat) {
      gloveGroup = new THREE.Group();
      gloveGroup.position.set(0, -0.3, 0);
      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.065, 0.1, 14), accentMat);
      cuff.position.y = 0.04;
      gloveGroup.add(cuff);
      const fist = new THREE.Mesh(new THREE.SphereGeometry(0.125, 18, 16), gloveMat);
      fist.scale.set(0.95, 1.12, 1.08);
      fist.position.y = -0.05;
      fist.castShadow = true;
      gloveGroup.add(fist);
      elbow.add(gloveGroup);
    } else {
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 10), primaryMat);
      hand.position.set(0, -0.29, 0);
      elbow.add(hand);
    }

    if (opts.hasPlasmaBlades) {
      bladeMesh = new THREE.Mesh(
        new THREE.ConeGeometry(0.045, 0.42, 6),
        new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.88 }),
      );
      bladeMesh.rotation.x = -Math.PI / 2;
      bladeMesh.position.set(side * 0.06, -0.24, -0.22);
      elbow.add(bladeMesh);
    }

    return { shoulder, elbow, gloveGroup, bladeMesh };
  };

  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);

  // Legs (Hip -> Thigh -> Knee -> Shin -> Sculpted Boot)
  const buildLeg = (side: -1 | 1) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.15, -0.02, 0);
    hips.add(hip);

    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.088, 0.28, 8, 14), secondaryMat);
    thigh.position.set(0, -0.21, 0);
    thigh.castShadow = true;
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.set(0, -0.43, 0);
    hip.add(knee);

    const kneePad = new THREE.Mesh(new THREE.SphereGeometry(0.082, 12, 10), accentMat);
    kneePad.position.set(0, 0, -0.02);
    knee.add(kneePad);

    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.072, 0.28, 8, 14), primaryMat);
    shin.position.set(0, -0.21, 0);
    shin.castShadow = true;
    knee.add(shin);

    // Sculpted athletic shoe/boot (rounded heel + tapered toe capsule + glowing sole trim)
    const bootUpper = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.14, 8, 12), secondaryMat);
    bootUpper.rotation.x = Math.PI / 2;
    bootUpper.position.set(0, -0.43, -0.05);
    bootUpper.castShadow = true;
    knee.add(bootUpper);

    const bootSole = new THREE.Mesh(new THREE.CapsuleGeometry(0.078, 0.16, 6, 12), accentMat);
    bootSole.rotation.x = Math.PI / 2;
    bootSole.scale.set(1.02, 1, 0.45);
    bootSole.position.set(0, -0.46, -0.05);
    knee.add(bootSole);

    return { hip, knee };
  };

  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);

  return {
    root,
    hips,
    torsoPivot,
    headGroup,
    leftShoulder: leftArm.shoulder,
    leftElbow: leftArm.elbow,
    rightShoulder: rightArm.shoulder,
    rightElbow: rightArm.elbow,
    leftHip: leftLeg.hip,
    leftKnee: leftLeg.knee,
    rightHip: rightLeg.hip,
    rightKnee: rightLeg.knee,
    leftGlove: leftArm.gloveGroup,
    rightGlove: rightArm.gloveGroup,
    leftBlade: leftArm.bladeMesh,
    rightBlade: rightArm.bladeMesh,
    primaryMat,
    secondaryMat,
    accentMat,
    visorMat,
    gloveMat,
  };
}
