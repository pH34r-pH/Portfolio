"""Exercise the actual WGSL on held-out luma patches with the wgpu native API."""
import json
import subprocess
import sys

import numpy as np
import wgpu

from office_pairs import DEFAULT_DATA, PHASES, area
from train_office import DEFAULT_WEIGHTS, patches


def shader(samples):
    js = ("import {temporalShader} from './site/experimental/src/v2/nativeTemporal.js';"
          f"process.stdout.write(temporalShader({samples}));")
    return subprocess.check_output(['node', '--no-warnings', '--input-type=module', '-e', js], text=True)


def pipeline(device, samples, fixed=False):
    code = shader(samples)
    if fixed:
        # Ablate only the phase weight, leaving taps and history tests intact.
        assert code.count('camera.range.z*phase') == 1
        code = code.replace('camera.range.z*phase', 'camera.range.z')
    module = device.create_shader_module(code=code)
    return device.create_render_pipeline(
        layout='auto', vertex={'module': module, 'entry_point': 'cover'},
        fragment={'module': module, 'entry_point': 'recover', 'targets': [{'format': 'rgba16float'}]})


class Fixture:
    def __init__(self, device, pipe, low, shape, samples):
        self.device, self.pipe = device, pipe
        self.height, self.width = shape
        h, w = low.shape
        self.ratio = w / self.width, h / self.height
        usage = wgpu.TextureUsage
        self.source = device.create_texture(size=(w, h, 1), format='rgba16float',
                                            usage=usage.TEXTURE_BINDING | usage.COPY_DST)
        self.upload(low)
        self.depth = device.create_texture(size=(w, h, 1), format='depth32float', sample_count=samples,
                                           usage=usage.TEXTURE_BINDING | usage.RENDER_ATTACHMENT)
        self.sampler = device.create_sampler(min_filter='linear', mag_filter='linear')
        self.output = [device.create_texture(size=(self.width, self.height, 1), format='rgba16float',
                                             usage=usage.RENDER_ATTACHMENT | usage.TEXTURE_BINDING | usage.COPY_SRC)
                       for _ in range(2)]
        self.uniform = device.create_buffer(size=112, usage=wgpu.BufferUsage.UNIFORM | wgpu.BufferUsage.COPY_DST)
        self.groups = []
        for prior in reversed(self.output):
            slots = [{'buffer': self.uniform}, self.source.create_view(), self.depth.create_view(),
                     prior.create_view(), self.sampler]
            self.groups.append(device.create_bind_group(layout=pipe.get_bind_group_layout(0),
                               entries=[{'binding': i, 'resource': slot} for i, slot in enumerate(slots)]))

    def upload(self, low):
        h, w = low.shape[:2]
        rgba = np.ones((h, w, 4), dtype='f2')
        rgba[:, :, :3] = low[:, :, None] if low.ndim == 2 else low
        self.device.queue.write_texture({'texture': self.source}, rgba, {'bytes_per_row': w*8}, (w, h, 1))

    def draw(self, learned, index=0, depth=.95, shift=(0, 0), clock=None, pan=None):
        data = np.zeros(28, dtype='f')
        data[:16] = np.eye(4).ravel()
        data[16:] = [.05, 500, .6*index, 0, *self.ratio, *shift, 1, learned, 0, 0]
        if pan is not None:
            data[12] = -2*pan/self.width
            data[18] = .6
        self.device.queue.write_buffer(self.uniform, 0, data)
        enc = self.device.create_command_encoder()
        enc.begin_render_pass(color_attachments=[], depth_stencil_attachment={
            'view': self.depth.create_view(), 'depth_clear_value': depth,
            'depth_load_op': 'clear', 'depth_store_op': 'store'}).end()
        target = self.output[index]
        render = enc.begin_render_pass(timestamp_writes=clock, color_attachments=[{
            'view': target.create_view(), 'load_op': 'clear', 'store_op': 'store',
            'clear_value': (0., 0., 0., 0.)}])
        render.set_pipeline(self.pipe)
        render.set_bind_group(0, self.groups[index])
        render.draw(3)
        render.end()
        self.device.queue.submit([enc.finish()])
        if clock:
            return None
        pixels = self.device.queue.read_texture({'texture': target}, {'bytes_per_row': self.width*8},
                                                 (self.width, self.height, 1))
        self.rgb = np.frombuffer(pixels, dtype='f2').reshape(self.height, self.width, 4)[:, :, :3].astype('f')
        return self.rgb[:, :, 0]


