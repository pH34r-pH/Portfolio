# Portfolio architecture and first use

[Public repositories](repository-guide.md) ·
[Project overview](../README.md) · [Build inputs](../publication/README.md)

Use [the research map](https://tyharbin.com/research/) to find an article.
For a question about a result, start with the article's source notebook. For
a question about what went into the website, start with the two locks in
[publication](../publication/). These answer different questions.

## Follow one claim

1. Open [Milestone 005](https://tyharbin.com/articles/005-unit-hypersphere-anomaly/).
   The question concerns a recurrent state that keeps direction and discards
   magnitude. Follow **Preserved source notebook** for the observations that
   motivated the question.
2. Compare the [article source at the reviewed revision](https://github.com/pH34r-pH/research-notes/blob/f2cb961413d8ce5587f199f4cd1b75029eda2a15/articles/005-unit-hypersphere-anomaly.md)
   with the [notebook at that revision](https://github.com/pH34r-pH/research-notes/blob/f2cb961413d8ce5587f199f4cd1b75029eda2a15/notebooks/005_unit_hypersphere_anomaly.ipynb).
   The article's `source_notebook` names that historical record. Its
   `compiled_experiment.ref` identifies a separate **later comparison**.
3. Follow the [exact experiment](https://experiments.tyharbin.com/experiments/muon-unit-hypersphere-depth3-multiseed-v1-final-87409154/).
   Check the package ID and SHA-256 against the article's assertions. Read
   the protocol, attempts and interpretation before using a number. The
   backlink names the article URL and source revision. The later run does
   not replay the original notebook.
4. If you want to try a teaching example, use a cell marked as runnable.
   Browser execution changes your session. It cannot revise the preserved
   output or certify the linked experiment. For an archived package, look
   for a separately supplied release or [archive entry](https://github.com/pH34r-pH/compiled-experiments).

The example fixes a revision so the trail remains readable as the live
site changes. A deployed page and today's default branch can differ.

## How the reader is assembled

```mermaid
flowchart TD
    S["Portfolio locks"] -->|select commit| N["Research Notes"]
    S -->|select commit| T["Theorem Library"]
    S -->|select compiler| C["Experiment Compiler"]
    N -->|articles and notebooks| B["Portfolio builder"]
    T -->|source revision| B
    C -->|checked catalog JSON| B
    B --> R["Readers and notebook lab"]
    B --> M["Manifest and catalog copy"]
    R --> A["Hashed site bundle"]
    M --> A
    A -->|separate promotion| D["Research site"]
    D -.->|exact links| E["Experiment catalog"]
```

Research Notes owns the narrative and notebook history. Theorem Library
owns the proofs. The builder checks the selected library checkout and
records its revision. To check a proof, use the
[Lean project](https://github.com/pH34r-pH/theorem-library).
The Compiler's **projection** is the JSON view of its catalog. Portfolio
keeps the verified bytes with the bundle, so a reader need not reconstruct
an old publication from the current catalog.

- [Source lock](../publication/public-sources.lock.json) selects the two
  companion commits. The Portfolio commit itself is the third source in
  [the manifest](../publication.schema.json).
- [Compiler lock](../publication/compiler-projection.lock.json) selects
  the Compiler commit and expected JSON hash. The
  [input reader](../scripts/compiler_projection_input.py) checks the
  projection. The [assembler](../scripts/build_portfolio_bundle.py)
  resolves article references, preserving the original notebook bytes.
- [The Python lab build](../scripts/finish_portfolio_lab.py) prepares
  browser execution. [The tree digest](../scripts/digest_bundle.py) covers
  file paths and contents across the finished bundle. A review build, a
  qualified candidate and a deployed version each have separate evidence.

## Check a checkout in five minutes

Run these from the repository root with Git, Node 22 and Python 3.12.
Use `python3` in place of `python` if that is your Python 3.12 executable.
The checks use committed files, no package installation or credentials.

```sh
git clone https://github.com/pH34r-pH/Portfolio.git
cd Portfolio
node scripts/test-model-inference.mjs
python -I -B scripts/compiler_projection_input.py --sources publication/public-sources.lock.json
python -I -B scripts/compiler_projection_input.py --pin publication/compiler-projection.lock.json
```

The Node check compares exported weights, logits and intermediate observations
on four prompts with captured references. It prints a maximum absolute error.
The Python commands validate lock structure and print `research_notes`,
`theorem_library`, `commit` and `sha256`. They neither download those
revisions nor verify an assembled bundle.

For an independent check of the catalog input, run the following in a
POSIX shell with Python 3.12 from the same directory. It uses a new temporary
directory so the static builder has a fresh output path. It downloads the
public Compiler source and builds the catalog without running a study.

```sh
set -eu
work=$(mktemp -d)
pin=publication/compiler-projection.lock.json
rev=$(python -c 'import json,sys; print(json.load(sys.stdin)["commit"])' < "$pin")
git clone --no-checkout https://github.com/pH34r-pH/experiment-compiler.git "$work/compiler"
git -C "$work/compiler" checkout --detach "$rev"
python -I -B "$work/compiler/scripts/build_pages_site.py" --output "$work/catalog"
python -I -B - "$pin" "$work/catalog/data/experiments.json" <<'PY'
import hashlib, json, pathlib, sys
lock, catalog = map(pathlib.Path, sys.argv[1:])
digest = hashlib.sha256(catalog.read_bytes()).hexdigest()
if digest != json.loads(lock.read_bytes())["projectionSha256"]:
    raise SystemExit("Catalog differs from the locked bytes")
print("Catalog matches", digest, catalog)
PY
```

The last line reports the matched digest and file path. The temporary clone
and catalog are yours to inspect or remove. For a complete publication, use
[the locked environments](../README.md#build-and-qualification-environments)
and [the exact build sequence](../.github/workflows/ux-quality.yml).

## What runs in the browser

```mermaid
flowchart TD
    W["Exported model tensors"] -->|offline recording| H["Homepage trace"]
    H -->|playback| V["Homepage scene"]
    W -->|local load| K["Article inference worker"]
    K -->|generated bytes and stages| I["Interactive model view"]
    A["Selected teaching cells"] -->|reader starts a session| J["Browser Python kernel"]
    J --> O["Session output"]
```

The homepage plays recorded observations. The article model computes on the
reader's device and can fall back to CPU. Python examples use a separate
browser kernel. A working animation alone tells you nothing about whether a
kernel or model loaded.

## Explore the Sanctuary

The [experimental room](../site/experimental/index.html) runs separately
from the article kernel. Start at the desk, choose a drawer and select
**Inspect**. Drag the object or use the slider in the lower readout to
reach both ends of the channel. **Walk** stows the object. Choose **Desk**
to return to the saved arrangement.

Try the clock to change the hour, then the barometer to cycle through six
weather presets. For the connection between the controls and the scene,
read the [V18 walkthrough](sanctuary-v18.md) alongside the
[weather system](../site/experimental/src/v2/weatherSystem.js).

## When a check fails

| Symptom | Next check |
| --- | --- |
| Missing article routes in a source checkout | The static inputs under [site](../site/) precede article assembly. Use the published reader or a finished bundle. |
| Digest differs | Rebuild the locked commit in a fresh directory. |
| Link fails | Match the ID, article URL and Notes commit to the backlink. |
| Kernel starts but a notebook needs other packages | Read its saved output and [Research Notes setup](https://github.com/pH34r-pH/research-notes). Browser examples have a smaller environment than the original work. |
| Live page differs | Compare candidate and promoted revisions. |

More detail is available in the [cross-site contract](../design/cross-site-contract.md),
[publication notes](../publication/README.md) and [CI pipeline](ci-pipeline.md).
