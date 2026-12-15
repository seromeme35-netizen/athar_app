#!/usr/bin/env bash
# Run after `npx cap add android`. Adds Firebase config, icons, permissions, a stable signing key and the version.
set -euo pipefail
RUN="${RUN_NUMBER:-1}"

cp google-services.json android/app/google-services.json
cp -r assets/android/res/. android/app/src/main/res/
python3 scripts/patch_manifest.py android/app/src/main/AndroidManifest.xml

# the same signing key on every build, so a new APK installs over the old one
mkdir -p "$HOME/.android"
cp ci/debug.keystore "$HOME/.android/debug.keystore"

sed -i "s/versionCode 1$/versionCode ${RUN}/; s/versionName \"1.0\"/versionName \"1.${RUN}\"/" android/app/build.gradle
grep -n "versionCode\|versionName" android/app/build.gradle
test -s android/app/google-services.json
echo "android project ready"
