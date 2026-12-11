# Calories

A calorie log built to be fast. Three check-ins a day, saved meals, one-tap usuals, barcode scan and photo logging.

Only the app's code lives in this repo. Your food log, checklist and API key stay on your phone.

## Set up (once, about 5 minutes)

1. **Turn on GitHub Pages.** Repo → Settings → Pages → Source: *Deploy from a branch* → `main` / root → Save.
2. **Install on iPhone.** Open `https://<your-username>.github.io/calorie-counter/` in Safari → Share → **Add to Home Screen**. Only use the Home Screen copy from now on. It keeps its own data.
3. **Turn on check-ins.** In the app: ⚙︎ → Notifications → **Turn on** → Allow → **Copy setup code**.
4. **Give GitHub the code.** Repo → Settings → Secrets and variables → Actions → **New repository secret**. Name `PUSH_CONFIG`, paste, save.
5. **Test it.** Repo → Actions → *Check-in notifications* → Run workflow. A check-in should land on your phone.
6. *(Optional)* For photo logging, add an Anthropic API key under ⚙︎ → Advanced.

## Good to know

- Check-ins come from a GitHub schedule. They can arrive a few minutes early or late.
- If you change a check-in time, copy the setup code again and update the secret.
- iPhone web notifications have no buttons on the lock screen. Tapping one opens a one-tap check-in screen.
- Typing, saved meals, usuals, recents, USDA search and barcodes are free. Only photos and **✦ Ask** use Claude, and the app asks every time first.
- USDA's `DEMO_KEY` allows roughly 30 searches an hour. A free key from api.data.gov raises that.
- Back up now and then: ⚙︎ → Advanced → Export.
- If GitHub emails you that the check-in workflow failed, the phone's subscription probably expired. Tap Turn on again and update the secret.

Barcode scanning uses [html5-qrcode](https://github.com/mebjas/html5-qrcode) (Apache 2.0, see `vendor/`). Food data from USDA FoodData Central and Open Food Facts.
