Otto is a cloud-octopus companion that lives inside Cloudroom and reacts to what your threads are doing.

## What you get

- **A floating companion** in the corner of the app, and you can drag him wherever you like. Otto has eight arms, a cloud for a head, and terminal-cursor eyes that blink while he thinks. His expression follows your live threads: working while agents run, waiting when you have a question to answer, happy when a thread finishes green, annoyed when something fails.
- **An amber pixel look.** The default Ambra Pixel palette renders Otto as crisp 48x48 pixel art in amber and orange phosphor colors on near-black: blocky cloud, eight stepped tentacles, terminal-cursor eyes, pixel glitch squares, a pulsing antenna, and a dotted holo base. It is fully animated with stepped frames.
- **A cyber option.** The Cyber Neon palette swaps to a vector look with glowing cyan outlines, fuchsia tentacles, scanlines, a sweeping holo-scan, glitch pixels, a pulsing antenna, and a projector ring under his arms.
- **An Otto studio** page in the sidebar. Pick a palette (Ambra Pixel, Cyber Neon, Nuvola, Inchiostro, Tramonto, Matrix, Monocromo), change the mood (auto or manual), type a seed to reshape puffs, arms, eyes, and accessory, then copy or download the result as SVG or 1024px PNG.
- **A voice** for your agents. The bundled `mascot_say` tool lets any agent make Otto say one short, dry line in his speech bubble at notable moments. Otto speaks the user's language and keeps it brief.
- **A CLI**: `room-cli mascot show`, `export`, `say`, `mood`, `palette`, `seed`.

## How it works

Everything runs locally inside the plugin: configuration lives in Cloudroom plugin settings, the current bubble in the plugin's key-value store, and the mascot is a deterministic SVG generated from its seed, palette, and mood. No external accounts, API keys, or network services are needed. Exports happen in your browser; nothing leaves your machine.

## For agents

Use `mascot_say` sparingly for a finished task, a blocker, or a small joke: one short line in the user's language. Use `room-cli mascot export --out file.svg` to save a portrait of Otto.
