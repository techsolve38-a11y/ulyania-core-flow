# Make Ulyania installable on mobile (manifest-only PWA)

Add the minimum needed for iPhone and Android users to install the app to their home screen — no service worker, no offline cache, no preview-breaking complications.

## What changes

1. **`public/manifest.webmanifest`** (new)
   - `name`: "Ulyania Investments"
   - `short_name`: "Ulyania"
   - `start_url`: "/"
   - `display`: "standalone"
   - `background_color` + `theme_color`: deep blue from the design system
   - `icons`: 192x192 and 512x512 (maskable + any)

2. **`public/icon-192.png`, `public/icon-512.png`, `public/apple-touch-icon.png`** (new)
   - Generate Ulyania brand icons (deep blue background, white "U" / building mark consistent with the existing Sidebar/Header logo)

3. **`index.html`** (edit)
   - Add `<link rel="manifest" href="/manifest.webmanifest">`
   - Add `<meta name="theme-color" content="...">`
   - Add `<link rel="apple-touch-icon" href="/apple-touch-icon.png">`
   - Add `<meta name="apple-mobile-web-app-capable" content="yes">`
   - Add `<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">`
   - Update `<title>` and description to Ulyania-specific copy

## Out of scope

- No `vite-plugin-pwa`, no service worker, no offline cache (avoids preview/stale-cache issues)
- No install prompt UI (browsers show their own "Add to Home Screen" affordance)
- No native Capacitor wrapping (separate effort if you later want App Store / Play Store)

## How users install after this ships

- **iPhone (Safari)**: Share → Add to Home Screen
- **Android (Chrome)**: Menu → Install app / Add to Home Screen

The installed app launches full-screen without browser chrome and uses the Ulyania icon.
