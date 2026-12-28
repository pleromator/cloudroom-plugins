# room-plugin-mascot — Otto

Otto is a cloud-octopus companion for Cloudroom: a draggable floating React overlay that reacts to live thread state, a terminal-style studio page to generate and export SVG/PNG portraits, and a CLI plus agent tool so Otto can speak. The default palette, **Ambra Pixel**, renders Otto as crisp 48x48 pixel art in amber and orange phosphor colors on near-black, with stepped animations. **Cyber Neon** remains available as a vector neon palette.

## Files

- `server.ts` — settings, RPC, realtime bubbles, `room-cli mascot`, and the `mascot_say` agent tool.
- `app.tsx` — floating companion (`experimental_appOverlay`) and the **Otto** sidebar studio (`navPanel`).
- `shared/otto.ts` — deterministic seed-varied SVG generator, palettes, and moods.
- `shared/otto-pixel.ts` — the 48x48 amber pixel-art renderer.
- `shared/quips.ts` — Otto's Italian one-liners.
- `skills/otto/SKILL.md` — agent skill for using Otto's voice and CLI.
- `test/otto.test.ts` — generator and quip tests.

## Develop

```sh
npm install
npm run typecheck
npm test
room-cli plugin build .
room-cli plugin install . --yes
```

## CLI

```sh
room-cli mascot show
room-cli mascot show --svg
room-cli mascot export --out otto.svg --seed otto --palette amber --mood happy
room-cli mascot say "Fatto." --mood happy
room-cli mascot mood working
room-cli mascot palette sunset
room-cli mascot seed polpo-42
```

## Notes

Otto's expression follows `experimental_useSidebarThreads`: waiting when a thread needs input, error when a thread failed, working while agents run, happy when a thread finished unread, idle otherwise. The studio and overlay update in realtime through `mascot:changed` and `mascot:bubble` signals. The overlay is draggable and remembers its position per plugin id in `localStorage`.
