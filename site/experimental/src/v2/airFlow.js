// Three smooth shears in room metres. Each moves an axis based only on
// the other two, so the motion preserves volume. Carry glints forward.
// Reverse the order and signs to trace the air at a voxel back to the
// same starting point without a history buffer or numerical diffusion.
function airFlow(wgsl) {
  const vector = wgsl ? 'vec3f' : 'vec3';
  const variable = wgsl ? 'var' : 'vec3';
  const signature = (name, result) => wgsl
    ? `fn ${name}(start:vec3f, t:f32) -> ${result}`
    : `${result} ${name}(vec3 start, float t)`;
  const shear = [
    'p.x += .11 * sin(1.7*p.y + .13*t + .52*sin(2.4*p.z - .21*t));',
    'p.y += .06 * sin(1.5*p.z - .09*t + .43*sin(2.7*p.x + .18*t));',
    'p.z += .09 * sin(1.6*p.x + .11*t + .38*sin(2.2*p.y + .23*t));',
  ];
  const inverse = shear.slice().reverse().map(line => line.replace('+=', '-='));
  return `
${signature('airForward', vector)} {
  ${variable} p = start;
  ${shear.join('\n  ')}
  return p;
}
${signature('airDensity', wgsl ? 'f32' : 'float')} {
  ${variable} p = start;
  ${inverse.join('\n  ')}
  ${variable} q = p * 1.35;
  return 1. + .11*sin(q.y*3.+sin(q.x*2.)) + .085*cos(q.z*4.+q.x+sin(q.y*5.));
}
`;
}

export const airFlowGLSL = airFlow(false);
export const airFlowWGSL = airFlow(true);
