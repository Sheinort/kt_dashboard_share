# Settings and themes

## Settings behavior

The Dashboard and Calculator open Settings as an in-page modal. The Dashboard and wide Calculator use fixed bottom-right controls; Calculator compact navigation (≤1179px) portals Settings and Help into actual slots in its top toolbar, while retaining their separate React roots. Settings dialog code is prepared in the background after the deferred Settings runtime mounts. The prepared component renders directly on click without introducing a new React lazy/Suspense boundary. Early clicks expose preparation status; preparation failures offer Retry. Settings sits immediately to the left of Help, with a shared button height and an 8px gap. In compact Calculator navigation the toolbar reserves the shared top row; elsewhere the fixed launchers do not reserve application layout space. Narrow windows keep Settings beside Help and show its icon without the text label. The dialog uses the same muted border tokens as ordinary app controls, not the browser's default dialog border. Changes are saved immediately. The two executable variants share the same settings file and theme folder, and native file notifications propagate changes to already-running app processes. A changed theme is applied in each WebView and updates its native window background; the operating system titlebar is not themed.

Settings uses the supplied cog icon. The close control uses a centered SVG mask;
modifier selects use inset app chevrons rather than edge-aligned native arrows.
Brighter gesture and shortcut instructions precede their controls. The Settings
launcher has no hover text or drop shadow, matching Help's resting appearance. Closing after pointer interaction restores focus
without a latched outline/highlight; keyboard interaction retains visible focus
feedback.

Once settings have loaded, background file/focus refreshes keep current controls
and theme options mounted. Refresh failures show a visible retry notice without
replacing the last loaded values. Reads and writes preserve local revision
ownership, including snapshots started while a write was pending. Theme palette
and native-background application are deduplicated independently of shortcut
exposure; unchanged palettes do not reapply the theme. Save and theme
application errors remain independently retryable, so a completed disk write
cannot hide a native-theme failure.

The current defaults are:

- Theme: **Dark**. Fresh installs start here; if a saved theme ID is no longer available, it falls back to Dark and saves that choice.
- Legacy calculator layout metadata: **Desktop**. Existing saved values `desktop` and `mobile` remain valid for compatibility, but the current application ignores this field.
- Calculator special-rule presentation: **List**.
- Calculator increase/decrease buttons: **automatic** until changed: on at viewport widths ≤459px, off above that width. The switch saves an explicit on/off choice that applies at every width.
- Dashboard shortcuts: **Ctrl+N** for Add match and **Ctrl+R** for Toggle calculator. Both work while history search or team filter has focus. Ctrl+R requests the existing calculator close/save flow when visible, or shows/opens it when hidden/closed; a minimized calculator is restored. The embedded calculator also handles the current configured toggle binding after focus moves there. Its own New tab binding takes precedence if a user assigns the same chord in both contexts. Standalone calculator does not inherit the dashboard toggle shortcut. Browser preview retains open-in-new-tab behavior because its isolated `noopener` tab has no safe close handle.
- Calculator shortcut: **Ctrl+N** for New calculator tab.
- Modifier gestures: **Ctrl** increases and **Alt** decreases values with click or middle-click. Standard control/navigation behavior is unchanged.

The saved `layoutMode` field is retained for compatibility with existing settings files. Both `desktop` and `mobile` values remain valid; loading settings does not normalize or rewrite the field, and later changes to other preferences preserve its value. The field is no longer exposed as a setting and has no effect on the calculator, which always uses its ordinary responsive layout; it does not activate a separate mobile stylesheet. Current breakpoints, container/scroll/popup ownership, and verification limits are documented in [Calculator UI layout ownership](./calculator-ui-layout.md). The **List/buttons** special-rule preference is available in Calculator Settings, saved immediately, and synchronized between calculator windows and app variants. Within a WebView, the calculator and deferred SettingsProvider are separate React roots; the provider publishes this preference through a small in-memory `useSyncExternalStore` bridge so rule controls react to the authoritative optimistic settings revision without moving the provider into the calculator's critical root or adding persistence. It explicitly controls the presentation at every size: List retains the searchable grouped dropdown; Buttons shows applicable supported rules directly as grouped, text-only state buttons. Dedicated controls remain separate and are not duplicated. Lethal remains in the Core group as one 3+–6+ threshold field, with 6+ as its normal default; prior Lethal selections retain their calculation meaning. Saved unsupported, inapplicable, and unknown rule selections are kept visible with a removal action instead of being silently discarded. The **Add increase/decrease buttons** switch controls the A, WS, both DMG values, MW, W and S steppers across Shoot and Fight. Existing settings files without the field use the automatic narrow-layout default; an explicit choice is shared between calculator windows and app variants. The calculator receives the preference through a small in-memory cross-root subscription, not a second persistence layer. The symbols overlay the value-box edges; when enabled, compact rows reallocate some spare control width for clearer spacing without moving controls to different rows. Browser preview retains the choice only for its page session. Shortcuts are configurable per action. Conflicts are rejected within common controls or within the Dashboard context; the Dashboard and Calculator contexts may reuse the same chord. Restore Defaults affects shortcuts. The wide paired-form layout centers at 574.27px and expands when the actual `calculator-attack-inputs` container reaches its 1140px fit threshold; layout details are in [Calculator UI layout ownership](./calculator-ui-layout.md).

