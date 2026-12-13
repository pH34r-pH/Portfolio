# Calling cards

Agent-Readable Calling Cards built with the
[ARCC toolkit](https://github.com/pH34r-pH/agent-readable-calling-card).

| Path | What it is |
| --- | --- |
| `live/card.json`, `live/card.manifest.json` | Source and render record of the published card, `site/card.png`. |
| `samples/` | Alternative designs. They are not published on the site. |

To re-render a card, from this repository's root with the toolkit checked out
beside it:

```sh
node ../agent-readable-calling-card/scripts/render-card.js cards/live/card.json /tmp/card
```

Copy `card.png` to `site/card.png` and `card.manifest.json` to `cards/live/`.
`scripts/test_static_webapp_config.py` checks that they agree.
