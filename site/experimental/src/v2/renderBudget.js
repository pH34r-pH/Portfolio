export function allocationPlan(mobile, { deviceMemory = 8, maxTextures = 32, maxTextureSize = 8192,
  materialBytes = 0 } = {}) {
  const constrained = mobile && (deviceMemory <= 4 || maxTextures <= 16 ||
    maxTextureSize < 4096 || materialBytes > 64 * 1024 ** 2);
  const pixels = mobile ? (constrained ? 1000000 : 1400000) : 4194304;
  return { mobile, constrained, pixels, temporalBytes: pixels * 16, shadowSize: mobile ? 1024 : 2048,
    reflectionLimit: mobile ? 300 : 512, maxTextureSize, maxTextures, materialBytes };
}

// The resolver, PMREM and reflections also require renderable half float.
// Probe once at allocation time. Falling back to RGBA8 on the scene alone
// would leave incomplete attachments in the remaining passes.
export function hdrAvailable(renderer, target) {
  const gl = renderer.getContext();
  if (renderer.capabilities.maxTextures < 16) return false;
  if (!renderer.extensions.has('EXT_color_buffer_float') &&
      !renderer.extensions.has('EXT_color_buffer_half_float')) return false;
  const prior = renderer.getRenderTarget();
  try {
    renderer.setRenderTarget(target);
    return gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  } finally {
    renderer.setRenderTarget(prior);
  }
}

export function renderRatio(width, height, dpr, mobile, plan = allocationPlan(mobile)) {
  const scale = Math.sqrt(plan.pixels / Math.max(1, width * height));
  return Math.min(dpr, scale, plan.maxTextureSize / Math.max(1, width, height));
}

// High refresh is an explicit testing profile. Keep ordinary visits on
// the original thresholds. A frame target is a budget, never a clock.
export function setRenderProfile(plan, search) {
  const params = new URLSearchParams(search);
  const target = Number(params.get('target'));
  if (target === 120 || target === 144) plan.target = target;
  if (params.get('render')==='4k') {
    plan.pixels = 3840 * 2160;
    plan.fixed = true;
  }
  return Boolean(plan.target || plan.fixed);
}

// Evaluate half-second intervals. Reduce samples before resizing. Only
// sustained headroom recovers allocations, and gestures reset both clocks.
export function createRenderBudget(width, height, nativeRatio, plan = allocationPlan(false)) {
  const floor = Math.min(nativeRatio, Math.max(0.72, Math.sqrt(640000 / (width * height))));
  const limits = plan.target ? {
    shed:.90*plan.target, recover:.975*plan.target, resize:.80*plan.target, grow:.99*plan.target,
  } : {shed:38,recover:49,resize:28,grow:54};
  let ratio = nativeRatio, slow = 0, spare = 0, pressure = 0, recovery = 0;
  function sample(fps, eligible, gpuMs = 0, reconstruct = false) {
    if (plan.locked) return null;
    const rate = gpuMs > 0 ? Math.min(fps, 1000 / gpuMs) : fps;
    pressure = eligible && rate < limits.shed ? pressure + 1 : 0;
    recovery = eligible && rate > limits.recover ? recovery + 1 : 0;
    if (pressure >= 2) {
      sample.detail = Math.max(0.34, sample.detail - 0.23);
      pressure = 0;
    }
    if (recovery >= 6) {
      sample.detail = Math.min(1, sample.detail + 0.23);
      recovery = 0;
    }
    if (plan.fixed) return null;
    return resize(eligible ? rate : null,reconstruct);
  }
  function resize(rate,reconstruct) {
    // Reuse the resolution controller for reconstruction. Two independent
    // scale controllers would compound reductions and chatter on recovery.
    const low=reconstruct?limits.shed:limits.resize;
    const minimum=reconstruct?Math.min(floor,Math.max(nativeRatio*.5,Math.sqrt(360000/(width*height)))):floor;
    slow = rate !== null && rate < low ? slow + 1 : 0;
    spare = rate > limits.grow ? spare + 1 : 0;
    let next = ratio;
    if (slow >= 4) next = Math.max(minimum, ratio * 0.78);
    if (spare >= 24) next = Math.min(nativeRatio, ratio / 0.78);
    if (Math.abs(next - ratio) < 0.025) return null;
    slow = spare = 0;
    ratio = next;
    return ratio;
  }
  sample.detail = plan.constrained && !plan.locked ? 0.77 : 1;
  Object.defineProperty(sample, 'tier', { get() {
    if (ratio < nativeRatio) return 'reduced-resolution';
    if (sample.detail < 1) return 'reduced-sampling';
    return 'full';
  } });
  return sample;
}

