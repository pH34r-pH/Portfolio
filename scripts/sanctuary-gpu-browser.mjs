// Only the isolated Playwright process receives these options. Set
// SANCTUARY_GPU=default for comparison with Chrome's normal adapter choice.
import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

export function browserOptions(extraArgs = [], preference = process.env.SANCTUARY_GPU) {
  const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
  const args = ['--enable-webgl', '--ignore-gpu-blocklist'];
  if (process.platform === 'win32') args.push('--use-angle=d3d11');
  if (preference !== 'default') args.push('--force-high-performance-gpu');
  return {
    headless: true,
    executablePath: process.env.CHROME_PATH || (existsSync(chrome) ? chrome : undefined),
    args: [...new Set([...args, ...extraArgs])],
  };
}

export function launchBrowser(extraArgs = [], preference) {
  return chromium.launch(browserOptions(extraArgs, preference));
}

// Chrome can report a different device for WebGPU and ANGLE. Query each
// API in a secure, route-backed page before any app-specific overrides.
async function readAdapters() {
  const preference = { powerPreference: 'high-performance' };
  const gl = document.createElement('canvas').getContext('webgl2', preference);
  const ext = gl?.getExtension('WEBGL_debug_renderer_info');
  const webgl = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : null;
  const adapter = await navigator.gpu?.requestAdapter(preference);
  if (!adapter) return { webgl, webgpu: null };
  const { vendor, architecture, description, device, isFallbackAdapter } = adapter.info ?? {};
  return { webgl, webgpu: { vendor, architecture, description, device, isFallbackAdapter } };
}

export async function probeGPU(browser) {
  const page = await browser.newPage();
  try {
    await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
    await page.goto('https://gpu-probe.invalid/');
    return await page.evaluate(readAdapters);
  } finally {
    await page.close();
  }
}

export async function reportGPU(browser, out) {
  const adapters = await probeGPU(browser);
  console.log('Host adapters before application overrides', adapters);
  if (out) await writeFile(join(out, 'adapters.json'), JSON.stringify(adapters, null, 2));
}
