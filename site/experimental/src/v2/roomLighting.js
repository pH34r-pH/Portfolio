import { createIndirectLight } from './indirectLight.js';
import { TRIPOD_FEET } from './cameraTripod.js';
import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

// One static mask per restored plane. Distances are in metres in the Cycles
// coordinate frame (scripts/build_v4_cycles_room.py, render_v15_hyperreal_3dgs.py).
// Red is the stock PBR ambient visibility. G/B encode warm and cool diffuse
// bounce. Alpha is a much shorter contact term for light leaking under props.
function surface(mesh, width, height, floorPlan) {
  const { width: span, height: rise } = mesh.geometry.parameters;
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = 255;
    data[i + 3] = 255;
  }
  return {
    mesh,
    data,
    width,
    height,
    dx: span / width,
    dy: rise / height,
    x0: -span / 2,
    y0: floorPlan ? -rise / 2 : 0,
  };
}

function softEdge(distance) {
  const t = Math.min(1, distance);
  const q = 1 - t * t;
  return q * q * q;
}

// Rasterize only the texels around the support of a rounded footprint.
// An oriented box is specified as [centerX, centerZ, width, depth, round, yaw].
// On a wall the horizontal coordinate is z (left) or x (rear), vertical is y.
function stamp(map, shape, spread, shade) {
  const [x, y, w, h, radius = 0, yaw = 0] = shape;
  const c = Math.cos(yaw),
    s = Math.sin(yaw);
  const ex = (Math.abs(w * c) + Math.abs(h * s)) * 0.5 + spread;
  const ey = (Math.abs(h * c) + Math.abs(w * s)) * 0.5 + spread;
  const { width, height, dx, dy, x0, y0 } = map;
  const beginX = Math.max(0, Math.floor((x - ex - x0) / dx));
  const beginY = Math.max(0, Math.floor((y - ey - y0) / dy));
  const endX = Math.min(width, Math.ceil((x + ex - x0) / dx));
  const endY = Math.min(height, Math.ceil((y + ey - y0) / dy));
  for (let j = beginY; j < endY; j++) {
    const py = (j + 0.5) * dy + y0 - y;
    let i = 4 * (j * width + beginX);
    for (let k = beginX; k < endX; k++, i += 4) {
      const px = (k + 0.5) * dx + x0 - x;
      const u = Math.max(0, Math.abs(px * c - py * s) - w * 0.5 + radius);
      const v = Math.max(0, Math.abs(px * s + py * c) - h * 0.5 + radius);
      const distance = Math.sqrt(u * u + v * v) - radius;
      if (distance < spread) shade(i, Math.max(0, distance) / spread);
    }
  }
}

function shadow(map, shape, spread, ambient, contact = 0) {
  const { data } = map;
  stamp(map, shape, spread, (i, distance) => {
    const tight = softEdge(distance * 4.2);
    const sky = 1 - ambient * softEdge(distance);
    data[i] = Math.round(data[i] * sky * (1 - contact * tight));
    // Real-time directional and spot shadow maps already supply long shadows.
    data[i + 3] = Math.round(data[i + 3] * (1 - 0.88 * contact * tight));
  });
}

function bounce(map, shape, spread, warm, cool = 0) {
  const { data } = map;
  stamp(map, shape, spread, (i, distance) => {
    const f = softEdge(distance) * 255;
    data[i + 1] = Math.min(255, data[i + 1] + Math.round(warm * f));
    data[i + 2] = Math.min(255, data[i + 2] + Math.round(cool * f));
  });
}

// Window sill, baseboards, hallway portal, door jamb and wall junctions.
function perimeter(map) {
  shadow(map, [0, -1.77, 3.66, 0.12], 0.16, 0.18, 0.45);
  shadow(map, [0, 1.821, 3.66, 0.018], 0.3, 0.26, 0.53);
  shadow(map, [-1.821, 0, 0.018, 3.66], 0.3, 0.26, 0.53);
  shadow(map, [1.82, 0, 0.02, 3.66], 0.24, 0.19, 0.41);
  for (const x of [-1.79, -1.16, 1.16, 1.79]) {
    shadow(map, [x, -1.765, 0.066, 0.12], 0.125, 0.22, 0.26);
  }
  for (const z of [-0.42, 0.8]) shadow(map, [1.815, z, 0.06, 0.048], 0.11, 0.28, 0.37);
  // The hallway is continuously lit. The main window and lamp keep their
  // dynamic light sources, so their reflected fill here is very restrained.
  bounce(map, [1.78, 0.19, 0.1, 0.89], 0.95, 0, 0.68);
  bounce(map, [0, -1.67, 2.8, 0.08], 0.61, 0, 0.14);
}

