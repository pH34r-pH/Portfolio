import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { DESK_Y } from './deskBuilder.js';
import { BOUNDARY } from './gemCuts.js';
import { printedDye } from './handkerchiefPrint.js';

// Every layer multiplies the direct light left by the previous layer. White
// clears to full transmission. Min blending in inverse height retains the
// topmost fold so the same map can shade both cloth and desk.
function filterMaterial(uniforms, vertexShader, fragmentShader, side = THREE.FrontSide) {
  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    side,
    transparent: true,
    forceSinglePass: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.ZeroFactor,
    blendDst: THREE.SrcColorFactor,
    blendEquationAlpha: THREE.MinEquation,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneFactor,
  });
}

const project = /* glsl */ `
  varying float vGap;
  vec3 verticalAxis() {
    return vec3(projectionMatrix[0][1],projectionMatrix[1][1],projectionMatrix[2][1]);
  }
  // An oblique sun projector can shear either image axis with depth.
  // Follow the line of constant image coordinates in light-view space.
  vec3 incoming(vec3 p) {
    if (!isOrthographic) return p;
    vec3 horizontal = vec3(projectionMatrix[0][0],projectionMatrix[1][0],projectionMatrix[2][0]);
    vec3 d = cross(horizontal, verticalAxis());
    return d.z > 0. ? -d : d;
  }
  vec4 project() {
    vec4 local = vec4(position,1.);
    vGap = ((modelMatrix * local).y - ${DESK_Y}) / .8;
    vec4 p = modelViewMatrix * local;
    gl_Position = projectionMatrix * p;
    return p;
  }
`;
const filter = /* glsl */ `
  varying float vGap;
  void filterLight(vec3 transmission) {
    if (vGap <= 0.) discard;
    gl_FragColor = vec4(transmission, 1. - min(vGap, 1.));
  }
`;

function linen(source) {
  const material = filterMaterial(
    { ...source.material.ink, uDye: { value: source.material.color }, uMetal: { value: 0 } },
    /* glsl */ `${project}
      attribute vec4 moistureFold;
      varying vec4 vSheet;
      void main() {
        vec4 p = project();
        vec3 incident = normalize(incoming(p.xyz));
        vSheet = vec4(uv, moistureFold.x, abs(dot(incident, normalize(normalMatrix * normal))));
      }`,
    /* glsl */ `${filter}
      ${printedDye}
      uniform vec3 uDye;
      uniform float uMetal;
      varying vec4 vSheet;
      void main() {
        // Account for the same dye gain and folded binding as the visible
        // cloth. A wet yarn scatters less, and oblique paths see more fibre.
        vec3 dye = sqrt(clamp(printedDye(uDye, vSheet.xy) / 2.6, 0., 1.));
        float wet = smoothstep(.014,.63,vSheet.z);
        vec3 light = (.025 + dye * (.19 + .11*wet)) * (1. - .94*uMetal);
        vec2 hem = min(vSheet.xy, 1. - vSheet.xy);
        float edge = min(hem.x, hem.y);
        float aa = max(.001, fwidth(edge)*.5);
        float layers = 2. - smoothstep(.019-aa, .019+aa, edge);
        float path = layers / max(.35, vSheet.w);
        filterLight(pow(light, vec3(path)));
      }`,
    THREE.DoubleSide
  );
  return new THREE.Mesh(source.geometry, material);
}

function crystal(source, uniforms) {
  const material = filterMaterial(
    uniforms,
    /* glsl */ `${project}
      varying vec3 vLocal, vNormal, vEye;
      void main() {
        vEye = incoming(project().xyz);
        vNormal = normal;
        vLocal = position;
      }`,
    /* glsl */ `${filter}
      ${BOUNDARY}
      uniform float uAlpha;
      varying vec3 vLocal, vNormal, vEye;
      void main() {
        vec3 ray = normalize(vEye);
        vec3 incident = transpose(mat3(viewMatrix) * uRotation) * ray;
        vec3 n = normalize(vNormal);
        float axial = incident.y * incident.y;
        float eta = uIndex.g + crystalSplit(incident,n);
        vec3 d = refract(incident, n, 1. / eta);
        vec3 outward;
        float path = exitFace(vLocal, d, outward);
        vec3 absorb = uOpticalDepth + uTanzanite * vec3(.88,-.24,-.035) * (incident.x*incident.x-axial);
        vec3 through = exp(-4. * path * absorb);
        float entry = 1. - dielectric(max(0., -dot(n,incident)), -dot(n,d), eta);
        vec3 exitRay = refract(d, -outward, eta);
        // The separate photon pass follows deviated rays onto the stone.
        // Keep only the broad forward lobe in this shadow, with a small
        // scattered remainder for internally trapped rays.
        float forward = .045;
        if (dot(exitRay,exitRay) > .01) {
          float escape = 1. - dielectric(dot(outward,exitRay), dot(outward,d), eta);
          forward += escape * (.13 + .69 * pow(max(0., dot(incident,exitRay)), 14.));
        }
        filterLight(mix(vec3(1.), through * (entry * forward), uAlpha));
      }`
  );
  return new THREE.Mesh(source.geometry, material);
}

function plume(source) {
  const height = { value: 1 };
  const material = filterMaterial(
    { uHeight: height },
    /* glsl */ `${project}
      attribute float radius, density;
      uniform float uHeight;
      varying float vDensity;
      void main() {
        vec4 p = project();
        float focal = isOrthographic ? length(verticalAxis()) : abs(projectionMatrix[1][1]);
        float scale = uHeight * focal * length(modelMatrix[0].xyz);
        float px = radius * scale / (isOrthographic ? 1. : max(.05, -p.z));
        gl_PointSize = clamp(px, 1.5, 72.);
        float coverage = min(1., px / gl_PointSize);
        vDensity = density * coverage * coverage;
      }`,
    /* glsl */ `${filter}
      varying float vDensity;
      void main() {
        vec2 p = gl_PointCoord * 2. - 1.;
        float falloff = max(0., 1. - dot(p,p));
        float density = falloff * falloff * vDensity;
        if (density < .003) discard;
        filterLight(exp(-density * vec3(.43,.53,.65)));
      }`
  );
  const points = new THREE.Points(source.geometry, material);
  const viewport = new THREE.Vector4();
  points.onBeforeRender = (renderer) => {
    height.value = renderer.getCurrentViewport(viewport).w;
  };
  return points;
}

export function linkCaster(scene, source, proxy) {
  proxy.matrixAutoUpdate = false;
  proxy.frustumCulled = source.frustumCulled;
  scene.add(proxy);
  return () => {
    proxy.visible = true;
    for (let node = source; node; node = node.parent) {
      if (!node.visible) {
        proxy.visible = false;
        return;
      }
    }
    source.updateWorldMatrix(true, false);
    proxy.matrix.copy(source.matrixWorld);
    proxy.matrixWorldNeedsUpdate = true;
    proxy.geometry = source.geometry;
  };
}

export function createDesktopTransmission(scene, hero, cloth) {
  const gem = hero.prismGroup.children[0];
  const smoke = hero.incense.group.getObjectByName('Sandalwood smoke');
  const sheet = linen(cloth.mesh);
  const updateCloth = linkCaster(scene, cloth.mesh, sheet);
  const updateGem = linkCaster(scene, gem, crystal(gem, hero.prismUniforms));
  const updateSmoke = linkCaster(scene, smoke, plume(smoke));
  return () => {
    updateCloth();
    sheet.material.uniforms.uMetal.value = cloth.mesh.material.metalness;
    updateGem();
    updateSmoke();
  };
}