In browser preview, settings last only for the current page session and only the built-in Dark, Light, and Kill Team Orange themes are available. Browser preview does not write settings to localStorage or provide desktop persistence.

## Built-in Light theme

Light uses an explicit semantic mapping of the same 194 palette keys as Dark,
not automatic RGB inversion. It combines near-white page/native backgrounds,
white controls, charcoal text, readable muted labels, blue selection/focus,
distinct Shoot/Fight accents and restrained teal result fills. The calculator
canvas wash is light rather than a retained translucent dark overlay; result
label shadows and health-bar glows are reduced for light surfaces. The supplied
Dark palette and user-authored theme files are not transformed. Red controls use
the page-color foreground so Help Close and the Settings error badge remain
readable in all built-in themes.

## Built-in Kill Team Orange theme

Kill Team Orange is inspired by the supplied Kill Team reference image: nearly black,
neutral page and panel surfaces, white and soft-gray copy, and vivid orange interactive
emphasis (`#ff780f` with lighter orange variants). Win/draw/loss and error states remain
visually differentiated, with semantic greens, reds, and ambers retained alongside the
orange accent. The existing Dark theme remains the fresh-install default; choosing Kill Team Orange is saved
as the `kill-team-orange` theme ID and shared through the existing settings mechanism.

Theme preview swatches keep their six-color contract and are ordered approximately by
screen coverage: Dashboard canvas, Calculator canvas, card/panel surface, control surface,
primary text, then the relatively sparse accent color. The preview order is semantic and
fixed for built-in and custom themes; it is not an alphabetical sort or a claim that every
color token is shown.

## Shared settings and custom theme folder

The native app stores UI settings alongside the existing shared configuration, without replacing its analytics preferences:

- Windows: `%APPDATA%\com.georg.killteam-match-history\config.json`
- macOS: `~/Library/Application Support/com.georg.killteam-match-history/config.json`
- Linux: `$XDG_CONFIG_HOME/com.georg.killteam-match-history/config.json`, or `~/.config/com.georg.killteam-match-history/config.json` when `XDG_CONFIG_HOME` is unset.

User themes go in the sibling `themes` directory. The app creates `_template.json` there on first theme lookup. Copy it to a new `.json` file, edit the palette and name, and restart the app to discover it. The template is excluded from the picker. There is intentionally no Open themes folder control in Settings. A selected user theme applies immediately, and the preference synchronizes to all running windows/processes.

For example, copy `_template.json` to `ocean.json`, then change its `name` and values in `colors`. The file format is:

```json
{
  "name": "Ocean",
  "colors": {
    "--c0": "transparent",
    "--c1": "#6687a3",
    "--ui-text": "#eef0f2",
    "--native-dashboard": "#151719",
    "--native-calculator": "#080d11"
  }
}
```

The example is abbreviated: a usable theme must contain **every** color variable in the generated template, with no missing or extra keys. Values must be CSS colors (for example hex, `rgb()`, `rgba()`, `hsl()`, or `hsla()`); `var()` references are not accepted. The template contains 194 variables in the current palette, including native backgrounds. Preserve the CSS variable names exactly. Built-in theme IDs/names (Dark, Light, and Kill Team Orange) are reserved; custom themes with a matching name are excluded from the picker. The file name must start with an ASCII letter or digit and contain only letters, digits, `_`, or `-` (up to 64 characters before `.json`). Theme names are unique without regard to case and may be up to 48 characters.

Malformed, incomplete, duplicate-name, and invalid-color themes are silently excluded from the picker. The user theme directory is discovered on app start; existing files are re-read when settings reload. The browser preview intentionally does not load this directory.

The native `--engine-test-profile` QA launch uses a separate settings namespace, so tests do not alter production preferences or themes. Production Dashboard and standalone Calculator variants share the production namespace.
