# Connecting Bridgeport sign-on letter

A public sign-on page for Bridgeport businesses and organizations backing CDOT's Connecting Bridgeport proposal, with a Google Sheet behind it where BE leaders review signers.

Live page: https://bridgeportenviros.github.io/connectingbridgeport/signon/

```
signon/             the page, live at https://bridgeportenviros.github.io/connectingbridgeport/signon/
  test/             forwards the old test address to signon/
  strings.js        all page text: English, plus Spanish and Chinese drafts
  assets/           BE square logo, meadow strip
apps-script/        Code.gs + LogoSidebar.html + appsscript.json, pasted into the Google Sheet
```

## Setup (about 20 minutes)

### 1. The Google Sheet
1. Create a Google Sheet named **BE sign-on letter**, owned by the BE account that should keep the data. Share it only with BE leaders.
2. **Extensions → Apps Script.** Replace `Code.gs` with `apps-script/Code.gs`. Add an HTML file named `LogoSidebar` and paste `apps-script/LogoSidebar.html` into it. Save.
   Then limit the script's access: in **Project Settings**, tick **Show "appsscript.json" manifest file in editor**, open `appsscript.json` in the file list, replace everything in it with `apps-script/appsscript.json`, and save. This also turns on the **Drive API** service the script uses for logos. It stops Google asking for access to your whole Drive: the script can then only edit this Sheet, see and change the files it creates itself (the signer logo folder), show its menu, and send the new-signer email.
3. Back in the Sheet, reload the page. In the new **Sign-on letter** menu, choose **Set up / repair sheet** and approve the permissions. This also makes a **BE sign-on logos** folder in your Drive for uploaded logos. Move it into whichever folder you like, or rename it: the script remembers the folder itself, so uploads keep going there. Don't create a new folder for this by hand, since the script can only use one it made. If you approved full Drive access before adding `appsscript.json`, you can remove it at myaccount.google.com → Security → Your connections to third-party apps, then run Set up again. Run it again after pasting a newer `Code.gs`: it rearranges the columns to match, keeps every row's data, and moves anything typed in a removed column into that row's **Notes**.
4. Optional: to get an email for each new signer, go to **Project Settings → Script properties** and add `NOTIFY_EMAIL` = `you@example.com, lead@example.com`.

### 2. Publish the backend
1. In Apps Script, **Deploy → New deployment → Web app**.
2. Set **Execute as: Me** and **Who has access: Anyone**. Signers don't need a Google account.
3. Copy the URL that ends in `/exec`.
4. After any later change to `Code.gs`: **Deploy → Manage deployments → edit → Version: New version**. Editing the existing deployment keeps the same URL.

### 3. The page
1. In `index.html`, find `SCRIPT_URL = ""` near the bottom and paste the `/exec` URL between the quotes.
2. Push the folder to a GitHub repo, then turn on **Settings → Pages** (branch `main`, root). The page goes live at `https://<user>.github.io/<repo>/`.
3. Test it: submit once from your phone and check that a row appears. Then mark the row **Exclude** so it doesn't count.

With `SCRIPT_URL` empty, the page runs in preview mode with clearly labelled sample signers and saves nothing.

## Reviewing signers (the Sheet is the review page)

- Each submission is one row. **Orange rows** still need a look: the name isn't showing yet, or the signer consented to a quote or logo that nobody has turned on.
- **Show name**: tick this to list the organization under **Who's signed** on the page. New rows start unticked, so nothing appears until a leader checks it. To tick several at once, select the cells and press Space.
- **Sign-on letter → Add a signer by hand…**: for an organization that signed by email, on paper or at a meeting. It adds a row with the name already showing. Add contact details in the row if you have them.
- **Show quote** / **Show logo**: tick these to feature a signer. The page only shows a quote or logo when the signer consented **and** a leader ticked the box. Light edits to the Quote cell are fine; trim long quotes there.
- **Exclude**: tick for spam, duplicates or tests. Excluded rows never show.
- The count on the page is the number of names showing, so it always matches the list.
- **Logo URL**: the page doesn't show logo tiles for now. Logos you add here are kept for later and for BE's social posts. Add a logo with **Sign-on letter → Upload logo for selected row…** It saves the image to Drive (folder *BE sign-on logos*), shares it view-only, fills the URL, and can tick Show logo. Any `https://` image URL also works if you paste it in.
- Changes reach the page within about a minute. **Sign-on letter → Refresh public page now** pushes them right away.

The signer count, the Who's signed list and the quote carousel stay hidden until **8** names are showing (`SHOW_AFTER` in `index.html`). To test with fewer, add `?showall=1` to the page address; only you will see the list that way. For the open house and the Dec 31 letter, filter out Exclude and copy the Organization column.

### Importing logos with Claude
Ask Claude to find each consenting signer's logo, upload it to the *BE sign-on logos* Drive folder shared view-only, and put `https://drive.google.com/thumbnail?id=<FILE_ID>&sz=w400` in that row's Logo URL. Square or wide PNGs on white or transparent backgrounds look best in the 64px tiles.

## In-person sign-ups (iPad)

Open `…/index.html?inperson=1`. This adds a **Collected by** field, which the device remembers. The thank-you screen then shows a **QR code to CDOT's survey** that the owner can scan with their own phone, and a **Sign up another business** button that clears the form. Add it to the iPad home screen for door-to-door rounds.

## Languages

`strings.js` holds every line of text. Spanish and Chinese are **drafts**. The live page has `SHOW_DRAFT_LANGS = false`, so only approved languages appear in the language menu (set it to `true` to list drafts with a "draft translation" note). To get a translation approved:

1. Send a reviewer `…/index.html?lang=es&preview=1` (or `lang=zh`).
2. They mark changes, and you edit `strings.js`.
3. Set `approved: true` for that language. Its toggle then appears for everyone.

The Chinese text is Traditional, to match CDOT's flyers. Lines marked `/* CDOT official */` come from CDOT's own Chinese materials. Everything else is new wording and needs a fluent check, per BE's rule.

## Dates the page handles on its own (Chicago time)
- Through 7:30 pm Dec 10: the thank-you screen shows the open house card (Google Calendar, Apple/Outlook .ics, RSVP). On Dec 10 it says "Tonight."
- Through Jan 15, 2027: the survey card.
- To test, add `?preview=1&now=202612101700` (YYYYMMDDhhmm).

## Things to check before launch
- `HUB_URL` points to `https://www.chicago.gov/bridgeport2027`. Confirm it opens CDOT's page.
- The letter is addressed to Ald. Nicole Lee, 11th Ward. If you also want other alderpersons whose wards include parts of Bridgeport, edit `letter_to`.
- Get BE and your partner orgs to sign first so the page passes 8 before you post it.
