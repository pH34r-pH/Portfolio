// The near wall and upper shelves extend beyond the main directional
// shadow camera. Resolve each light against the actual bay opening, then
// trace the short distance from wood to the lip through the bindings.
const geometry = /* glsl */ `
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

  // The window is beside the left upright. Diffuse probes do not resolve
  // the jamb, nor the limited solid angle available at the back of a bay.
  float librarySky(vec4 p) {
    float left = max(.0001,p.x+.524);
    float depth = .15-p.z;
    float head = max(.0001,openingHeight(p.w)-p.y);
    float widthFactor = left*inversesqrt(left*left+depth*depth);
    float topFactor = head*inversesqrt(head*head+depth*depth);
    return widthFactor*(.46+.54*topFactor)*exp2(-5.*depth);
  }
`;

const trace = /* glsl */ `
  uniform sampler2D bookFeet;
  vec2 libraryUV(vec3 p, float bay) {
    return vec2(.5+p.x/1.12,(bay+clamp((.15-p.z)/.30,.0034,.9966))/6.);
  }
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
    float skyAccess = librarySky(libraryPos);
    float contact = 0.;
    #ifdef LIBRARY_TIMBER
      vec4 floorCell = texture2D(bookFeet,libraryUV(libraryPos.xyz,libraryPos.w));
      float board = 1.-smoothstep(.001,.004,abs(libraryPos.y));
      float clearance = max(floorCell.r*63.75,floorCell.g*425.);
      contact = board/(1.+clearance*clearance*.015);
      skyAccess *= mix(1.,floorCell.a,board);
      reflectedLight.directSpecular *= .72;
      reflectedLight.indirectSpecular *= .61;
    #endif
    // Leave diffuse bounce in the cavities. Do not dim the shelf LEDs
    // or direct contributions from a light whose path is unobstructed.
    float access = mix(.14,1.,skyAccess)*(1.-.86*contact);
    reflectedLight.indirectDiffuse *= access;
    reflectedLight.indirectSpecular *= access;
    #ifdef USE_CLEARCOAT
      clearcoatSpecularIndirect *= access;
    #endif
  }
`;

function apply(shader, frame, field) {
  shader.uniforms.caseFrame = { value: frame };
  if (field) shader.uniforms.bookFeet = { value: field };
  const wood = field ? '#define LIBRARY_TIMBER\n' + trace : '';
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
  if (field)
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
    material.onBeforeCompile = function (shader, renderer) {
      compile.call(this, shader, renderer);
      apply(shader, frame, timber ? field : null);
    };
    material.customProgramCacheKey = () => key + (timber ? '-bay-wood' : '-bay');
  });
}