function deskAndShelf(map) {
  for (const x of [-0.53, 0.53]) {
    shadow(map, [x, -0.58, 0.48, 0.78, 0.006], 0.18, 0.31, 0.76);
  }
  shadow(map, [0, -0.58, 1.36, 0.64, 0.1], 0.39, 0.29);
  // The back of the knee opening sees only a sliver of the room.
  shadow(map, [0, -.76, .62, .30], .39, .62);
  shadow(map, [0, -0.911, 0.64, 0.038], 0.14, 0.31, 0.18);
  shadow(map, [0, 0.14, 0.55, 0.51, 0.082, 0.04], 0.112, 0.36, 0.48);

  // Open toe space beneath the lowest shelf, with narrow upright contacts.
  shadow(map, [1.66, -1.12, 0.3, 1.12], 0.26, 0.33, 0.23);
  shadow(map, [1.799, -1.12, 0.022, 1.12], 0.105, 0.33, 0.57);
  for (const z of [-1.662, -0.578]) shadow(map, [1.66, z, 0.3, 0.036], 0.116, 0.34, 0.68);
  bounce(map, [1.48, -1.12, 0.06, 0.9], 0.26, 0.13);
}

function gardenAndLounge(map) {
  // Rotate the four contact patches with the display stand and the
  // corresponding light blockers in scripts/bake-room-sources.mjs.
  const yaw = 0.33, c = Math.cos(yaw), s = Math.sin(yaw);
  shadow(map, [-1.32, -0.78, 0.54, 0.4, 0.07, yaw], 0.31, 0.33);
  for (const x of [-0.26, 0.26]) {
    for (const z of [-0.2, 0.2]) {
      const leg = [-1.32 + x*c + z*s, -0.78 + z*c - x*s, 0.036, 0.036, 0.003, yaw];
      shadow(map, leg, 0.088, 0.35, 0.64);
    }
  }
  shadow(map, [-1.46, -0.18, 0.26, 0.26, 0.006], 0.19, 0.35, 0.68);
  shadow(map, [-1.58, 0.209, 0.26, 0.28, 0.006, Math.PI * 0.44], 0.12, 0.32, 0.46);
  shadow(map, [-1.18, 1.04, 1.075, 1.335], 0.081, 0.19, 0.32);

  // A broad shadow beneath the quilt, softer at the raised hem. The three
  // distinct cushions have rotated footprints matching the Cycles layout.
  shadow(map, [0.72, 1.12, 1.27, 1.27, 0.096], 0.19, 0.39, 0.18);
  for (const [x, z, yaw] of [
    [0.1, 1.12, 0.14],
    [0.74, 0.52, 0.05],
    [1.3, 1.16, -0.12],
  ]) {
    shadow(map, [x, z, 0.42, 0.4, 0.072, yaw], 0.105, 0.32, 0.46);
  }
  for (const [x, z] of TRIPOD_FEET) {
    shadow(map, [x, z, 0.024, 0.024, 0.01], 0.049, 0.33, 0.56);
  }
}

function plaster(left, rear) {
  for (const map of [left, rear]) {
    shadow(map, [0, 0.045, 3.66, 0.09], 0.29, 0.28, 0.42);
    shadow(map, [0, 2.95, 3.66, 0], 0.37, 0.24, 0.09);
    shadow(map, [1.83, 1.475, 0, 2.95], 0.3, 0.31, 0.18);
    bounce(map, [0, 2.83, 2.32, 0.12], 0.64, 0.14);
  }
  shadow(rear, [-1.83, 1.475, 0, 2.95], 0.3, 0.31, 0.18);
  shadow(rear, [0.72, 0.09, 1.2, 0.15, 0.07], 0.46, 0.22);
  bounce(rear, [-1.38, 0.4, 0.12, 0.1], 0.96, 0.21);
  shadow(left, [-1.79, 1.475, 0.1, 2.95], 0.14, 0.2, 0.37);
  shadow(left, [0.92, 1.34, 0.54, 0.68], 0.115, 0.27, 0.5);
  shadow(left, [0.3, 0.15, 0.072, 0.11], 0.046, 0.13, 0.31);
  shadow(left, [0.209, 0.65, 0.24, 0.28, 0.05], 0.32, 0.25);
  shadow(left, [-0.18, 0.21, 0.26, 0.42], 0.42, 0.22);
  shadow(left, [-0.78, 0.32, 0.47, 0.17, 0.07], 0.42, 0.19);
  bounce(left, [-1.66, 1.52, 0.08, 1.68], 0.7, 0, 0.19);
}

