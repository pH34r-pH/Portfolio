import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { CITY, landmarkPoint, mapPoint, platePixel } from './cityProjection.js';
import { BLOCKS } from './shinjukuBlocks.js';
import { plantAvenue } from './shinjukuPlaza.js';
import { architecture, parapet } from './shinjukuArchitecture.js';

const GROUND = CITY.eye - CITY.drop;
const FAR = 3900;
const SKY = 0, STREET = 1, OUTLINE = 2, MITSUI = 3, SUMITOMO = 4, ISLAND = 5, BLOCK = 6;

// A single draw for the window AND the low-resolution glass reflection probe.
// The world-space position is also the projector coordinate. Never interpolate
// already divided UVs across a receding roof or road.
function batch() {
  const points = [], surfaces = [], indices = [];
  function face(kind, ring, seed = 0, roof = 0, planar = null) {
    const start = points.length / 3;
    for (let i=0; i < ring.length; i++) {
      points.push(...ring[i]);
      // Crown corners carry signed extents, reusing the same two scalars
      // as a roof or facade so the entire district remains one batch.
      if (kind===7) surfaces.push(kind,i===1||i===2 ? seed : -seed,i > 1 ? 1 : -1);
      else surfaces.push(kind, seed, roof);
    }
    const triangles = planar ? THREE.ShapeUtils.triangulateShape(planar, []) :
      ring.length===3 ? [[0,1,2]] : [[0,1,2],[0,2,3]];
    for (const tri of triangles) for (const i of tri) indices.push(start + i);
  }
  function finish() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    geometry.setAttribute('surface', new THREE.Float32BufferAttribute(surfaces, 3));
    geometry.setIndex(indices);
    geometry.computeBoundingSphere();
    return geometry;
  }
  return { face, finish };
}

function pixel(x, y, depth) {
  const p = landmarkPoint(x / CITY.width, y / CITY.height, depth);
  return [p.x, p.y, p.z];
}

// Corrections for the date of the photograph, architectural crowns, and
// residual lens distortion. Each vertical edge has its own surveyed depth.
function landmarks(face) {
  function strip(kind, ...columns) {
    const edges = columns.map(([x,top,bottom,d,lean=0]) =>
      [top,bottom].map(y => pixel(x+lean*(y-660),y,d)));
    for (let i = 1; i < edges.length; i++) {
      const [a,b] = edges[i-1], [c,d] = edges[i];
      face(kind, [a,b,d,c]);
    }
  }
  function silhouette(d, coords, kind=OUTLINE, seed=0) {
    const ring = coords.map(([x,y]) => pixel(x,y,d));
    face(kind, ring, seed, 0, coords.map(([x,y]) => new THREE.Vector2(x,y)));
  }
  // The original frame runs through the flanks of two towers. Continue
  // their masonry above and around the edge at the measured face angles.
  strip(ISLAND, [-1243,-445,1990,111],[-555,-418,1910,116],[80,-315,1870,125],
    [220,-119,1670,155],[236,-105,321,158]);
  silhouette(158, [[215,318],[236,318],[225,344],[249,349],[260,367],
    [260,996],[277,1033],[230,1095],[226,1640],[211,1640]], ISLAND);
  strip(SUMITOMO,[1198,62,1379,219,-.010],[1283,30,1412,209,-.012],
    [1514,-64,1496,184.8,-.015],[1648,-49,1474,190.4,-.009]);
  silhouette(215, [[1288,34],[1290,-27],[1488,-104],[1586,-81],
    [1585,-37],[1520,-22],[1290,58]],SUMITOMO);
  strip(MITSUI,[517,156,1179,277.5,-.003],[691,53,1271,237.2,-.005],
    [900,140,1220,270.8,-.006]);
  silhouette(278,[[555,88],[670,17],[722,40],[750,22],[814,52],[814,63],
    [863,82],[863,178],[555,179]], MITSUI);
  silhouette(276,[[749,12],[751,12],[751,34],[749,34]],MITSUI);
  // Station canopy, elevated walkway and service roofs screen the traffic.
  silhouette(180, [[1084,1387],[1126,1364],[1187,1381],[1283,1351],[1384,1389],
    [1372,1422],[1416,1479],[1385,1518],[1093,1404]]);
  silhouette(226, [[1590,1050],[2048,1125],[2140,1137],[2140,1201],
    [1742,1137],[1738,1161],[1590,1135]],OUTLINE,.67);
  silhouette(287, [[930,1166],[1038,1117],[1135,1133],[1133,1178],[974,1222],[937,1210]]);
  // The circular roof is lower than the principal towers but much closer.
  const oval = Array.from({length:48}, (_,i) => {
    const a = i * Math.PI / 24;
    return [273+283*Math.cos(a),1460+110*Math.sin(a)-67*Math.cos(a)];
  });
  const top = oval.map(([x,y]) => pixel(x,y, (CITY.drop-38)*CITY.focal/(y-CITY.horizon)));
  face(OUTLINE, top, 0, 1, oval.map(([x,y]) => new THREE.Vector2(x,y)));
  walls(face, top, OUTLINE, 0);
  background(strip, silhouette);
}

