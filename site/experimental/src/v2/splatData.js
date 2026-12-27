export const WIDTH = 512;
const sunHours = [6.5, 9, 11, 13, 17.5];

export function sunBracket(hour) {
  if (hour <= sunHours[0]) return 0;
  for (let i = 1; i < sunHours.length; i++) {
    if (hour <= sunHours[i]) return i - 1 + (hour - sunHours[i - 1]) / (sunHours[i] - sunHours[i - 1]);
  }
  return 4;
}

export function transportData(buffer, packed) {
  if (buffer.byteLength < 56) throw new Error('Truncated Gaussian lighting data');
  const header = new DataView(buffer);
  const count = header.getUint32(4, true);
  if (
    header.getUint32(0) !== 0x52475331 ||
    count !== packed.numSplats ||
    !count ||
    buffer.byteLength !== 56 + 8 * count
  )
    throw new Error('Incompatible Gaussian lighting data');
  const probes = [0, Math.floor(count / 3), Math.floor((2 * count) / 3), count - 1];

  for (const [i, index] of probes.entries()) {
    const offset = 8 + 12 * i;
    const p = packed.getSplat(index).center;
    const distance = Math.hypot(
      p.x - header.getFloat32(offset, true),
      p.y - header.getFloat32(offset + 4, true),
      p.z - header.getFloat32(offset + 8, true)
    );
    // PackedSplats stores centres at half precision.
    if (!(distance < 0.001)) throw new Error('Gaussian lighting order mismatch');
  }
  const height = Math.ceil((count * 2) / WIDTH);
  const data = new Uint8Array(WIDTH * height * 4);
  data.set(new Uint8Array(buffer, 56));
  return data;
}
