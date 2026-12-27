"""Remove replaced solids from v15's SPZ v3 room. Run against the original
files from d258753, in a separate directory. Retain all SH coefficients.
"""
import argparse
import gzip
from pathlib import Path
import struct
import numpy as np


def split(src, dst):
    data = gzip.decompress(src.read_bytes())
    magic, version, count, degree, bits, flags, _ = struct.unpack_from('<4sII4B', data)
    assert (magic, version, degree) == (b'NGSP', 3, 3)
    pos = np.frombuffer(data, np.uint8, count * 9, 16).reshape(count, 3, 3)
    xyz = pos.astype(np.int32) @ [1, 256, 65536]
    x, y, z = ((xyz - (xyz >= 2**23)*2**24) / 2**bits).T
    desk = (abs(x)<.811) & (abs(z+.58)<.449) & (y>.011) & (y<.543)
    # The shelf accents and spines are all live meshes.
    shelves = (x>1.485) & (x<1.821) & (z>-1.697) & (z<-.541) & (y>.004) & (y<2.50)
    keep = ~(desk | shelves)
    # Exclude large Gaussians that could extend beyond the padded frustum
    # bounds in splatRoomLoader.js. SPZ v3 stores log scales after RGB.
    scales = np.frombuffer(data, np.uint8, count*3, 16+count*13).reshape(count, 3)
    small = scales.max(axis=1) <= 95  # sigma < 0.018 m
    tree = small & keep & (x < -1.115) & (x > -1.75) & (z > -1.06) & (z < -.28) & (y > .1) & (y < 1.26)
    # Split the side walls that the portrait desk camera cannot see.
    # The paired side-plane guard in splatRoomLoader.js uses the same
    # eye, pitch, half-width and radius. Include the Gaussian support.
    depth = .97 * (1.447 - z) + .245 * (.981 - y)
    sigma = np.exp(scales.max(axis=1) / 16 - 10)
    outside = np.abs(x) - .379 * depth > .13 + 3.4 * sigma
    wings = keep & ~tree & outside & (x*x + y*y + z*z < 36)
    write_subset(data, count, keep & ~tree & ~wings, dst)
    write_subset(data, count, wings, dst.with_name(dst.name.replace("sanctuary", "sides")))
    write_subset(data, count, tree, dst.with_name(dst.name.replace("sanctuary", "redwood")))


def write_subset(data, count, keep, dst):
    header = bytearray(data[:16])
    struct.pack_into('<I',header,8,int(keep.sum()))
    start = 16
    with dst.open('wb') as file, gzip.GzipFile(filename='', fileobj=file, mode='wb', compresslevel=6, mtime=0) as stream:
        stream.write(header)
        for stride in (9, 1, 3, 3, 4, 45):
            field = np.frombuffer(data,np.uint8,count*stride,start).reshape(count,stride)
            stream.write(field[keep].tobytes())
            start += field.size
    assert start == len(data)
    print(dst.name, count, '->', keep.sum(), dst.stat().st_size)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source',type=Path)
    source=parser.parse_args().source.resolve()
    target=Path(__file__).resolve().parents[1]/'site/experimental/assets/v14_splats'
    assert source != target
    for state in ('night','day'):
        name=f'sanctuary_{state}.spz'
        split(source/name,target/name)
