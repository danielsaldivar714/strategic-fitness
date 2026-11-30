# Personal records and plan exchange

## Back up or sync two phones

In **Data**, enter a passphrase of 12–256 characters and select **Save backup file**. Pick private device storage, a removable drive or a provider you already use. The system file picker controls the destination. The encrypted `.sfb` includes the workout plans, scheduled frequency, finished sessions, active workout and wellness logs. Save the passphrase separately. Device unlock and Samsung Health credentials cannot recover it.

To sync, move the file privately to the other phone, enter the same passphrase and choose **Merge backup file**. Review the preview before confirming. Repeat in the other direction if both phones have edits. Distinct workouts and missing sets are added. When a logged set or wellness measurement conflicts, the receiving phone keeps its value. A completed session supersedes its unfinished copy. A fresh installation adopts the incoming plans and schedule. An installation with existing data keeps its local plans and frequency. Two unrelated unfinished sessions must be resolved before merging. A provider may require connectivity or an account. Local file transfer is free and works offline.

The original prototype's version 1 JSON can be opened under **Earlier app backups**, including its earlier history-only exports. An in-place upgrade reads its original on-device WebView storage. The migration checks that the encrypted state can be read back before removing the old keys. It preserves historical measurements that were accepted by the prototype, including fractional reps, within numerical bounds needed for analytics.

If a damaged prototype record or a large history prevents migration, the startup screen offers to save a recovery file. Choose a private destination. This readable JSON contains the original workout and wellness entries. The app reads the saved file back and checks its SHA-256 digest before offering to continue. Confirming imports compatible records that fit, verifies the encrypted database and removes the original plaintext entries. Keep the recovery file. A private copy can be repaired and opened under **Earlier app backups**. Its `entries` object holds the original JSON strings for `history`, `active` and `wellness`, where present. A newer or unreadable encrypted database stays protected from this prototype recovery action.

## Exchange a plan with ChatGPT

1. In **Data → ChatGPT plan exchange**, select **Export workout history** and save the JSON privately. This is a readable export of completed workouts, plans and units. Wellness check-ins are kept in the encrypted backup. Review what the JSON contains before sharing it.
2. If you choose to use ChatGPT, provide the export, or a copy with the history removed, and describe the change you want. For example, ask it to preserve the A/B/C/B2 rotation, substitute the equipment available to you, keep each workout within 60 minutes, and return the updated version 1 plan template as plain JSON. The app itself makes no OpenAI request.
3. Save the returned JSON to a file, or copy the JSON without Markdown fences. Open **Open updated plan file** or **Paste a plan update**. Review the change and confirm between workouts. Logged sessions retain snapshots of their original exercises and equipment.

A plan update has `format` set to `strategic-fitness-plan`, `version` set to `1`, and a `plans` object with all four named routines. Start from the full template in the export. Each routine contains exercises with `name`, `sets`, `minReps`, `maxReps`, `instructions`, `alternatives` (a list of names) and `group`. Imported plans must fit the time budget, including warm-up, cool-down, lifting, rest and station changes. The live timer still enforces the elapsed-time limit.

## Storage and transfer boundaries

The phone uses AES-256-GCM with a non-exportable Keystore key and a revision-checked SQLite transaction. The portable file uses an independent salt and nonce and derives its encryption key from the passphrase with PBKDF2-HMAC-SHA256. At 600,000 iterations, opening a backup can take several seconds on an older Galaxy. Workouts and check-ins are size-limited to an 8 MiB serialized database. Keep private backups before a device replacement.

The Wearable Data Layer is provided by Google Play services and may choose a network route when Bluetooth is unavailable. Health Connect mediates exchange with other apps according to Android permissions. Revoke permissions in Health Connect settings. Files exported through the picker remain under the control of the chosen destination. [Wearable Data Layer](https://developer.android.com/training/wearables/data/overview)
