// Use the homepage as the source so the static pages still work without a build.
// Generated readers inherit this header from the research index during publication.
import {readFile, readdir, writeFile} from 'node:fs/promises';
import {join, relative, sep} from 'node:path';
import {fileURLToPath} from 'node:url';

const site = fileURLToPath(new URL('../site/', import.meta.url));
const header = /<header class="topbar">[\s\S]*?<\/header>/;
const home = await readFile(join(site, 'index.html'), 'utf8');
const template = home.match(header)[0].replace('src="./assets/appearance.js"', 'src="/assets/appearance.js"');
for (const file of await readdir(site, {recursive: true})) {
  if (!file.endsWith('.html') || file === 'index.html') continue;
  const path = join(site, file);
  const content = await readFile(path, 'utf8');
  if (!header.test(content)) continue;
  const parts = relative(site, path).split(sep);
  const section = parts[0] === 'atlas' ? 'research' : parts[0];
  const current = parts.length > 2 || parts[0] === 'atlas' ? 'location' : 'page';
  const nav = template.replaceAll(`href="/${section}/"`, `href="/${section}/" aria-current="${current}"`);
  const updated = content.replace(header, nav.replaceAll(/\r?\n/g, content.includes('\r\n') ? '\r\n' : '\n'));
  if (updated === content) continue;
  if (process.argv.includes('--check')) {
    console.error(`Navigation differs in ${file}. Run node scripts/sync-navigation.mjs`);
    process.exitCode = 1;
  } else {
    await writeFile(path, updated);
  }
}
