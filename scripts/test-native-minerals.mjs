// Verify that the worktop and removable cover preserve one mineral field,
// including with the WebGL fallback's material hooks.
import assert from 'node:assert/strict';
import * as THREE from '../site/assets/vendor/three@0.186.1/three.module.js';
import { SLATE_SPAN, mineralGLSL, mineralWGSL } from '../site/experimental/src/v2/mineralDetail.js';
import { createSlab, createWeirLid, polishedStone } from '../site/experimental/src/v2/stoneSlab.js';
import { finishConcrete } from '../site/experimental/src/v2/concrete.js';
import { finishWGSL } from '../site/experimental/src/v2/nativeFinish.js';

function checkTop(geometry, zOffset) {
  const {position,uv,normal}=geometry.attributes;
  let count=0;
  for(let i=0;i<position.count;i++) {
    if(normal.getY(i)<.99999) continue;
    const u=(uv.getX(i)-.5)*SLATE_SPAN;
    const v=(.5-uv.getY(i))*SLATE_SPAN;
    assert(Math.abs(u-position.getX(i))<1e-6);
    assert(Math.abs(v-position.getZ(i)-zOffset)<1e-6);
    count++;
  }
  assert(count>10);
}
checkTop(createSlab(),0);
checkTop(createWeirLid(),.285);

function fragment(material) {
  const shader={...THREE.ShaderLib.physical, uniforms:{}};
  material.onBeforeCompile(shader);
  assert(shader.fragmentShader.includes(mineralGLSL));
  return shader.fragmentShader;
}
const material=polishedStone({},new THREE.Texture());
const desk=fragment(material);
const grain=desk.indexOf('vec4 grit = slateGrain(');
assert(grain>0 && grain<desk.indexOf('tbn * vec3(grit.xy'));
assert.match(desk,/roughnessFactor .+ grit\.w/);
assert.match(desk,/diffuseColor\.rgb .+grit\.z/);
const wall=new THREE.MeshStandardMaterial({map:new THREE.Texture()});
const panel=()=>new THREE.Mesh(new THREE.PlaneGeometry(3.66,2.8),wall);
finishConcrete({leftWall:panel(),rearWall:panel(),right:[panel()],ceiling:panel()});
assert.match(fragment(wall),/surfaceSlope \+= sand\.xy/);
assert(finishWGSL.includes(mineralWGSL));
assert.doesNotMatch(mineralWGSL,/\b(float|vec[234]|dFdx|dFdy)\b/);
assert.equal((finishWGSL.match(/fn mineralFacet\(/g)||[]).length,1);
console.log('Metric stone cut registration and mineral finish hooks passed.');
