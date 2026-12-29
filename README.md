# Sparkorb

Grocery prices from Lidl, Aldi Süd, Edeka and Rewe for a vegetarian kitchen. A static website on Render, one GitHub workflow, and JSON files for the data. It needs no server, no database and no Claude session.

| Store | How prices arrive |
|---|---|
| Aldi Süd | Automatic: everyday prices and offers from aldi-sued.de |
| Rewe | Automatic: national weekly offers from rewe.de |
| Lidl | Automatic: the weekly leaflet pages, read by Google's Gemini (needs a key) |
| Edeka | You add the leaflet under **Add leaflet** once a week (PDF, photos or screenshots) |

Checks run every Monday, Wednesday and Sunday at 19:42 German time, and whenever you press **Check prices now**.

## Set up (about 15 minutes)

**1. Put it on GitHub.** In this folder, with the GitHub CLI:

    git init -b main && git add . && git commit -m "Sparkorb"
    gh repo create sparkorb --public --source . --push

Without the CLI, create an empty public repository called `sparkorb` on github.com and push this folder to it.

**2. Add a Google key for the Lidl leaflet.** Create one at https://aistudio.google.com/apikey, then run `gh secret set GEMINI_API_KEY` and paste it (or use **Settings > Secrets and variables > Actions**). Without a key everything except Lidl works.

**3. Run the first check.** On GitHub open **Actions > Sparkorb > Run workflow**, leave "refresh" and run it. The first run also tells the page which repository it belongs to. Look at "Read the stores" in the log: it says for each store how many offers were read, or why not.

**4. Put it on Render.** Choose **New > Blueprint** and pick the repository. Render reads `render.yaml` and publishes again after every check.

**5. Connect your phone or laptop.** On GitHub open **Settings > Developer settings > Fine-grained tokens** and create a token for only this repository with **Actions: Read and write**. Paste it on the site under **My items > Connect this device**. Reading works without it.

**6. For Edeka**, save a Gemini key under **Add leaflet** on the device you use for it.

The repository and the site are public, so anyone can see your item list, the price history and any prices you add from receipts. The Google key is stored as a GitHub secret and is never visible. Tokens and keys you enter on the site stay in your own browser.

## Good to know

- **A store fails:** its earlier prices stay, the page says so, and GitHub emails you. If a store refuses GitHub's servers, don't work around it: use **Add leaflet** for that store.
- **"Normal price" comparison:** an offer is compared with Aldi's everyday price for the same item, because own brands cost about the same in the big chains. It is a yardstick, not the other store's real price.
- **Lidl:** each leaflet page is read once and remembered. If Google's free limit is reached, the next check continues where it stopped. The leaflet can differ by region.
- **Aldi Süd:** prices are the ones the site shows without a chosen branch. Fresh vegetables appear only when on offer.
- **AI model:** `gemini-3.5-flash-lite`. To use another in the checks, add a repository variable `GEMINI_MODEL`.
- **Google's rules in Europe:** its terms require the paid tier when an app is offered to users in the EU. Running it only for yourself is not clearly covered, so read the terms, and turn on billing if you want to be on the safe side or share the site's AI features.

## Files

- `public/` the website; `public/data/history/` one file per check day with every price read
- `public/data/items.json` your items. `inc` is what a product name must contain, `exc` what it must not
- `scripts/collect.mjs` reads the stores, `scripts/apply.mjs` saves, `scripts/build.mjs` compares
- `scripts/aldi.mjs` has the list of Aldi pages to read
- `public/vendor/` is Mozilla's PDF.js (Apache 2.0)

Test with `npm ci && npm test`. View locally with `npm start`.
