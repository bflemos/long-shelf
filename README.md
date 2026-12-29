# Longshelf

Every game you own, from every store, on one shelf. Longshelf reads your libraries and never changes anything on a platform. It runs on your own computer.

## Start

Needs Node.js 24 or newer.

```
npm install
npm run build
npm start
```

Open http://localhost:4173. Choose **Look around with demo games** to try it before connecting an account.

For development, `npm run dev` runs the server and a hot-reloading client at http://localhost:5173. `npm test` and `npm run typecheck` check the code.

## Platforms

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

To set your own cover, open an entry and click **Change cover**. Paste an image link or upload a file. Uploads are shrunk and stored in your database. A linked image stays on its site, so it disappears if the site removes it.

## Your data

Everything is in the `data` folder: the database, and `secret.key`, which encrypts your logins. Anyone with both can use your logins, so do not share the folder. Keep the app inside your user folder: a place such as `C:\Games` may let other accounts on the computer read it. Stop the app before copying the folder. **Sources > Export** saves your library, tags, status and notes. Importing that CSV under **Add games** brings them back; the JSON is for other tools.

## Settings (environment variables)

| Name | Default | Purpose |
|---|---|---|
| `PORT` | `4173` | Web address port |
| `DATA_DIR` | `data` | Where the database and key live |
| `AUTO_SYNC_HOURS` | `24` | How often to sync while running. `0` turns it off |
| `DATABASE_URL` | – | Use a Postgres server instead of the built-in database |
| `LONGSHELF_SECRET` | – | 64 hex characters to use instead of `secret.key` |

## Add a platform

Write one file in `src/connectors` that implements `Connector` (`authorize` and `fetchLibrary`), and list it in `src/connectors/index.ts`. The connect form, sync, merging and tags work without more code.

Design choices and the plan for several users are in [docs/decisions.md](docs/decisions.md).
