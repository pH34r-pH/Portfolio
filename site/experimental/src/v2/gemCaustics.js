import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

// Stable area-weighted surface quadrature. No render target, readback, or CPU
// retracing during rotation. Each vertex launches one ray into the same
// planes used by the camera shader. Absorbed/trapped rays never reach the slab.
export function photonSeeds(geometry) {
  const p = geometry.attributes.position;
  const n = geometry.attributes.normal;
  const xyz = [],
    normals = [];
  const a = new THREE.Vector3(),
    b = a.clone(),
    c = a.clone();
  let allocated = 0;
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i);
    b.fromBufferAttribute(p, i + 1).sub(a);
    c.fromBufferAttribute(p, i + 2).sub(a);
    const area = 0.5 * b.clone().cross(c).length();
    allocated += area * 12500;
    const count = Math.round(allocated) - xyz.length / 3;
    for (let j = 0; j < count; j++) {
      const t = Math.sqrt((j + 0.5) / count);
      const r = (j * 0.618033989 + 0.5) % 1;
      const q = a
        .clone()
        .addScaledVector(b, t * r)
        .addScaledVector(c, t * (1 - r));
      xyz.push(q.x, q.y, q.z);
      normals.push(n.getX(i), n.getY(i), n.getZ(i));
    }
  }
  // Three instances reuse precisely the same launch sites. Coincident
  // colours stay neutral until the cut itself separates the rays.
  const seeds = new THREE.InstancedBufferGeometry();
  seeds.instanceCount = 1;
  seeds.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  seeds.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  return seeds;
}

function projectPhotons(boundary) {
  return /* glsl */ `
    ${boundary}
    uniform vec2 uResolution;
    uniform vec3 uLamp;
    uniform vec3 uSun;
    uniform vec3 uSunColor;
    uniform float uLampPower;
    uniform float uRing;
    uniform float uProjectionGain;
    out vec3 vEnergy;
    out vec2 vSpot;
    flat out float vRadius;

    void main() {
      gl_Position = vec4(3., 3., 3., 1.);
      gl_PointSize = 1.;
      vEnergy = vec3(0.);
      vSpot = vec2(0.);
      vRadius = uDetail > .65 ? .026 : .04;
      vec3 origin = (uToWorld * vec4(position, 1.)).xyz;
      int source = gl_VertexID % 5;
      vec3 ray = uSun;
      vec3 light = uSunColor;
      if (source == 2 || source == 3) {
        ray = normalize(origin - uLamp);
        light = vec3(1., .56, .23) * uLampPower;
      } else if (source == 4) {
        ray = normalize(origin - cameraPosition);
        light = vec3(1., .96, .91) * uRing * 1.4;
      }
      vec3 incoming = transpose(uRotation) * ray;
      float cosI = -dot(incoming,normal);
      if (cosI <= 0.0 || dot(light,light) < .0001) return;
      int band = uDetail > .65 ? gl_InstanceID : 1;
      if (uDetail > .65) light *= vec3(equal(ivec3(0,1,2), ivec3(band)));
      float eta = uIndex[band] + .5 * uBirefringence * (1. - incoming.y * incoming.y);
      vec3 d = refract(incoming, normal, 1.0 / eta);
      vec3 p = position;
      float entry = 1. - dielectric(cosI, -dot(d,normal), eta);
      float lengthInside = 0.;
      for (int i = 0; i < 4; i++) {
        vec3 outward;
        float t = exitFace(p,d,outward);
        p += d * t;
        lengthInside += t;
        vec3 e = refract(d, -outward, eta);
        if (dot(e,e) > 0.01) {
          vec3 outgoing = uRotation * e;
          if (outgoing.y >= -0.05) return;
          vec3 exitPoint = (uToWorld * vec4(p,1.)).xyz;
          if (exitPoint.y <= .422) return;
          vec3 hit = exitPoint + outgoing * ((.422 - exitPoint.y) / outgoing.y);
          vSpot = hit.xz;
          gl_Position = uViewProjection * vec4(hit, 1.);
          gl_PointSize = clamp(1.14 * vRadius * uResolution.y * projectionMatrix[1][1] / max(.05, gl_Position.w), 1., 96.);
          float transmission = 1. - dielectric(dot(e, outward), dot(d, outward), eta);
          float scale = .04 / vRadius;
          vEnergy = light * exp(-uOpticalDepth * 4. * lengthInside) * cosI
            * entry * transmission * scale * scale * uProjectionGain;
          return;
        }
        d = reflect(d, outward);
        p += .000002 * d;
      }
    }
  `;
}
const fragmentShader = /* glsl */ `
    uniform mat4 uScreenToWorld;
    uniform mat4 uViewProjection;
    uniform vec2 uResolution;
    in vec3 vEnergy;
    in vec2 vSpot;
    flat in float vRadius;
    out vec4 fragColor;
    void main() {
      vec2 ndc = gl_FragCoord.xy / uResolution * 2. - 1.;
      vec4 point = uScreenToWorld * vec4(ndc, 0., 1.);
      vec3 d = point.xyz / point.w - cameraPosition;
      if (d.y >= 0.) discard;
      vec3 hit = cameraPosition + d * ((.422 - cameraPosition.y) / d.y);
      if (abs(hit.x) > .773 || abs(hit.z+.58) > .404) discard;
      if (abs(hit.x) < .522 && abs(hit.z+.295) < .085) discard;
      float r = length(hit.xz - vSpot) / vRadius;
      if (r > 1.) discard;
      vec4 depth = uViewProjection * vec4(hit, 1.);
      gl_FragDepth = depth.z / depth.w * .5 + .5;
      fragColor = vec4(vEnergy * exp(-4.8 * r * r), 1.);
    }
  `;

export function createCaustics(uniforms, boundary, seeds) {
  const vertexShader = projectPhotons(boundary);
  const points = new THREE.Points(
    seeds,
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader,
      fragmentShader,
      depthWrite: false,
      transparent: true,
      blending: THREE.AdditiveBlending,
      glslVersion: THREE.GLSL3,
    })
  );
  points.name = 'Dispersed light on stone';
  points.frustumCulled = false;
  points.renderOrder = 4;
  points.raycast = () => {};
  return points;
}
