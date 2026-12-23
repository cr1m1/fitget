# fitget for Mac

A native Mac app that designs widgets for the Mac and the iPhone, and puts WidgetKit widgets on your desktop. It runs `fitget.js`, the same script the iPhone runs, in JavaScriptCore.

![The Mac designer with a large widget open. Ready-made designs are on the left and the widget's name and theme on the right.](../docs/mac.png)

## What you need

- macOS 14 Sonoma or newer.
- Xcode 16 or newer, and a free Apple ID added in Xcode's **Settings > Accounts**.
- [XcodeGen](https://github.com/yonaskolb/XcodeGen): `brew install xcodegen`.
- A Google Cloud client of the type **Desktop app**. The app walks you through making one.

## Build and run

1. Make the Xcode project and open it:
	```bash
	cd mac
	xcodegen
	open fitget.xcodeproj
	```
2. For both the **fitget** and **FitgetWidget** targets, open **Signing & Capabilities** and choose your team. A free Apple ID shows as *Personal Team*.
3. Choose **Product > Run**. Each build also copies the app to `~/Applications`. macOS only shows widgets from apps there or in `/Applications`, not from Xcode's build folder.
4. In fitget, connect Google Health at the bottom left and follow the steps, then sign in with Google.
5. Open a design and choose **Add to Mac**. fitget saves the design and shows how to put it on the desktop: Control-click the desktop, choose **Edit Widgets**, search for fitget, and drag a size out. Control-click the widget and choose **Edit "fitget"** to pick another saved design.

Your data goes only between Google and this Mac.

The app and its widget share one folder with your designs, history and login. That is the app's App Group folder, which macOS opens only to fitget and its widget. When macOS refuses it, as it can with some free signing setups, fitget uses `~/Library/Application Support/fitget` instead. Only your user account can open that folder, but other apps you run can read it too.

## Send to iPhone

**Send to iPhone** walks you through the steps on the phone and shows what to fill in. It puts the design and the latest script in Scriptable's iCloud folder. The first time after you sign in, it also sends your login, which the iPhone moves into its Keychain and deletes from iCloud. Without Scriptable's iCloud folder on this Mac, fitget shows a QR code that opens the design in Scriptable instead.

## How it is built

- `FitgetKit/` is a Swift package with everything the app and the widget share.
	- `Engine.swift` runs the engine in JavaScriptCore on one serial queue.
	- `Host.swift` is the native side of the host contract: URLSession, files, the secret store and the clock.
	- `Resources/bridge.js` is the only JavaScript written for the Mac. Everything crosses it as JSON, so the `Codable` types in `Models.swift` and `Node.swift` are the only schema. `test/mac-bridge.test.mjs` runs it in Node on every platform.
	- The other files in `Resources/` are copies that `npm run build` writes. Don't edit them; CI checks they match.
	- `NodeView.swift` draws the engine's widget tree with SwiftUI, for the designer and the widget alike.
- `App/` is the designer. The editing rules come from `src/engine/editor.ts` through the engine, so blocks move and resize the same way as on the web.
- `Widget/` is the WidgetKit extension. It draws at WidgetKit's `displaySize` and fetches only the days since its last fetch. When a fetch fails, it draws from saved history.

## Check your changes

```bash
cd mac
swiftlint lint --strict
(cd FitgetKit && swift test)
xcodegen && xcodebuild -project fitget.xcodeproj -scheme fitget CODE_SIGNING_ALLOWED=NO build
```

CI runs the same three steps on macOS for every push.
