import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

// Curve each spine and recess the page block inside the cover boards.
// Keep the outer bounding box (and therefore the shelf packing) fixed.
export function bookBinding(width, height, depth, title) {
  const geometry = new THREE.BoxGeometry(width, height, depth, 12, 1, 1);
  const { position, normal, uv } = geometry.attributes;
  const col = title % 12,
    row = Math.floor((title % 24) / 12);
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const z = position.getZ(i);
    const u = (2 * x) / width;
    const board = Math.abs(u) > 0.92;
    const rise = 0.0029 * u * u + (board ? 0.0013 : 0);
    if (z > 0) position.setZ(i, z - rise);
    if (Math.abs(normal.getY(i)) > 0.5 && !board) {
      position.setY(i, position.getY(i) - normal.getY(i) * 0.0018);
    }
    if (normal.getZ(i) < 0.99) continue;
    const angle = board ? 0.89 * u : Math.atan((0.0116 * u) / width);
    normal.setXYZ(i, Math.sin(angle), 0, Math.cos(angle));
    uv.setXY(
      i,
      col / 12 + 0.002 + uv.getX(i) * (1 / 12 - 0.004),
      (1 - row) * 0.5 + 0.004 + uv.getY(i) * 0.492
    );
  }
  return geometry;
}

// Short-range occlusion from the adjoining bindings. The inset catches
// less illumination than the rounded shoulders facing the reader.
export function shadeBooks(spine, pages) {
  spine.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `
      #include <map_fragment>
      vec2 cover = fract(vMapUv * vec2(12.,2.));
      float edge = min(cover.x, 1. - cover.x);
      float contact = smoothstep(.005, .082, cover.y);
      diffuseColor.rgb *= (.54+.46*smoothstep(.024,.145,edge)) * (.51+.49*contact);
      diffuseColor.rgb *= 1.-.27*exp(-abs(edge-.091)*125.);
    `
    );
  };
  pages.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `
      #include <color_fragment>
      vec3 world = cameraPosition - vec3(vec4(vViewPosition,0.) * viewMatrix);
      float pitch = world.z*1791. + world.x*3.1;
      float sheets = cos(pitch) * (1.-smoothstep(.6,3.,fwidth(pitch)));
      diffuseColor.rgb *= vec3(.88,.84,.79) * (.89+.08*sheets);
    `
    );
  };
}
