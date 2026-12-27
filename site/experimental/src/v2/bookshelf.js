import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { shelfLayout, atlasSize } from './bookLayout.js';
import { boundBooks } from './bookGeometry.js';
import { printRun } from './bookPrint.js';
import { shelfField } from './bookContacts.js';
import { coverStock, coverGLSL } from './bookCover.js';

const paper = /* glsl */ `
  varying vec4 vBinding;
  varying vec4 vTrim;
  uniform sampler2D bookCover;
  ${coverGLSL}
  float bookGrain(vec2 p) {
    vec3 a = fract(p.xyx*vec3(.1031,.103,.0973));
    a += dot(a,a.yzx+33.33);
    return fract((a.x+a.y)*a.z);
  }
  float printedWave(float phase) {
    return sin(phase)*(1.-smoothstep(1.2,3.,fwidth(phase)));
  }
`;

const surface = /* glsl */ `
  vec3 pt = vBinding.xyz;
  float kind = vBinding.w;
  float bindingWidth = vTrim.x;
  float side = bindingWidth*.5 - abs(pt.x);
  float end = min(pt.y,vTrim.y-pt.y);
  vec2 p = kind < .5 ? pt.xy : (kind > 4.5 ? pt.zy : pt.xy+pt.z*vec2(.41,-.63));
  p += floor(vTrim.w);
  float fiber = bookGrain(floor(p*3.7))-.5;
  float mottling = bookGrain(floor(p*.81));
  float fine = 1.-smoothstep(.2,1.15,length(fwidth(p)));
  float age = bindingAge(vTrim.w);
  float stock = floor(vTrim.z);
  float cloth = step(1.5,stock);
  float soft = 1.-step(.5,stock);
  float stockRoughness = fract(vTrim.z);
  float grain = printedWave(p.x*14.3) * printedWave(p.y*12.2);
  float line = 3.2*pt.x*(.91+.18*age) + .008*(pt.z+.42*pt.y);
  float leaves = .052*printedWave(4.2*line) + .049*printedWave(line)
                + .033*printedWave(.345*line);
  // Alpha is the registered die, unrelated to the colour of the inks.
  // Other faces (endpapers, flags, bare board edges) reuse the spine UVs.
  vec4 atlas = texture2D(map,vMapUv);
  vec3 printed = atlas.rgb;
  float foil = kind < .5 || kind > 4.5 ? clamp(2.*(1.-atlas.a),0.,1.) : 0.;
  float varnish = .68;
  float relief = 0.;
  if (kind < .5) {
    // Thread, polished cloth at the shoulders and small losses of ink.
    float crease = 1.-smoothstep(.12,.63,abs(side-(1.18+.02*bindingWidth)));
    float fade = 1.-smoothstep(.13,2.9+fiber,min(end,side));
    float damage = fade*smoothstep(.42,.9,mottling+fiber*fine)*(.34+age);
    foil *= 1.-damage*.72;
    varnish = stockRoughness-.08*fade;
    printed *= (1.-.31*crease)*(.59+.41*smoothstep(.06,2.2,side));
    diffuseColor.rgb *= mix(printed,vec3(.58,.46,.29),damage*(.09+.38*soft));
    relief = -.046*crease;
  } else if (kind < 1.5 || kind > 4.5) {
    // Rebated hinge and subtle rubbed edges on the cover boards.
    float hinge = 1.-smoothstep(.0,1.65,abs(10.+pt.z));
    float access = exp2(.034*pt.z);
    if(kind>4.5) diffuseColor.rgb *= printed;
    diffuseColor.rgb *= (.91-.24*hinge)*(.52+.48*access);
    float corner = min(end,fract(vTrim.w)*512.+pt.z);
    float rub = (1.-smoothstep(.2,1.7,corner))*age*smoothstep(.4,.88,mottling+.2*fiber*fine);
    diffuseColor.rgb *= 1.+rub*.44;
    varnish = stockRoughness+.14*rub-.09*hinge;
    relief = -.13*hinge;
  } else if (kind < 2.5) {
    float fox = smoothstep(.61,.94,mottling+.29*fiber*fine);
    diffuseColor.rgb *= (1.+leaves) * (.63+.37*smoothstep(.4,4.2,side));
    diffuseColor.rgb *= mix(vec3(.99,.98,.95),vec3(.78,.61,.37),age*(.35*fox+.53*cutEdge(pt,vTrim)));
    varnish = .91;
    relief = .12*leaves;
  } else if (kind < 3.5) {
    float thread = printedWave(pt.x*(5.2+2.*age));
    diffuseColor.rgb *= .78+.31*thread;
    relief = .024*thread;
    varnish = .74;
  }
  vec2 boardUV = vec2(0.);
  vec2 boardSlope = vec2(0.);
  if (kind < 1.5 || kind > 4.5) {
    // Blocking compresses the bookcloth, with occasional missed threads.
    // A raised seal on a laminated jacket catches light on the opposite rim.
    foil *= 1.-.34*cloth*smoothstep(.52,.97,-grain);
    float scanWeight = 0.;
    if(soft<.5 && textureSize(bookCover,0).x>1){
      boardUV = editionUV(pt,vTrim,kind);
      vec4 board = texture2D(bookCover,boardUV);
      scanWeight = mix(.82,1.,cloth)*(1.-foil);
      diffuseColor.rgb *= 1.+scanWeight*(board.b*(255./128.)-1.);
      varnish += scanWeight*(board.a-150./255.);
      boardSlope = (board.rg*(255./128.)-1.)*scanWeight;
    }
    diffuseColor.rgb *= 1.+(.12*fiber*fine*(1.-.65*scanWeight)+.11*grain*cloth)*(1.-.72*foil);
    float tooth = .014*grain*cloth + (.003+.008*cloth)*fiber*fine;
    relief += tooth*(1.-.74*foil) + mix(.094,-.062,cloth)*foil;
    varnish = mix(varnish,.215+.064*cloth+.028*grain,foil);
  }
`;

