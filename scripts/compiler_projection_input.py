"""Verify the explicit immutable public Compiler input before publication."""
import argparse
import hashlib
import json
import re
from pathlib import Path

REPOSITORY = 'pH34r-pH/experiment-compiler'
PROJECTION_PATH = Path('publication/compiler-projection.json')


def _read(path, maximum):
    if path.is_symlink() or not path.is_file():
        raise ValueError('Publication input must be a regular file')
    with path.open('rb') as stream:
        raw = stream.read(maximum + 1)
    if len(raw) > maximum:
        raise ValueError('Publication input exceeds its size limit')
    return raw


def _json(raw):
    def unique(pairs):
        obj = dict(pairs)
        if len(obj) != len(pairs):
            raise ValueError('Duplicate publication input field')
        return obj

    def invalid(_):
        raise ValueError('Non-finite publication input')

    return json.loads(raw.decode('utf-8'), object_pairs_hook=unique, parse_constant=invalid)


def load_sources(path):
    pins = _json(_read(path, 16_384))
    if (not isinstance(pins, dict) or set(pins) != {'schemaVersion', 'researchNotes', 'theoremLibrary'}
            or type(pins['schemaVersion']) is not int or pins['schemaVersion'] != 1):
        raise ValueError('Invalid public source pin fields')
    for key in ('researchNotes', 'theoremLibrary'):
        if not isinstance(pins[key], str) or not re.fullmatch('[0-9a-f]{40}', pins[key]):
            raise ValueError(f'Public source pin requires an exact {key} commit')
    return pins


def load_pin(path):
    pin = _json(_read(path, 16_384))
    if not isinstance(pin, dict) or set(pin) != {'schemaVersion', 'repository', 'commit', 'projectionSha256'}:
        raise ValueError('Invalid Compiler projection pin fields')
    if type(pin['schemaVersion']) is not int or pin['schemaVersion'] != 1:
        raise ValueError('Compiler projection pin schemaVersion 1 is required')
    if pin['repository'] != REPOSITORY:
        raise ValueError('Compiler projection pin has the wrong public repository')
    for field, length in (('commit', 40), ('projectionSha256', 64)):
        if not isinstance(pin[field], str) or not re.fullmatch(f'[0-9a-f]{{{length}}}', pin[field]):
            raise ValueError(f'Compiler projection pin requires exact {field}')
    return pin


def projection_input(path, pin_path):
    """Keep the same bytes for verification, article resolution and publication."""
    pin = load_pin(pin_path)
    raw = _read(path, 8 * 1024 * 1024)
    if hashlib.sha256(raw).hexdigest() != pin['projectionSha256']:
        raise ValueError('Compiler projection bytes do not match the pinned SHA-256')
    projection = _json(raw)
    if (not isinstance(projection, dict) or type(projection.get('schemaVersion')) is not int
            or projection.get('schemaVersion') != 2):
        raise ValueError('Compiler public projection schemaVersion 2 is required')
    if projection.get('project') != {'name': 'Experiment Compiler',
            'repository': f'https://github.com/{REPOSITORY}'}:
        raise ValueError('Compiler public projection authority is invalid')
    receipt = {'repository': pin['repository'], 'commit': pin['commit'],
               'sha256': pin['projectionSha256'], 'schemaVersion': 2}
    return projection, receipt, raw


def verified_projection(path, pin_path):
    return projection_input(path, pin_path)[:2]


def main():
    parser = argparse.ArgumentParser()
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--pin', type=Path)
    mode.add_argument('--sources', type=Path)
    args = parser.parse_args()
    if args.sources:
        pins = load_sources(args.sources)
        print(f"research_notes={pins['researchNotes']}")
        print(f"theorem_library={pins['theoremLibrary']}")
        return
    pin = load_pin(args.pin)
    print(f"commit={pin['commit']}")
    print(f"sha256={pin['projectionSha256']}")


if __name__ == '__main__':
    main()
