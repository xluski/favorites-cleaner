# Favorites cleaner

An app that opens TikTok in a built-in browser, loads all your favorited videos into a grid, and lets you select many and unfavorite them in one go.

You log in on the real TikTok page inside the app, so the app never sees your password.

## Run it (needs a computer once)

1. Install Node.js from nodejs.org.
2. In this folder, run:
   ```
   npm install
   npx expo install --fix
   npx expo start
   ```
3. Install **Expo Go** on your phone (App Store or Play Store).
4. Scan the QR code the terminal shows (iPhone: use the Camera app; Android: scan inside Expo Go).

## Use it

1. Log in to TikTok in the app.
2. Go to your profile and open the **Favorites** tab.
3. Tap **Load my favorites**. It scrolls the page and collects everything.
4. Select videos, pick a speed, tap **Remove**, and confirm.

## Notes

- Removal opens each video and taps its favorite button, one at a time, with random pauses. Safe is slowest. Fast is more likely to get rate-limited.
- It only taps the button when the video is currently favorited, so it won't re-add anything.
- If TikTok changes its page layout, loading or removal can fail. The app shows the last issue it hit, which tells you what to fix in `COLLECT_JS` or `CLICK_JS` at the top of `App.js`.
- Test on 2 or 3 videos before running a big batch.

## Install on your phone without Expo Go (later)

- Android: build an APK with `npx eas build -p android --profile preview`.
- iPhone: needs a paid Apple developer account, or sideloading with AltStore.

## Build an IPA with GitHub (no Mac needed)

1. Put this folder in a new GitHub repo (public repos get free build minutes).
2. Go to the **Actions** tab, pick **Build unsigned IPA**, and tap **Run workflow**.
3. When it finishes, download `FavoritesCleaner.ipa` from the run's **Artifacts**.
4. The IPA is unsigned, so it has to be signed when you install it. Use Sideloadly or AltStore with your Apple ID (needs a computer, re-sign every 7 days), or a signing app like ESign or Feather on the phone (needs a developer certificate).
