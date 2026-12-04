# Support plan (Part 1: messaging + push notifications)

## Decisions (owner, 2026-11-26)

- Users confirm with a "Send to a specialist" button when the AI cannot answer.
- Users can also start a message from the Support tab.
- Back-and-forth threads per request.
- Curators' Support tab is an inbox of all users' requests (curators do not send requests).
- All allowlisted curators see every request, get push alerts, and can reply.
- Users get a push when a curator replies.
- Only curators close a request; a new user message reopens it.
- Curator push shows a preview (first ~100 characters); user push has no message content.
- Closed conversations are deleted after 1 calendar month without activity (owner's
  choice). The server runs the cleanup at startup and every 6 hours; no separate scheduler.
  The app's closed-thread note tells users and curators about the deletion.

## Push (checked against Expo docs for SDK 58, 2026-11-26)

- `expo-notifications`; push does not work in Expo Go on Android, so it needs an EAS build.
- Android uses Firebase Cloud Messaging: `google-services.json` in `mobile/` (safe to
  commit) and an FCM V1 service-account key uploaded to EAS (secret, never committed).
- The server sends to `https://exp.host/--/api/v2/push/send` in batches of up to 100 and
  removes tokens reported as `DeviceNotRegistered`. Delivery receipts are not checked yet.

## Statuses

`waiting` (last message from the user), `answered` (last message from a curator),
`closed` (curator closed it; a user message reopens it as `waiting`).

## Approved files

Server: `schema.sql`, `support.js` (new), `push.js` (new), `database.js`, `index.js`,
`test/support.test.js` (new), `test/push.test.js` (new), `SETUP.md`.

App: `package.json` + lock (`npx expo install expo-notifications`), `app.json`,
`google-services.json` (provided by the owner), `lib/notifications.ts` (new),
`lib/support.ts` (new), `app/(tabs)/support.tsx`, `app/support/[id].tsx` (new),
`app/(tabs)/index.tsx`, `app/_layout.tsx`, `lib/auth.ts`, `lib/translations.ts`.

Plan: `prompts/support-plan.md`.
