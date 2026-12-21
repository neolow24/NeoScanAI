# Localization browser checks

Start a disposable local static server from the repository root:
```sh
python -m http.server 8765 --bind 127.0.0.1
```
With Playwright and Chromium installed, run:
```sh
node tests/browser/i18n.cjs
```
Optional: set CHROMIUM_PATH to an installed browser executable, and NEOSCAN_TEST_URL to a localhost test server.

The browser test blocks all external requests (including Supabase) and stubs only the external icon renderer. It checks live changes, retained editor/defense input values, original user text, persistence, and exam mode dimensions. Use a disposable staging environment for authenticated workflows and a real-browser visual review of all three locales on desktop/mobile before release.

The standard dependency-free suite also includes tests/i18n.cjs.
