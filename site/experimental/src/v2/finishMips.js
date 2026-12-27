// A normal map and its roughness must cover the same points. Use the
// normalScale and roughness of the worktop and redwood trunk respectively.
// The bark's wider lobe needs less broadening than polished slate. Calibrated
// by comparing 4–16 texel footprints under a sweep of lights and views.
function gain(tilt,rough,weight) {
  return weight*tilt*tilt/(rough**4);
}
export const barkSlope = 0.63;
export const slopeGain = Object.freeze({
  slate:gain(.026,.41,1),
  bark:gain(barkSlope,.92,.75),
});

function ready(texture) {
  if(!texture.generateMipmaps || texture.isRenderTargetTexture || texture.isFramebufferTexture) return false;
  const src=texture.image;
  return src && !src.data && src.width>=2 && src.width===src.height && (src.width & (src.width-1))===0;
}

export function finishPair(normal,rough) {
  const key=normal?.userData?.slopeProfile;
  if(!key || !Object.hasOwn(slopeGain,key) || key!==rough?.userData?.slopeProfile) return null;
  // Leave placeholders, in-flight resizes and non-dyadic maps to the regular filter.
  return ready(normal) && ready(rough) && normal.image.width===rough.image.width?key:null;
}

// Preserve the average slope rather than flattening a wavering surface.
// In the GGX shader alpha = roughness². Add the variance of the slopes
// lost at this step to mean alpha². The result already includes finer
// levels, so each upload needs one four-tap reduction per mip, no atlas
// or additional samples in the room shaders. Keep the original scaling
// in the stored maps so trilinear filtering also works against level 0.
export const finishFilter = /* wgsl */ `
@group(0) @binding(0) var normals:texture_2d<f32>;
@group(0) @binding(1) var finishes:texture_2d<f32>;
override slopeGain:f32;
struct Pair {
  @location(0) normal:vec4f,
  @location(1) finish:vec4f,
}
@fragment fn fs(@builtin(position) pixel:vec4f)->Pair {
  let origin=vec2i(pixel.xy)*2;
  var mean=vec2f(0.);
  var energy=0.;
  var alpha2=0.;
  for(var y=0;y<2;y++){
    for(var x=0;x<2;x++){
      let p=origin+vec2i(x,y);
      let n=textureLoad(normals,p,0).xyz*2.-1.;
      let slope=n.xy/max(.25,n.z);
      let r=textureLoad(finishes,p,0).g;
      mean+=slope*.25;
      energy+=dot(slope,slope)*.25;
      alpha2+=r*r*r*r*.25;
    }
  }
  let spread=max(0.,energy-dot(mean,mean));
  let width=sqrt(sqrt(alpha2+slopeGain*spread));
  let axis=normalize(vec3f(mean,1.));
  return Pair(vec4f(.5+.5*axis,1.),vec4f(vec3f(width),1.));
}
`;
