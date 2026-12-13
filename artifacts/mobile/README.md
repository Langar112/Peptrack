# PeptidePro mobile app

## Adding dependencies

Use Expo's version resolver when adding dependencies to this workspace. This
keeps Expo and React Native packages aligned with the SDK version used by the
app.

From the repository root, run:

```bash
pnpm --filter @workspace/mobile run add-dep -- expo-camera
```

The `add-dep` script wraps `expo install`, so replace `expo-camera` with the
package you need. Do not use `pnpm add` for Expo-ecosystem dependencies;
installing those packages directly can select versions that are incompatible
with the app's Expo SDK. Use `pnpm add` only for packages that are not part of
the Expo or React Native ecosystem.

## Tracking prototype (iOS / web preview)

Metro resolves `components/HomeScreen.android.tsx` on Android, retaining
the original calculator source. The default home screen is a personal
tracking dashboard for iOS and web. The iOS/web home route does not import
the calculator implementation. Shared cycle, calendar, detail and settings
screens omit calculator controls on iOS/web; reminders use neutral text.
The existing backend remains compatible with Android. Tracking saves omit
legacy calculation fields; the existing server uses zero sentinels for new
records, and legacy data may remain on the server. Review schema and API
minimization before release.

### Try locally

Use a **development** API and database, not production records. Install
dependencies with `pnpm install --frozen-lockfile` from the root, and set
EXPO_PUBLIC_DOMAIN to a reachable HTTPS API hostname (no scheme or slash).
From `artifacts/mobile`, run `pnpm exec expo start --web` for the preview,
`pnpm exec expo start --ios` for the iOS simulator, or
`pnpm exec expo start --android` for the original Android calculator.

Run `pnpm --filter @workspace/mobile run test`, then
`pnpm --filter @workspace/mobile run typecheck` and native exports.

### Release gate

Verify native bundle contents/deep links, device operation, session security,
timezones/DST, notification renewal and caps, data deletion, and legacy
records. Use finalized public HTTPS links in EXPO_PUBLIC_PRIVACY_POLICY_URL
and EXPO_PUBLIC_TERMS_URL. In-app fallback is a prototype notice, not a
published legal policy. Verify production backend, bundle identifiers,
signing, SDK/target requirements, store declarations and listing. Android
production builds are AAB; preview remains APK. Android calculator is
retained for development, not approved for distribution.
