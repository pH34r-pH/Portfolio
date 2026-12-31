import assert from 'node:assert/strict';
import { shadowCache } from '../site/experimental/src/v2/nativeShadows.js';
import { shadowTaps, shadowWGSL } from '../site/experimental/src/v2/nativeShadow.js';
import { illumination, lightVisibilityWGSL } from '../site/experimental/src/v2/nativeSurface.js';

for (const mobile of [true, false]) {
  const source = shadowWGSL(shadowTaps(mobile));
  // This is also linked into the vertex shader which lights smoke.
  assert.doesNotMatch(source, /\b(dpdx|dpdy|fwidth)\(/);
  assert.match(source, /receiverPlane\(p,n,i,c,clip.w\)/);
  assert.match(source, /uv\+offset,i,z\+dot\(offset,slope\)/);
  assert.match(source, /random-.5\)\*\(1.-magnified\)/);
}
assert.equal((lightVisibilityWGSL.match(/\*=deskAperture\(/g) || []).length, 3);
assert.match(illumination, /env=mix\(.+deskAperture\(p,d\)\)/);

const cache=shadowCache(),words=new Float32Array(184),placements=new Float32Array(60);
const item={mesh:{depthVersion:1},start:0,count:36,model:new Float32Array(16),instances:2,first:0,kind:0};
function update(expected,reason,items=[item]){
  cache.track(items,placements);
  assert.deepEqual([0,1,2].map(layer=>cache.needsDraw(layer,words)),expected,reason);
}
const draw=[true,true,true],reuse=[false,false,false];
update(draw,'First frame');
words[91]=.6;
placements[19]=3;
update(reuse,'Flicker and material allocation leave the depth pass unchanged');
words[32]=.4;
update([true,false,false],'Sun moves independently of lamp and ring');
placements[32]=.01;
update(draw,'Another instance moves');
placements.copyWithin(20,0,40);
item.first++;
update(reuse,'Non-caster entering view shifts placement addresses');
item.model[12]=.1;
update(draw,'Drawer opens');
item.mesh.depthVersion++;
update(draw,'Cloth vertices or indices change');
update(reuse,'No further motion');
item.kind=4;
update(draw,'Shader-deformed spikes');
update(draw,'Moving spikes even without a new vertex buffer');
update(draw,'All casters hidden',[]);
update(reuse,'Empty shadow stays clear',[]);
console.log('WebGPU shadow invalidation passed.');