def check_colour(device, pipe):
    # A polished red material reflecting an HDR light. Even at the
    # brightest point no extra green or blue may be introduced.
    level = np.zeros((32, 32), dtype='f')
    level[:, :16] = 4
    level[8:24, 8:24] = .125
    fixture = Fixture(device, pipe, level, (64, 64), 1)
    fixture.upload(level[:, :, None]*np.array([1., .125, 0.]))
    for shift in PHASES:
        red = fixture.draw(True, shift=shift)
        assert red.min() >= 0 and red.max() <= 4
        assert np.allclose(fixture.rgb[:, :, 1], red*.125, atol=.0005)
        assert not fixture.rgb[:, :, 2].any()


def parity(low, ref, result):
    values = DEFAULT_WEIGHTS.read_text().split('=[', 1)[1].split(']', 1)[0]
    weights = np.fromstring(values.strip().rstrip(','), sep=',', dtype='f').reshape(9, 8)
    x, labels, indices = patches(low, ref, np.random.default_rng(41), include_indices=True)
    expected = np.maximum(x @ weights[:8], 0) @ weights[8]
    residual, span, lower, upper = labels.T
    truth = ref.flat[indices] + (np.clip(expected, lower, upper)-residual)*span
    error = abs(result.flat[indices]-truth)
    # The attachment is fp16. Small differences in linear filtering are legal.
    assert error.max() < .002, float(error.max())
    return float(error.max())


def compare(device, pipe, frame, samples):
    with np.load(DEFAULT_DATA / frame['file']) as data:
        low, ref = data['low'], data['reference']
    # Keep shader tests small enough for software Vulkan and put output
    # samples at exactly the same phase as the camera's centered lattice.
    low = low[:96, :144].astype('f2').astype('f')
    shape = tuple(int(n*frame['scale']) for n in low.shape)
    ref = ref[:shape[0], :shape[1]]
    fixture = Fixture(device, pipe, low, shape, samples)
    spatial = fixture.draw(False)
    learned = fixture.draw(True)
    rejected = fixture.draw(False, 1, .85)
    assert np.array_equal(rejected, spatial), 'Newly exposed depth reused a prior sample'
    shifted = fixture.draw(True, 1, .85, (.375, -.125))
    assert np.isfinite(shifted).all() and np.any(shifted != learned)
    crop = np.s_[3:-3, 3:-3]
    mse = lambda p: float(np.mean((p[crop]-ref[crop])**2))
    return dict(view=frame['view'], scale=frame['scale'], coverage=samples,
                spatial=mse(spatial), learned=mse(learned), parityMax=parity(low, ref, learned))


def moving_view(device, pipe, learned):
    # Translate a held-out planar crop by one output pixel per exposure.
    # Integrate each subpixel footprint against the higher resolution image.
    with np.load(DEFAULT_DATA / 'roots-4.npz') as data:
        ref = data['reference'][:192, :288]
    fixture = Fixture(device, pipe, area(ref, 2), ref.shape, 1)
    errors = []
    for i in range(12):
        dx, dy = PHASES[i % 4]
        truth = np.roll(ref, i, axis=1)
        hi = np.repeat(np.repeat(truth, 4, axis=0), 4, axis=1)
        shifted = np.roll(hi, (round(8*dy), round(8*dx)), axis=(0, 1))
        fixture.upload(area(shifted, 8))
        out = fixture.draw(learned, i % 2, shift=(dx, dy), pan=1 if i else None)
        if i >= 4:
            errors.append(float(np.mean((out[8:-8, 24:-8]-truth[8:-8, 24:-8])**2)))
    return float(np.mean(errors))


