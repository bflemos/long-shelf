# Decisions

Written 27 December 2026.

## Tech stack

| Layer | Choice | Why | Passed over |
|---|---|---|---|
| Language | TypeScript everywhere | One set of types from connector to screen. Node runs it without a build step. | Python has more existing game-store clients, but would split the code in two. C# suits a Playnite-style desktop app, not a web service. |
| Server | Hono on Node | Small, uses web standards, also runs on Bun, Deno and Workers. | Next.js: this is an app behind a login, so server rendering adds weight without benefit, and syncs are long jobs that fit serverless poorly. |
| Database | PostgreSQL through Drizzle; embedded as PGlite for one user | The MVP needs no database server. The same schema, SQL and migrations run on hosted Postgres by setting `DATABASE_URL`. | SQLite is simpler today, but moving to many users would mean a second dialect and a migration. |
| Client | React, Vite, TanStack Query and Virtual | Common, easy to hire for, fast with thousands of covers. | Electron or Tauri: can wrap this later if a desktop app is wanted. |

**What grows is the number of users, not the size of one library.** So filtering happens in the browser, and the shared cost, store metadata, sits in a `catalog` table that looks each game up once for everyone.

## The real limit on growth is platform access, not technology

Only Steam and itch.io offer access meant for other apps. Epic, GOG and Humble work by acting as the user's own launcher or browser. For one person on their own computer that is what Playnite, Heroic and Legendary do. A hosted service holding thousands of those logins is different: it would likely break the platforms' terms, could be blocked by address, and would be a serious target for theft.

Recommended path:

1. **Now:** local app, one user.
2. **Several users:** host the library, but keep unofficial logins on the user's computer. A small desktop agent runs the same connector files and uploads only the list of games. Connectors take their HTTP client and storage as arguments, so they can move without a rewrite.
3. **Before charging money:** get legal advice on each platform's terms, and ask GOG and Humble for partner access.

Already in place for step 2: `user_id` on private data, ownership checks on writes (tested for edit, merge, split and disconnect), one function that decides who is asking, a database lock that allows one sync per account, and encryption tied to each connection.
Still needed: sign-in, a heartbeat on that lock (today a restarting server clears every running sync, which is right for one server only), a separate worker process, Postgres row-level security, a managed encryption key, rate limits, and replacing Steam's personal key with "Sign in with Steam" plus one app key.

## Compared with the references

Studied: Playnite's manual and the source of its library plugins; the source of Legendary, Heroic's gogdl, Nile, go-itchio and humble-cli; user complaints about GOG Galaxy.

| | Playnite | GOG Galaxy | Longshelf |
|---|---|---|---|
| Runs on | Windows | Windows, Mac | Any computer with Node, in the browser |
| Same game on two stores | Separate entries, as far as I found | Not checked | One entry; can merge, split, and lists likely duplicates |
| Tags from stores | Through metadata add-ons | Not checked | Built in |
| Saved filters | Yes | Not checked | Yes, also as web addresses |
| Broken login | Per plugin | Users report silent disconnects and partial syncs | Shown per source, games stay, partial reads never mark games as gone |
| Install and launch | Yes | Yes | No, on purpose |
| Themes, add-ons, emulators | Yes | Some | No |

## Judgement calls to review

