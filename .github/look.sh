#!/bin/bash
# TEMPORARY, removed before review.
cd mac && xcodegen generate >/dev/null
xcodebuild -project fitget.xcodeproj -scheme fitget -configuration Debug -derivedDataPath build CODE_SIGN_IDENTITY="-" CODE_SIGN_STYLE=Manual DEVELOPMENT_TEAM="" build > build.log 2>&1 || { grep -E "error:" build.log | sort -u | head -60; tail -5 build.log; exit 1; }
grep -E "warning: " build.log | grep -v "Metadata\|appintents" | sort -u | head -20
sw_vers
APP=build/Build/Products/Debug/fitget.app
codesign -d --entitlements - $APP/Contents/PlugIns/FitgetWidget.appex 2>&1 | tail -20
shot() { screencapture -x -o "$1.png" && sips -s format jpeg -s formatOptions 55 -Z 1600 "$1.png" --out "$1.jpg" >/dev/null && echo "@@BEGIN $1" && base64 -b 1000 -i "$1.jpg" && echo "@@END $1"; }
run() { defaults write app.fitget tab "$2"; defaults write app.fitget mode "$3"; defaults write app.fitget look "$4"; $APP/Contents/MacOS/fitget > app.log 2>&1 & PID=$!; sleep ${6:-9}
  osascript -e 'tell application "System Events" to tell process "fitget" to set frontmost to true' 2>&1
  [ -n "$5" ] && { osascript -e "tell application \"System Events\" to tell process \"fitget\" to click menu item \"$5\" of menu \"File\" of menu bar 1" 2>&1; sleep 3; }
  shot "$1"; kill $PID; wait $PID 2>/dev/null; tail -5 app.log; }
run edit-designs designs edit light
run edit-blocks blocks edit dark
run iphone designs iphone light
run mac designs mac dark
run guide-mac designs edit light "Add to Mac…"
run guide-iphone blocks edit light "Send to iPhone…"
ls -la ~/Library/Application\ Support/fitget ~/Library/Group\ Containers 2>&1 | head -30
