# fitget for agents

Google Health widgets for the iPhone (through Scriptable) and the Mac (WidgetKit). One TypeScript engine draws every widget, everywhere.

## Where things are

- `src/engine/`: the engine. Blocks and their options (`blocks.ts`), layout rules (`designs.ts`), editing rules for both designers (`editor.ts`), and Google data (`google.ts`, `history.ts`). It reaches the outside only through `host.ts`.
- `src/scriptable/`: the Scriptable host and app. `src/main.ts` builds into `fitget.js` and `fitget.min.js`.
- `web/`: the React designer. `setup.mjs` serves it and talks to iCloud and Google.
- `mac/`: the Mac app and widget. See `mac/README.md`.
- `designer/shim.js`: a stand-in for Scriptable's drawing API. Tests, the web designer and the Mac all draw on it.

## Rules the checks enforce

Lint and tests catch these, and their messages say what to do instead:

- Engine code never touches Scriptable, the network, files or the clock directly. Use `host()`.
- No web APIs that JavaScriptCore and Scriptable lack, such as `structuredClone` or `atob`.
- Strict TypeScript with checked index access. No `any` and no `!` assertions.
- `fitget.min.js` stays under 80,000 bytes.

## Before you commit

```bash
npm run check      # lint, types, build, unit, contract and property tests, size
npm run e2e        # the web designer in Chromium
```

Commit the files `npm run build` writes, including the copies in `mac/FitgetKit/Sources/FitgetKit/Resources/`. Swift is checked on macOS CI. On a Mac, run the steps in `mac/README.md`.

Never commit a Google client file, a token or health data.
