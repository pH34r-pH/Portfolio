// node scripts/pack_drawer.mjs <path to Spark 2.4 spark.module.js> <Brush drawer.ply>
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
const { transcodeSpz, SplatFileType } = await import(pathToFileURL(process.argv[2]));
const res = await transcodeSpz({
  inputs: [
    {
      fileBytes: new Uint8Array(fs.readFileSync(process.argv[3])),
      fileType: SplatFileType.PLY,
      pathOrUrl: 'drawer.ply',
      transform: { translate: [0, 0, 0], quaternion: [0, 0, 0, 1], scale: 1 },
    },
  ],
  version: 3,
  maxSh: 2,
  fractionalBits: 15,
  opacityThreshold: 0.035,
});
fs.writeFileSync(
  new URL('../site/experimental/assets/v14_splats/walnut.spz', import.meta.url),
  res.fileBytes
);
