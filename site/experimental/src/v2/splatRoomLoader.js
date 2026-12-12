// Room lighting variants and a separately culled redwood cluster.
import * as THREE from 'three';
import { SparkRenderer, SplatMesh } from '@sparkjsdev/spark';
import { DESK_Y, DESK_Z } from './deskBuilder.js';

const SPLAT_BASE = new URL('../../assets/v14_splats/', import.meta.url).href;

export function createSplatSanctuary(scene, renderer, deskWetTex = null, isMobile = false) {
  const group = new THREE.Group();
  group.name = 'v14-3dgs-sanctuary';

  const spark = new SparkRenderer({
    renderer,
    sortRadial: true,
    minSortIntervalMs: isMobile ? 24 : 0,
    maxStdDev: isMobile ? Math.sqrt(6.8) : Math.sqrt(8.0),
    minPixelRadius: isMobile ? 0.45 : 0.30,
  });
  spark.renderOrder = 1;
  scene.add(spark);

  const hrNow = new Date().getHours() + new Date().getMinutes() / 60;
  const startInDay = hrNow >= 6.8 && hrNow < 18.2;
  const regions = new Map();
  const frustum = new THREE.Frustum();
  const viewProjection = new THREE.Matrix4();
  // Centre bounds from scripts/split_sanctuary.py plus 6 cm (>3 sigma).
  const treeBounds = new THREE.Box3(
    new THREE.Vector3(-1.81, .04, -1.12), new THREE.Vector3(-1.055, 1.32, -.22)
  );
  // For a point inside a 6 m sphere the change in its signed distance
  // is bounded by 6*|delta normal| + |delta constant|. The offline split
  // leaves 12 cm of margin beyond the entire Gaussian footprint.
  const portraitPlanes = [-1,1].map(sign => new THREE.Plane(
    new THREE.Vector3(sign,-.379*.245,-.379*.97), .379*(.97*1.447+.245*.981)
  ).normalize());
  function sidesInView() {
    return portraitPlanes.some((p,i) => {
      const current = frustum.planes[i];
      return 6*p.normal.distanceTo(current.normal) + current.constant - p.constant > .075;
    });
  }
  let ready = false;
  let displayed = false;

  function load(state) {
    const mesh = name => new SplatMesh({
      url: SPLAT_BASE + name + '_' + state + '.spz', raycastable: false,
    });
    const room = mesh('sanctuary');
    const tree = mesh('redwood');
    const sides = mesh('sides');
    tree.name = 'redwood';
    sides.name = 'sides';
    const region = {room, details:[tree,sides], ready: false};
    regions.set(state, region);
    room.visible = tree.visible = sides.visible = false;
    group.add(room, tree, sides);
    return Promise.all([room.initialized, tree.initialized, sides.initialized]).then(() => {
      region.ready = ready = true;
    });
  }
  // The second lighting variant is only needed when crossing twilight.
  const loadPromise = load(startInDay ? 'day' : 'night');

  const fallbackWet = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  fallbackWet.needsUpdate = true;

  const overlayUniforms = {
    uWetTex: { value: deskWetTex || fallbackWet },
    uDayFactor: { value: 0.0 },
    uRingLight: { value: 0.0 },
    uHeroPos: { value: new THREE.Vector3(0, DESK_Y + 0.25, DESK_Z - 0.05) },
    uHeroShadowStrength: { value: 0.82 },
    uHeroShadowRadius: { value: 0.24 },
  };
  const deskOverlay = new THREE.Mesh(
    new THREE.PlaneGeometry(1.54, 0.80),
    new THREE.ShaderMaterial({
      uniforms: overlayUniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform sampler2D uWetTex;
        uniform float uDayFactor;
        uniform float uRingLight;
        uniform vec3 uHeroPos;
        uniform float uHeroShadowStrength;
        uniform float uHeroShadowRadius;
        varying vec3 vWorldPos;

        void main() {
          // Exclude the carved water weir channel itself so we never double-darken water
          bool inTrough = abs(vWorldPos.x) < 0.515 && abs(vWorldPos.z - (${DESK_Z.toFixed(3)} + 0.285)) < 0.078;
          if (inTrough) discard;

          vec3 col = vec3(0.0);
          float alpha = 0.0;

          // 1. Dynamic soft contact shadow directly beneath active floating hero sculpture!
          if (uHeroShadowStrength > 0.01) {
            vec2 shift = mix(vec2(0.045, 0.030), vec2(-0.025, 0.065), uDayFactor);
            vec2 hd = (vWorldPos.xz - (uHeroPos.xz + shift)) / max(uHeroShadowRadius, 0.08);
            float r2 = dot(hd, hd);
            float soft = exp(-r2 * 1.45) * 0.65 + exp(-r2 * 4.5) * 0.35;
            alpha = clamp(soft * uHeroShadowStrength * 0.56, 0.0, 0.62);
          }

          // 2. Live splashed water puddles (darken honed granite + add glassy liquid specular highlight!)
          vec2 wUv = vec2((vWorldPos.x + 1.15) / 2.30, (vWorldPos.z + 1.15) / 1.60);
          if (wUv.x > 0.01 && wUv.x < 0.99 && wUv.y > 0.01 && wUv.y < 0.99) {
            float wet = smoothstep(0.04, 0.82, texture2D(uWetTex, wUv).r);
            if (wet > 0.02) {
              vec3 V = normalize(cameraPosition - vWorldPos);
              float ndv = clamp(V.y, 0.0, 1.0);
              float fres = 0.06 + 0.72 * pow(1.0 - ndv, 3.2);
              vec3 lampDir = normalize(vec3(-1.24, 1.18, -0.18) - vWorldPos);
              vec3 winDir  = normalize(vec3(0.10, 0.55, -0.82));
              float sLamp = pow(max(dot(vec3(0.0, 1.0, 0.0), normalize(V + lampDir)), 0.0), 160.0) * mix(2.2, 0.55, uDayFactor);
              float sWin  = pow(max(dot(vec3(0.0, 1.0, 0.0), normalize(V + winDir)), 0.0), 180.0) * (0.45 + 2.0 * uDayFactor);
              vec3 wetSheen = mix(vec3(0.18, 0.24, 0.34), vec3(0.75, 0.82, 0.92), uDayFactor) * fres
                            + vec3(1.0, 0.80, 0.52) * sLamp
                            + vec3(1.0, 0.99, 0.96) * sWin
                            + vec3(0.95, 0.92, 0.88) * uRingLight * fres * 0.45;
              // Darken stone beneath puddle & add liquid gleam on top!
              float puddleA = clamp(wet * 0.58 + clamp(sLamp + sWin, 0.0, 1.0) * wet * 0.55, 0.0, 0.86);
              col = mix(col, wetSheen, clamp(wet * 0.92, 0.0, 1.0));
              alpha = max(alpha, puddleA);
            }
          }

          if (alpha < 0.005) discard;
          gl_FragColor = vec4(col, alpha);
        }
      `,
    })
  );
  deskOverlay.rotation.x = -Math.PI / 2;
  deskOverlay.position.set(0, DESK_Y + 0.0025, DESK_Z);
  deskOverlay.renderOrder = 3;
  group.add(deskOverlay);

  const tmpRecolorNight = new THREE.Color(1, 1, 1);
  const tmpRecolorDay = new THREE.Color(1, 1, 1);

  function update(dayFactor, twilight, lightning, ringVal = 0.0, heroShadow = null, camera = null) {
    overlayUniforms.uDayFactor.value = dayFactor;
    overlayUniforms.uRingLight.value = ringVal;
    if (heroShadow) {
      overlayUniforms.uHeroPos.value.copy(heroShadow.pos);
      overlayUniforms.uHeroShadowStrength.value = heroShadow.strength;
      overlayUniforms.uHeroShadowRadius.value = heroShadow.radius;
    }

    if (!ready) return;
    // Sub-visible fluctuations otherwise dirty the complete sorted scene.
    dayFactor = Math.round(dayFactor*512)/512;
    twilight = Math.round(twilight*512)/512;
    ringVal = Math.round(ringVal*512)/512;

    if (dayFactor <= .56 && !regions.has('night')) load('night').catch(console.warn);
    if (dayFactor >= .44 && !regions.has('day')) load('day').catch(console.warn);
    const night = regions.get('night'), day = regions.get('day');
    const nightSplat = night?.room, daySplat = day?.room;
    const nightReady = night?.ready, dayReady = day?.ready;
    const ringBoost = 1.0 + ringVal * (0.28 - 0.14 * dayFactor);
    const boltBoost = 1.0 + lightning * 0.42;
    const warmR = 1.0 + twilight * 0.18;
    const warmG = 1.0 + twilight * 0.02;
    const warmB = 1.0 - twilight * 0.16;

    const showDayOnly = dayReady && (!nightReady || dayFactor > 0.56);
    const showNightOnly = nightReady && (!dayReady || dayFactor < 0.44);

    if (showNightOnly) {
      if (nightSplat) {
        nightSplat.visible = true;
        nightSplat.opacity = 1.0;
        const dawnLift = 1.0 + Math.max(0, dayFactor - 0.20) * 0.55;
        tmpRecolorNight.setRGB(
          warmR * ringBoost * boltBoost * dawnLift,
          warmG * ringBoost * boltBoost * dawnLift,
          warmB * ringBoost * (1.0 + lightning * 0.58) * dawnLift
        );
        nightSplat.recolor.copy(tmpRecolorNight);
      }
      if (daySplat) daySplat.visible = false;
    } else if (showDayOnly) {
      if (nightSplat) nightSplat.visible = false;
      if (daySplat) {
        daySplat.visible = true;
        daySplat.opacity = 1.0;
        const duskDim = 0.84 + 0.16 * Math.min(1.0, Math.max(0, (dayFactor - 0.56) / 0.30));
        tmpRecolorDay.setRGB(
          warmR * ringBoost * boltBoost * duskDim,
          warmG * ringBoost * boltBoost * duskDim,
          warmB * ringBoost * (1.0 + lightning * 0.52) * duskDim
        );
        daySplat.recolor.copy(tmpRecolorDay);
      }
    } else if (nightReady && dayReady) {
      const t = Math.max(0, Math.min(1, (dayFactor - 0.44) / 0.12));
      nightSplat.visible = true;
      daySplat.visible = true;
      if (t < 0.5) {
        nightSplat.opacity = 1.0;
        daySplat.opacity = t * 2.0;
      } else {
        daySplat.opacity = 1.0;
        nightSplat.opacity = (1.0 - t) * 2.0;
      }
      tmpRecolorNight.setRGB(warmR * ringBoost * boltBoost * 1.12, warmG * ringBoost * boltBoost * 1.12, warmB * ringBoost * 1.12);
      tmpRecolorDay.setRGB(warmR * ringBoost * boltBoost * 0.84, warmG * ringBoost * boltBoost * 0.84, warmB * ringBoost * 0.84);
      nightSplat.recolor.copy(tmpRecolorNight);
      daySplat.recolor.copy(tmpRecolorDay);
    }
    if (camera) {
      viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(viewProjection);
    }
    const showTree = !camera || frustum.intersectsBox(treeBounds);
    const showSides = !camera || sidesInView();
    for (const {room, details} of regions.values()) {
      for (const mesh of details) {
        mesh.visible = room.visible && (mesh.name === 'redwood' ? showTree : showSides);
        if (mesh.visible) {
          mesh.opacity = room.opacity;
          mesh.recolor.copy(room.recolor);
        }
      }
    }
    // Decoder completion can precede the first GPU sort by several frames.
    // Four walnut panels alone never fill a 50k-splat display buffer.
    displayed ||= (spark.display?.numSplats ?? spark.activeSplats) > 50000;
  }

  return {
    group,
    spark,
    get nightSplat() { return regions.get('night')?.room; },
    get daySplat() { return regions.get('day')?.room; },
    loadPromise,
    isReady: () => displayed,
    update,
  };
}
