# Longshelf

Every game you own, from every store, on one shelf. Longshelf reads your libraries and never changes anything on a platform. It runs on your own computer.

## Install on Windows

Open PowerShell and run:

```powershell
irm https://github.com/bflemos/long-shelf/releases/latest/download/install.ps1 | iex
```

It asks for the language (English, Brazilian Portuguese or Spanish), whether to start Longshelf when you sign in, and whether to add Start menu and desktop shortcuts. If another program uses the port Longshelf needs (4173), it suggests a free one and remembers your choice; `-Port` sets one in advance. The shortcut starts Longshelf if it is not running, then opens it in your browser. No administrator rights or other programs are needed. Longshelf looks for a new version once a day and installs it when you agree; **Settings > Updates** turns that off. Running the command again also upgrades, and repairs an installation. To remove it, use **Windows Settings > Apps**; your library stays unless you choose to delete it.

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

**Steam** and **Humble** connect through **Sign in**, which opens a browser window with an empty, temporary profile. Longshelf never sees your password, does not touch your normal browser, and deletes that profile afterwards.

- **Steam:** Longshelf watches the window, reads your API key from Steam's own page and closes it.
- **Humble:** Longshelf does not control the window, because Humble refuses that. Close it yourself once you see your library; Longshelf then reads only the login cookie it left.

This needs Chrome or Edge; Brave, Vivaldi, Opera and Chromium should work too. Without one, use **Connect by hand instead**.

**Epic and GOG** connect through your normal browser: sign in on the store's page, copy what the steps ask for, and click **Paste and connect**. **itch.io** works the same way with an API key.

When a store stops accepting a login, a line above your games says so, with a button to sign in again. Longshelf notices at the next sync, which runs once a day unless you change it. Your games stay in the meantime.

Epic, Humble, itch.io and imported games have few or no tags of their own. They borrow Steam's tags when the title matches a Steam game.

The sidebar has a section for each kind: games, software, books, audio, video and other. Humble's file types decide most of it. Software is recognized by the bundle's name or by Steam. To correct one, open it and change **Listed under**.

Humble has no covers for books, audio and video. Longshelf looks them up by title at Apple, then Open Library (books) or Steam (soundtracks and films). Only the title is sent. The first run takes about 3 seconds per title, because Apple limits requests.

To set your own cover, open an entry and click **Change cover**. Paste an image link or upload a file. Uploads are shrunk and stored in your database. A linked image stays on its site, so it disappears if the site removes it.

Longshelf is an independent project. It is not affiliated with or endorsed by any of these stores, and their names and logos are trademarks of their owners. "Unofficial" means the store does not offer that access to other apps: it may stop working, and it may go against the store's terms. Whether to connect an account is your decision.

## Language

Longshelf comes in English, Brazilian Portuguese and Spanish. The installer asks which one, and **Settings > Language** changes it later. A copy run from source starts in your browser's language.

Longshelf does not translate your games. Titles, descriptions and tags come in the language set in your account on each store:

- **Steam:** the language is read when you connect through **Sign in**. Connect again if you change it on Steam. It also applies to the descriptions and tags that games from other stores borrow from Steam.
- **Epic and GOG:** the language is read at each sync.
- **Humble and itch.io:** titles stay as the store sends them.

When a store does not say, or has no translation, you see English. CSV files always hold the English titles and tags, so they can be imported again.

## Your data

Everything is in one folder, outside the app:

- Windows: `%LOCALAPPDATA%\Longshelf\data`
- Mac: `~/Library/Application Support/Longshelf/data`
- Linux: `~/.local/share/longshelf/data`

It holds the database, `secret.key`, which encrypts your logins, and `longshelf.log` when Longshelf runs in the background. Anyone with the database and the key can use your logins, so do not share the folder. Stop the app before copying it. Before each update, the library and key are copied to `backup` in the same folder.

Earlier versions kept a `data` folder inside the app. The first start copies it to the new place and leaves the original. Once you have checked your library, delete the old folder, since it still holds your logins.

**Settings > Export** saves your library, tags, status and notes. Importing that CSV under **Add games** brings them back; the JSON is for other tools.

## Settings

The gear icon opens the settings: language, how often to sync, export and updates. What belongs to one platform, such as its login, is under **Sources**.

These environment variables cover the rest:

| Name | Default | Purpose |
|---|---|---|
| `PORT` | the port chosen in the installer, or `4173` | Web address port |
| `DATA_DIR` | See "Your data" | Where the database and key live. A relative path starts at the app folder |
| `AUTO_SYNC_HOURS` | `24` | How often to sync until you choose in the settings. `0` turns it off |
| `DATABASE_URL` | – | Use a Postgres server instead of the built-in database |
| `LONGSHELF_SECRET` | – | 64 hex characters to use instead of `secret.key` |

## Add a platform

Write one file in `src/connectors` that implements `Connector` (`authorize` and `fetchLibrary`), and list it in `src/connectors/index.ts`. The connect form, sync, merging and tags work without more code.

Design choices and the plan for several users are in [docs/decisions.md](docs/decisions.md).

## Make a release

`npm run build` and then `npm run package` build the Windows package in `release`. To publish:

1. Once only: `npm run release -- keygen` makes the signing key in your user folder and its public half in `src/server/release-key.pem`. Commit the public half. Keep the key and its passphrase safe and off GitHub: without them, installed copies can never be updated again. Until this is done, updates are off.
2. Set the version in `package.json`, commit, and push a matching tag such as `v0.2.0`. GitHub Actions tests it and builds a draft release.
3. Edit the notes of the draft on GitHub if you like, then run `npm run release -- v0.2.0`. It checks the draft, signs it with your key and publishes it. This needs the GitHub command line, `gh`.

## License

Longshelf is source-available under the [PolyForm Noncommercial License 1.0.0](LICENSE.md). You can use, change and share it for any noncommercial purpose. Commercial use needs separate permission: [open an issue](https://github.com/bflemos/long-shelf/issues) to ask.

Bug reports are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).
