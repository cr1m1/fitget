# fitget

Home Screen widgets for your Google Health data, on your iPhone and your Mac. You build each widget from blocks in a designer, and the designer sends it to your iPhone through iCloud. On the phone, the widgets run in [Scriptable](https://scriptable.app).

There are two ways to design:

- **The Mac app** in [`mac/`](mac) does everything: Google sign-in, designing, native desktop widgets, and sending designs to the iPhone. You build it with Xcode and a free Apple ID. See [mac/README.md](mac/README.md).
- **The web designer** needs only Node.js and makes iPhone widgets. The rest of this page sets it up.

![The web designer: ready-made designs on the left, a large widget previewed at iPhone size in the middle, and theme choices on the right](docs/designer.png)

![Eight sample fitget widgets: recovery, sleep, an overview table, food, activity, correlations, a clear theme, and a mixed layout](docs/preview.png)

The preview uses made-up data.

## What you need

- A Mac with [Node.js](https://nodejs.org) 20.11 or newer.
- An iPhone with [Scriptable](https://apps.apple.com/app/scriptable/id1405459188) installed.
- iCloud Drive turned on for Scriptable on both the Mac and the iPhone. Without it, fitget falls back to QR codes.
- A Google account with data in Google Health, for example from a Fitbit or a Pixel Watch.

## Set up

### Create a Google OAuth client

fitget reads your data with your own Google Cloud project, so no one else's server sees it.

1. In the [Google Cloud console](https://console.cloud.google.com), create a project.
2. Enable the **Google Health API** for the project.
3. Open **Google Auth Platform**. Set up the consent screen with the **External** audience, and add your Google account as a test user.
4. Add these scopes under **Data access**:
	- `https://www.googleapis.com/auth/googlehealth.sleep.readonly`
	- `https://www.googleapis.com/auth/googlehealth.health_metrics_and_measurements.readonly`
	- `https://www.googleapis.com/auth/googlehealth.nutrition.readonly`
	- `https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly`
5. Under **Clients**, create a client with the type **Desktop app**.
6. Download the client's JSON file. Drop it on the designer's **Connect Google Health** window, which checks it at once and saves it in this folder. You can also save it here yourself; keep its name, which starts with `client_secret`. Git ignores the file.

The designer walks you through the same steps, with links to each console page, the first time you start it.

### Install and sign in

1. Install the dependencies and start fitget:
	```bash
	npm install
	npm start
	```
	fitget builds the designer, copies `fitget.js` into Scriptable's iCloud folder and opens the designer at `http://127.0.0.1:5199`. Keep the command running while you design.
2. In the designer, select **Sign in with Google** and allow all four permissions.
3. On your iPhone, open Scriptable and run **fitget** once. It moves your login into the iPhone's Keychain.

### Add a widget

1. In the designer, open a ready-made design or build your own from blocks. Then select **Send to iPhone**. The next steps show there too, with your design's name ready to copy.
2. On your iPhone, touch and hold the Home Screen and tap **Edit**, then **Add Widget**.
3. Choose **Scriptable** at the size you designed, and tap **Add Widget**.
4. Touch and hold the new widget and tap **Edit Widget**. Fill in two fields:

	| Field | Value |
	| --- | --- |
	| **Script** | `fitget` |
	| **Parameter** | The name of your design, such as `Morning check` |

Leave **Parameter** empty and the widget always shows the newest design of its size.

If you put the iPhone's widget on a Mac desktop, add `, mac` after the name, as in `Morning check, mac`. Mac widgets are smaller than iPhone widgets, and this makes the design fit. `mac` on its own shows the newest design at Mac size. The [Mac app](mac/README.md) has its own widget, which always fits.

When you send a change, the widget redraws the next time iOS refreshes it. To redraw it at once, touch and hold the widget, choose **Edit Widget**, and tap outside it.

Lock Screen widgets don't use designs. A fitget widget on the Lock Screen always shows sleep, HRV, and food.

## How it works

`npm start` runs [`setup.mjs`](setup.mjs), a small server on `127.0.0.1` that serves the designer and writes into Scriptable's iCloud folder:

| File | Written by | Purpose |
| --- | --- | --- |
| `fitget.js` | `npm start` and every send | The script itself, a one-line build of [`fitget.js`](fitget.js) |
| `fitget/designs.json` | **Send to iPhone** | Every design you sent |
| `fitget/login.json` | **Sign in with Google** | Your Google login. fitget moves it into the iPhone's Keychain on its next run and deletes the file. |

On the iPhone, fitget keeps a history of each data type in Scriptable's local folder. After the first sync, it asks Google only for the days since the last one.

The designer, in [`web/`](web), draws with the same engine code that the phone runs, on a stand-in for Scriptable's drawing API in [`designer/shim.js`](designer/shim.js). What you see in the designer is what the widget draws. **On iPhone** and **On Mac** show the widget at its true size next to everything around it, in light, dark and tinted appearance.

### Privacy

- Your health data goes from Google to your iPhone only. The designer shows made-up data, unless you choose **Use mine** and paste your own. Pasted data stays in that browser tab.
- Your login spends a short time in your iCloud Drive, then lives in the iPhone's Keychain.
- The server listens on `127.0.0.1` only, and accepts designs only from its own page.

## Troubleshooting

- **The widget asks you to sign in again after a week.** Google lets logins of apps in the **Testing** state last 7 days. Sign in again from the designer, or publish your app in **Google Auth Platform**.
- **The widget says "Can't reach Google Health".** The iPhone was offline, or Google refused the request. The widget shows your saved history until the next refresh works.
- **There is no Scriptable iCloud folder on your Mac.** fitget copies the script to your clipboard instead, and the designer shows a QR code for each design.

## Develop

The engine is strict TypeScript in [`src/`](src):

- [`src/engine/`](src/engine) holds everything that runs on every host: data types, metrics, blocks, designs and drawing.
- [`src/engine/host.ts`](src/engine/host.ts) is the host contract. The engine reaches the network, storage, secrets and the clock only through it.
- [`src/scriptable/`](src/scriptable) adapts the contract to Scriptable and runs the phone's menus and widgets.
- [`src/scriptable.d.ts`](src/scriptable.d.ts) lists the part of Scriptable the code may use.
- [`src/engine/editor.ts`](src/engine/editor.ts) holds the editing rules both designers use: where blocks fit, and how each edit changes a design.
- [`web/`](web) is the web designer: React and Vite, in strict TypeScript.
- [`mac/`](mac) is the Mac app and its widget, in Swift. See [mac/README.md](mac/README.md).

Commands:

- `npm run check` runs every check below, in the order CI runs them.
- `npm run lint` runs ESLint with type-aware rules and fitget's own rules in [`eslint/`](eslint). They keep the engine off host APIs and enforce the module boundaries.
- `npm run typecheck` checks `src/`, the web designer and the tests with the TypeScript compiler.
- `npm run build` writes `fitget.js` and `fitget.min.js` from `src/`, and copies them into the Mac app. Run it after every change there, and commit what it writes.
- `npm test` runs the tests with Vitest: the script end to end on a Scriptable stand-in, the host contract against every adapter, property tests for the grid, the editing rules, the Mac bridge, and tests for the lint rules.
- `npm run e2e` builds the designer and drives it in Chromium with Playwright, against the real server with a stand-in iCloud folder. It also saves a picture of every block and design in `test-results/previews/`, which CI attaches to each run.
- `npm run dev` serves the designer with hot reload on port 5198. Keep `npm start` running for its server.
- `npm run size` checks that `fitget.min.js` stays under its 80 KB budget.
- `npm run preview` draws every block with SwiftUI into `test/previews/`. It needs Xcode's command-line tools.

CI runs all of these on every push, plus SwiftLint, the Swift tests and an unsigned build of the Mac app on macOS, a workflow linter and a secret scan. The [roadmap](docs/ROADMAP.md) records the decisions behind the design.

## License

[MIT](LICENSE)

The designer includes icons from [Lucide](https://lucide.dev) 0.460.0 in [`web/src/icons.ts`](web/src/icons.ts), under the ISC license. It draws QR codes with [QR Code Generator](https://github.com/kazuhikoarase/qrcode-generator) by Kazuhiko Arase, under the MIT license.
