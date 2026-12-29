"""Build aligned, scene-disjoint reconstruction pairs from the WebGPU light study."""
import hashlib
import json
from pathlib import Path

import numpy as np
from PIL import Image

# Split by camera station before extracting any crops. Lamp variants and the
# wet and dry desk stay together. The unseen views have rain and fine foliage.
TRAIN = ('desk', 'dry', 'wet', 'lantern', 'extinguished', 'shelf')
TEST = ('roots', 'rain')
DEFAULT_DATA = Path('target/office-pairs')
PHASES = ((-.125, -.375), (.125, .375), (.375, -.125), (-.375, .125))


def luminance(path):
    with Image.open(path) as image:
        w, h = image.size
        if w < 900 or h < 540:
            raise ValueError(f'Insufficient reference resolution in {path}')
        # Exclude interface rails. Multiples of 12 support exact box filters
        # for reference, 1.5x, and 2x without a pixel phase or aspect change.
        x, y = 6 * (w // 16), 6 * (h // 18)
        crop = image.crop((w//2-x, h//2-y, w//2+x, h//2+y))
        rgb = np.asarray(crop.convert('RGB'), dtype=np.float32) / 255
    linear = np.where(rgb <= .04045, rgb/12.92, ((rgb+.055)/1.055)**2.4)
    data = linear @ np.array([.2126, .7152, .0722], dtype=np.float32)
    if not np.isfinite(data).all() or data.std() < .0001:
        raise ValueError(f'Empty frame in {path}')
    return data


def area(image, factor):
    h, w = image.shape
    return image.reshape(h//factor, factor, w//factor, factor).mean(axis=(1, 3))


def offset_area(image, factor, dx, dy):
    """Integrate a displaced pixel footprint without shifting the reference."""
    # Shift on the finest grid, extending the border rather than wrapping
    # the frame. A fractional shift splits coverage between adjacent cells.
    for axis, delta in enumerate((dy, dx)):
        amount = factor * delta
        whole = int(np.floor(amount))
        indices = np.arange(image.shape[axis]) - whole
        near = np.take(image, indices, axis=axis, mode='clip')
        far = np.take(image, indices-1, axis=axis, mode='clip')
        image = near + np.float32(amount-whole)*(far-near)
    return area(image, factor)


def build(source, dest):
    camera = json.loads((source / 'study.json').read_text())
    adapter = json.loads((source / 'adapters.json').read_text())
    if not adapter.get('webgpu') or adapter['webgpu'].get('isFallbackAdapter'):
        raise ValueError('A hardware WebGPU light study is required')
    dest.mkdir(parents=True, exist_ok=True)
    hashes, frames = set(), []
    for view in TRAIN + TEST:
        png = source / (view + '.png')
        digest = hashlib.sha256(png.read_bytes()).hexdigest()
        if digest in hashes:
            raise ValueError(f'Duplicate capture {view}')
        hashes.add(digest)
        image = luminance(png)
        reference = area(image, 2)
        meta = camera[{'dry': 'wet', 'wiped': 'wet'}.get(view, view)]
        for factor in (3, 4):
            low = area(image, factor)
            assert np.array_equal(np.array(low.shape) * factor, np.array(reference.shape) * 2)
            name = f'{view}-{factor}.npz'
            test = {}
            if view in TEST:
                test['shifted'] = [offset_area(image, factor, *phase) for phase in PHASES]
            np.savez(dest / name, low=low, reference=reference, **test)
            frames.append(dict(file=name, source=digest, view=view, camera=meta,
                               split='train' if view in TRAIN else 'test',
                               scale=factor/2, target=list(reference.shape), input=list(low.shape)))
    manifest = dict(encoding='linear Rec.709 luminance, aligned area averages, 2x reference',
                    adapter=adapter['webgpu'], frames=frames, phases=PHASES)
    (dest / 'manifest.json').write_text(json.dumps(manifest, indent=2))
    print(f'Wrote {len(frames)} pairs from {len(hashes)} separate frames to {dest}')


if __name__ == '__main__':
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, default=Path('target/room-native-desktop-study'))
    parser.add_argument('--out', type=Path, default=DEFAULT_DATA)
    args = parser.parse_args()
    build(args.source, args.out)
