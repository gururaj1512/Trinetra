# Trinetra mobile app

The first version's Expo (React Native) app for pilgrims, admins and medical staff. It keeps its data in Firebase.
It is **not** connected to the new backend yet, and was not part of the web refactor.

## Run it

You need Node.js 22, and Android Studio or Xcode.

```bash
cp .env.example .env    # fill in the values, see ../docs/api-keys.md
npm ci
npx expo prebuild       # creates android/ and ios/
npm run android         # or: npm run ios
```

## Know before you use it

- Some screens call the first version's separate analysis services. Without their addresses in `.env`, those screens cannot work.
- Registration lets people choose the admin role themselves, and Firestore has no access rules in this repository.
  Do not use it with real people's data.

## Checks

`npm run typecheck` and `npm run lint`.
