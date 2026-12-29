# Longshelf

Every game you own, from every store, on one shelf. Longshelf reads your libraries and never changes anything on a platform. It runs on your own computer.

## Install on Windows

Open PowerShell and run:

```powershell
irm https://github.com/bflemos/long-shelf/releases/latest/download/install.ps1 | iex
```

It asks whether to start Longshelf when you sign in, and whether to add Start menu and desktop shortcuts. The shortcut starts Longshelf if it is not running, then opens it in your browser. No administrator rights or other programs are needed. Run the same command again to upgrade. To remove it, use **Windows Settings > Apps**; your library stays unless you choose to delete it.

## Run from source

Needs Node.js 24 or newer.

```
npm install
npm run build
npm start
```

Open http://localhost:4173. Choose **Look around with demo games** to try it before connecting an account.

`npm run open` starts it in the background and opens the browser, and `npm run stop` stops it.

For development, `npm run dev` runs the server and a hot-reloading client at http://localhost:5173. `npm test` and `npm run typecheck` check the code. It uses the same library as the installed app, so only one of them runs at a time. Set `DATA_DIR` to work on a separate library.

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

Longshelf is an independent project. It is not affiliated with or endorsed by any of these stores, and their names belong to their owners. "Unofficial" means the store does not offer that access to other apps: it may stop working, and it may go against the store's terms. Whether to connect an account is your decision.

## Your data

Everything is in one folder, outside the app:

- Windows: `%LOCALAPPDATA%\Longshelf\data`
- Mac: `~/Library/Application Support/Longshelf/data`
- Linux: `~/.local/share/longshelf/data`

It holds the database, `secret.key`, which encrypts your logins, and `longshelf.log` when Longshelf runs in the background. Anyone with the database and the key can use your logins, so do not share the folder. Stop the app before copying it.

Earlier versions kept a `data` folder inside the app. The first start copies it to the new place and leaves the original. Once you have checked your library, delete the old folder, since it still holds your logins.

**Sources > Export** saves your library, tags, status and notes. Importing that CSV under **Add games** brings them back; the JSON is for other tools.

## Settings (environment variables)

| Name | Default | Purpose |
|---|---|---|
| `PORT` | `4173` | Web address port |
| `DATA_DIR` | See "Your data" | Where the database and key live. A relative path starts at the app folder |
| `AUTO_SYNC_HOURS` | `24` | How often to sync while running. `0` turns it off |
| `DATABASE_URL` | – | Use a Postgres server instead of the built-in database |
| `LONGSHELF_SECRET` | – | 64 hex characters to use instead of `secret.key` |

## Add a platform

Write one file in `src/connectors` that implements `Connector` (`authorize` and `fetchLibrary`), and list it in `src/connectors/index.ts`. The connect form, sync, merging and tags work without more code.

Design choices and the plan for several users are in [docs/decisions.md](docs/decisions.md).

## Make a release

`npm run build` and then `npm run package` build the Windows package in `release`. To publish, set the version in `package.json`, commit, and push a matching tag such as `v0.2.0`. GitHub Actions tests, builds and publishes it.

## License

Longshelf is source-available under the [PolyForm Noncommercial License 1.0.0](LICENSE.md). You can use, change and share it for any noncommercial purpose. Commercial use needs separate permission: [open an issue](https://github.com/bflemos/long-shelf/issues) to ask.

Bug reports are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).
