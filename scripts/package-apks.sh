#!/usr/bin/env bash
# Sign both release APKs with one private keystore and verify the resulting files.
set -euo pipefail
umask 077
out=${1:?Pass an output directory}
sdk=${ANDROID_HOME:?Set ANDROID_HOME to your Android SDK}
build_tools="$sdk/build-tools/35.0.0"
signer="$build_tools/apksigner"
: "${SF_KEYSTORE:?Set SF_KEYSTORE to a private signing keystore}"
: "${SF_STORE_PASSWORD:?Set the store password in the environment}"
export SF_KEY_PASSWORD="${SF_KEY_PASSWORD:-$SF_STORE_PASSWORD}"
mkdir -p "$out"
for module in app wear; do
    name=phone
    if [[ "$module" == wear ]]; then name=watch; fi
    input="$module/build/outputs/apk/release/$module-release-unsigned.apk"
    output="$out/strategic-fitness-$name.apk"
    info=$("$build_tools/aapt" dump badging "$input")
    if ! grep -q "^package: name='com.strategicfitness' " <<< "$info" || grep -q '^application-debuggable' <<< "$info"; then
        echo "Expected a non-debuggable com.strategicfitness release APK for $module." >&2
        exit 1
    fi
    "$build_tools/zipalign" -c -P 16 4 "$input"
    "$signer" sign --v4-signing-enabled false --ks "$SF_KEYSTORE" --ks-key-alias "${SF_KEY_ALIAS:-strategicfitness}" \
        --ks-pass env:SF_STORE_PASSWORD --key-pass env:SF_KEY_PASSWORD --out "$output" "$input"
    "$signer" verify --verbose --print-certs "$output"
done
(cd "$out" && sha256sum strategic-fitness-{phone,watch}.apk > SHA256SUMS)
