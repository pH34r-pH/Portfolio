# Which public repository should I use?

[Portfolio home](../README.md) ·
[Article walkthrough](architecture-guide.md) ·
[Older projects](historical-projects.md)

Start with a question. Each guide links to the source, walks through a
small example and explains how to tell whether it worked. The projects
can be explored independently. A checkout of the whole collection is
unnecessary.

## Trace a research claim

```mermaid
flowchart TD
    N["Research Notes"] -->|article| P["Portfolio"]
    T["Theorem Library"] -->|pinned source| P
    C["Experiment Compiler"] -->|catalog data| P
    C -->|detail pages| E["Experiment catalog"]
    P -.->|reader link| E
    R["Recipe and inputs"] --> C
    C -->|finalized bytes| G["Owner review"]
    G -->|if approved| A["Compiled Experiments"]
```

Solid arrows show an input or an approval step. The dotted arrow is a
reader following a link. An experiment can have a catalog page before it
has an archive entry. A proof has hypotheses, a run has conditions and a
release has a digest. Check each on its own terms.

| I want to… | Start here | First result |
| --- | --- | --- |
| Follow an article to the original observations | [Portfolio](architecture-guide.md) | Match Milestone 005 to its notebook and the package identity for a later comparison. |
| Understand why a conclusion changed | [Research Notes](https://github.com/pH34r-pH/research-notes/blob/main/docs/architecture-guide.md) | Compare two choices of evaluation point against the saved results. |
| Inspect a mathematical guarantee | [Theorem Library](https://github.com/pH34r-pH/theorem-library/blob/main/docs/architecture-guide.md) | Locate a normalization theorem and read its assumptions before building it in Lean. |
| Check a claim against a citation | [Knowledge](https://github.com/pH34r-pH/knowledge/blob/main/docs/architecture-guide.md) | Follow a corpus passage to its evidence and review status. |
| Package a study for inspection | [Experiment Compiler](https://github.com/pH34r-pH/experiment-compiler/blob/main/docs/architecture-guide.md) | Compile a small regression recipe and verify the ZIP against the inputs. |
| Check what was archived or replayed | [Compiled Experiments](https://github.com/pH34r-pH/compiled-experiments/blob/main/docs/architecture-guide.md) | Locate a package by SHA-256 and see which stages the recorded replay compared. |

**Try the entire reading path.** Open the [worked article](architecture-guide.md#follow-one-claim),
then compare it with the [saved research record](https://github.com/pH34r-pH/research-notes/blob/main/docs/architecture-guide.md).
Use the [experiment catalog](https://experiments.tyharbin.com/) for the
exact package named by the article. For a separate example with archived
bytes, work through [the archive's replay guide](https://github.com/pH34r-pH/compiled-experiments/blob/main/docs/architecture-guide.md).
The examples have different scientific questions and package IDs.

## Explore execution and engineering methods

These are independent tools. A study can use one without adopting the
others. For an offline first pass, use the bundled examples.

| Question | Guide | What to inspect |
| --- | --- | --- |
| How does a crew place and evaluate work? | [Long Haul](https://github.com/pH34r-pH/long-haul/blob/main/docs/architecture-guide.md) | Run a synthetic mission. Follow a resource constraint through dissent, verification and a throughput comparison. |
| Does passing an admission challenge grant access? | [Longband](https://github.com/pH34r-pH/longband/blob/main/docs/architecture-guide.md) | Observe a passed attempt that is still pending. Inspect the conditions for a usable ticket. |
| What is the difference between a specification and its tests? | [Specified Development](https://github.com/pH34r-pH/specified-development/blob/main/kit/architecture-guide.md) | Follow one Tally requirement through a case and a real change report. |

### Why one repository appears in another project's checks

```mermaid
flowchart TD
    L["Long Haul"] --> G["Governance action"]
    S["Specified Development"] --> T["Specification tools"]
    G --> P["Portfolio checks"]
    G --> K["Knowledge checks"]
    G --> C["Compiler checks"]
    T --> K
    T --> C
    T --> H["Long Haul checks"]
```

These arrows describe build-time checks. For example, Portfolio's
[governance workflow](../.github/workflows/repository-governance.yml) pins
an [action maintained in Long Haul](https://github.com/pH34r-pH/long-haul/blob/28b9afbd17faa2baea9f2fb302abe7db71ee9882/.github/actions/repository-governance/action.yml).
Reading an article requires no inference service.
[Knowledge](https://github.com/pH34r-pH/knowledge/blob/main/.github/workflows/documentation-quality.yml)
and [Compiler](https://github.com/pH34r-pH/experiment-compiler/blob/main/.github/workflows/lifecycle.yml)
also use Specified Development to check mapped features. If a check fails,
identify its pinned tool revision in the consuming workflow first.

## Try an application locally

| Project | First exercise | What it demonstrates |
| --- | --- | --- |
| [The Personal Algorithm](https://github.com/pH34r-pH/the-personal-algorithm/blob/main/docs/architecture-guide.md) | Rank two synthetic articles, then change the recency weight. | How the score and explanation change together. |
| [Home Bot](https://github.com/pH34r-pH/home-bot/blob/main/docs/architecture-guide.md) | Run a controller timing check, then explore an optional Webots world. | What can be tested without a physical robot. |
| [Blue Swallow Society](https://github.com/pH34r-pH/blue-swallow-society/blob/main/docs/architecture-guide.md) | Preview the journal and inspect a sample record. | Which fields make it from a draft to a public page. |
| [Jam Day](https://github.com/pH34r-pH/jam-day/blob/main/docs/architecture-guide.md) | Read the closed invitation and exercise the client with local fixtures. | How a submission and the organizer view use the same contract. |
| [Agent-Readable Calling Card](https://github.com/pH34r-pH/agent-readable-calling-card/blob/main/docs/architecture-guide.md) | Render a sample card and follow the printed instruction. | How the design points to a separate, updateable Markdown profile. |

One application connects directly to this site. The calling card points
readers to a Markdown recipe. Compare the [example recipe](https://github.com/pH34r-pH/agent-readable-calling-card/blob/main/examples/minimal/card.md)
with [Portfolio's profile recipe](../site/card.md) and
[route test](../scripts/test_static_webapp_config.py). The printed URL can
stay stable while the public material it references changes.

## Find an earlier project

The [historical guide](historical-projects.md) covers the remaining public
repositories. It includes runnable puzzle and coursework examples, code
tours for older integrations, the retired harness fork and the two
description-only projects.
