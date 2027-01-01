// Static equivalent of the canopy vertex stage. The colour attribute stores
// growth, tone and maturity, not RGB. Do not multiply by the live AO here:
// the rays already intersect every needle, trunk, fern and moss tuft.
const mix = (a, b, t) => a + (b - a) * t;
const blend = (a, b, t) => a.map((x, i) => mix(x, b[i], t));
const fract = (v) => v - Math.floor(v);
function smooth(lo, hi, x) {
  const t = Math.max(0, Math.min(1, (x - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
}

function needle([age, tone, wood], hue) {
  const green = blend([.009,.032,.012], [.123,.243,.034], smooth(.14, 1, age));
  const tint = blend([.70,.79,1], [1.22,1.12,.8], hue);
  const bloom = .39 * (1 - smooth(.55, .83, tone));
  const leaf = blend(green.map((x, i) => x * tint[i]), [.147,.213,.134], bloom);
  return blend(age >= 1.05 ? [.142,.056,.015] : leaf, [.096,.055,.024], wood)
    .map(v => v * mix(.76, 1.02, tone));
}

function moss([age, tone, detail], hue) {
  const seed = fract(19.4 * hue + 7.1 * tone);
  const mature = detail >= .001 ? 1 - smooth(.12, .79, detail) : 0;
  const straw = mature * smooth(.52, .94, seed) * smooth(.46, .95, age);
  const base = blend([.036,.025,.008], [.034,.078,.012], smooth(.03,.52,age));
  const tip = blend([.062,.192,.039], [.295,.386,.052], hue);
  const fresh = blend(base, tip, smooth(.08,.97,age) * (.62 + .38 * seed));
  return blend(fresh, [.211,.104,.022], straw).map(v => v * mix(.68,1.13,tone));
}

function bendSprig(p, seed, blade) {
  const curl = Math.sin(seed * 131.7 + p.z * 5.3 + p.x * 2.1) * Math.max(0, blade);
  p.x += .01 * curl;
  p.y += .027 * curl;
  p.z -= .009 * curl;
  const z = Math.max(0, Math.min(p.z, 1.2));
  const ax = Math.sin(seed * 62.8318), ay = Math.cos(seed * 43.173);
  const offset = Math.sin(seed * 91.412 + p.z * 7.5 + p.x * 9);
  const x = p.x + z * z * .14 * ax + .011 * z * offset;
  const y = p.y + z * z * .12 * ay - .06 * ax * Math.abs(p.x);
  const a = z * ay * .34;
  p.x = x * Math.cos(a) - y * Math.sin(a);
  p.y = x * Math.sin(a) + y * Math.cos(a);
}

function bendMoss(p, hue, [, tone, detail]) {
  const a = fract(17.13 * hue + 5.01 * tone), b = fract(5.73 * hue + 19.42 * tone);
  const detailed = Number(detail >= .001);
  const turn = detailed * (a - .5) * .76;
  const scale = mix(.84, 1.13, hue) * (1 + detailed * (b - .5) * .46) / Math.hypot(1, turn);
  const x = p.x;
  p.x = (x - turn * p.z) * scale + .12 * p.y * p.y * (hue - .5);
  p.z = (turn * x + p.z) * scale;
  p.y *= 1 + detailed * (a - b) * .28;
}

export function plantAttributes(mesh) {
  const a = mesh.geometry.attributes;
  return mesh.isInstancedMesh && mesh.material?.isShaderMaterial && (a.aSprigHue || a.aTuftHue) ? a : null;
}

// Compute each shared vertex only once per instance.
export function plantVertices(a, instance, matrix, Vertex) {
  const sprig = Boolean(a.aSprigHue);
  const hue = (a.aSprigHue ?? a.aTuftHue).getX(instance);
  const seed = a.aSprigSeed?.getX(instance);
  const rgb = [], points = [];
  for (let i = 0; i < a.position.count; ++i) {
    const p = new Vertex().fromBufferAttribute(a.position, i);
    const channels = [a.color.getX(i), a.color.getY(i), a.color.getZ(i)];
    if (sprig) bendSprig(p, seed, a.aBlade.getY(i));
    else bendMoss(p, hue, channels);
    points.push(p.applyMatrix4(matrix));
    rgb.push(sprig ? needle(channels, hue) : moss(channels, hue));
  }
  return { points, rgb };
}
