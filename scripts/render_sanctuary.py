"""Capture clean training and held-out room views from sanctuary-views.mjs.

Blender --background --python scripts/render_sanctuary.py -- views.json output [--proof]
The optional proof is a small two-view smoke test kept out of the full dataset.
"""
import argparse
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).parent))
import render_v15_hyperreal_3dgs as cycles


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('poses', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--proof', action='store_true')
    args = parser.parse_args(sys.argv[sys.argv.index('--')+1:])
    poses = json.loads(args.poses.read_text(encoding='utf-8'))
    if len(poses['training']) != 336 or len(poses['validation']) != 32:
        parser.error('Regenerate the camera rig with sanctuary-views.mjs')
    cycles.build_v15_sanctuary(include_live_furniture=False)
    if args.proof:
        cycles.RES = 448
        cycles.SAMPLES = 8
        # Representative close and wide views from two withheld routes.
        poses = {'proof': [poses['validation'][7], poses['validation'][18]]}
    for split, rows in poses.items():
        cycles.OUT_ROOT = args.output.resolve() / split
        views = [(row['eye'], row['target']) for row in rows]
        for state in (('day',) if args.proof else ('day','night')):
            cycles.render_state_dataset(state, views)


if __name__ == '__main__':
    main()
