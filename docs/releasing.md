# Releasing Longshelf, for dummies

Follow this each time you want installed copies of Longshelf to offer an update. It takes about 5 minutes, and half of that is waiting.

**The short version**, for when you know the steps:

```powershell
npm version patch
git push --atomic origin main v0.1.1
# wait for the Release build on GitHub to turn green
npm run release -- v0.1.1
```

This guide uses `v0.1.1` as the example. Use your own number everywhere you see it.

## What happens, in one picture

1. **You** raise the version number and push a tag.
2. **GitHub** tests the code, builds the Windows package and saves it as a **draft**. Nobody else can see a draft.
3. **You** sign the draft with your key and publish it.
4. **Installed copies** find it within a day and offer it. Nothing installs until the user agrees.

Pushing code to `main` without a tag never sends an update to anyone.

## Before you start

You need these on your PC. You only set them up once.

- **The signing key**, at `C:\Users\<you>\.longshelf\release-key.pem`, and its passphrase. You already have it. Do **not** run `keygen` again.
- **The GitHub command line**, signed in. Check with `gh auth status`. If it says you are not signed in, run `gh auth login`.

> **Never lose the key or its passphrase, and never put them on GitHub.** Installed copies trust only this key. Without it, they can never be updated again.

Run every command below in PowerShell, in the project folder:

```powershell
cd C:\DEV\longshelf
```

## Step 1: Check that everything is ready

```powershell
git switch main
git pull
git status
```

**You should see:** `nothing to commit, working tree clean`. If files are listed, commit them first.

Then run the checks:

```powershell
npm run typecheck
npm test
```

**You should see:** no errors, and all tests passed. If something fails, stop and fix it.

## Step 2: Raise the version number

Pick **one** command:

| What changed | Command | Example |
| --- | --- | --- |
| Fixes and small changes | `npm version patch` | 0.1.0 becomes 0.1.1 |
| New features | `npm version minor` | 0.1.0 becomes 0.2.0 |
| A very big change | `npm version major` | 0.1.0 becomes 1.0.0 |

**You should see:** the new number, such as `v0.1.1`. Write it down: you need it in the next steps.

The command changes the number in `package.json` and `package-lock.json`, commits that, and creates the tag. Do not edit the files or create the tag by hand.

## Step 3: Send it to GitHub

```powershell
git push --atomic origin main v0.1.1
```

**You should see:** two lines, one ending in `main -> main` and one in `v0.1.1 -> v0.1.1`.

## Step 4: Wait for the draft

Open <https://github.com/bflemos/long-shelf/actions> and find the run named **Release**. It takes about 2 minutes.

- **Green check:** the draft is ready. Go on.
- **Red cross:** nothing was published. See [When something goes wrong](#when-something-goes-wrong).

## Step 5: Write what is new (optional)

Users see these notes before they update, so a few plain sentences help.

1. Open <https://github.com/bflemos/long-shelf/releases>.
2. Find the one marked **Draft** and click the pencil.
3. Write the notes, then click **Save draft**.

> **Do not click "Publish release" on GitHub.** That publishes it without your signature, and installed copies ignore it. Step 6 publishes it for you.

Do this now, not later. The notes are signed too, so installed copies will not show changes you make after step 6.

## Step 6: Sign and publish

```powershell
npm run release -- v0.1.1
```

It downloads the draft, checks it, and shows the version, size and notes. Then it asks for your passphrase. Nothing appears while you type: that is normal.

- **To publish:** type the passphrase and press Enter.
- **To stop:** press Ctrl+C. Nothing is published.

**You should see:** `Published v0.1.1. Installed copies will offer it within a day.`

This is the point of no return. A published release cannot be changed, only followed by a newer one.

## Step 7: Check that the update arrives

You need an **installed** copy with an older version. The copy you run from `C:\DEV\longshelf` never updates itself.

1. Open the installed Longshelf.
2. Click the gear icon, find **Updates**, and click **Check now**.
3. It should say that version 0.1.1 is available. Click **See what is new**, then **Update now**.
4. Longshelf restarts by itself, and the page reloads with the new version.

The app backs up the library before it updates. If the new version does not start, it goes back to the old one.

Users do not have to click **Check now**: Longshelf checks shortly after it starts and then once a day, unless they turned that off.

## When something goes wrong

| What you see | What to do |
| --- | --- |
| `Git working directory not clean` in step 2 | Commit your changes, then run the command again. |
| You raised the wrong number and have **not** pushed yet | Run `git tag -d v0.1.1`, then `git reset --hard HEAD~1`. The second command also deletes uncommitted changes. Start step 2 again. |
| Red cross in step 4 | Click the run to read the error. Fix the code, commit it, and start again at step 1. You get the next number, such as 0.1.2. Skipping a number is fine. |
| `release not found` in step 6 | The build is not finished, it failed, or the number is wrong. Go back to step 4. |
| `bad decrypt` in step 6 | The passphrase was wrong. Nothing was published. Run the command again. |
| `v0.1.1 is already published` | It is already out. To change something, release a new number. |
| `The package holds another public key` | Stop. `src/server/release-key.pem` changed after the tag. Do not publish: people who take that update could never take another. |
| You clicked "Publish release" on GitHub by mistake | Installed copies will not offer it. Release a new number with all the steps. |
| You published a version with a bug | You cannot take it back from people who have it. Fix the bug and release a higher number. |
| **Check now** finds nothing | Check that step 6 said `Published`, and that the installed copy has a lower number. |
