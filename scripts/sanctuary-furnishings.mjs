// Repeatable close-ups through the real walk camera and its collision hulls.
// The test only enters the scene through the existing QA bridge.
import assert from 'node:assert/strict';

function lookAt(view) {
  const {x,y,z,angle,distance,rise,zoom,hour}=view;
  const {camZoomSpring}=qa;
  qa.plant(x+distance*Math.sin(angle),z+distance*Math.cos(angle),
    angle,y+rise,-Math.atan2(rise,distance));
  camZoomSpring.target=camZoomSpring.value=zoom;
  camZoomSpring.velocity=0;
  qa.setSky(hour,0);
}

function teaReady() {
  const pot=qa.scene.getObjectByName('Kotatsu / painted teapot');
  if(!pot?.visible || !pot.parent.material.userData.teaLoaded) return false;
  const {map,normalMap,roughnessMap,metalnessMap}=pot.material;
  return pot.castShadow && pot.receiveShadow && roughnessMap===metalnessMap &&
    [map,normalMap,roughnessMap].every(t=>t?.image?.width>1);
}

function coversReady() {
  let seen=false;
  qa.scene.getObjectByName('Executive library').traverseVisible(mesh=>{
    if(mesh.material?.bookCover?.image?.width>1) seen=true;
  });
  return seen;
}

export async function checkFurnishings(page,shot) {
  const tea={x:.63,y:.477,z:1.155,angle:-2.15,distance:.84,rise:.257,zoom:.46};
  const shelf={x:1.535,y:1.025,z:-1.1,angle:-1.73,distance:.51,rise:.045,zoom:.59};
  const lamp={x:-1.46,y:.55,z:-.18,angle:1.17,distance:.53,rise:.175,zoom:.48};
  await page.evaluate(lookAt,{...tea,hour:13});
  await page.waitForFunction(()=>qa.cabinet.parked);
  await page.waitForFunction(teaReady);
  const day=await shot('porcelain');
  const check=await page.evaluate(()=>{
    const pot=qa.scene.getObjectByName('Kotatsu / painted teapot');
    pot.geometry.computeBoundingBox();
    const bottom=pot.geometry.boundingBox.min.y+pot.position.y;
    pot.parent.geometry.computeBoundingBox();
    return Math.abs(bottom-pot.parent.geometry.boundingBox.max.y);
  });
  assert.ok(check<.0001,'Ceramic foot misses the slab by '+check+' m');
  await page.evaluate(lookAt,{...tea,hour:21});
  const night=await shot('porcelain-night');
  assert.ok(night.sun<day.sun,'Missing daylight change');
  await page.evaluate(lookAt,{...shelf,hour:13});
  await page.waitForFunction(coversReady);
  await shot('library');
  await page.evaluate(lookAt,{...shelf,angle:-1.28,hour:21});
  await shot('library-night');
  await page.evaluate(lookAt,{...lamp,hour:13});
  await shot('brass');
}
