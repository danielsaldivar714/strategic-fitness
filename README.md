# Strategic Fitness

Strategic Fitness is an offline strength-training app for Android phones with a Wear OS companion. Pick a two- or three-day week, train from one of four routines, log your sets, and review how your strength and training volume change. The phone needs Android 9 or newer. The watch needs Wear OS 3 or newer with Google Play services. A watch and a Samsung Health account are optional for phone workouts.

**Getting started on a Galaxy phone** · [Installation and updates](docs/INSTALL.md) · [Data, backup and plan exchange](docs/DATA.md) · [Engineering and verification](docs/VERIFICATION.md)

## Training

- **Training** recommends A and B2 for a two-session week, or A, B and C when three sessions fit. It accounts for completed sessions, remaining days and recent recovery check-ins. Change the weekly preference or select a routine manually in Exercise plan.
- Each default routine begins with leg press, leg extension, leg curl and calf work. The upper-body blocks preserve the original push, pull and mixed configurations, including shrugs and face pulls. Expand an exercise for instructions, equipment alternatives, targets and progression guidance.
- Start the clock when the session begins, including warm-up. Save each set with the equipment, load in pounds and repetitions actually used. The rest timer fits inside the session deadline. At 60 minutes logging closes. If the phone was asleep, reopening applies the deadline and saves the sets already logged. Restarting the device also closes an active workout and keeps its saved sets because the device timer resets on reboot. On the phone, the recovered duration runs through the last recorded set or rest.
- **Insights** tracks load records and estimated single-repetition maximums by exercise and equipment. Weekly muscle-group sets and load × repetitions, together with eight weeks of volume, make changes visible. A one-rep max estimate uses loaded sets of up to ten repetitions. Bodyweight sets still count toward training frequency and set volume.
- **Recovery** records sleep, fatigue, weight, body-fat percentage, resting pulse, energy intake and protein. Use Health Connect to read supported measures shared by Samsung Health or to share a completed strength workout.

## Devices and data

Train and review history without connectivity. The phone encrypts its SQLite payload with a device-bound Android Keystore key. The watch stores unfinished and queued workouts locally. Paired devices use Google's Wearable Data Layer for workout transfers. Use an encrypted backup and a user-selected file provider to move data between phones. ChatGPT plan exchange uses ordinary JSON files and requires no API key.

Only application source, synthetic tests and build configuration belong in this public repository. Keep personal exports and signing material in private storage.
