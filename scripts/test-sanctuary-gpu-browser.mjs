// --compare probes both launches. --require-nvidia checks the discrete QA rig.
import assert from 'node:assert/strict';
import { browserOptions, launchBrowser, probeGPU } from './sanctuary-gpu-browser.mjs';

const flag = '--force-high-performance-gpu';
const defaults = browserOptions([], 'default').args;
const fast = browserOptions([], 'high-performance').args;
assert.deepEqual(fast, [...defaults, flag]);
assert.equal(defaults.includes(flag), false);
assert.deepEqual(browserOptions([flag, '--extra'], 'high-performance').args, [...fast, '--extra']);
assert.deepEqual(browserOptions().args, process.env.SANCTUARY_GPU === 'default' ? defaults : fast);

async function sample(preference) {
  const browser = await launchBrowser([], preference);
  try {
    const result = await probeGPU(browser);
    assert.equal(browser.contexts().length, 0);
    console.log(preference, result);
    return result;
  } finally {
    await browser.close();
  }
}

const compare = process.argv.includes('--compare');
const requireNvidia = process.argv.includes('--require-nvidia');
if (compare) await sample('default');
if (compare || requireNvidia) {
  const { webgl, webgpu } = await sample('high-performance');
  if (requireNvidia) {
    assert.match(webgl, /nvidia/i);
    assert.equal(webgpu?.vendor, 'nvidia');
    assert.equal(webgpu.isFallbackAdapter, false);
  }
}