def stationary(device, pipe, frame, learned):
    # The subject and camera are stationary. Any variation over the
    # four jitter phases is introduced by sampling and reconstruction.
    factor = int(2*frame['scale'])
    with np.load(DEFAULT_DATA / frame['file']) as data:
        ref = data['reference'][:192, :288]
        source = data['shifted'][:, :384//factor, :576//factor]
    fixture = Fixture(device, pipe, source[0], ref.shape, 1)
    errors = []
    for i in range(12):
        fixture.upload(source[i % 4])
        out = fixture.draw(learned, i % 2, shift=PHASES[i % 4], pan=0 if i else None)
        if i >= 4:
            errors.append((out-ref)[8:-8, 8:-8])
    return [np.mean(np.square(errors)), np.mean(np.square(np.diff(errors, axis=0)))]


def check_stability(device, single, frames):
    fixed = pipeline(device, 1, fixed=True)
    results = {}
    for learned in (False, True):
        def measure(pipe):
            samples = [stationary(device, pipe, f, learned) for f in frames if f['split'] == 'test']
            return np.mean(samples, axis=0, dtype=np.float64)
        before, after = measure(fixed), measure(single)
        assert np.all(after < before), (before, after)
        results['learned' if learned else 'temporal'] = dict(fixed=before.tolist(), phase=after.tolist())
    print('Stationary MSE and inter-frame MSE', results, flush=True)
    return results


def time_resolve(device, pipe):
    # Repeat a real held-out ROI to keep the camera's 720p input and 1080p
    # target dimensions. Query only recover(), excluding upload and readback.
    with np.load(DEFAULT_DATA / 'roots-3.npz') as data:
        low = np.tile(data['low'], (4, 4))[:720, :1280]
    assert low.shape == (720, 1280)
    fixture = Fixture(device, pipe, low, (1080, 1920), 1)
    count = 48
    query = device.create_query_set(type='timestamp', count=2*count)
    ticks = device.create_buffer(size=16*count, usage=wgpu.BufferUsage.QUERY_RESOLVE | wgpu.BufferUsage.COPY_SRC)
    for i in range(count):
        clock = dict(query_set=query, beginning_of_pass_write_index=i*2, end_of_pass_write_index=i*2+1)
        fixture.draw(i % 4 >= 2, i % 2, clock=clock)
    enc = device.create_command_encoder()
    enc.resolve_query_set(query, 0, 2*count, ticks, 0)
    device.queue.submit([enc.finish()])
    stamps = np.frombuffer(device.queue.read_buffer(ticks), dtype='u8').reshape(-1, 2)
    ms = (stamps[:, 1]-stamps[:, 0])/1e6
    # The second of each pair reads history. Discard four warmup pairs.
    samples = ms[9::2].reshape(-1, 2)
    assert np.isfinite(samples).all() and samples.min() > 0
    return {'temporalMs': float(np.median(samples[:, 0])),
            'learnedMs': float(np.median(samples[:, 1])), 'samplesPerMode': len(samples)}


def run():
    adapter = wgpu.gpu.request_adapter_sync(power_preference='high-performance')
    print(adapter.info, flush=True)
    timing = '--time' in sys.argv
    device = adapter.request_device_sync(required_features=['timestamp-query'] if timing else [])
    manifest = json.loads((DEFAULT_DATA / 'manifest.json').read_text())
    if manifest.get('phases') != list(map(list, PHASES)):
        raise ValueError('Rebuild the camera phases with scripts/office_pairs.py')
    frames = manifest['frames']
    scores = []
    single = pipeline(device, 1)
    check_colour(device, single)
    stability = check_stability(device, single, frames)
    motion = [moving_view(device, single, mode) for mode in (False, True)]
    print('Pan MSE for temporal and learned', motion, flush=True)
    assert motion[1] < motion[0], 'Regression on the held-out pan'
    for samples in (1, 4):
        pipe = pipeline(device, samples)
        for frame in frames:
            if frame['split'] == 'test':
                row = compare(device, pipe, frame, samples)
                scores.append(row)
                print(row, flush=True)
    if timing:
        cost = time_resolve(device, single)
        print(cost, flush=True)
        (DEFAULT_DATA / 'timing.json').write_text(json.dumps(cost, indent=2))
    device.destroy()
    assert len(scores) == 8
    assert sum(row['learned'] for row in scores) < sum(row['spatial'] for row in scores)
    report = dict(adapter=dict(adapter.info), temporalPan=motion[0], learnedPan=motion[1],
                  stability=stability, crops=scores)
    (DEFAULT_DATA / 'wgsl.json').write_text(json.dumps(report, indent=2))


if __name__ == '__main__':
    run()
