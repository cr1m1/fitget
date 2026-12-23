# Roadmap

fitget today draws Google Health data in iPhone Home Screen widgets through Scriptable. The next version adds a native macOS app that designs widgets for both the Mac and the iPhone, and puts real WidgetKit widgets on the Mac desktop.

This page records the decisions behind that plan. Each one says what we chose and why.

## Where it is going

```
            shared:  engine (TypeScript)  +  block catalog and design rules
                         │                              │
        ┌────────────────┴──────────┐     ┌─────────────┴────────────────┐
        │ Mac app (Swift)           │     │ Web path (Node, any OS)      │
        │ native SwiftUI designer   │     │ React designer in a browser  │
        │ WidgetKit widgets         │     │ iPhone widgets only          │
        │ engine in JavaScriptCore  │     │ no Xcode needed              │
        └───────────────────────────┘     └──────────────────────────────┘
                         │                              │
                         └──────────► iCloud ◄──────────┘
                                        │
                                   Scriptable on iPhone
```

## Decisions

### Platforms

- **Mac widgets are native WidgetKit widgets.** You place them on the desktop or in Notification Center. Health data changes slowly, so WidgetKit's refresh budget is enough.
- **The Mac app does everything:** Google sign-in, designing, Mac widgets, and sending designs to the iPhone.
- **The web path stays for people without a Mac or without Xcode.** It covers iPhone widgets only. Its UI follows the Mac app's overall look, but it is not a copy.
- **No Electron.** It cannot build WidgetKit widgets, so Mac users would still need Xcode, and the browser already covers everyone else.
- **macOS 14 Sonoma is the minimum.** It is the first version with desktop widgets. Newer looks are added behind availability checks.
- **No paid Apple account is needed.** People build the app from source with a free Apple ID.

### One engine

- **One TypeScript engine runs everywhere:** in Scriptable, in JavaScriptCore inside the Mac widget, and in the web designer. A new block or a data fix lands on every platform at once.
- **The engine has no runtime dependencies.** Scriptable takes one pasted file, and widget extensions have tight memory limits. esbuild bundles it, Vitest tests it, and `tsc` checks it in strict mode.
- **Hosts plug in through one typed contract:** network, storage, secrets, and the clock. There is one adapter per host and a fake for tests. The same contract tests run against every adapter, Swift included.
- **The engine owns the design rules.** It holds the block catalog: sizes, options, and option types. It decides whether a layout is valid. Both designers build their forms from the catalog and ask the engine about layouts. Adding a block needs no designer code.

### Data on the Mac

- **The widget fetches its own data.** It does not depend on a background app.
- **A shared cache backs the widget up.** It lives in the App Group container, so the widget can still draw the last data when a fetch is slow or fails.

### Designs

- **There is one design library for the Mac and the iPhone.** The grid is relative, so one design fits both. The extra large size exists only on the Mac. If the two platforms turn out to need different designs, we split the library.
- **Designs made on the phone stay on the phone.** They do not sync back to the Mac. Two-way sync would bring conflicts, and the Mac and web designers cover editing.
- **The preview shows real sizes in context.**
  - Three views: **Edit**, **On iPhone** and **On Mac**. The last two draw the widget at its true size in a Home Screen or desktop scene, in light, dark, and tinted modes.
  - A picker for every iPhone model was tried and dropped. The models differ by a few points, so switching between them showed nothing.
  - The Mac preview uses the same renderer as the Mac widget.

### Google sign-in

- **Each person uses their own Google Cloud client.** The app guides them through each console step and validates the client file right away.
- **Later, maybe a shared, Google-verified client.** It would make sign-in one click, but it needs Google's app verification first.

### Quality

We follow Lauren Tan's inverted pyramid. Most of the weight sits in deterministic checks, a smaller layer in verification, and very little in prose.

1. **Constraints:**
   - Strict types.
   - Dependency boundaries checked in CI: the engine imports no host code, and only adapters touch the network, storage, or the clock.
   - Custom ESLint and SwiftLint rules whose messages explain the real fix.
   - Property tests for the grid rules.
   - Contract tests for every host.
   - A size budget for the Scriptable script.
2. **Verification:**
   - Every pull request carries rendered block previews.
   - Playwright drives the web designer and XCUITest drives the Mac designer.
   - Command-line drivers that people and agents can both run.
   - A feature map that names each part of the UI.
3. **Prose:** a short AGENTS.md and CONTRIBUTING. We will decide on maintainer rules later.

Formal verification is out of scope. fitget has no protocol complex enough to need it.

## Order of work

