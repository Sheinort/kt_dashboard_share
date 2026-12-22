# Static browser preview

The project can generate a static browser preview in a new output directory. The output contains the dashboard preview and calculator page, with relative asset paths suitable for a repository subpath. It is generated output and is not the desktop application source.

The calculator runs locally in the browser using the Rust/WASM engine. This static preview does **not** include desktop SQLite: match history, saved calculator profiles, workspace recovery, and persistent settings are unavailable. Calculator edits and browser-preview settings last only for the current page session. The preview cannot access or modify the desktop application's database.

The calculator page includes a web app manifest, but no offline cache. Installation does not provide offline support; an internet connection is still needed to load the application. Physical mobile browser chrome, keyboard behavior, and installation flows vary by browser and require device-specific testing.

Generated output should be treated as disposable build output, not application source. Keep personal databases, settings files, and any build report containing local paths out of static output.
