# TableFlow Mobile

Expo-based Android-first mobile app for TableFlow.

## Repository

This is a separate git repository for the mobile client.

## Current Direction

- Android-first via Expo
- Offline-first local snapshot storage
- Local sync queue for actions taken without internet
- Sync replay when connectivity returns

## Current MVP

- Login
- Offline snapshot load
- Manual sync
- Offline takeaway order capture
- Local queued action storage
- Orders snapshot view

## Setup

```bash
cp .env.example .env
npm install
npm run dev
```

## Notes

- The app is built to keep working with poor connectivity.
- Actions are queued locally and replayed to the API when sync runs.
- This is the initial mobile foundation, not the final production mobile feature set.
