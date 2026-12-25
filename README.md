<div align="center">

<img src="docs/icon.svg" width="88" alt="">

# Gmail Checker Lite

**Every Gmail account in one fast Chrome popup.**<br>
Read, archive and delete mail, and copy login codes, without opening a Gmail tab.

<a href="https://github.com/naiythen/gmail-checker-lite/releases/latest"><img src="docs/download.svg" alt="Download for Chrome"></a>

[Install in 4 steps](#install) · [Compared with Checker Plus](#compared-with-checker-plus) · [Speed](#speed) · [Privacy](#privacy)

<img src="docs/demo.gif" width="800" alt="Lite in use: an email opens straight away, then the list switches from one account to the next">

</div>

## Why Lite

- **All your accounts together.** Every unread email in one list, newest first, or one account at a time.
- **Fast.** The popup opens in about 46 ms, and the newest emails in about 26 ms. [See how that was measured.](#how-this-was-measured)
- **Login codes, ready to copy.** The notification has a **Copy** button, even when Gmail files the email under Updates or Promotions.
- **No pile of pop-ups.** Mail that arrives while you're away comes as one notification when you're back.
- **Small.** 95 KB in all, with no frameworks.

## Install

1. Download the zip from the [latest release](https://github.com/naiythen/gmail-checker-lite/releases/latest) and unzip it.
2. Open `chrome://extensions` and turn on **Developer mode**, top right.
3. Click **Load unpacked** and choose the `checker-lite` folder.
4. Pin the envelope icon to your toolbar.

There's nothing to sign in to. It finds the Gmail accounts you already use in Chrome.

## Compared with Checker Plus

Lite started as a stripped-down take on [Checker Plus for Gmail](https://jasonsavard.com/), a much bigger extension that does far more.

| | Gmail Checker Lite 1.8.1 | Checker Plus for Gmail 36.6 |
|---|:---:|:---:|
| **Size on disk** | **95 KB** | 4.8 MB |
| **Popup opens in** | **46 ms** | 177 ms |
| **Switching accounts takes** | **8 ms** | 65 ms |
| **One of the newest 10 emails opens in** | **26 ms** | 237 ms |
| **Features** | The basics | **Far more** |

### Side by side

The same made-up inbox in both, with both popups set to 800 × 580.

| Gmail Checker Lite | Checker Plus for Gmail |
|:---:|:---:|
| <img src="docs/lite-list.png" alt="Lite's popup: a list of accounts on the left, and ten emails from all of them in one compact list"> | <img src="docs/plus-list.png" alt="Checker Plus's popup: account pictures on the left, and four and a half emails shown as large cards"> |
| All accounts in one list, about 10 emails at a glance | One account after another, as roomy cards with sender pictures |
| <img src="docs/lite-mail.png" alt="An email open in Lite, with Back, Open in Gmail, Mark as read, Archive and Delete"> | <img src="docs/plus-mail.png" alt="The same email open in Checker Plus, with a full toolbar and Reply and Forward buttons"> |
| Open in Gmail, mark as read, archive, delete | Also reply, forward, labels, star, tasks, calendar and listen |

#### Switching accounts

What you see after clicking the second account, `alex@riverbend-studio.com`:

| Gmail Checker Lite | Checker Plus for Gmail |
|:---:|:---:|
| <img src="docs/lite-switch.png" alt="Lite after switching: account names on the left with the chosen one highlighted, and only that account's four emails in the list"> | <img src="docs/plus-switch.png" alt="Checker Plus after switching: the list has scrolled down to the chosen account's emails, with the next account starting below"> |
| Shows only that account's mail | Scrolls one long list to that account |
| Accounts listed by name, with the current one highlighted | Accounts shown as pictures or initials with unread counts |
| **8 ms** | 65 ms |

Both feel instant. The bigger difference is finding the right account: in Lite you pick a name, and in Checker Plus you pick a picture. If your accounts have no pictures, two that start with the same letter can look alike, as they do here.

Lite follows your system's light or dark setting, or you can pick one:

<p align="center"><img src="docs/lite-dark.png" width="560" alt="Lite's popup in the dark theme"></p>

### Speed

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/speed-dark.svg">
  <img src="docs/speed-light.svg" alt="Bar chart of the timings in the table below">
</picture>

| Middle result, in milliseconds (lower is better) | Lite | Checker Plus | |
|---|---:|---:|---|
| Switch accounts | **8** | 65 | 8 times faster |
| Open the popup | **46** | 177 | 3.8 times faster |
| Open the popup, first time in a while | 171 | 182 | About the same |
| Open one of the newest 10 emails | **26** | 237 | 9 times faster |
| Open an email further down | 228 | 230 | The same |

**Why the newest emails open so fast:** Lite loads the first 10 while you're still looking at the list. This doesn't mark them as read, and pictures don't load until you open the email. Anything further down waits for Gmail, just like in Checker Plus.

**"First time in a while"** means Chrome has put the extension to sleep to save memory, which it does after about 30 seconds of quiet.

### What it uses

| | Lite | Checker Plus |
|---|---:|---:|
| Files | **20** | 200 |
| Download size, zipped | **42 KB** | 1.6 MB |
| Code loaded each time the popup opens | **40 KB** | 1.9 MB |
| Popup memory (JavaScript) | **2.0 MB** | 3.8 MB |
| Permissions asked for at install, besides Gmail access | **7** | 15 |
| Checks for new mail | Every 60 seconds | **Every 30 seconds** |
| Requests to Gmail per hour, 3 accounts, popup closed | 180 to 360 | 360 |

**About the last row:** if your accounts use Gmail's category tabs, Lite makes a second request per account so it can catch login codes filed under Updates or Promotions. That brings it level with Checker Plus. Lite also looks for new accounts every half hour, which adds about 50 small requests an hour.

### Which one should you use?

| | Lite | Checker Plus |
|---|:---:|:---:|
| Several Gmail accounts, no setup | ✅ | ✅ |
| Read, archive, delete, mark as read | ✅ | ✅ |
| Copy login codes from the notification | ✅ | ✅ |
| Light and dark themes | ✅ | ✅ |
| All accounts mixed into one list, newest first | ✅ | |
| Everything that arrived while you were away in a single notification | ✅ | Can repeat the last one |
| Write, reply and forward | | ✅ |
| Search, labels and stars | | ✅ |
| Instant notifications | | After you grant Google account access |
| Do Not Disturb schedule, sounds, emails read aloud | | ✅ |
| Skins, keyboard shortcuts, side panel | | ✅ |
| Languages | English | 41 |

**Choose Lite** if you mostly glance, delete and move on.
**Choose Checker Plus** if you want to answer mail without opening Gmail, or want alerts the moment something arrives. Some of its extras ask for a contribution to its developer.

## Updates

Lite checks this repository for a newer version every 6 hours. When there is one, **Update to …** appears at the bottom left of the popup. Click it, then:

1. Click **Download** and unzip the file.
2. Copy everything in its `checker-lite` folder over the files in the folder you installed from.
3. Click **Reload**.

Your settings stay as they are. Chrome doesn't let extensions installed this way replace their own files, so the copying is up to you. You can also check at any time with **Settings → Check now**.

## Good to know

- **Login codes:** it recognizes codes in about 25 languages and ignores look-alikes such as order numbers and coupons. The **Copy** button stays up until you use it or close it.
- **Settings:** theme, which emails notify you (all, only login codes, or none), and whether opening an email marks it as read.
- **Unread mail only:** Gmail gives extensions the newest 20 unread emails per account or tab. For anything older, open Gmail.
- **The first delete can take a few seconds.** Gmail sometimes needs its own page open first, so Lite opens one in a background tab and closes it again.

## Privacy

Your mail goes from Gmail to your browser and nowhere else.

The update check asks GitHub for one small public file, and sends nothing about you or your mail.

**Lite sends anonymous usage counts to Google Analytics, and there is currently no switch in the extension to turn that off.** They cover: popup opened, email opened, email deleted, archived or marked read (and whether it worked), notification shown, and code copied. Each count comes with a random ID, session details and the version number. Email text, subjects, senders, addresses and codes are never sent; [`analytics.js`](checker-lite/analytics.js) lists everything that can be. To run a copy that sends no counts, delete `ga-key.js` from the folder before you load it.

## How this was measured

The timings are from version 1.8.0; 1.8.1 only changed the icon. Both extensions ran in Chromium 148 on the same Windows 11 PC on December 25, 2026, with their default settings and made-up mail in three accounts. A [stand-in for Gmail](bench/fake-gmail.js) answered every request after 200 ms, about what the real one took in a quick check.

- Popup times come from 16 openings of each kind per extension, and email times from 6 (newest 10) and 10 (further down). They're split over two fresh sessions, and the middle result is shown.
- Account switching comes from 16 switches per extension, back and forth between two accounts. The time ends when the chosen account's newest email is in view and has stopped moving.
- For the rest, a time ends when the text is actually on screen. For emails, it starts at a real mouse click made with no pause over the email first.
- The analytics key was left out of the test copies, so test runs weren't counted as real use.
- Requests were counted over 5 minutes, for accounts without category tabs. The higher figure for Lite is worked out from its code, not measured.
- Your own numbers will depend on your computer and connection. The middle, fastest and slowest result for each timing are in [`results.json`](bench/results.json).

<details>
<summary>Run it yourself</summary>

You need Node, [Playwright](https://playwright.dev/) with its Chromium, OpenSSL, and an unpacked copy of each extension. Set `PW` to the Playwright package folder and `CHROME` to its Chromium program.

```bash
node bench/run.js time checker-lite      # popup, email and memory
node bench/run.js switch checker-lite    # switching accounts
node bench/run.js idle checker-lite 5    # requests over 5 minutes
node bench/charts.js                     # redraw the chart from results.json
```

The extension's own tests need only Node:

```bash
node test/codes.test.js         # 106 sample emails for code detection
node test/background.test.js    # notifications, deleting, settings, analytics, updates
```

</details>

## Credits

Checker Plus for Gmail is made by [Jason Savard](https://jasonsavard.com/). Some of Lite's code for talking to Gmail is adapted from it. The original extension itself isn't in this repository, and its screenshots appear only for comparison. Lite is a personal project, not connected to or endorsed by Jason Savard or Google. Gmail is a trademark of Google LLC.
