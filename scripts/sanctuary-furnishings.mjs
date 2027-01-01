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

export function teaReady() {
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

export function assetsReady(phone) {
  const materials = new Map();
  qa.scene.traverse(node => {
    if (node.material?.name) materials.set(node.material.name, node.material);
  });
  const cup = materials.get('Iron-rimmed yunomi'), vase = materials.get('Celadon bottle');
  const slate = materials.get('Honed slate');
  if (!cup || !vase || slate?.map?.image?.width !== (phone ? 1024 : 2048)) return false;
  return ['map','normalMap','roughnessMap'].every(k =>
    cup[k]?.image?.width === 512 && cup[k] === vase[k]);
}

function officesReady() {
  let loaded = false;
  qa.city.group.traverse(node => {
    const data = node.material?.uniforms?.uHeights?.value?.image?.data;
    if (data?.length===512*512*4 && data.some((v,i) => (i&3)===2 && v>0)) loaded = true;
  });
  return loaded;
}

export async function checkAssets(page,shot,phone) {
  // Stay in front of the walk hull so portrait crops keep the cup in view.
  const cup = {x:-.64,y:.459,z:-.70,angle:-.34,distance:.82,rise:.275,zoom:.30};
  const vase = {x:1.618,y:1.03,z:-.855,angle:-1.32,distance:.48,rise:.075,zoom:.47};
  const city = {x:0,y:1.29,z:-1.48,angle:phone ? .215 : 0,distance:.56,rise:.018,zoom:.45};
  await page.evaluate(lookAt,{...cup,hour:13});
  await page.waitForFunction(()=>qa.cabinet.parked);
  await page.waitForFunction(assetsReady,phone);
  const view=await shot('yunomi');
  assert.ok(Math.abs(view.camera[0]-cup.x-cup.distance*Math.sin(cup.angle))<.01,
    'The drawer collision hull pushed the yunomi outside the portrait crop');
  await page.evaluate(lookAt,{...vase,hour:13});
  await shot('celadon');
  await page.evaluate(lookAt,{...city,hour:13});
  await page.waitForFunction(officesReady);
  const noon=await shot('towers');
  await page.evaluate(lookAt,{...city,hour:20});
  const evening=await shot('offices');
  assert.ok(evening.sun<noon.sun,'Expected office lights after sunset');
  if (phone) {
    await page.evaluate(lookAt,{...city,angle:-.22,hour:20});
    await shot('offices-east');
  }
}
