// Close views for the room GPU test, after exercising the controls.
import assert from 'node:assert/strict';
import sharp from 'sharp';

async function frameDial(page,key,offset=0,wood=false) {
  await page.evaluate(({key,offset,wood})=>{
    const dial=qa.desk[key], yaw=dial.rotation.y+offset;
    const distance=offset===Math.PI ? .56 : 1.12;
    const aim=dial.position.clone();
    aim.y-=wood ? .082 : .022;
    if(wood) {
      // Aim along the face of the saddle towards the exposed end cut.
      const x=key==='clockGroup' ? .071 : -.071;
      aim.x+=x*Math.cos(dial.rotation.y);
      aim.z-=x*Math.sin(dial.rotation.y);
    }
    const rise=wood ? .284 : offset===1 ? .25 : offset===Math.PI ? .026 : .104;
    qa.plant(aim.x+Math.sin(yaw)*distance,aim.z+Math.cos(yaw)*distance,
      yaw,aim.y+rise,-Math.atan2(rise,distance));
    const span=wood ? .168/qa.camera.aspect : Math.max(.28,.31/qa.camera.aspect);
    const fov=2*Math.atan2(span*.5,Math.hypot(distance,rise))*180/Math.PI;
    const lens=qa.camZoomSpring;
    lens.velocity=0;
    lens.target=lens.value=fov/(innerHeight>innerWidth*1.05 ? 62 : 45);
  },{key,offset,wood});
  await page.waitForFunction(()=>qa.cabinet.parked);
}

async function checkReadings(page,hours) {
  const result=await page.evaluate(()=>{
    const {clockGroup,baroGroup}=qa.desk;
    const hand=(dial,name)=>dial.getObjectByName(name).rotation.z;
    return {
      hours:hand(clockGroup,'Hour spade'), minutes:hand(clockGroup,'Minute lance'),
      needle:hand(baroGroup,'Pressure needle'), marker:hand(baroGroup,'Reference pointer'),
      pressure:qa.weather.state.pressure,
    };
  });
  const close=(a,b)=>Math.abs(a-b)<.0001;
  assert.ok(close(result.hours,-hours*Math.PI/6),'Clock hour hand');
  assert.ok(close(result.minutes,-hours*2*Math.PI),'Clock minute hand');
  assert.ok(close(result.needle,-(result.pressure-1000)*Math.PI/(2*33.86389)),'Pressure hand');
  assert.ok(Math.abs(result.marker-result.needle)>.05,'Reference should retain the previous observation');
}

export async function photographDials(page,shot) {
  // Give the needle time to move away from the clear-weather reading.
  await page.waitForFunction(()=>qa.weather.state.pressure<1016);
  await page.evaluate(()=>qa.setSky(10+8/60,0));
  await frameDial(page,'clockGroup',Math.PI);
  await shot('clock-back');
  await frameDial(page,'baroGroup');
  await shot('barometer');
  await checkReadings(page,10+8/60);
  await frameDial(page,'baroGroup',-.58,true);
  await shot('barometer-hardwood');
  await frameDial(page,'clockGroup',.58,true);
  await shot('clock-hardwood');
  await frameDial(page,'clockGroup',1);
  await shot('clock-rake');
  await frameDial(page,'clockGroup');
  await shot('clock');
}

// Sample physical locations on the 101B instead of fixed screen pixels.
// The window should still be visible to the right of the shoulder.
async function meterPlinth(page) {
  const points=await page.evaluate(()=>{
    const dial=qa.desk.clockGroup;
    return [-.05,0,.05,.102].map(x=>{
      const point=dial.position.clone().set(x,-.0928,.025);
      const {x:u,y:v}=qa.project(dial.localToWorld(point));
      return [u/innerWidth,v/innerHeight];
    });
  });
  const {data,info}=await sharp(await page.screenshot()).greyscale().raw().toBuffer({resolveWithObject:true});
  const readings=points.map(([u,v])=>{
    const x=Math.round(u*info.width),y=Math.round(v*info.height);
    assert.ok(x>=3 && y>=2 && x+3<info.width && y+2<info.height,'Clock base out of view');
    let sum=0;
    for(let j=y-2;j<=y+2;j++) for(let i=x-3;i<=x+3;i++) sum+=data[j*info.width+i];
    return sum/35;
  });
  const [left,mid,right,end]=readings;
  const covered=(left+mid+right)/3;
  console.log('Clock base brightness',{covered,end});
  assert.ok(covered<end*.8,'The case should block the window across the plinth');
}

export async function inspectContacts(page,shot) {
  await page.evaluate(()=>{
    const dial=qa.desk.clockGroup, yaw=dial.rotation.y+.04;
    const {x,y,z}=dial.position;
    qa.plant(x+1.12*Math.sin(yaw),z+1.12*Math.cos(yaw),yaw,y-.035+1.12*Math.tan(.19),-.19);
    const lens=qa.camZoomSpring;
    lens.velocity=0;
    const fov=2*Math.atan2(.155*Math.cos(.19),1.12*qa.camera.aspect)*180/Math.PI;
    lens.target=lens.value=fov/(innerHeight>innerWidth*1.05 ? 62 : 45);
  });
  await shot('clock-seat');
  await meterPlinth(page);
  await page.evaluate(()=>{
    qa.setSky(14,0);
    qa.camZoomSpring.target=qa.camZoomSpring.value=.63;
    qa.plant(.99,-1.08,-Math.PI/2,1.47,-.307);
  });
  await shot('leaning-book');
  await page.evaluate(()=>{
    qa.camZoomSpring.target=qa.camZoomSpring.value=.86;
    qa.plant(.96,-.88,-Math.PI/2,1.04,-.21);
  });
  await shot('vase-and-stack');
}