function overhead(map) {
  perimeter(map);
  for (const x of [-0.92, 0.92]) {
    const cove = [x, 0, 0.04, 2.2, 0.009];
    shadow(map, cove, 0.086, 0.13, 0.3);
    bounce(map, cove, 0.42, 0.42);
    bounce(map, cove, 0.102, 0.54);
  }
  shadow(map, [0.36, 0.22, 0.56, 0.56], 0.114, 0.2, 0.37);
  shadow(map, [0, -1.55, 2.6, 0.085], 0.08, 0.16, 0.28);
  shadow(map, [1.66, -1.12, 0.3, 1.12], 0.49, 0.15);
}

// Indirect diffuse on the room planes is composed exactly once:
//
//   indirectDiffuse = contactVisibility * (
//       residualEnvironment                         // Three's IBL + hemisphere
//     + albedo * (visibleWindow + bakedIndirect + localColoredBounce))
//
// Every stored term (Cycles transport, window aperture, analytic bounce) is
// irradiance divided by pi, so each is multiplied by the diffuse albedo once
// and never by BRDF_Lambert. The residual environment is Three's own term,
// already albedo/pi weighted and occluded by the stationary ambient channel
// (aoMap.r). The baked and aperture terms carry their own visibility, so
// neither is multiplied by that ambient channel again. Contact visibility
// (aoMap.a) is a short-range residual applied to the sum and to specular.
// Direct light is never touched here: roomSources resolves it per emitter.
export const ROOM_LIGHTING = Object.freeze({
  // Visible transmittance of the tinted, double-glazed curtain wall.
  glazingTransmittance: 0.5,
  // Share of the environment replaced by the explicit window aperture,
  // per unit of the sky power, and by the resolved Cycles transport.
  windowShare: 0.32,
  transportShare: 0.34,
  // The analytic coloured bounce stands in for the transport until loaded.
  analyticBounceResolved: 0.29,
  warm: [1, 0.64, 0.35],
  cool: [0.65, 0.83, 1],
});

const g = (v) => {
  const s = Number(v).toPrecision(6);
  return s.includes('.') || s.includes('e') ? s : s + '.';
};
const rgb = (c) => `vec3(${c.map(g).join(',')})`;

// JS twin of the composition, for tests and offline calibration.
export function composeIndirect(input) {
  const { environment, albedo, fill, window = [0, 0, 0], baked = [0, 0, 0] } = input;
  const { ambient = 1, sky = 0, roomReady = 1, resolved = 1 } = input;
  const L = ROOM_LIGHTING;
  const [warm, cool, contact] = fill;
  const residual = 1 - L.windowShare * roomReady * sky;
  const share = 1 - L.transportShare * resolved;
  const bounceGain = 1 - (1 - L.analyticBounceResolved) * resolved;
  return environment.map((e, k) => {
    const bounce = (warm * L.warm[k] + cool * L.cool[k]) * bounceGain;
    const explicit = L.glazingTransmittance * window[k] + baked[k] + bounce;
    return contact * (e * ambient * residual * share + albedo[k] * explicit);
  });
}