function shadeEditions(shader, cover) {
  shader.uniforms.bookCover = { value: cover };
  shader.vertexShader =
    `
    attribute vec4 binding;
    attribute vec4 trim;
    varying vec4 vBinding;
    varying vec4 vTrim;
  ` +
    shader.vertexShader.replace(
      '#include <begin_vertex>',
      `
    #include <begin_vertex>
    vBinding = binding;
    vTrim = trim;
  `
    );
  shader.fragmentShader =
    paper +
    shader.fragmentShader
      .replace('#include <map_fragment>', surface)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = varnish;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = .94*foil;')
      .replace(
        '#include <normal_fragment_maps>',
        `
      // Perturb the normal in view space from the same fine-scale relief
      // used by the print. The dimensions in the binding shader are mm.
      vec3 dx = dFdx(-vViewPosition)*1000.;
      vec3 dy = dFdy(-vViewPosition)*1000.;
      vec3 horizontal = cross(dy,normal), vertical = cross(normal,dx);
      float area = dot(dx,horizontal);
      vec3 slope = horizontal*dFdx(relief) + vertical*dFdy(relief);
      vec3 along = horizontal*dFdx(boardUV.x) + vertical*dFdy(boardUV.x);
      vec3 across = horizontal*dFdx(boardUV.y) + vertical*dFdy(boardUV.y);
      float gain = inversesqrt(max(1e-20,max(dot(along,along),dot(across,across))));
      vec3 boardTilt = gain*(along*boardSlope.x+across*boardSlope.y);
      normal = normalize(normal + sign(area)*(boardTilt - slope/max(.004,abs(area))));
    `
      )
      .replace(
        'vec3 totalDiffuse =',
        `
      // Each shelf has one short, downward-facing strip beneath its lip.
      vec3 roomPoint = cameraPosition - vViewPosition*mat3(viewMatrix);
      float shelfY = mod(roomPoint.y-.059,.4);
      float led = exp2(-9.*(.4-shelfY))*exp2(-23.*abs(roomPoint.x-1.546));
      float base = .27+.73*smoothstep(.005,.032,shelfY);
      #ifdef LIBRARY_LIGHTING
        base *= bookContact(libraryPos);
      #endif
      base *= .54+.46*exp2(.018*pt.z);
      // The celadon foot rests on the top book in the horizontal stack.
      float foot = length(roomPoint.xz - vec2(1.618,-.855));
      float underVase = 1.-smoothstep(.033,.059,foot);
      base *= 1.-.84*underVase*(1.-smoothstep(0.,.004,abs(roomPoint.y-.960)));
      reflectedLight.indirectDiffuse *= base;
      reflectedLight.indirectSpecular *= base;
      reflectedLight.directSpecular *= base;
      reflectedLight.directDiffuse *= .55+.45*base;
      vec3 totalDiffuse =`
      )
      .replace(
        'vec3 totalSpecular =',
        `
        totalDiffuse += material.diffuseContribution*vec3(.42,.31,.19)*led*base;
        vec3 totalSpecular =`
      );
}

function addRow(group, books, row, y, cover) {
  const size = atlasSize(books, row);
  const map = new THREE.Texture();
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const material = new THREE.MeshStandardMaterial({ map, vertexColors: true });
  // The live window probe must see metallic areas within this mixed row.
  material.userData.reflectiveFinish = true;
  material.bookCover = cover.map;
  material.onBeforeCompile = (shader) => shadeEditions(shader, cover.map);
  const mesh = new THREE.Mesh(boundBooks(books, size), material);
  mesh.name = 'Bound editions / shelf ' + (row + 1);
  mesh.position.y = y;
  mesh.castShadow = mesh.receiveShadow = true;
  // Compile with the other visible materials but typeset a shelf only on
  // its first camera pass. Shadow passes do not need the printed jackets.
  // Long shelves have loose bounding spheres. During the drawer camera
  // move the sphere enters frame even when the entire row is offscreen.
  // Test the tight local bounds before rasterizing or uploading a cover.
  const clip = new THREE.Matrix4();
  const frustum = new THREE.Frustum();
  mesh.onBeforeRender = (renderer, scene, camera) => {
    clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(mesh.matrixWorld);
    if (!frustum.setFromProjectionMatrix(clip).intersectsBox(mesh.geometry.boundingBox)) return;
    cover.load();
    const touch = globalThis.matchMedia?.('(pointer:coarse)').matches;
    const limit = Math.min(renderer.capabilities.maxTextureSize, touch ? 2048 : Infinity);
    map.image = printRun(books, size.width, size.height, limit);
    map.needsUpdate = true;
    mesh.onBeforeRender = THREE.Mesh.prototype.onBeforeRender;
  };
  group.add(mesh);
}

export function fillBooks(group, shelfYs, wood) {
  const rows = shelfLayout();
  const cover = coverStock();
  rows.forEach((books, row) => addRow(group, books, row, shelfYs[row] + 0.014, cover));
  return { wood, group, field: shelfField(rows, group.children, shelfYs) };
}
