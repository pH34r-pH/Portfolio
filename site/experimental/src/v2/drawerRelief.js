import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

// Native counterpart to scripts/render_drawer.py. Millimetres in the
// cutter profiles, metres in the mesh. The tray supplies the backing board.
// Each row gives half width, half height, depth, normal tilt and cavity tint.
function moulding() {
  const profile = [
    [183.8,61.3,3.9,90,.52], [184,61.5,5,90,.64], [184,61.5,9.5,90,.79],
    [183.66,61.16,10.75,60,.93], [182.75,60.25,11.66,30,1.14], [181.5,59.1,12,0,.95],
  ];
  // Three mitred beads. Cut each from a continuous profile so the corners
  // meet exactly, without overlapping cylinders or gaps at the return.
  for (const [offset, radius] of [[0,2],[6,1.3],[14,2.4]]) {
    for (const angle of [90,60,30,0,-30,-60,-90]) {
      const arc = angle * Math.PI / 180;
      const inset = offset - radius * Math.sin(arc);
      const rise = Math.cos(arc);
      profile.push([179-inset,57-inset,12+radius*rise,angle,.46+.85*rise]);
    }
  }
  profile.push([155.8,39.8,12,0,.5], [155,39,12.7,90,.45], [155,39,15.5,90,.66],
    [154.46,38.46,17.5,60,.89], [153,37,18.96,30,1.14], [151,35,19.5,0,.96]);
  return profile;
}

function strip(model, columns, rows, vertex, roundedEnds=false) {
  for (let j=0; j<=rows; j++) {
    for (let i=0; i<=columns; i++) {
      const a = model.tint.length;
      vertex(i,j);
      if (!i || !j) continue;
      const b = a-columns-1;
      // Each pole of the rounded flutes collapses to one point.
      if (!roundedEnds || j>1) model.index.push(b-1,b,a);
      if (!roundedEnds || j<rows) model.index.push(b-1,a,a-1);
    }
  }
}

function border(model, profile, cx=0) {
  for (const sign of [1,-1]) {
    for (const horizontal of [true,false]) {
      const count = horizontal ? (cx ? 10 : 24) : 8;
      strip(model,count,profile.length-1,(i,j) => {
        const [halfX,halfY,z,angle,shade] = profile[j];
        const a = angle*Math.PI/180;
        const along = sign*(2*i/count-1);
        const tilt = sign*Math.sin(a);
        const x = cx + (horizontal ? along : sign)*halfX;
        const y = (horizontal ? -sign : along)*halfY;
        model.add(x,y,z,horizontal ? 0 : tilt,horizontal ? -tilt : 0,Math.cos(a),shade);
      });
    }
  }
}

// The original fluting is 3 mm wide and has a 5 mm pitch. Round the two
// ends and seat them completely on the raised field before its bevel begins.
function flutes(model) {
  function rib(x,height) {
    const path = [-90,-60,-30,0,0,0,30,60,90];
    strip(model,8,path.length-1,(i,k) => {
      const a = (i-4)*Math.PI/8;
      const b = path[k]*Math.PI/180;
      const nx = Math.sin(a)*Math.cos(b), nz = Math.cos(a)*Math.cos(b);
      const ny = Math.sin(b);
      const y = Math.sign(k-4)*(height-1.5)+1.5*ny;
      model.add(x+1.5*nx,y,19.48+2.02*nz,nx,ny,nz,.45+.83*nz);
    },true);
  }
  for (let j=0; j<13; j++) rib(82+5*j,26-9*Math.cos(j*Math.PI/12));
  // Terminate the left run at the pad instead of cutting through it.
  for (const sign of [-1,1]) {
    rib(-109+sign*34,27);
    rib(-109+sign*39,24);
  }
}

