import { CITY } from './cityProjection.js';

const GRADE = CITY.eye-CITY.drop;
const STONE=8, DARK=9, GRILLE=10, GALLERY=11, BEACON=12, EQUIPMENT=13;

// Frame local to a roof or a frontage. Only the two elevations visible
// from the office and the lid are needed on each piece of equipment.
function deck(face,x,z,dx=1,dz=0) {
  function at(u,v,y) {
    return [x+u*dx-v*dz,GRADE+y,z+u*dz+v*dx];
  }
  const eyeU = -x*dx-z*dz, eyeV = x*dz-z*dx;
  return function box(kind,centre,size,y,h,tint=1) {
    const [u,v] = centre, [w,d] = size;
    const a=u-w*.5, b=u+w*.5, c=v-d*.5, e=v+d*.5;
    const top = y+h;
    const s = eyeU<u ? a : b, t = eyeV<v ? c : e;
    face(kind,[at(s,c,y),at(s,e,y),at(s,e,top),at(s,c,top)],tint);
    face(kind,[at(a,t,y),at(b,t,y),at(b,t,top),at(a,t,top)],tint);
    if (top<CITY.drop+1) face(kind,[at(a,c,top),at(b,c,top),at(b,e,top),at(a,e,top)],tint,1);
    if (y>CITY.drop-1) face(kind,[at(a,c,y),at(b,c,y),at(b,e,y),at(a,e,y)],tint);
  };
}

// Cap the nearby parapets with a narrow coping. Both sides of the lip
// are visible from above, including the shadowed rear return.
export function parapet(face,ring) {
  for (const [i,[x,h,z]] of ring.entries()) {
    const [x1,,z1] = ring[(i+1)%ring.length];
    const len = Math.hypot(x1-x,z1-z);
    if (len<1.2) continue;
    const nx = .24*(z1-z)/len, nz = .24*(x-x1)/len;
    const a=[x,h+.84,z], b=[x1,h+.84,z1];
    face(STONE,[a,b,[x1,h,z1],[x,h,z]],.71);
    face(STONE,[a,b,[x1+nx,h+.84,z1+nz],[x+nx,h+.84,z+nz]],1.45,1);
  }
}

// Alternating condenser housings, slatted plant screens, service access
// and ducts. The centre of each condenser is inset in the painted lid.
function plant(box,u,v,y,n) {
  box(DARK,[u,v],[3.2*n+.85,4.6],y,.31);
  for (let i=0;i<n;i++) {
    const x = u+3.2*(i-.5*(n-1));
    box(EQUIPMENT,[x,v],[2.85,3.8],y+.31,2.04,.81+.17*(i%3));
    box(DARK,[x,v],[2.08,2.8],y+2.35,.085);
  }
  box(STONE,[u,v+2.66],[3.2*n,.51],y+.26,.57,1.3);
}

function eastTower(face) {
  const box = deck(face,75.417,-93.949,.7338,.6794);
  // A corner return, vertical mullion stacks and two louvred plant
  // storeys interrupt the uninterrupted donor strips on the east tower.
  for (const u of [.35,8.5,25.6,42.7,59.39]) {
    box(DARK,[u,.13],[.55,.6],10,102.68,.72);
    box(STONE,[u,.44],[.26,.09],10,102.78,.68);
  }
  for (const y of [35.9,83.55,111.46]) {
    box(GRILLE,[29.9,.25],[59.83,.63],y,1.15);
    box(STONE,[29.9,.39],[59.98,1.02],y+1.12,.22,.64);
  }
  box(GALLERY,[29.9,1.33],[59.6,3.01],0,10.8);
  box(STONE,[29.9,1.69],[60.18,3.86],10.8,.98,.85);
  box(DARK,[29.9,1.84],[60.16,3.91],11.78,.24);
  // Stair core and screened lift equipment break the silhouette.
  box(GRILLE,[24,-7.3],[20,8],112.3,3.25);
  box(STONE,[24,-7.3],[20.5,8.4],115.55,.39,.87);
  box(DARK,[38,-6.1],[6.3,4.7],112.3,1.9);
  for (const u of [1.4,58.2]) {
    box(DARK,[u,-2.8],[.22,.22],112.3,2);
    box(BEACON,[u,-2.8],[.32,.32],114.3,.38,1);
  }
}

