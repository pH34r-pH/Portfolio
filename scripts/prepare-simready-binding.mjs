// NVIDIA SimReady Assets, decor_book_taiwanese_c01, CC BY 4.0.
// From the repo root run node scripts/prepare-simready-binding.mjs <Textures directory>
// Source https://huggingface.co/datasets/nvidia/simready-assets/tree/c87614185fef57102b9c9dc1d44b5fa7a2a5d844/decor_book_taiwanese_c01/simready_usd/Textures
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import sharp from 'sharp';

const hashes = {
  alb: '675fa1211e5a2326b404300f5e400a8a379cb5d956c5d71f1f2013a7578fdf52',
  nor: '06bb4f3bb5dec98b8d256e570596c17617824d1375eaa74b779a84234f12af1c',
  rou: 'bb1a3b24dd49054652cf154836706ab6eb564004c685074b409f5aee0a4438fd',
};
const root = process.argv[2] ?? 'target/simready-inspect/book-c01';
const size = 512;

// Preserve the spine fold and rubbed edges. Replace the original type
// and seal with blank sections from the same spine before filtering.
function blank(data, start, end, offset) {
  for (let y = 961; y <= 1083; y++) {
    for (let x = start; x <= end; x++) {
      const weight = Math.min(1, (x-start)/13, (end-x)/13, (y-961)/12, (1083-y)/12);
      const i = 3*(y*2048+x);
      for (let k = i; k < i+3; k++) data[k] += Math.round(weight*(data[k+3*offset]-data[k]));
    }
  }
}

async function scan(key) {
  const source = await readFile(join(root, 't_book_c01_'+key+'.png'));
  if(createHash('sha256').update(source).digest('hex') !== hashes[key]) throw Error('Unexpected '+key+' scan');
  const {data,info} = await sharp(source).toColourspace('srgb').raw().toBuffer({resolveWithObject:true});
  blank(data, 98, 369, 560);
  blank(data, 1558, 1647, -585);
  // Trim away the separate page islands on the right of the USD atlas.
  return sharp(data,{raw:info}).extract({left:14,top:14,width:1700,height:2018})
    .resize(size,size,{fit:'fill'}).raw().toBuffer();
}

const [color,normal,finish] = await Promise.all(Object.keys(hashes).map(scan));
const linear = Array.from({length:256},(_,i)=>((i/255+.055)/1.055)**2.4);
const reflectance = (i) => .2126*linear[color[i]]+.7152*linear[color[i+1]]+.0722*linear[color[i+2]];
const count = size*size;
let mean = 0;
for(let i=0;i<count;i++) mean += reflectance(3*i)/count;

// RG encode tangent direction, B the relative reflectance of undyed
// board, A the roughness. All four channels are linear. Quantize before
// lossless coding to avoid chroma subsampling of the tangent directions.
const packed = Buffer.alloc(count*4);
for(let i=0;i<count;i++) {
  const a = i*3, b = i*4;
  packed[b] = Math.min(255,128+4*Math.round((normal[a]-127.5)/4));
  packed[b+1] = Math.min(255,128+4*Math.round((normal[a+1]-127.5)/4));
  packed[b+2] = Math.min(252,4*Math.round(32*reflectance(a)/mean));
  packed[b+3] = 5*Math.round(finish[a]/5);
}
const image = await sharp(packed, {raw:{width:size,height:size,channels:4}})
  .webp({lossless:true,effort:6}).toFile('site/experimental/assets/v4/simready-binding.webp');
console.log('Shared hardcover finish', image.size, 'bytes');
