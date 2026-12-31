// Verify that the worktop and removable cover preserve one mineral field,
// including with the WebGL fallback's material hooks.
import assert from 'node:assert/strict';
import * as THREE from '../site/assets/vendor/three@0.186.1/three.module.js';
import { SLATE_SPAN, mineralGLSL, mineralWGSL } from '../site/experimental/src/v2/mineralDetail.js';
import { createSlab, createWeirLid, polishedStone } from '../site/experimental/src/v2/stoneSlab.js';
import { finishConcrete } from '../site/experimental/src/v2/concrete.js';
import { finishWGSL } from '../site/experimental/src/v2/nativeFinish.js';

function checkTop(geometry, zOffset) {
  const { position, uv, normal } = geometry.attributes;
  let count = 0;
  for (let i = 0; i < position.count; i++) {
    if (normal.getY(i) < 0.99999) continue;
    const u = (uv.getX(i) - 0.5) * SLATE_SPAN;
    const v = (0.5 - uv.getY(i)) * SLATE_SPAN;
    assert(Math.abs(u - position.getX(i)) < 1e-6);
    assert(Math.abs(v - position.getZ(i) - zOffset) < 1e-6);
    count++;
  }
  assert(count > 10);
}
// The camera can get below the worktop. The eased lip must remain
// tangent to the face even there, with a non-collapsing scan at the turn.
function checkRim(geometry) {
  const { position, normal, uv } = geometry.attributes;
  const indices = geometry.index.array;
  assert(indices instanceof Uint16Array, 'share vertices across the rim');
  const point = (i) => new THREE.Vector3().fromBufferAttribute(position, i);
  const axis = (i) => new THREE.Vector3().fromBufferAttribute(normal, i);
  const scan = (i) => new THREE.Vector2().fromBufferAttribute(uv, i);
  const angles = new Set();
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = indices.subarray(i, i + 3);
    const ab = point(b).sub(point(a)),
      ac = point(c).sub(point(a));
    const face = ab.clone().cross(ac);
    assert(face.dot(axis(a).add(axis(b)).add(axis(c))) > 0, 'non-degenerate outward winding');
    const du = scan(b).sub(scan(a)),
      dv = scan(c).sub(scan(a));
    assert(Math.abs(du.cross(dv)) > 1e-11, 'no collapsed scan triangles');
    if (point(a).x < 0.73 || point(a).z < 0.33) continue;
    if (point(b).x < 0.73 || point(b).z < 0.33) continue;
    assert(axis(a).angleTo(axis(b)) < 0.17, 'continuous corner and bevel');
    assert(du.length() * SLATE_SPAN < 2 * ab.length(), 'bounded shoulder distortion');
    if (point(a).y > 0.021) angles.add(axis(a).y);
  }
  assert(angles.size >= 10, 'resolve the rounded profile in silhouette');
}
const worktop = createSlab();
checkTop(worktop, 0);
checkRim(worktop);
checkTop(createWeirLid(), 0.285);

function fragment(material) {
  const shader = { ...THREE.ShaderLib.physical, uniforms: {} };
  material.onBeforeCompile(shader);
  assert(shader.fragmentShader.includes(mineralGLSL));
  return shader.fragmentShader;
}
const material = polishedStone({}, new THREE.Texture());
const desk = fragment(material);
const grain = desk.indexOf('vec4 grit = slateGrain(');
assert(grain > 0 && grain < desk.indexOf('tbn * vec3(grit.xy'));
assert.match(desk, /roughnessFactor .+ grit\.w/);
assert.match(desk, /diffuseColor\.rgb .+grit\.z/);
assert.match(desk, /slateBedding\(vSlateLocal,vMapUv\)/);
assert.match(finishWGSL, /slateBedding\(v\.local,uv\)/);
assert.ok(desk.indexOf('#include <map_pars_fragment>') < desk.indexOf('float slateSplit('));
assert.match(desk, /textureGrad\(map,q,dx,dy\)/);
assert.match(finishWGSL, /textureSampleGrad\(tex0,repeatSampler,q,dx,dy\)/);
const wall = new THREE.MeshStandardMaterial({ map: new THREE.Texture() });
const panel = () => new THREE.Mesh(new THREE.PlaneGeometry(3.66, 2.8), wall);
finishConcrete({ leftWall: panel(), rearWall: panel(), right: [panel()], ceiling: panel() });
assert.match(fragment(wall), /surfaceSlope \+= sand\.xy/);
assert(finishWGSL.includes(mineralWGSL));
assert.doesNotMatch(mineralWGSL, /\b(float|vec[234]|dFdx|dFdy)\b/);
assert.equal((finishWGSL.match(/fn mineralFacet\(/g) || []).length, 1);
console.log('Metric stone cut registration and mineral finish hooks passed.');
