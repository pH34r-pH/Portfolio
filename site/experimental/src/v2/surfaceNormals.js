// Both WebGPU devices shade the same bark charts. Reconstruct the tangent
// frame from the interpolated coordinates, including mirrored UV islands.
export const mappedNormalWGSL = /* wgsl */ `
fn mappedNormal(n:vec3f,p:vec3f,uv:vec2f,tangent:vec3f)->vec3f{
  let a=cross(dpdy(p),n);
  let b=cross(n,dpdx(p));
  let t=a*dpdx(uv.x)+b*dpdy(uv.x);
  let u=a*dpdx(uv.y)+b*dpdy(uv.y);
  let scale=inverseSqrt(max(max(dot(t,t),dot(u,u)),1e-20));
  let signUV=select(-1.,1.,dot(a,dpdx(p))>=0.);
  return normalize(n*tangent.z+signUV*scale*(t*tangent.x+u*tangent.y));
}
`;

export const filteredRoughnessWGSL = /* wgsl */ `
// Filter the combined finish in GGX slope space (alpha = roughness²).
// Across a square pixel, linear normal variation has variance |dn|²/12.
// Use both axes independently so a rotating highlight keeps its width.
fn filteredRoughness(n:vec3f,rough:f32)->f32 {
  let dx=dpdx(n);
  let dy=dpdy(n);
  let variance=(dot(dx,dx)+dot(dy,dy))/12.;
  let alpha=rough*rough;
  // Limit extrapolated derivatives on the last sliver of a triangle.
  return clamp(sqrt(sqrt(alpha*alpha+min(.04,2.*variance))),.105,1.);
}
`;
