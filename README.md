# Longshelf

Every game you own, from every store, on one shelf. Longshelf lists your games, books, software, audio and video from Steam, Epic, GOG, Humble and itch.io in one place.

- **Read-only.** It never buys, installs, launches or changes anything on a store.
- **Private.** It runs on your own computer, and your library and logins stay there. There is no Longshelf account and no tracking. To find covers and tags, it looks up titles online.
- **Free for noncommercial use.** See [License](#license).

**On this page:** [Install](#install-on-windows) · [First steps](#first-steps) · [Everyday use](#everyday-use) · [Start, stop, update, remove](#start-stop-update-and-remove) · [Platforms](#platforms) · [Your data](#your-data) · [Problems](#if-something-goes-wrong) · [For developers](#run-from-source)

## Install on Windows

You need 64-bit Windows 10 (version 1803 or newer) or Windows 11. You do not need administrator rights or any other program.

1. Open the Start menu, type **PowerShell** and open it.
2. Paste this line and press Enter:

   ```powershell
   irm https://github.com/bflemos/long-shelf/releases/latest/download/install.ps1 | iex
   ```

3. Answer the questions. Pressing Enter accepts the suggested answer.
4. Longshelf opens in your browser, at http://localhost:4173.

The line downloads the [installer script](installer/install.ps1) from this repository and runs it. To read it first, open the link, or save the file from the [latest release](https://github.com/bflemos/long-shelf/releases/latest) and run it yourself:

```powershell
powershell -ExecutionPolicy Bypass -File install.ps1
```

The installer asks for:

- **The language:** English, Brazilian Portuguese or Spanish.
- **Starting with Windows:** whether Longshelf starts in the background when you sign in.
- **Shortcuts:** in the Start menu and on the desktop.
- **Another port,** only if a different program already uses 4173. It suggests a free one and remembers your choice.

On Mac and Linux there is no installer yet. You can [run it from source](#run-from-source).

## First steps

1. Click **Connect a platform** and choose a store. To look around first, click **Look around with demo games**: they go away when you connect a store.
2. Connect the store:

   | Store | What to do |
   |---|---|
   | Steam | Click **Sign in to Steam** and sign in. The window closes by itself. |
   | Humble | Click **Sign in to Humble** and sign in. When you see your library, close that window. |
   | Epic, GOG | Follow the link, sign in, copy what the steps ask for, and click **Paste and connect**. |
   | itch.io | Follow the link, create an API key, copy it, and click **Paste and connect**. |

3. Wait for the first sync. Games appear as they are found, and missing covers and tags fill in afterwards.
4. Repeat for your other stores, with **+** next to **Platform** or under **Sources**.

Amazon, Xbox, PlayStation, EA, Ubisoft and Battle.net cannot be connected yet. Add those games under **Add games**, one at a time or from a CSV file. Discs and cartridges work too.

## Everyday use

- **Search:** press `/` and type a title or developer.
- **Filter:** use the sidebar to pick platforms, status, tags and features. **−** next to a tag leaves it out.
- **Save a view:** set some filters, then click **Save these filters**.
- **Decide what to play:** **Pick one** opens a random entry from the current list.
- **Open an entry** to set its status, mark it as a favorite, write notes, add your own tags, change the title or cover, or open its store page.
- **Change several at once:** select them to set a status, add a tag, move them to another section, hide them or merge them.
- **Same game on two stores:** Longshelf shows it once, with all its copies. **Possible duplicates** lists titles that are nearly the same. If two games were joined by mistake, open the entry and click **Split off**.
- **Get new purchases:** Longshelf syncs once a day while it is running. To do it now, open **Sources** and click **Sync**.

Tags, notes and changes stay in Longshelf. Nothing is sent to the stores.

## Start, stop, update and remove

**Start:** use the shortcut. It starts Longshelf if it is not running, then opens it in your browser.

**Stop:** closing the browser tab does not stop Longshelf. It keeps running in the background, without a window, until you sign out or shut down. To stop it now, run this in PowerShell:

```powershell
& "$env:LOCALAPPDATA\Longshelf\app\node.exe" "$env:LOCALAPPDATA\Longshelf\app\src\server\stop.ts"
```

**Update:** Longshelf looks for a new version once a day and tells you. Nothing installs until you click **Update now**. It backs up your library first, and goes back to the old version if the new one does not start. **Settings > Updates** checks right away or turns this off. Running the install line again also updates, and repairs a broken installation.

**Remove:** open **Windows Settings > Apps**, find Longshelf and uninstall it. Your library stays unless you choose to delete it.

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

## If something goes wrong

| Problem | What to do |
|---|---|
| The page does not open | Use the shortcut, not a bookmark: Longshelf may not be running. |
| "Port 4173 is not available" | Another program uses it. Run the install line again and accept the free port it suggests. |
| **Sign in** does nothing | Look for the window in the taskbar. It needs Chrome or Edge. Without them, use **Connect by hand instead**. |
| A store asks you to sign in again | Its login ended. Click the button in that message. Your games stay in the meantime. |
| Steam connects but shows no games | In your Steam privacy settings, set **Game details** to public, then sync again. |
| A game is in the wrong section | Open it and change **Listed under**. |
| Anything else | Look in `longshelf.log` in [your data folder](#your-data), then [open an issue](https://github.com/bflemos/long-shelf/issues). Issues are public: never post keys, cookies or your data folder. |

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

## Add a platform

Write one file in `src/connectors` that implements `Connector` (`authorize` and `fetchLibrary`), and list it in `src/connectors/index.ts`. The connect form, sync, merging and tags work without more code.

Design choices and the plan for several users are in [docs/decisions.md](docs/decisions.md).

## Make a release

[docs/releasing.md](docs/releasing.md) explains it step by step. `npm run build` and then `npm run package` build the Windows package in `release` without publishing anything.

A fork needs its own signing key, made once with `npm run release -- keygen`, and its own address in the app and the installer. Without a key, updates stay off.

## License

Longshelf is source-available under the [PolyForm Noncommercial License 1.0.0](LICENSE.md). You can use, change and share it for any noncommercial purpose. Commercial use needs separate permission: [open an issue](https://github.com/bflemos/long-shelf/issues) to ask.

Bug reports are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).
