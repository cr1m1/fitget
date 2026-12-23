#!/bin/bash
# TEMPORARY, removed before review.
cd mac && xcodegen generate >/dev/null
xcodebuild -project fitget.xcodeproj -scheme fitget -configuration Debug -derivedDataPath build CODE_SIGN_IDENTITY="-" CODE_SIGN_STYLE=Manual DEVELOPMENT_TEAM="" build > build.log 2>&1 || { grep -E "error:" build.log | sort -u | head -60; tail -5 build.log; exit 1; }
grep -E "warning: " build.log | grep -v "Metadata\|appintents" | sort -u | head -20
sw_vers
APP=build/Build/Products/Debug/fitget.app
codesign -d --entitlements - $APP/Contents/PlugIns/FitgetWidget.appex 2>&1 | tail -20
shot() { screencapture -x -o "$1.png" && sips -s format jpeg -s formatOptions 55 -Z 2200 "$1.png" --out "$1.jpg" >/dev/null && echo "@@BEGIN $1" && base64 -b 1000 -i "$1.jpg" && echo "@@END $1"; }
run() { defaults write app.fitget tab "$2"; defaults write app.fitget mode "$3"; defaults write app.fitget look "$4"; $APP/Contents/MacOS/fitget > app.log 2>&1 & PID=$!; sleep ${6:-9}
  osascript -e 'tell application "System Events" to tell process "fitget" to set frontmost to true' 2>&1
  [ -n "$5" ] && { osascript -e "tell application \"System Events\" to tell process \"fitget\" to click menu item \"$5\" of menu \"${7:-File}\" of menu bar 1" 2>&1; sleep 3; }
  shot "$1"; kill $PID; wait $PID 2>/dev/null; tail -5 app.log; }
brew install displayplacer >/dev/null 2>&1; displayplacer list | tail -60
cat > /tmp/size.swift <<'S'
import CoreGraphics
let d = CGMainDisplayID()
let modes = (CGDisplayCopyAllDisplayModes(d, [kCGDisplayShowDuplicateLowResolutionModes: true] as CFDictionary) as! [CGDisplayMode])
for m in modes { print(m.width, m.height, m.pixelWidth) }
if let m = modes.filter({ $0.width >= 1280 && $0.width <= 1920 }).max(by: { ($0.pixelWidth, $1.width) < ($1.pixelWidth, $0.width) }) { var c: CGDisplayConfigRef?; CGBeginDisplayConfiguration(&c); CGConfigureDisplayWithDisplayMode(c, d, m, nil); print("set", m.width, m.height, CGCompleteDisplayConfiguration(c, .permanently).rawValue) }
S
run small-screen blocks edit light
swift /tmp/size.swift
run edit-designs designs edit light
run edit-blocks blocks edit dark
run iphone designs iphone light
run mac designs mac dark
run guide-mac designs edit light "Add to Mac…"
run guide-iphone blocks edit light "Send to iPhone…"
run notice designs edit light "Medium" 9 Widget
run tinted blocks iphone tinted
ls -la ~/Library/Application\ Support/fitget ~/Library/Group\ Containers 2>&1 | head -30
