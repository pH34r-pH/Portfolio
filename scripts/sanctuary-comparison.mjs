// node scripts/sanctuary-comparison.mjs <study folder> <source.webm>
// Pair the two exterior takes with short extracts from RuinDig/Yuki Uchida.
// Keep the generated, self-contained viewing page outside the public site.
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { video } from './sanctuary-camera-study.mjs';

const [, , out, source] = process.argv;
assert(out && source,'Supply the capture folder and the reference film described in the camera notes');
for (const [file,seek] of [['highrise','1.1'],['towers','74']]) {
  const filters='scale=1280:720:flags=lanczos,fps=30,format=yuv420p';
  const {stream,done}=video(['-ss',seek,'-i',source],filters,join(out,file+'.mp4'));
  stream.end();
  assert.equal((await done)[0],0,'Reference transcode failed');
}
const clips=[];
for (const name of ['twilight','highrise','city','towers']) {
  const data=await readFile(join(out,name+'.mp4'));
  clips.push('data:video/mp4;base64,'+data.toString('base64'));
}
const template=await readFile(new URL('./sanctuary-comparison.html',import.meta.url),'utf8');
await writeFile(join(out,'comparison.html'),template.replace('/* footage */[]',JSON.stringify(clips)));
