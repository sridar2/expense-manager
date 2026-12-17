# Handover: Expense Manager Capacitor Authentication Integration

**Last updated:** 2 December 2026\
**Project location (user's machine):** `D:\android\expense-manager-app`

## 1. Objective

Integrate device-level app authentication into the user's existing
Capacitor-based Expense Manager app without recreating the Capacitor
project or replacing the existing Android application.

Requested security features:

-   Fingerprint/biometric authentication on app entry.
-   PIN fallback if biometrics are unavailable, cancelled, or fail.
-   PIN length configurable as 4 or 6 digits.
-   Configurable background lock timeout; default 5 minutes.
-   Enable/disable app authentication in Settings.
-   Set, change, and reset PIN in Settings.
-   Store PIN verification material securely using Android
    Keystore-backed storage.
-   Preserve the existing Google Apps Script API-key authentication and
    expense tracker functionality.

## 2. Existing project facts

The user confirmed the following local project structure:

``` text
D:\android\expense-manager-app\
├── android\
├── node_modules\
├── www\
│   └── index.html
├── capacitor.config.json
├── package.json
└── package-lock.json
```

The existing app is a single HTML file at `www/index.html`
(approximately 195 KB when last inspected). It contains inline
JavaScript and starts the app through `window.startExpenseApp()`. The
existing Settings menu is identified by `gearMenu`.

Existing Android configuration observed in the uploaded project:

  Setting           Value
  ----------------- -----------------------------------------------------
  Application ID    `com.trackerit.expenses`
  App name          `Expenses`
  Capacitor         8.x
  Web directory     `www`
  Android project   Already exists
  Android backup    Previously observed as enabled (`allowBackup=true`)

Preserve the existing Android project, application ID, app name, signing
configuration, Gradle configuration, and existing data/backend
integration. Do not run `npx cap add android`.

The user has also said their Google Apps Script backend already
validates the API key through `auth_(key)`. Do not replace or weaken
this. Device PIN/biometric lock is separate from backend API-key
authorization.

## 3. Dependency and toolchain status

The user has Node.js 22+ and npm.

Dependencies installed and verified:

``` json
{
  "dependencies": {
    "@aparajita/capacitor-biometric-auth": "^10.0.0",
    "@capacitor/android": "^8.6.3",
    "@capacitor/cli": "^8.6.3",
    "@capacitor/core": "^8.6.3",
    "capacitor-secure-storage-plugin": "^0.13.0"
  },
  "devDependencies": {
    "esbuild": "^0.28.2"
  },
  "allowScripts": {
    "esbuild@0.28.2": true
  },
  "overrides": {
    "cross-spawn": "7.1.0"
  }
}
```

The project uses `"type": "commonjs"`. Keep that unless there is a
compelling reason to change it; build scripts can use `.mjs`.

Verified commands/results:

-   `npx esbuild --version` → `0.28.2`
-   `npm list @capacitor/core @capacitor/android @aparajita/capacitor-biometric-auth capacitor-secure-storage-plugin`
    showed all resolving to Capacitor `8.6.3`, biometric plugin
    `10.0.0`, secure storage plugin `0.13.0`.
-   Initial `npm audit` found `cross-spawn@7.0.6` under
    `@capacitor/cli@8.6.3` → `@ionic/utils-subprocess@3.0.1`.
-   Added npm override: `"overrides": {"cross-spawn":"7.1.0"}`.
-   Latest `npm audit` result: **found 0 vulnerabilities**.
-   `esbuild` install script was approved with
    `npm install-scripts approve esbuild`; esbuild CLI now works.

Do not blindly run `npm audit fix`; current audit is clean.

## 4. Integration architecture

Integrate into the existing project in place. Avoid replacing the user's
`www/index.html` with a different application or requiring a new
Capacitor project.

Recommended security source layout:

``` text
www/
├── index.html
└── js/
    ├── security/
    │   ├── secure-store.js
    │   ├── pin.js
    │   ├── biometric.js
    │   └── auth.js
    └── settings/
        └── security-settings.js
```

If using ES modules and native Capacitor plugin imports, bundle them
with esbuild into a browser-loadable output under `www/`. Make sure the
output format and bootstrap loading strategy are compatible with the
existing classic inline scripts and shared lexical scope. Do not blindly
extract the existing large HTML script into independent ES modules
because it may rely on shared lexical variables.

A safe design is an authentication bootstrap that runs before existing
app initialization. When authentication is enabled, it should prevent
the app from becoming interactive until authentication succeeds. After
success, continue the original initialization sequence (connection setup
and `window.startExpenseApp()` or the actual existing startup flow after
inspecting the latest HTML).

The app should fail closed if authentication is enabled but its required
secure PIN record is missing or corrupt. Do not silently disable the
lock.

Suggested PIN implementation: - 4- or 6-digit numeric PIN. -
PBKDF2-SHA256 with random salt and a suitably high iteration count
(e.g. 310,000) for PIN verification. - Progressive lockout after
repeated failed attempts. - Never store the PIN itself in plaintext. -
Store verifier and settings using secure storage backed by Android
Keystore. - Browser localStorage may be used only as a development
fallback, clearly separated from native production storage.

Biometric implementation: - Use `@aparajita/capacitor-biometric-auth`
10.x APIs compatible with Capacitor 8. - Use
`capacitor-secure-storage-plugin` 0.13.x. - Prefer biometric prompt;
offer PIN fallback when cancelled, unavailable, or unsuccessful. - Do
not claim the system guarantees fingerprint specifically; Android may
offer another enrolled strong biometric depending on device
configuration. - Verify the exact installed plugin API and typings
before implementing calls.

Background lock: - Default timeout 5 minutes. - Allow user
configuration, including immediate lock and Never if desired. - Track
background time using visibility/app lifecycle events. - Lock after
elapsed configured timeout. - Cold start should require authentication
whenever the feature is enabled, even if timeout is Never. - Consider
process death, app task removal, device reboot, and Android lifecycle
transitions.

Settings: - Add "Security & Privacy" to the existing Settings menu
(`gearMenu`) without disrupting existing entries. - Enable/disable
authentication. - Biometric preference. - PIN length 4/6. -
Set/change/reset PIN. - Timeout selection. - Require identity
verification before disabling authentication or changing PIN. - Explain
that if the PIN is forgotten and biometrics cannot authenticate, there
is no server-side recovery unless one is deliberately designed. Avoid a
reset path that silently bypasses security.

Android backup: - Review `android:allowBackup`. If encrypted
secure-storage preferences cannot be restored without the original
Keystore key, consider setting `android:allowBackup="false"` and
checking Android 12+ data-extraction rules as appropriate. - Do not edit
the user's manifest until inspecting the exact current manifest and
explaining the effect. - Preserve signing/Gradle setup.

## 5. Important current limitation

Although the conversation previously discussed and inspected an uploaded
`expense-manager-app.zip`, the actual ZIP file contents are **not
currently available in the working environment**. A recent attempt to
retrieve the conversation upload did not return a file. Therefore no
actual source patch has yet been generated or applied.

The user was asked to reattach `expense-manager-app.zip` so the
integration can be made against the real HTML and Android project.

Do not claim the integration is complete. Do not fabricate a modified
project ZIP or sandbox download path.

## 6. Next steps

1.  Ask the user to reattach `expense-manager-app.zip` (or at minimum
    `www/index.html`, `capacitor.config.json`, and Android
    manifest/build files if archive upload is difficult).
2.  Inspect the actual `www/index.html`:
    -   Find all `<script>` blocks and their order.
    -   Identify connection setup and app startup sequence.
    -   Inspect Settings menu and DOM/CSS conventions.
    -   Identify whether `window.startExpenseApp()` is called inline or
        from another script.
3.  Inspect exact `capacitor.config.json`, `AndroidManifest.xml`, Gradle
    files, and signing configuration. Do not expose secrets; advise user
    to remove keystores/password files and API keys from archives if
    present.
4.  Create a minimal patch to the existing project. Preserve the
    existing expense tracker HTML and behavior.
5.  Add/update only necessary `package.json` scripts and build
    configuration. Do not change `"type": "commonjs"` unless needed.
6.  Build and validate:
    -   `npm install`
    -   run the new web build script
    -   verify generated bundle and source maps policy
    -   `npx cap sync android`
    -   Android Studio/Gradle build
7.  Provide a patched ZIP and precise PowerShell commands once the files
    have actually been generated and verified.
8.  Test on a physical Android device.

## 7. Suggested physical-device test checklist

-   [ ] Authentication disabled: existing app opens normally.
-   [ ] Enable authentication and create a 4-digit PIN.
-   [ ] Repeat with 6-digit PIN.
-   [ ] Fingerprint success unlocks the app.
-   [ ] Cancel biometric prompt and enter PIN.
-   [ ] Biometric unavailable/no enrollment: PIN fallback works.
-   [ ] Incorrect PIN is rejected.
-   [ ] Progressive lockout works after repeated failures.
-   [ ] Background for less than configured timeout: app remains
    unlocked as specified.
-   [ ] Background beyond 5 minutes: app locks.
-   [ ] Immediate timeout works.
-   [ ] Never timeout behaves as specified, while cold start still
    locks.
-   [ ] Change PIN requires verification and new PIN works.
-   [ ] Disable authentication requires verification.
-   [ ] App restart/process death behaves correctly.
-   [ ] Existing connection setup and Apps Script API-key authentication
    still work.
-   [ ] Expense add/edit/delete, store mode, offline queue, reports,
    categories, payment methods, events, history, and export continue to
    work.
-   [ ] Android backup/restore behavior is understood and tested if
    backup settings are changed.

## 8. User-facing guidance

The user already has a Capacitor Android project and does not need: -
`npx cap add android` - a new Capacitor project - a replacement
application ID - a new signing key merely to integrate the
authentication modules.

Likely final integration commands (only after project patch and scripts
are prepared):

``` powershell
npm install
npm run build
npx cap sync android
npx cap open android
```

Exact commands depend on the actual patched project scripts. Do not tell
the user to run `npm run build` until that script exists in their
`package.json`.

------------------------------------------------------------------------

**Handover status:** Dependency preparation complete; audit clean;
source integration pending receipt/access to the actual project archive.