function westTower(face) {
  const box = deck(face,-120.809,-14.089,-.164,-.98646);
  for (const u of [.3,18.9,52.2]) {
    box(STONE,[u,.22],[.96,.58],5,87.7,.74);
  }
  for (const y of [9,49.6,91.8]) {
    box(GRILLE,[26,.15],[52.8,.4],y,1.22);
    box(STONE,[26,.31],[53.06,.88],y+1.22,.33,1.06);
  }
  box(GRILLE,[26,-16],[22,9],92.7,4.1);
  box(STONE,[26,-16],[22.6,9.4],96.8,.39,1.08);
  plant(box,13,-6.3,92.7,4);
  plant(box,40,-7,92.7,3);
  box(DARK,[34,-15],[.31,.31],97.19,4.3);
  box(BEACON,[34,-15],[.39,.39],101.49,.38,1);
}

function link(face) {
  // Extend the elevated bridge from its last photographed pier to the
  // civic podium, with its own structure in the strip behind the street.
  const box = deck(face,174.55,-227.8,.98387,.17889);
  box(DARK,[31,0],[63.5,8.7],24.2,1.42,.81);
  box(GALLERY,[31,0],[63.2,8.3],25.62,7.81,.67);
  box(STONE,[31,0],[63.78,9.1],33.43,.96,.93);
  for (const u of [10,32,54]) {
    box(STONE,[u,0],[3.9,5.64],0,24.2,.7);
    box(STONE,[u,0],[6.17,7.4],22.1,2.09,.85);
  }
  // Government complex, traced from the corresponding orthophoto.
  const civic = deck(face,264,-261,.70710678,-.70710678);
  civic(STONE,[7,1],[105,60],0,11.2,.52);
  civic(GALLERY,[7,1],[105,60],11.2,21.1,.82);
  civic(STONE,[7,1],[105.8,60.4],32.3,.84);
  civic(GALLERY,[37,15],[50,15],33.14,10.3,.76);
  plant(civic,-22,17,33.14,5);
  plant(civic,8,12,33.14,3);
  // Ground enclosure on the park side of the avenue.
  civic(GRILLE,[0,41],[81,12],0,6.44,.88);
  civic(STONE,[0,41],[82,13],6.44,.36,.98);
}

function concourse(face) {
  const box = deck(face,31,-106,Math.SQRT1_2,Math.SQRT1_2);
  // A planted walk with covered, recessed entrances. The gaps between
  // the segments leave open sightlines to the paving under the arcade.
  for (const v of [-48,-96,-144]) {
    box(GALLERY,[31,v],[9,40],0,6.4,.81);
    box(DARK,[30,v],[12,40.5],6.4,.61,.73);
    box(STONE,[30,v],[12.4,40.8],7.01,.56,1.03);
    box(STONE,[24.08,v],[.54,40.8],7.57,.46,1.16);
    for (let a=-18; a<=18; a+=6) box(STONE,[24.5,v+a],[.75,.9],0,6.4,.73);
    plant(box,31,v-11,7.57,2);
  }
  // Low retaining walls at the setback to either side of the crossing.
  for (let u=-80;u<= -30;u+=17) {
    box(STONE,[u,-23],[12.4,5.2],0,.78,.89);
    box(DARK,[u,-23],[11.7,4.5],.78,.19);
  }
}

export function architecture(face) {
  eastTower(face);
  westTower(face);
  link(face);
  concourse(face);
  const near = deck(face,-66,-52,.9877,-.1564);
  near(STONE,[0,0],[23,15],18.1,2.83,.74);
  near(GRILLE,[0,0],[21.7,14],20.93,1.52);
  plant(near,7,-12.2,18.1,5);
  plant(near,-8,12.8,18.1,4);
  near(DARK,[19,-1],[1.1,20],18.1,.84);
  near(STONE,[19,-1],[.8,19.65],18.94,.2);
  const annex = deck(face,-129,-98,.9877,-.1564);
  plant(annex,0,0,15.7,3);
  const tower = deck(face,-212,-132,.9877,-.1564);
  plant(tower,0,2.8,71.8,4);
  tower(STONE,[6,-4],[12,5],71.8,3.33,.89);
}
