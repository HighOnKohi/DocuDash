This is an Expo/React Native mobile application. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json`.
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch https://docs.expo.dev/llms.txt — an index of all Expo docs with corrections to common LLM misconceptions. Follow its links to the specific page you need; never answer from memory.

## Commands

Use `bunx` instead of `npx` if the project uses bun (`bun.lock` present).

```bash
npx expo install <package>  # ALWAYS use instead of npm/yarn/pnpm/bun add — resolves SDK-compatible versions
npx expo start              # start the dev server
npx expo lint               # lint
npx tsc --noEmit            # typecheck
npx expo-doctor             # diagnose dependency and config issues
npx expo install --fix      # fix incompatible package versions
```

Run lint and typecheck before declaring any task done.

## Navigation & Routing

- Use **Expo Router** for all navigation. Routes live in the root-level `app/` directory (DocuDash does not use `src/`) — every file there is a screen, `_layout.tsx` files define navigators. Keep non-route code (components, services, types) outside `app/`.
- Root navigation (`app/_layout.tsx`) uses `<Stack.Protected>` guards across `(auth)`, `complete-profile`, `(resident)`, `(admin)`, and `(manager)`, plus standalone `auth-callback.tsx` and `reset-password.tsx`.
- DocuDash 4-layer boundary: `app/`, `components/`, and `contexts/` never import `@supabase/supabase-js` or `api/` — all client data access goes through `services/`. Server-only code lives in `api/` (Vercel Serverless Functions) and database SQL lives in `supabase/migrations/`; both are blocked from the Metro bundle via `metro.config.js`. See `PROJECT.md` and `docs/ARCHITECTURE.md`.
- Import `Link`, `router`, and `useLocalSearchParams` from `expo-router`.
- Docs: https://docs.expo.dev/router/introduction.md

## UI, Styling & React 19 Compiler Conventions

- **React 19 Compiler (`reactCompiler: true`) & ESLint (`eslint-config-expo`):** Never define JSX components inline inside another component's render body, and never call `setState` synchronously inside a `useEffect` body.
- **Adaptive Theme (`ThemeContext`):** Supports Light, Dark, and System themes using Royal Blue (`#01227F` light / `#3B6AE6` dark) and Amber-Gold (`#FBC128`) tokens (`constants/theme.ts`, `tailwind.config.js`). Wrap every React Native `<Modal>` overlay container in `style={themeVars}` from `useTheme()` so CSS variables resolve inside portals.
- **Glass & Blur Surfaces:** Always use `<GlassSurface>` (`components/GlassSurface.tsx` — `expo-glass-effect` on native, translucent frosted CSS on web) for blur/glass UI. Never apply raw Tailwind `backdrop-blur-*` classes in shared/native views.
- **Responsive Mobile vs Desktop (`DESKTOP_BREAKPOINT = 1024`):** Preserve mobile/app layouts and `<FloatingPillNavBar />` below `1024px`; use `<DesktopAuthShell>`, frosted desktop sidebars, and balanced multi-column layouts at `>= 1024px`.
- **Icons & Media:** Use `@expo/vector-icons/MaterialIcons` only — no emojis in UI strings. Pass explicit numeric `style={{ width, height }}` on static `<Image>` elements.
- **Privacy & Security:** Never expose personal or admin emails in UI copy, client code, or public docs. Never commit `.env*` or `credentials/*` files.

## Building & Signing Android APKs

- Use EAS (`npx eas-cli@latest build|submit|update`) for cloud builds, or use `npm run android:release` (`node scripts/sign-apk.mjs`, pass `--prebuild` after `app.json` or native plugin changes) for local permanently signed release APKs (`credentials/` is gitignored and `scripts/sign-apk.mjs` auto-selects an Android-compatible JDK 17–21).
- Never hand-edit generated native code inside `android/` or `ios/` — configure native behavior in `app.json` and `plugins/` so Continuous Native Generation (`npx expo prebuild --clean`) preserves it.
- Docs: https://docs.expo.dev/eas/index.md

## Rules

- Keep non-route code out of `app/`, and never import server-only `api/` modules from client code.
- Expo Go only includes its bundled native modules. After adding a library with native code (such as `expo-camera`, `expo-notifications`, `expo-glass-effect`, `expo-web-browser`), use a development or release build (`npx expo run:android|ios`, `npm run android:release`, or `eas build --profile development`).
- Prefer recommended Expo modules over third-party libraries, and run `npx tsc --noEmit` and `npx expo lint` before declaring any task done. Docs: https://docs.expo.dev/versions/latest/index.md