function background(strip, silhouette) {
  strip(OUTLINE, [235,644,1030,484],[351,654,972,515]);
  strip(OUTLINE, [456,305,1060,392],[528,270,1069,365]);
  silhouette(503, [[466,450],[453,477],[434,553],[421,674],[419,791],
    [427,907],[437,971],[484,988],[480,454]]);
  strip(OUTLINE,[873,642,1018,490],[964,607,1044,446],[1016,625,1020,467]);
  silhouette(468,[[908,619],[934,610],[960,613],[979,607],[994,621],[908,644]]);
  strip(OUTLINE,[999,657,888,995],[1104,663,875,1055],[1164,673,865,1080]);
  silhouette(1440, [[1123,774],[1123,650],[1130,634],[1134,619],[1138,598],
    [1143,598],[1143,566],[1145,566],[1145,598],[1149,598],[1153,618],
    [1157,634],[1163,648],[1163,774]]);
  strip(OUTLINE,[1184,480,977,412],[1211,477,990,387]);
  strip(OUTLINE,[1050,753,968,489],[1136,760,987,462],[1195,766,975,479]);
  strip(OUTLINE,[1621,564,963,595],[1679,577,963,601]);
  strip(OUTLINE,[1669,738,956,603],[1748,712,963,613]);
  strip(OUTLINE,[1747,674,1004,484],[1794,665,1012,449],[1996,670,1018,447],[2031,682,1010,488]);
  silhouette(476, [[1786,650],[1795,640],[1979,639],[1996,654],[1984,683],[1800,678]]);
  // Thin bands of distant neighbourhood between the individual silhouettes.
  strip(OUTLINE,[332,748,840,1800],[400,741,825,1800],[453,731,824,1800]);
  strip(OUTLINE,[1130,712,814,1390],[1172,696,820,1320],[1200,696,820,1320]);
}

function walls(face, top, kind, seed) {
  for (let i=0; i < top.length; i++) {
    const a = top[i], b = top[(i+1)%top.length];
    const dx = b[0]-a[0], dz = b[2]-a[2];
    // Only cull a rear wall if the whole walkable room is on its inside.
    if (kind===BLOCK && dz*a[0]-dx*a[2] < -2*(Math.abs(dx)+Math.abs(dz))) continue;
    face(kind, [a,b,[b[0],GROUND,b[2]],[a[0],GROUND,a[2]]], seed);
  }
}

function district(face) {
  for (const [i,[height,...coords]] of BLOCKS.entries()) {
    const top = [];
    for (let j=0; j < coords.length; j+=2) top.push(mapPoint(coords[j],coords[j+1],height));
    if (top.every(p => p[2] > CITY.pane+2)) continue;
    const across = top.map(p => platePixel(p)[0]);
    // Taller silhouettes in the photo sector have individual fitted crowns.
    // The surveyed geometry continues around the viewer on both sides.
    if (top.every(p => p[2] < CITY.pane) && Math.min(...across) < 2048 && Math.max(...across) > 0 &&
        (height > 96 || i===5 || i===50)) continue;
    const seed = ((i+1)*.618033989)%1;
    walls(face,top,BLOCK,seed);
    face(BLOCK,top,seed,1,top.map(([x,,z])=>new THREE.Vector2(x,z)));
    if ([0,6,8,13,15,17,34,38].includes(i)) parapet(face,top);
  }
}

export function districtGeometry() {
  const {face,finish} = batch();
  plantAvenue(face);
  architecture(face);
  landmarks(face);
  district(face);
  const corners = [[-FAR,-FAR],[FAR,-FAR],[FAR,FAR],[-FAR,FAR]];
  const square = y => corners.map(([x,z]) => [x,y,z]);
  face(STREET,square(GROUND),0,1);
  const ceiling = square(FAR);
  face(SKY,ceiling);
  walls(face,ceiling,SKY,0);
  return finish();
}
