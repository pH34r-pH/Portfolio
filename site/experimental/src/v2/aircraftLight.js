import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

// The frustum only bounds rasterization. Evaluate the beam across its
// interior at the closest approach of the viewing ray to its axis.
export function aircraftLight() {
  const length = 24;
  const geometry = new THREE.CylinderGeometry(.075, .075+.31*length, length, 32);
  geometry.translate(0,-length/2,0);
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { intensity:{value:0} },
    vertexShader: /* glsl */ `
      varying vec3 entry;
      varying vec3 ray;
      void main() {
        entry = position;
        vec4 view = modelViewMatrix*vec4(position,1.);
        // Aircraft have uniform scale. Transpose undoes the orientation.
        ray = view.xyz*mat3(modelViewMatrix);
        gl_Position = projectionMatrix*view;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 entry;
      varying vec3 ray;
      uniform float intensity;
      void main() {
        vec3 dir = normalize(ray);
        // Weight depth weakly so an axial view resolves the lamp core
        // instead of becoming singular where the two rays are parallel.
        vec3 metric = dir * vec3(1.,.019,1.);
        float travel = -dot(entry+vec3(0.,.45,0.),metric)/dot(dir,metric);
        vec3 p = entry + max(0.,travel)*dir;
        float range = max(0.,-p.y);
        float width = .075+.31*range;
        float radial = length(p.xz)/width;
        float penumbra = exp(-3.45*radial*radial)*(1.-smoothstep(.54,.94,radial));
        // Finite emitter near the lens, then inverse square falloff. The
        // last few thousandths fade to zero before the far cap is drawn.
        float power = 1./max(.45,dot(p,p));
        float tail = 1.-smoothstep(14.,23.,range);
        float glow = intensity*power*penumbra*tail;
        gl_FragColor = vec4(vec3(.85,.94,1.15)*glow,1.);
      }
    `,
  });
  const light = new THREE.Mesh(geometry,material);
  light.name = 'AV searchlight';
  light.position.set(1.251,-.405,0);
  light.rotation.z = .34;
  return light;
}
