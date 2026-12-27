// A shielded strip along the east side grazes the sand. Keep the incident
// light off the rest of the room and out of the lantern inspection view.
export function rakePower(current, dt, daylight, editing) {
  const desired = editing ? .135 * (1 - daylight) ** 2 : 0;
  return current + (desired - current) * -Math.expm1(-9 * dt);
}

// Shared by both renderers. The two low rocks interrupt the long source
// gradually. The contact and furrow occlusion already live in the bed dye.
export function sandLighting(native) {
  const v = native ? 'vec3f' : 'vec3';
  const f = native ? 'let' : 'float';
  const local = native ? 'let' : v;
  return `
  ${native ? 'fn rakeLight(p:vec3f,n:vec3f)->vec3f' : 'vec3 rakeLight(vec3 p,vec3 n)'} {
    ${local} bed=p-${v}(-1.18,.012,1.04);
    ${f} edge=.74-bed.x;
    ${local} beam=normalize(${v}(edge,.29,-edge*.41));
    ${f} along=bed.z+.41*bed.x;
    ${f} nearRock=(1.-smoothstep(.084,.165,abs(along-.1174)))*smoothstep(.0,.1,.14-bed.x);
    ${f} farRock=(1.-smoothstep(.11,.223,abs(along+.2374)))*smoothstep(.0,.13,-.14-bed.x);
    ${f} openSand=1.-max(nearRock*.69,farRock*.76);
    ${f} flux=max(0.,dot(n,beam))*openSand/(.63+.47*edge);
    return ${v}(1.,.806,.594)*flux;
  }
  `;
}
