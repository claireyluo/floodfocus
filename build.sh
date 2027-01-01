#!/bin/sh
# Makes FloodFocus.app next to this file. Quit the app before you open the new one.
set -e
cd "$(dirname "$0")"
rm -rf FloodFocus.app
mkdir -p FloodFocus.app/Contents/MacOS FloodFocus.app/Contents/Resources
swiftc -O main.swift app.swift level.swift -o FloodFocus.app/Contents/MacOS/FloodFocus
cp Info.plist FloodFocus.app/Contents/
cp water.js desktop.html popup.html duck.png AppIcon.icns fonts/* FloodFocus.app/Contents/Resources/
xattr -cr FloodFocus.app
codesign --force --sign - FloodFocus.app
echo "Built FloodFocus.app. Double-click it to run."