1. **Same title on two platforms means one game.** Two different games with one title (Prey 2006 and 2017) can be joined wrongly across platforms. "Split off" lasts while that source stays connected; removing and adding the source again joins them again. Within one platform they stay separate.
2. **Edition names are only suggested as duplicates**, never merged alone.
3. **Tags are borrowed from Steam by title** for platforms without tags. The screen says where a tag came from.
4. **Humble lists unused keys as games you have**, marked "Unused key". Revealed keys are left out unless asked for. Key codes are never stored.
5. **Games that vanish from a platform stay**, marked, so your notes survive. If more than half vanish at once, it is treated as a platform fault, until a second sync says the same.
6. **Amazon is left out.** Its sign-in registers a new device, and Playnite users report that Amazon flagged and locked their account.
7. **Xbox, PlayStation, EA, Ubisoft and Battle.net are left out** of the MVP. The CSV import covers them.
8. **No sign-in, so the server refuses to listen beyond this computer.**
9. **The key sits next to the database.** It protects a copied database, not a stolen computer. Windows' own credential store would be stronger.
10. **Connecting a real account deletes the demo games**, with any edits made to them.
11. **"Played" is set automatically** when a platform reports play time, until you choose a status.
12. **Books, audio and video never join a game with the same title**, and are never looked up on Steam.
13. **Used Humble keys from software and book bundles are listed**; used game keys still are not, unless you ask for them.
14. **Humble's own type filter is not used.** It would be exact, but Cloudflare blocks that request for apps, and this app does not work around blocks.
15. **Covers for books, audio and video come from Apple's public catalog**, then Open Library or Steam. Amazon needs an approved affiliate account, and Google Books refused requests without a key. A cover is used only when the titles agree, because a wrong cover is worse than none.
16. The name "Longshelf" is a placeholder. Its availability was not checked.
17. **Source-available, not open source.** The PolyForm Noncommercial license keeps the option to sell commercial licenses. Outside code is not accepted, because it would arrive under the same noncommercial terms.
18. **The Windows install is a background app for one user, not a Windows service.** A service needs administrator rights and usually runs as another account, away from the user's data. The cost: it starts at sign-in, not at boot.
19. **A named pipe (a socket file on Mac and Linux) replaces the lock file.** The system frees it when the process ends, so a power cut cannot block the next start. Shortcuts and the installer use it to find and stop the app.
20. **The installer checks the download against a checksum from the same release.** That catches damage, not a hijacked GitHub account. The installer script comes from the same place, so signing would not help the first install.
21. **Updates are signed with a key that never goes to GitHub.** The app installs only what that key signed, and never an older version. Limits: the developer signs what GitHub Actions built, so a build tampered with before signing would pass; and a lost key cannot be replaced in installed copies.
22. **An update swaps whole folders and can go back.** It backs up the library, moves the old version aside and starts the new one. If the new one does not start, the old version and the library return. A power cut between the two folder moves leaves no app in place; running the installer again repairs that.
23. **Updates need the user's yes, every time.** The daily check only reads the latest release from GitHub.
24. **Signing in happens in a separate browser window that the app controls.** It replaces copying codes and cookies. The window is private, has an empty profile that is deleted afterwards, and is watched through a pipe that no other program can reach. Each connector reads only its store's final page. Reading the user's normal browser was rejected, because that means getting around its cookie protection.
25. **The window does not hide that an app controls it.** Stores can therefore show more "are you human" checks or refuse it, and the user answers those. The steps by hand stay for that case.
26. **Steam still uses the user's own API key**, now read from the key page. A Steam login token would avoid the key, but it gives far more access and expires within a day.
27. **itch.io keeps its pasted key.** Its bot check stops a controlled window before the login page, and pasting one key is already short.
28. **No browser comes with the app.** The standalone Chrome is about 220 MB, four times the app, and would need its own security updates. Windows already has Edge. The installer and the app say so when no suitable browser is found.
29. **The English text is the key of each translation.** The code stays readable and a missing entry shows English. A test lists missing, unused and mismatched entries. One language applies to the whole server, because it serves one user.
30. **Content keeps an English copy.** Matching games across stores, merging tags and CSV files all use English. The store's language is a second layer, stored apart and used only for display. A title the user typed always wins.
31. **Messages saved by a sync keep the language they were written in** until the next sync.
32. **Every store shows its logo, and one switch takes them back.** The owner of this project chose this on 29 December 2026, knowing that only itch.io clearly allows it: its press kit is for "press & everyone else". Steam wants its logo to stand alone, not beside words or other logos, and may review each use. Epic's rules cover its sign-in button. Humble offers its logos to developers and partners. EA asks for plain text instead of game logos. No permission was found for GOG, PlayStation, Ubisoft or Battle.net; the rules of Amazon, Xbox and Nintendo were not checked. The logos only name each store, in one color and unchanged. Set `USE_STORE_LOGOS` to `false` in `src/web/logos.ts` to return to letter marks for all but itch.io. The Amazon, Nintendo and Xbox drawings come from older Simple Icons versions (14, 13 and 11), since newer ones have none.
33. **The installer asks about the port only when it is not free.** The choice is kept with the other settings, so shortcuts and updates use it. The app never changes its port by itself, because bookmarks would stop working.
34. **Only Steam uses the controlled window of items 24 and 25.** Tried with real accounts on 30 December 2026, Epic, GOG and Humble refused it: their checks failed even when answered correctly, and Google's sign-in calls the browser unsafe. Hiding that an app controls the window would mean getting around those checks. Epic and GOG moved to the user's normal browser, with one thing to copy and a button that pastes it.
35. **Humble gets an ordinary window that nothing controls.** Its login is a cookie that lasts for months, so it is still there after the user closes the window. The same browser then opens that temporary profile once more, without a window and without visiting a site, and hands over the cookie. A cookie that ends with the browser session would not survive this. Epic and GOG give a short-lived code instead, so the method does not fit them.
36. **The app does not read cookies from the user's own browser, even with permission.** Chrome, Edge and Brave lock them so that only the browser can read them, and getting past that lock is what password-stealing programs do. It also does not ask for store passwords: no store here offers a login for other apps, and it would not work with Google sign-in or the "are you human" checks.
37. **Shortcuts start Longshelf through Windows Script Host.** They used `conhost.exe --headless`, but Task Manager then showed every console program on the computer as "Longshelf". A small program of our own would be unsigned, and Smart App Control can block those. Updating from 0.1.0 corrects the old shortcuts.
38. **The links to store apps open a game's page, and never start or install it.** The page offers Install or Play by itself, so Longshelf does not need to know what is installed. Steam, GOG and itch.io have such an address. GOG's is not documented; Playnite uses it too. Epic only has addresses that start or install a game, and its library does not give the store page, so its button searches the store by title. Humble opens the purchase, because what was redeemed already shows under its own store.
39. **Every Humble bundle counts as a copy.** Humble gives a download the same id in each bundle, so later bundles add their own id to it and join the game that has the first. The list shows one Humble mark per bundle, and "Owned more than once" includes these games. A game and its key from one bundle count once. Entries read before this get their bundle's name on the next sync.
40. **The width of the details panel and which of its sections start open are kept in the browser**, not on the server: they depend on the screen. Another browser, or another port, starts with the normal ones.

## Second opinion

A separate reviewer, which had not seen the design discussion, tested the first draft and returned 20 findings. All but two are fixed, with tests for the server ones. Open:

- **Folder permissions (partly):** the data folder is now inside the user's own profile by default. The app does not check a folder chosen with `DATA_DIR`.
- **Panel focus on narrow windows (partly):** focus returns to the game on closing, but Tab can still reach the page behind the open panel.

Its product notes also stand: covers, years and wrong Steam matches cannot be corrected by hand yet.
