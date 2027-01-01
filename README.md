<p align="center"><img src="public/icon.svg" width="112" alt="Longshelf logo"></p>

<h1 align="center">Longshelf</h1>

<p align="center"><b>Every game you own, from every store, on one shelf.</b></p>

Bought a game on Epic that you already had on Steam? Forgot what was in that Humble bundle? Longshelf brings your games, books, software, audio and video from **Steam, Epic, GOG, Humble and itch.io** together in one place, where you can search, sort and tag them.

- **It only looks.** Longshelf never buys, installs or changes anything in your stores.
- **It stays with you.** Your library and logins are kept on your own computer. There is no account to create and no tracking.
- **It is free** for personal and other noncommercial use.

## Install

For Windows 10 and 11 (64-bit). It takes about a minute, and you do not need to be an administrator.

1. Open the Start menu, type **PowerShell** and open it.
2. Copy this line, paste it there and press Enter:

   ```powershell
   irm https://github.com/bflemos/long-shelf/releases/latest/download/install.ps1 | iex
   ```

3. Answer a few questions, such as the language and whether you want shortcuts. Not sure? Press Enter to accept the suggestion.

Longshelf then opens in your browser. It speaks English, Brazilian Portuguese and Spanish.

<details>
<summary>What does that line do?</summary>

It downloads the [Longshelf installer](installer/install.ps1) from this page and runs it. The installer adds Longshelf to your user folder and creates the shortcuts you choose. Only run lines like this from places you trust. You can open the link above to read the installer first.

</details>

There is no installer for Mac or Linux yet. If you are used to a terminal, you can [run it from the source code](docs/development.md).

## Add your games

Click **Connect a platform** and choose a store. Just curious? **Look around with demo games** fills the shelf with examples, which go away when you connect a store.

| Store | How to connect |
|---|---|
| **Steam** | Click **Sign in to Steam** and sign in. The window closes by itself. |
| **Humble** | Click **Sign in to Humble** and sign in. When you see your library, close that window. |
| **Epic** and **GOG** | Open the link, sign in, copy what the steps show, then click **Paste and connect**. |
| **itch.io** | Open the link, create a key, copy it, then click **Paste and connect**. |

Your games appear as they are found. Covers and tags fill in afterwards, which can take a while for a big library.

**Games from anywhere else,** such as Xbox, PlayStation, Amazon, EA, Ubisoft, Battle.net or a disc on your real shelf, go in under **Add games**, one at a time or from a CSV file.

## Enjoy your shelf

- **Find something:** press `/` and type a title or developer, or use the filters on the side.
- **Cannot decide what to play?** Click **Pick one**.
- **Go to the game:** open it and click **Open in store** or **Open in library**, which shows it in the store's own app, ready to install or play. Humble games have **Open bundle**, and Epic games have **Find in store**.
- **Make it yours:** open a game to mark it as playing or finished, make it a favorite, write notes, add tags or change its cover.
- **Change many at once:** tick several games to tag, move, hide or merge them.
- **Keep your favorite filters:** click **Save these filters** to come back to them later.
- **Own it twice?** Longshelf shows it once, with all your copies. **Possible duplicates** lists the ones it is not sure about.
- **Bought something new?** It appears at the next daily sync. To see it now, open **Sources** and click **Sync**.

Your tags, notes and changes stay in Longshelf. They are never sent to the stores.

## Good to know

**Opening it again.** Use the Longshelf shortcut. If you did not add one, run the install line again and say yes to a shortcut.

**Closing it.** Closing the browser tab leaves Longshelf running quietly in the background, until you sign out of Windows or shut down. To stop it right away, paste this into PowerShell:

```powershell
& "$env:LOCALAPPDATA\Longshelf\app\node.exe" "$env:LOCALAPPDATA\Longshelf\app\src\server\stop.ts"
```

**Updating.** Longshelf tells you when there is a new version, and installs it only if you click **Update now**. Your library is backed up first.

**Changing settings.** The gear icon has the language, how often to sync, updates and export. **Export** saves a copy of your library, which you can bring back under **Add games**.

**Removing it.** Open **Windows Settings > Apps** and uninstall Longshelf. Your library stays on your computer unless you choose to delete it.

## Your logins and privacy

- **Your passwords:** Longshelf never sees them. You sign in on the store's own page.
- **What it keeps:** the access each store gives after you sign in, encrypted on your computer. Your library, notes and logins are all in `%LOCALAPPDATA%\Longshelf\data`. **Never share that folder:** someone who has it could use your logins.
- **What it sends:** it asks the stores for your library, and looks up covers and tags online by title or store number. It also asks GitHub for new versions. Nothing about you goes to the makers of Longshelf.

**Steam and itch.io** offer this kind of access to other apps. **Epic, GOG and Humble** do not: Longshelf reads your library the way their own app or website does. That can stop working when they change something, and it may go against their terms. Whether to connect them is your decision.

## If something goes wrong

| What happens | What to do |
|---|---|
| The page does not open | Use the Longshelf shortcut. A browser bookmark works only while Longshelf is running. |
| It says a port is not available | Another program is in the way. Run the install line again and accept the number it suggests. |
| No sign-in window appears | Look for it in the taskbar. It needs Chrome or Edge. Without them, choose **Connect by hand instead**. |
| A store asks you to sign in again | That is normal from time to time. Click the button in the message. Your games stay. |
| Steam shows no games | In Steam, set **Profile > Privacy > Game details** to **Public**, then sync again. |
| A title is in the wrong section | Open it and change **Listed under**. |
| Titles are in the wrong language | They follow the language of your account in each store. Change it there. For Steam, connect again afterwards. Humble and itch.io titles stay as those stores send them. |

Still stuck, or have an idea? [Tell us here](https://github.com/bflemos/long-shelf/issues). Everyone can read what you post, so leave out keys, logins and your data folder.

## License

Free for any noncommercial purpose, under the [PolyForm Noncommercial License 1.0.0](LICENSE.md). For commercial use, [ask first](https://github.com/bflemos/long-shelf/issues).

Longshelf is an independent project. It is not affiliated with or endorsed by any of these stores. Their names and logos are trademarks of their owners.