function carving() {
  const position=[], normal=[], tint=[], index=[];
  const model = {
    tint,index,
    add(x,y,z,nx,ny,nz,shade) {
      position.push(x*.001,y*.001,z*.001);
      normal.push(nx,ny,nz);
      tint.push(shade);
    },
  };
  border(model,moulding());
  strip(model,72,24,(i,j) => {
    const x = 302*(i/72-.5), y = 70*(j/24-.5);
    const inFlutes = (x>=80 && x<=144) || (x < -69 && x > -150);
    const tip = x<0 ? 26 : 26-9*Math.cos(Math.PI*(x-82)/60);
    const shade = inFlutes && Math.abs(y)<tip+1 ? .54 : .96;
    model.add(x,y,19.5,0,0,1,shade);
  });
  flutes(model);
  // The 55 x 46 mm brass pictogram sits at 25 mm. Give it a rebated
  // wooden mounting pad between the flutes, leaving the original hit proxy.
  border(model,[[31,26,19.4,90,.46],[31,26,22.3,90,.68],[30.4,25.4,23.8,45,1.18],
    [29,24,24.85,0,.86]],-109);
  strip(model,14,12,(i,j)=>model.add(-138+i*58/14,-24+j*4,24.85,0,0,1,.78));
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(index);
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(position,3));
  geometry.setAttribute('normal',new THREE.Float32BufferAttribute(normal,3));
  return {geometry,tint};
}

const falloff = (x,y) => 2 ** (-x*x-y*y);

// Match the grain runout and branch traces on the Spark material. Only
// colour and UVs vary. All four trays use the same scan and relief topology.
function finish(template,cut,wood) {
  const [cx,cy,slope,wear] = cut;
  const {position,normal} = template.geometry.attributes;
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(template.geometry.index);
  geometry.setAttribute('position',position);
  geometry.setAttribute('normal',normal);
  const uv = new THREE.BufferAttribute(new Float32Array(position.count*2),2);
  const color = new THREE.BufferAttribute(new Float32Array(position.count*3),3);
  for (let i=0; i<position.count; i++) {
    const x=position.getX(i), y=position.getY(i), z=position.getZ(i);
    const offset = (y-cy)*36;
    const knot = falloff((x-cx)*15,offset);
    const run = y+x*slope-.018*offset*knot;
    const edge = (z-.0195)*.47;
    uv.setXY(i,(.51+x*1.46+cx*6.3+normal.getX(i)*edge)/wood.map.repeat.x,
      (.51+run*.62+cy*6.3+normal.getY(i)*edge)/wood.map.repeat.y);
    const radius = Math.hypot(.22*(x-cx),run-cy);
    const phase = radius*558+Math.sin(radius*136)+.56*Math.sin(x*49+slope*40);
    const band = .5+.5*Math.sin(phase+.3);
    const grip = falloff((x-.25*cx)*22,(y-.008)*46);
    const stud = falloff((Math.abs(x)-.046)*110,y*110);
    const contact = (1-.62*stud)*(1-.26*grip);
    const dye = template.tint[i]*contact*(1.08-.24*(band**3+knot*knot));
    const rub = wear*(.23*falloff((x-cx)*26,(y-.058)*215)-.13*grip);
    color.setXYZ(i,dye*(1+.53*slope+rub),dye*(1+.75*slope+1.3*rub),dye*(1+.96*slope+1.6*rub));
  }
  geometry.setAttribute('uv',uv);
  geometry.setAttribute('color',color);
  return geometry;
}

export function drawerReliefs(wood,cuts) {
  const template = carving();
  const walnut = wood.clone();
  walnut.name = 'Hand-rubbed walnut drawer fronts';
  walnut.userData.walnutWear = -1; // carved beads above a solid backing board
  walnut.vertexColors = true;
  walnut.color.setRGB(.94,.69,.49);
  // Eased beads catch a broader satin highlight than a lacquered surface.
  walnut.normalScale.set(.29,.29);
  walnut.roughness = .61;
  walnut.clearcoat = .055;
  walnut.clearcoatRoughness = .49;
  return cuts.map(cut => {
    const mesh = new THREE.Mesh(finish(template,cut,wood),walnut);
    mesh.name = 'Walnut relief';
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  });
}
