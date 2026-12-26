import { libraryContactGLSL } from './bookOcclusion.js';

// The near wall and upper shelves extend beyond the main directional
// shadow camera. Resolve each light against the actual bay opening, then
// trace the short distance from wood to the lip through the bindings.
const geometry = /* glsl */ `
  #define LIBRARY_LIGHTING
  uniform mat4 caseFrame;
  float openingHeight(float row) {return row>4.5 ? .382 : .372;}
  vec4 libraryPoint(vec3 world) {
    vec3 p = (caseFrame*vec4(world,1.)).xyz;
    float row = floor((p.y-.05)/.4);
    p.y -= .064 + row*.4;
    return vec4(p,row);
  }
  bool withinBay(vec4 p) {
    // The back panel continues behind the rounded board junctions.
    // The front bevel, conversely, remains directly exposed.
    float margin = p.z<-.126 ? .004 : .001;
    return p.w>=0. && p.w<6. && abs(p.x)<.525 && p.z<.1499 &&
      p.y>=-margin && p.y<openingHeight(p.w)+margin;
  }

  uniform sampler2D bookFeet;
  ${libraryContactGLSL}
`;

const trace = /* glsl */ `

  float bookRay(vec4 point, vec3 ray, float endDistance) {
    // Sphere-trace in the floor plane. R bounds the distance to any
    // binding. Near an occupied cell, check the true vertical interval.
    float travel = .0015;
    float lit = 1.;
    for (int k=0;k<18;k++) {
      if (travel >= endDistance || lit<.002) break;
      vec3 q = point.xyz+ray*travel;
      vec3 interval = textureLod(bookFeet,libraryUV(q,point.w),0.).rgb;
      float outward = interval.x*.06375;
      vec2 limits = interval.yz*.425;
      float vertical = max(limits.x-q.y,q.y-limits.y);
      float gap = max(vertical,outward);
      // Full apparent solar diameter plus a sub-texel filter footprint.
      float radius = min(.0055,.0016 + travel*.0093);
      if (limits.y>.0001) lit = min(lit,smoothstep(.0002,radius,gap));
      travel += max(.002,outward*.96);
    }
    return lit;
  }
`;

const aperture = /* glsl */ `
  float libraryPass(vec4 p, vec3 ray, float spread) {
    if(ray.z<=.0001 || p.y<-.001 || p.y>openingHeight(p.w)+.001) return 0.;
    float t = (.15-p.z)/ray.z;
    vec2 exitXY = p.xy+ray.xy*t;
    float edge = min(.524-abs(exitXY.x),min(exitXY.y,openingHeight(p.w)-exitXY.y));
    float penumbra = .0003+spread*t;
    float pass = smoothstep(-penumbra,penumbra,edge);
    #ifdef LIBRARY_TIMBER
      if(pass>.001 && (p.y<.005 || p.z<-.126 || abs(p.x)>.523))
        pass *= bookRay(p,ray,t);
    #endif
    return pass;
  }
`;

const testLight = /* glsl */ `
  if (inLibrary && directLight.visible && dot(geometryNormal,directLight.direction)>0.) {
    vec3 beam = mat3(caseFrame)*(directLight.direction*mat3(viewMatrix));
    directLight.color *= libraryPass(libraryPos,beam,.00465);
  }
`;

// In glassLight the reflected ray is in world space. Project it through
// the same opening, widening the edge with the local specular lobe.
const reflectedWindow = /* glsl */ `
  vec4 bay = libraryPoint(P);
  if (windowRefl > .0 && withinBay(bay)) {
    windowRefl *= libraryPass(bay,mat3(caseFrame)*R,roughness*roughness);
  }
`;

const ambient = /* glsl */ `
  if(inLibrary) {
    #ifdef LIBRARY_TIMBER
      const bool timber = true;
      reflectedLight.directSpecular *= .72;
      reflectedLight.indirectSpecular *= .61;
    #else
      const bool timber = false;
    #endif
    // Leave diffuse bounce in the cavities. Do not dim the shelf LEDs
    // or direct contributions from a light whose path is unobstructed.
    float access = libraryAccess(libraryPos,timber,openingHeight(libraryPos.w)-libraryPos.y);
    reflectedLight.indirectDiffuse *= access;
    reflectedLight.indirectSpecular *= access;
    #ifdef USE_CLEARCOAT
      clearcoatSpecularIndirect *= access;
    #endif
  }
`;

function apply(shader, frame, field, timber) {
  shader.uniforms.caseFrame = { value: frame };
  shader.uniforms.bookFeet = { value: field };
  const wood = timber ? '#define LIBRARY_TIMBER\n' + trace : '';
  const point = `
    vec4 libraryPos = libraryPoint(cameraPosition - vViewPosition*mat3(viewMatrix));
    bool inLibrary = withinBay(libraryPos);
  `;
  shader.fragmentShader =
    geometry +
    wood +
    aperture +
    shader.fragmentShader
      .replace('return windowRefl', reflectedWindow + '\n return windowRefl')
      .replace('#include <normal_fragment_begin>', point + '\n #include <normal_fragment_begin>')
      .replaceAll('RE_Direct( directLight,', testLight + '\n RE_Direct( directLight,')
      .replace('vec3 totalDiffuse =', ambient + '\nvec3 totalDiffuse =');
  if (timber)
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      '#include <roughnessmap_fragment>\n roughnessFactor = .31 + .66*roughnessFactor;'
    );
}

// Install after the room's solar aperture and the probe/light hooks so
// the incoming radiance from each source is still individually available.
export function lightLibrary({ group, wood, field }) {
  group.updateMatrix();
  const frame = group.matrix.clone().invert();
  const seen = new Set();
  group.traverse(({ material }) => {
    if (!material?.isMeshStandardMaterial || seen.has(material)) return;
    seen.add(material);
    const compile = material.onBeforeCompile;
    const key = material.customProgramCacheKey();
    const timber = material === wood;
    material.library = { field, x: group.position.x, z: group.position.z, wood: timber };
    material.onBeforeCompile = function (shader, renderer) {
      compile.call(this, shader, renderer);
      apply(shader, frame, field, timber);
    };
    material.customProgramCacheKey = () => key + (timber ? '-bay-wood' : '-bay');
  });
}
