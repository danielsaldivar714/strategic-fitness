# Install using a Galaxy phone

## Phone

1. On the phone, sign in to GitHub and open this repository's **Actions** tab. Open the successful **Android APK** run for the commit you intend to install. From **Artifacts**, download the archive containing the phone and watch APKs. For an implementation under review, use the run linked from the pull request. [Android APK builds](https://github.com/danielsaldivar714/strategic-fitness/actions/workflows/android.yml)
2. Open Samsung **My Files → Downloads**. Tap the ZIP, choose **Extract**, then open the extracted folder. Keep the two APKs from the same run together.
3. Tap the **phone** APK and choose **Install**. If prompted, enable **Allow from this source** for My Files, return, and complete installation. Turn that permission off again in Settings after installation. On One UI versions where Auto Blocker prevents sideloading, review **Settings → Security and privacy → Auto Blocker**. Only change it if you control the device and intend to allow this install.
4. Open **Strategic Fitness → Training**, select the number of sessions you expect this week and expand an exercise to see its instructions. Health permissions are optional. If the app asks for a WebView update, update Android System WebView and Chrome in Google Play, then reopen it.

## Optional Galaxy Watch install using the phone

Watches running Tizen cannot install Android APKs. The steps below use a free terminal on the phone as the ADB host. They apply to a paired Wear OS watch that offers **Wireless debugging → Pair new device**. Menu names vary by watch software. A work-managed phone or network may restrict sideloading.

1. Install **Termux** from its official F-Droid listing on the phone. In Termux, run the commands below and allow access to shared files when prompted. Move or copy the extracted watch APK in My Files to **Downloads** and rename the copy to `strategic-fitness-watch.apk`. [Termux](https://f-droid.org/packages/com.termux/) · [Termux Android tools package](https://github.com/termux/termux-packages/tree/master/packages/android-tools)

   ```sh
   pkg update
   pkg install android-tools
   termux-setup-storage
   ```

2. Put the phone and watch on the same trusted Wi-Fi. On the watch open **Settings → About watch → Software information**, then tap **Software version** until developer mode is enabled. Open **Developer options**, enable **ADB debugging** if shown, then enable **Wireless debugging**.
3. On the watch, tap **Pair new device**. In Termux enter `adb pair IP:PAIR_PORT`, replacing both placeholders with the address and pairing port displayed there. Enter the pairing code when asked. Return to the main **Wireless debugging** screen and read its **IP address & port**. The connection port usually differs from the pairing port. [Wear OS wireless debugging](https://developer.android.com/training/wearables/get-started/debug-wifi)
4. Run the following in Termux using the **connection** port. Wait for `Success`, then disconnect and turn wireless debugging and ADB debugging off on the watch.

   ```sh
   adb connect IP:CONNECT_PORT
   adb -s IP:CONNECT_PORT install -r ~/storage/downloads/strategic-fitness-watch.apk
   adb disconnect IP:CONNECT_PORT
   ```

5. Open Strategic Fitness on both devices. On the phone, use **Data → Galaxy Watch** to send a routine. Start or resume a session on the watch. Save a set, complete the workout and transfer it. Open **Receive watch workouts** on the phone and check **Insights**. Reconnect and try again if a session is pending. Keep the watch app installed until the phone shows the workout.

## Samsung Health

On the phone open **Samsung Health → Settings → Health Connect**. Allow Samsung Health to write the metrics you want to read, and to read exercise sessions if you want phone workouts to appear in Samsung Health. In Strategic Fitness open **Recovery → Review permissions**, grant the desired permissions, and tap **Read latest metrics**. Use the readings in a check-in and save it to retain them. Android 14 and later include Health Connect in Settings. On supported Android 9–13 phones, install or update Google's Health Connect provider if requested. Watch measurements must first reach Samsung Health on the phone. [Samsung Health FAQ](https://developer.samsung.com/health/health-connect-faq.html)

## Updating an existing installation

Before updating, open **Data → Save backup file**, choose a private destination, and keep the passphrase. If using the original prototype, export its version 1 backup text and save a private copy as JSON. An in-place Android update requires the same application ID and signing certificate and a compatible version code. Install over the existing app to migrate its data. If Android reports a signature conflict, keep the existing installation until you have verified that you can read its backup. An uninstall removes local data and the device's encryption key. After a deliberate fresh install, use **Merge backup file** or **Open legacy backup** as appropriate. Use the matching watch APK for updates too.