1. **v0.1:** publish the Scriptable and web version as it works today.
2. **Spike, done on 22 December 2026, passed.** A throwaway Mac app with a widget, built with a free Apple ID on macOS 27.2, ran the unchanged `fitget.js` and `designer/shim.js` in JavaScriptCore and drew real Google data on the desktop.
   - **Signing:** the free Apple Development certificate signed the app and the widget with no provisioning profile. The 7-day expiry that free iOS builds have does not apply. The certificate lasts a year, and Xcode renews it.
   - **Entitlements:** the app sandbox, network access, and a team-prefixed App Group (`TEAMID.name`) all work without a paid account.
   - **Speed:** the first run took 2.7 s and 6 Google requests. A run from the App Group cache took 17 ms and no requests.
   - **Install location:** macOS drops a widget whose app runs from Xcode's build folder, so it never shows in the gallery. The app must be in `/Applications` or `~/Applications`. The Xcode scheme should install it there.
   - **Sizes:** Mac widget sizes depend on the display. On the test Mac they were 164 × 164, 344 × 164, and 344 × 344, not the sizes Apple publishes. The widget must pass WidgetKit's `displaySize` to the engine, and the preview must read sizes from the system.
   - **Sandbox:** other processes, the Terminal included, cannot read the App Group container. The sign-in login has to reach the app through the app itself.
3. **Engine port to TypeScript.** The existing tests must pass unchanged, and the host contract comes in here.
   - **Done:** the engine was ported to strict TypeScript, and esbuild builds `fitget.js` from it. `src/scriptable.d.ts` types the part of Scriptable the engine uses. The 62 tests run in Vitest against both builds. The old and new engines drew the same 4,854 widgets: every block, size, option and theme, with a year of data, one day, and none.
   - **Done:** the engine is split into modules under `src/engine/`, with Scriptable code in `src/scriptable/`. The engine reaches the network, storage, secrets and the clock only through the host contract in `src/engine/host.ts`. The split drew the same 38,544 widgets as before, with every theme as well.
   - **Done:** ESLint runs `typescript-eslint`'s strict type-checked rules and three fitget rules: `host-only`, `boundaries` and `no-export-let`. TypeScript also checks unguarded index access. The host contract runs as a test suite against the fake host and the Scriptable adapter. fast-check property tests cover the grid rules, design packing, dates and formatting.
4. **Web designer port to React, done.** The designer in `web/` is React and Vite in strict TypeScript, and draws with `src/engine` directly through its own small host. It keeps every feature of the old designer and adds:
   - **Guided sign-in setup.** Without a client file, the designer walks through each Google Cloud step and checks the dropped file at once. A Web application client, a missing secret or a wrong file each get a sentence that says what to do.
   - **Preview scenes.** The widget sits at its true size on an iPhone's Home Screen or a Mac's desktop, in light, dark and tinted appearance. The engine takes a widget frame, so the Mac widget can pass WidgetKit's `displaySize`.
   - **Tests.** Unit tests cover the editing rules (now in `src/engine/editor.ts`) and the client check. Playwright drives the designer against the real server, and CI attaches a picture of every block and design to each run.
5. **Mac app, done.** `mac/` holds a SwiftUI designer and a WidgetKit extension, made from `mac/project.yml` with XcodeGen. Both run `fitget.js` in JavaScriptCore through `FitgetKit`, a Swift package with the native host.
   - **One set of rules.** The editing rules moved from the web designer into `src/engine/editor.ts`. The Mac designer calls them through the engine, so blocks move, resize and fit the same way in both.
   - **A thin bridge.** `bridge.js` is the only JavaScript written for the Mac, and everything crosses it as JSON. It is tested in Node on every platform, and from Swift on macOS.
   - **The login stays in the App Group.** A free Apple ID can sign a team-prefixed App Group, but not a shared keychain group. The spike found that macOS opens the App Group folder only to the app and its widget, so the login lives there. When macOS refuses the folder, the app and widget share `~/Library/Application Support/fitget` instead, so saving never fails silently.
   - **Checks.** CI on macOS runs SwiftLint in strict mode, the XCTest suite and an unsigned `xcodebuild`. The tests run the host contract against a fake host and the real one, draw every preset and block in JavaScriptCore, check each SF Symbol exists, and render with SwiftUI. A lint rule flags web APIs that JavaScriptCore lacks.
6. **v1: CI on every layer, docs and screenshots.** Every push runs, in pyramid order:
   - **Constraints:** ESLint with type-aware and fitget rules, `tsc` for the engine, the web designer and the tests, SwiftLint in strict mode, Swift warnings as errors, the size budget, built files matching their source, `npm audit`, actionlint and a gitleaks secret scan.
   - **Verification:** Vitest (the script end to end, the host contract, property tests, the editing rules, the Mac bridge, the lint rules), Playwright against the real server with preview pictures attached, XCTest in JavaScriptCore on macOS, and unsigned builds of the Mac app and widget.
   - **Prose:** README, `mac/README.md`, CONTRIBUTING and a short AGENTS.md.

   **Still open:** XCUITest for the Mac designer, which needs a signed build, and a run of the Mac app and widget on a real Mac with real Google data. CI's virtual Macs can't run SwiftUI's image renderer either, so that test only runs on a real Mac.

If the spike shows that free signing cannot run Mac widgets, the architecture stays. Only the install instructions change: Mac widgets would then need a paid Apple account or a self-signed build.
