// Local to the 680 mm walnut slab. Distances in metres from the
// SimReady ceramic foot ring, not the wider body, spout or handle.
export const teaSetting=Object.freeze({x:-.09,y:.018,z:.035,yaw:2.15,foot:.0334,radius:.0524,height:.21525});

// Attenuate indirect light immediately around the base. The shadow maps
// already account for the handle, spout and body under direct light.
export function teaContact(wgsl) {
  const {x,z,foot}=teaSetting;
  const v=wgsl?'vec2f':'vec2';
  return `
${wgsl?'fn teaAccess(p:vec3f)->f32':'float teaAccess(vec3 p)'} {
  ${wgsl?'let':'float'} gap=max(0.,length(p.xz-${v}(${x},${z}))-${foot});
  ${wgsl?'let':'float'} skirt=exp2(-gap/.013);
  return 1.-smoothstep(.01,.017,p.y)*(.31*skirt+.62*exp2(-gap/.0015));
}
`;
}
