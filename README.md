# PepTrack

Peptide cycle tracker for iOS and Android. One Expo (React Native) codebase.
No login and no server: everything is stored on the phone.

## Screens

- **Calendar** (home): month / week / day views. Tap an injection to mark it done or skipped (with injection site + note), or undo. Tap a cycle chip to change its settings. **+ Cycle** adds one.
- **Cycle**: all cycles, with start/end dates, color, what's left in the vial, and the **reorder-by** date. Tap one for details, color, notes, "I started a new vial", pause/resume/archive/delete.
- **Journal**: tabs for General Notes, Dose Changes, Observations, Side Effects and Cycle Changes, plus a filter for each peptide. Every cycle edit writes an automatic dated entry listing what changed (old → new). Color changes are not logged.

## Platform differences

| | iOS | Android |
|---|---|---|
| Dosage / reconstitution calculator | Off | On (Cycle tab → calculator icon; auto-fills volume + units in the cycle form) |

The calculator is off on iOS because App Store Review Guideline 1.4.2 only allows drug dosage calculators from manufacturers, hospitals, universities, insurers, pharmacies or FDA-cleared apps. iOS users type their syringe units in themselves. The switch is `constants/features.ts`.

## Run it

```bash
npm install --legacy-peer-deps
npm start            # scan the QR with Expo Go, or press i / a for a simulator
npm test             # 55 unit tests (schedule, vial math, data layer, calculator)
npm run typecheck
```

Notifications don't work in Expo Go on Android. Use a development build: `npx eas build --profile development`.

## Ship it

```bash
npm i -g eas-cli && eas login
eas build -p android --profile production
eas build -p ios --profile production        # no Mac needed — builds in Expo's cloud
eas submit -p ios / -p android
```

You'll need an Apple Developer account ($99/yr) and a Google Play developer account ($25 one-time).
Store listings need a privacy policy URL. `PRIVACY.md` is a starting point you can host, for example with GitHub Pages.
On Google Play you also need to fill in the **Health apps declaration** in Play Console.

## Code map

```
app/(tabs)/index.tsx     Calendar (home)
app/(tabs)/cycles.tsx    Cycle tab
app/(tabs)/journal.tsx   Journal
app/select-peptide.tsx   Add Cycle step 1: preset list (by category) or Custom
app/add-cycle.tsx        Add / edit cycle
app/cycle/[id].tsx       Cycle detail
app/calculator.tsx       Calculator (Android only)
app/settings.tsx         Theme, reminders, reorder lead time, backup/restore, delete all
constants/peptides.ts    Preset peptide list: names + category only, no doses
services/localDb.ts      On-device data store (replaced the old Express/Postgres server)
services/reminders.ts    Keeps injection + reorder notifications in sync
services/backup.ts       Export / restore JSON backup
lib/schedule.ts          Schedule → injection dates
lib/vialTracking.ts      Vial remaining, run-out and reorder dates
lib/dosageCalc.ts        Reconstitution math
```
