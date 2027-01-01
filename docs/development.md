# Developing Longshelf

For people who run Longshelf from its source code or change it. To only use it on Windows, see the [README](../README.md).

## Run from source

Needs [Node.js](https://nodejs.org) 24 or newer and Git.

```
git clone https://github.com/bflemos/long-shelf.git
cd long-shelf
npm install
npm run build
npm start
```

Then open http://localhost:4173. Press Ctrl+C to stop it.

| Command | What it does |
|---|---|
| `npm start` | Runs Longshelf in this terminal |
| `npm run open` | Starts it in the background and opens the browser. It keeps running when you close the terminal |
| `npm run stop` | Stops the one in the background |
| `npm run dev` | Runs the server and a hot-reloading client at http://localhost:5173 |
| `npm test`, `npm run typecheck` | Check the code |

To update this copy, run `git pull`, `npm install` and `npm run build`. It does not update itself.

It uses the same library as the installed app, so only one of them runs at a time. Set `DATA_DIR` to work on a separate library.

## Where the data is

- Windows: `%LOCALAPPDATA%\Longshelf\data`
- Mac: `~/Library/Application Support/Longshelf/data`
- Linux: `~/.local/share/longshelf/data`

It holds the database, `secret.key`, which encrypts the logins, and `longshelf.log` when Longshelf runs in the background. `DATABASE_URL` moves the database to a Postgres server.

Early versions kept a `data` folder inside the app. The first start copies it to the new place and leaves the original, which still holds the logins. Delete it once the library looks right.

## Environment variables

These cover what the Settings window does not:

| Name | Default | Purpose |
|---|---|---|
| `PORT` | the port chosen in the installer, or `4173` | Web address port |
| `DATA_DIR` | See "Where the data is" | Where the database and key live. A relative path starts at the app folder |
| `AUTO_SYNC_HOURS` | `24` | How often to sync until you choose in the settings. `0` turns it off |
| `DATABASE_URL` | – | Use a Postgres server instead of the built-in database |
| `LONGSHELF_SECRET` | – | 64 hex characters to use instead of `secret.key` |

## How each platform works

| Platform | How it connects | What you get | Risk |
|---|---|---|---|
| Steam | Official Web API, your own key | Games, play time, last played, tags, features | Low. "Game details" must be public. |
| itch.io | API key from your settings | Games, covers, purchase date, optional bundles | Low |
| GOG | Same login as GOG Galaxy (unofficial) | Games, GOG tags and features | Can break when GOG changes its site |
| Epic | Same login as the Epic launcher (unofficial) | Games, covers, purchase date | Can break. Login lapses after a few weeks without a sync |
| Humble | Session cookie (unofficial) | DRM-free games, software, books, audio, video, unused keys | Highest. Humble rebuilt its site in November 2026 |
| Anything else | CSV file, or by hand | Title, platform, tags, play time | None |

Epic, Humble, itch.io and imported games have few or no tags of their own. They borrow Steam's tags when the title matches a Steam game.

The sidebar has a section for each kind: games, software, books, audio, video and other. Humble's file types decide most of it. Software is recognized by the bundle's name or by Steam. To correct one, open it and change **Listed under**.

Humble has no covers for books, audio and video. Longshelf looks them up by title at Apple, then Open Library (books) or Steam (soundtracks and films). Only the title is sent. The first run takes about 3 seconds per title, because Apple limits requests.

## Add a platform

Write one file in `src/connectors` that implements `Connector` (`authorize` and `fetchLibrary`), and list it in `src/connectors/index.ts`. The connect form, sync, merging and tags work without more code.

Design choices and the plan for several users are in [decisions.md](decisions.md).

## The public page

`docs/index.html` and `docs/site` are the project's page on GitHub Pages, which serves the `docs` folder of `main`. There is no build step: a push to `main` updates it. The English text is in `index.html`, and the translations are in `docs/site/words.js`. The screenshots show the demo games. `.nojekyll` makes GitHub serve the files as they are.

## Build and release

`npm run build` and then `npm run package` build the Windows package in `release` without publishing anything. [releasing.md](releasing.md) explains how to publish an update.

A fork needs its own signing key, made once with `npm run release -- keygen`, and its own address in `src/server/config.ts` and `installer/install.ps1`. Without a key, updates stay off.
