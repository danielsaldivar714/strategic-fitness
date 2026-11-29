# Maintainer build and verification

Use JDK 17, Node.js 20 or newer, and the Android SDK with platform 36 and build-tools 35.0.0. The checked-in Gradle wrapper verifies the distribution checksum. Set `ANDROID_HOME` to the SDK. The watch build packages the same default routine definitions used by the phone.

```sh
./gradlew :app:assembleRelease :wear:assembleRelease :app:testDebugUnitTest :wear:testDebugUnitTest :app:lintDebug :wear:lintDebug
node --test tests/*.test.js
python -m unittest discover -s tests -p 'ui*.py' -v
```

For the browser tests install Python Playwright and its Chromium browser. On an Android test handset or emulator, run `./gradlew :app:connectedDebugAndroidTest`. For the watch suite, target a Wear OS test device with `./gradlew :wear:connectedDebugAndroidTest`. Use a clean emulator and synthetic records. The tests exercise device storage and pairing code.

## APK signing and updates

Both modules use the application ID `com.strategicfitness`. Their signing certificates must match for paired Data Layer communication. Keep the same private signing key for in-place updates and increase the version code when shipping a new version.

The **Android APK** workflow builds both release APKs, signs the pair, checks their signatures, and uploads `strategic-fitness-apks` with SHA-256 sums. A review build uses a temporary certificate unique to that Actions run. For a stable update channel, the repository owner can supply Actions secrets `SF_KEYSTORE_BASE64`, `SF_KEY_ALIAS`, `SF_STORE_PASSWORD`, and `SF_KEY_PASSWORD` for trusted main-branch builds. Store a separate private copy of the key. A GitHub secret belongs in repository settings and must never appear in a commit.

For local signed builds, set `SF_KEYSTORE` to a private keystore path outside the repository. Set the same alias and password environment variables. After the release build, run `./scripts/package-apks.sh /path/to/output`. The script verifies alignment, application ID, release configuration and signatures and produces the two installable files plus checksums.

## Review evidence

The original default branch failed in CI before compilation at its SDK installation step. Its Health Connect dependency also requires compile SDK 36 and Android Gradle Plugin 8.9.1 or newer. The original code used plaintext WebView storage, allowed logging past 60 minutes, and lacked a Wear module and test sources. [Original build](https://github.com/danielsaldivar714/strategic-fitness/actions/runs/46223710241)

Consult the checks on the specific commit for the current build, JVM and emulator results. Browser tests exercise the packaged interface with simulated native services. Provider tests use synthetic health readings. Neither supplies evidence of a real Samsung account or paired Galaxy devices.

## Physical Galaxy acceptance

| Surface | Check on the device |
| --- | --- |
| Phone | Install through My Files, turn airplane mode on, log a set with an alternative, kill and reopen the app, and verify the timer and history. Check large text, rotation, TalkBack, and gesture navigation. |
| Timer | Lock the phone or watch before the deadline. Resume after 60 minutes, verify no additional sets can be logged, and confirm that the saved duration is capped. |
| Samsung Health | Grant a subset of permissions. Read an available measurement and check its unit and timestamp. Revoke access, repeat, then explicitly export one workout twice and look for a single entry in Health Connect. Verify Samsung Health can read it. |
| Wear OS | Confirm phone and watch use the same signer. Send a plan, disconnect Bluetooth and Wi-Fi, complete a workout on the watch, reconnect, retry twice and verify it appears exactly once on the phone. |
| Backup and updates | Merge a synthetic backup on another phone, then make a same-signer upgrade with an unfinished session. Test a cancelled picker, a wrong passphrase and an import from the prototype. |