// Use the existing aoMap coordinate transform. Original albedo, normal and
// roughness maps retain their own repeats. The second sample uses the same
// coordinates as Three's ambient occlusion chunk, requiring no extra sampler.
// indirectLight writes roomBaked, roomSources writes roomWindowIrradiance.
export const roomCompose = /* glsl */ `
    #ifdef USE_AOMAP
    {
      vec3 fill = texture2D(aoMap, vAoMapUv).gba;
      // Residual environment: only the part not represented explicitly.
      float roomResidual = 1. - ${g(ROOM_LIGHTING.transportShare)} * resolved;
      vec3 roomExplicit = roomBaked;
      #ifdef ROOM_WINDOW_TERM
        roomResidual *= 1. - ${g(ROOM_LIGHTING.windowShare)} * roomReady * power.g;
        roomExplicit += ${g(ROOM_LIGHTING.glazingTransmittance)} * roomWindowIrradiance;
      #endif
      vec3 roomBounce = fill.r * ${rgb(ROOM_LIGHTING.warm)} + fill.g * ${rgb(ROOM_LIGHTING.cool)};
      roomExplicit += roomBounce * (1. - ${g(1 - ROOM_LIGHTING.analyticBounceResolved)} * resolved);
      reflectedLight.indirectDiffuse = reflectedLight.indirectDiffuse * roomResidual
        + diffuseColor.rgb * roomExplicit;
      // Contact visibility, once, on the summed indirect terms. Direct
      // shadows are evaluated per light in roomSources.
      reflectedLight.indirectDiffuse *= fill.b;
      reflectedLight.indirectSpecular *= fill.b;
    }
    #endif
`;

function lightShader(shader) {
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <aomap_fragment>',
    `
    #define ROOM_COMPOSE
    vec3 roomBaked = vec3(0.);
    #include <aomap_fragment>
    ${roomCompose}
  `
  );
}

// The concrete finish on the back wall rubs through near the two
// corners of the table. Keep the pitted surface visible inside a scrape.
function rubbedPlaster(shader) {
  lightShader(shader);
  shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', `
    #include <roughnessmap_fragment>
    vec2 q = (cameraPosition - vViewPosition*mat3(viewMatrix)).xy;
    float grit = clamp(diffuseColor.r * 340., 0., .65);
    vec2 edge = vec2(q.x-.39, q.y-.371);
    float scuff = length(vec2(edge.x*.15, edge.y+.042*edge.x));
    float mark = length(vec2((q.x-1.05)*.32, q.y-.356-.14*(q.x-1.05)));
    float gouge = min(scuff,mark) + .012*grit;
    float abraded = 1.-smoothstep(.002,.009+fwidth(gouge),gouge);
    float buff = 1.-smoothstep(.032,.20,length((q-vec2(.60,.48))*vec2(.52,1.)));
    diffuseColor.rgb += vec3(.11,.075,.049)*abraded*(.19+1.9*grit);
    roughnessFactor = max(.27,roughnessFactor - .17*buff - .12*abraded);
  `);
}

function attach(map, flipU, flipV) {
  const { mesh, width, height, data } = map;
  const tex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
  tex.name = 'Sanctuary contact and bounce';
  tex.repeat.set(flipU ? -1 : 1, flipV ? -1 : 1);
  tex.offset.set(flipU ? 1 : 0, flipV ? 1 : 0);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipMapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  const material = mesh.material;
  material.aoMap = tex;
  material.onBeforeCompile = lightShader;
  material.customProgramCacheKey = () => 'sanctuary-contact-light-v1';
  material.needsUpdate = true;
}

export function applyRoomLighting({ floor, leftWall, rearWall, ceiling }) {
  // The right-side piers share the original plaster material. Unshare before
  // attaching independent left and rear masks.
  leftWall.material = leftWall.material.clone();
  rearWall.material = rearWall.material.clone();
  const carpet = surface(floor, 512, 512, true);
  perimeter(carpet);
  deskAndShelf(carpet);
  gardenAndLounge(carpet);
  const left = surface(leftWall, 256, 208, false);
  const rear = surface(rearWall, 256, 208, false);
  plaster(left, rear);
  const top = surface(ceiling, 256, 256, true);
  overhead(top);
  attach(carpet, false, true);
  attach(left, true, false);
  attach(rear, true, false);
  attach(top, false, false);
  rearWall.material.onBeforeCompile = rubbedPlaster;
  rearWall.material.customProgramCacheKey = () => 'sanctuary-plaster-wear';
  const indirect = createIndirectLight();
  [floor, leftWall, rearWall, ceiling].forEach((mesh, row) => indirect.attachPlane(mesh.material, row));
  return indirect;
}