const stages = ['compileCalls', 'programCreation', 'textureUploads', 'initialDraws',
  'pmremUpdates', 'shadowRendering', 'geometryGeneration', 'sparkPreparation', 'frame'];

function startTimers(renderer) {
  const gl = renderer.getContext?.();
  const ext = gl?.getExtension?.('EXT_disjoint_timer_query_webgl2');
  if (!ext) return null;
  const pending = [];
  let active = false;
  function begin(metric) {
    if (active || pending.length >= 24 || gl.isContextLost()) return;
    const query = gl.createQuery();
    if (!query) return;
    gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
    active = true;
    return () => {
      gl.endQuery(ext.TIME_ELAPSED_EXT);
      active = false;
      pending.push({ metric, query });
    };
  }
  function poll() {
    if (!pending.length || gl.isContextLost()) return;
    // Reading this flag clears it. Discard the entire outstanding interval.
    const disjoint = gl.getParameter(ext.GPU_DISJOINT_EXT);
    while (pending.length) {
      const { query, metric } = pending[0];
      if (!disjoint && !gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) break;
      pending.shift();
      if (disjoint) metric.disjointDiscarded++;
      else {
        const ms = gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6;
        metric.gpuMs += ms;
        metric.lastGpuMs = ms;
        metric.gpuSamples++;
      }
      gl.deleteQuery(query);
    }
  }
  return { begin, poll };
}

export function createRenderInstrumentation(renderer) {
  const metrics = Object.fromEntries(stages.map(name => [name, {
    count: 0, cpuMs: 0, maxCpuMs: 0, gpuMs: 0, lastGpuMs: 0, gpuSamples: 0, disjointDiscarded: 0,
  }]));
  let timers = startTimers(renderer), lastSample = 0, depth = 0;
  function measure(category, fn, gpu = false) {
    const metric = metrics[category];
    const before = renderer.info?.programs?.length || 0;
    const end = gpu && timers?.begin(metric);
    const start = performance.now();
    depth++;
    try {
      return fn();
    } finally {
      const elapsed = performance.now() - start;
      if (end) end();
      metric.count++;
      metric.cpuMs += elapsed;
      metric.maxCpuMs = Math.max(metric.maxCpuMs, elapsed);
      // Program counts are deltas, not estimates of driver compilation time.
      const count = (renderer.info?.programs?.length || 0) - before;
      if (--depth === 0) metrics.programCreation.count += Math.max(0, count);
    }
  }
  function gpuPressure() {
    if (lastSample === metrics.frame.gpuSamples) return 0;
    lastSample = metrics.frame.gpuSamples;
    return metrics.frame.lastGpuMs;
  }
  return {
    measure, gpuPressure, poll: () => timers?.poll(),
    recordGroveLoad(ms) { metrics.geometryGeneration.groveWallMs = ms; },
    snapshot: () => structuredClone(metrics),
    onContextLost() { timers = null; lastSample = metrics.frame.gpuSamples; },
    onContextRestored() { timers = startTimers(renderer); },
  };
}

// Three renders shadow maps inside render(). Separate their submission
// from PMREM, the scratch passes and the sampled full-frame GPU time.
export function instrumentShadows(renderer, metrics) {
  const shadow = renderer.shadowMap;
  const render = shadow.render;
  shadow.render = function (...args) {
    if (!args[0].length || !(shadow.autoUpdate || shadow.needsUpdate)) return render.apply(this, args);
    return metrics.measure('shadowRendering', () => render.apply(this, args), true);
  };
}
