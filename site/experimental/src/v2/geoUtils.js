/**
 * Architectural Beveled Geometry Helpers for V3 Photorealism.
 *
 * Eliminates sharp 90-degree CG edges by generating true chamfered/beveled 3D solids
 * so desks, drawers, doors, mullions, shelves, and kotatsu edges catch crisp specular highlights.
 */

import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

/**
 * Creates a centered box of exact outer dimensions (w, h, d) with true chamfered bevels
 * on all edges and clean box-projected UVs (no stretched bevel textures).
 */
export function createBeveledBox(w, h, d, bevel = 0.005, segments = 2) {
  const b = Math.min(bevel, w * 0.2, h * 0.2, d * 0.2);
  const iw = Math.max(0.001, w - 2 * b);
  const ih = Math.max(0.001, h - 2 * b);
  const id = Math.max(0.001, d - 2 * b);

  const shape = new THREE.Shape();
  const hw = iw * 0.5;
  const hh = ih * 0.5;
  shape.moveTo(-hw, -hh);
  shape.lineTo(hw, -hh);
  shape.lineTo(hw, hh);
  shape.lineTo(-hw, hh);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: id,
    bevelEnabled: true,
    bevelThickness: b,
    bevelSize: b,
    bevelOffset: 0,
    bevelSegments: segments,
    curveSegments: 1,
  });
  geo.translate(0, 0, -id * 0.5);
  geo.computeVertexNormals();

  // Clean tri-planar / box UV projection so photographic wood & granite grains never stretch!
  const pos = geo.attributes.position;
  const nor = geo.attributes.normal;
  const uv = geo.attributes.uv;
  const scale = 1.0 / Math.max(0.35, Math.max(w, h, d));
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const ax = Math.abs(nor.getX(i)), ay = Math.abs(nor.getY(i)), az = Math.abs(nor.getZ(i));
    if (ay >= ax && ay >= az) {
      uv.setXY(i, (x + w * 0.5) * scale, (z + d * 0.5) * scale);
    } else if (ax >= ay && ax >= az) {
      uv.setXY(i, (z + d * 0.5) * scale, (y + h * 0.5) * scale);
    } else {
      uv.setXY(i, (x + w * 0.5) * scale, (y + h * 0.5) * scale);
    }
  }
  uv.needsUpdate = true;
  return geo;
}
