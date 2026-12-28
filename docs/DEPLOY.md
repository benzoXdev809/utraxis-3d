# Deploy Utraxis 3D

[Home](../README.md) · [Assembly guide](ASSEMBLY.md) · [Demo projects](../examples/README.md)

The project publishes nothing by itself: every step below is yours to start.

## Before you publish

| Check | Why |
| --- | --- |
| The right to use the name "Utraxis" | Trademarks and domain names |
| `LICENSE` and `packages/web/public/licenses.txt` | MIT and Apache 2.0 ask every copy to keep their notices |
| [What the website loads from elsewhere](#what-the-website-loads-from-elsewhere) | Privacy, GDPR |
| A real phone, and Safari on a Mac | Not tried yet |

## Website

### On your own server, with Node.js 22 or later

```sh
npm ci
NEXT_PUBLIC_SITE_URL=https://your-domain.example npm run build
npm run start:web -- --hostname 127.0.0.1 --port 3000
```

In PowerShell, set `$env:NEXT_PUBLIC_SITE_URL = "https://your-domain.example"` before the build. The start command supposes an HTTPS proxy on the same server. Once started, open `/`, `/robots.txt`, `/sitemap.xml` and `/?demo=cathedral`. [Next.js deployment](https://nextjs.org/docs/app/getting-started/deploying).

A desktop build writes `packages/web/out`, the website uses `packages/web/.next`. After a desktop build, run `npm run build` again before `npm run start:web`.

### On Vercel

[utraxis-3d.vercel.app](https://utraxis-3d.vercel.app) is made this way. Import the repository and keep its root as *Root Directory*: [vercel.json](../vercel.json) takes care of the rest. Choose Node 22 or later. Once your GitHub account is connected to Vercel, each push to `main` updates the site.

Without this connection, from a fresh copy of the repository:

```sh
npx vercel login
npx vercel link --project utraxis-3d
npx vercel deploy --prod
```

The free *Hobby* plan is for personal use that earns no money.

### Settings, all optional

| Variable | Effect |
| --- | --- |
| `NEXT_PUBLIC_SITE_URL` | Public address of the site, for link previews, `robots.txt` and `sitemap.xml`. Not needed on Vercel, needed elsewhere |
| `NEXT_PUBLIC_FEEDBACK=1` | Shows the feedback button |
| `RESEND_API_KEY`, `FREEDBACK_EMAIL_NOTIFICATION`, `FREEDBACK_EMAIL_FROM` | Send the feedback by email. Without all three, it is only written in the logs of the server |
| `ALLOWED_ORIGINS` | Other sites allowed to send feedback, separated by commas |

Keep the keys in the settings of the host, never in the repository.

### What the website loads from elsewhere

| Service | When | What | Desktop app |
| --- | --- | --- | --- |
| `fonts.gstatic.com` (Google) | 3D text | Fonts | Bundled |
| `www.gstatic.com` (Google) | Compressed GLB model | Draco decoder | Bundled |
| `cdn.jsdelivr.net` | Emojis, STEP or IGES files, MP4 video | Emoji drawings, CAD reader, FFmpeg | Bundled |
| Vercel Analytics | Only on Vercel, once you turn it on there | Visit statistics | Never |

Each of these services sees the IP address of the visitor. In the European Union, say so in your privacy page, or host these files yourself. The geometry kernel, Manifold, is part of the website.

### Security headers

[next.config.ts](../packages/web/next.config.ts) sends `nosniff`, a referrer policy, forbids other sites to frame the editor, and turns off camera, microphone and location. There is no complete CSP.

## Installers without a key

You can give people the Windows and Linux apps before you have a [key](#once-make-your-key). They work, but never look for a new version: people come back to the page for the next one.

1. On GitHub, draft a release with the tag of the version, such as `v1.0.0`, and save it as a draft.
2. **Actions → Desktop apps → Run workflow**, with this tag under *Draft release*. GitHub builds the apps from the public code, drives them on Windows and on Linux, and attaches those that pass, with their checksums and the React package.
3. Look at the files, then press **Publish release**.

## Updates for everybody

You write what is new in one file, push a tag and press **Publish**. Everybody who has the app is then told, reads the news, and installs it with one button.

### Once: make your key

The key proves that a new version comes from you. Without it, nobody can send an update to your users, not even you.

```sh
npx tauri signer generate -w ../utraxis-update.key
```

It asks for a password and writes two files outside of the repository. Then, on GitHub, open **Settings → Secrets and variables → Actions**:

| Kind | Name | Value |
| --- | --- | --- |
| Secret | `TAURI_SIGNING_PRIVATE_KEY` | Content of `utraxis-update.key` |
| Secret | `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | Its password |
| Variable | `UPDATER_PUBKEY` | Content of `utraxis-update.key.pub` |

> [!CAUTION]
> Keep a copy of the key and its password in a safe place. If you lose them, the apps already installed refuse every later version, and people have to download it by hand. Never commit the key.

The repository has to be public: the apps read its latest release without an account.

### Each time

1. Write the news at the top of [releases.json](../packages/web/src/lib/releases.json): version, date, title, a few sentences. Add their French words to [french.ts](../packages/web/src/lib/french.ts).
2. `npm run release` puts the version everywhere and writes the [changelog](../CHANGELOG.md).
3. `npm test`, then commit.
4. Tag and push, with your version:

```sh
git tag v1.1.0
git push origin main v1.1.0
```

5. [Release](../.github/workflows/release.yml) tests, builds for Windows and Linux, drives the compiled apps, signs, and prepares a **draft** release. macOS stays out until somebody has tried it. Download an installer from it and try it.
6. Press **Publish release**. That is the moment when people are told.
7. Deploy the website. The pages left open offer to reload.

### What people see

| | Desktop app | Website |
| --- | --- | --- |
| Looks for a new version | At start, then when its window comes back, twice a day at most | The same, once an hour at most |
| Then | A card with the news, **Install and restart** or **Later** | A card, **Reload** or **Later** |
| Their project | Saved first, open again afterwards | The same |
| A file that you did not sign | Refused, nothing changes | |
| No network | Silence | Silence |

**Settings → Project → Look for new versions** turns this off. It is the only thing that the desktop app does on the network, and it sends nothing about the person or the project. GitHub, which holds the releases, sees the IP address.

> [!IMPORTANT]
> A copy built on your computer with `npm run build:desktop` has no key and no address: it never looks for updates. Give people the installers of the **Release** workflow, from the first one on.

### Trying an update

Before a first release, the whole journey can be tried on Windows without publishing anything: an older version is installed, refuses a forged update, accepts the signed one and finds its project again.

```powershell
npx tauri signer generate --ci -w ../try.key
$env:UPDATER_PUBKEY = Get-Content ../try.key.pub -Raw
$env:TAURI_SIGNING_PRIVATE_KEY = Get-Content ../try.key -Raw
$env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = ""
node packages/desktop/scripts/release-config.mjs http://127.0.0.1:3199/latest.json
npm --workspace=packages/desktop run build -- --config src-tauri/release.conf.json
```

Copy the installer and its `.sig` to a folder named `old`. Build a second time with `'{"version":"9.9.9"}'` in a file given to one more `--config`, and copy the result to a folder named `new`.

```powershell
node packages/desktop/scripts/update-test.mjs "old/Utraxis 3D_1.0.0_x64-setup.exe" new 9.9.9
```

Then delete `packages/desktop/src-tauri/release.conf.json` and the key. The journey was checked this way on Windows, and in the same way on Linux Mint for the AppImage and the `.deb`, which can ask for the administrator password. On macOS, updates are built but were never tried.

## Windows

```sh
npm run build:desktop
npm run test:desktop
```

The installer is written to `packages/desktop/src-tauri/target/release/bundle/nsis/`. It carries no publisher signature, so SmartScreen shows a warning. A code signing certificate names the publisher, and a new file can still trigger the warning for a while. [Microsoft guidance](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation).

## Linux

For **x86-64**. On Ubuntu or Debian, install Node.js 22 or later, the [stable Rust toolchain](https://rustup.rs/) and the libraries below. [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/).

```sh
sudo apt-get update
sudo apt-get install -y build-essential libwebkit2gtk-4.1-dev libxdo-dev \
  libssl-dev libayatana-appindicator3-dev librsvg2-dev patchelf
npm ci
npm run build:linux
```

| File | Folder | Use |
| --- | --- | --- |
| `.deb` | `packages/desktop/src-tauri/target/release/bundle/deb/` | `sudo apt install ./<file>.deb` |
| `.AppImage` | `packages/desktop/src-tauri/target/release/bundle/appimage/` | Make it executable, then start it. Some distributions need FUSE, or `--appimage-extract-and-run` |

A package built on a recent distribution can refuse to start on an older one. To reach many people, take those of the workflow, made on Ubuntu 22.04. [Tauri's AppImage guide](https://v2.tauri.app/distribute/appimage/).

Version 1.0.0 was built and tried in VirtualBox, on Linux Mint, without a graphics card:

| Check | `.deb` | `.AppImage` |
| --- | --- | --- |
| First visit, text and emojis, a structure of 1,051 parts, 3MF and GLB, work found again after a restart | 8 out of 8 | 8 out of 8 |
| Update to a newer version, forged one refused | Yes | Yes |

Two things to know:

- With `--appimage-extract-and-run`, the app opened again right after it was closed showed an empty window, three times out of three. The cause is not established. Started normally, the same AppImage opens again without trouble.
- The structure usually opens in about 10 s on this machine. Once, it took 105 s. The cause is not established.

To run the same checks:

```sh
sudo apt install ./<file>.deb webkit2gtk-driver
npm --workspace=packages/desktop run test:linux
```

Without a graphics card, the editor lightens itself: shorter opening, simpler shadows and panels. On a computer with a card, install its 3D driver. In VirtualBox, 3D acceleration is under **Display**.

## macOS

**Actions → Desktop apps → Run workflow** builds the app and the DMG. Nobody has started the macOS version yet: check its signature, its notarization and that it runs before you give it to anybody.

## Project page

The plates and films of the home page are made from the projects, with a Chromium of your computer.

```sh
CHROME=/path/to/chrome node tools/atelier/atelier.mjs plates flat raise social
```

Once online, choose [`.github/assets/social.png`](../.github/assets/social.png) under **Settings → General → Social preview**, for the picture of shared links.

## React engine

```sh
npm run build:engine
npm pack --dry-run --workspace=packages/engine
```

Look at the packed files and install them in an empty project. Both workflows attach the package to the release, where anybody installs it with the command of the [engine documentation](../packages/engine/README.md).

To put it on npm too: `npm login`, then `npm publish --workspace=packages/engine`. A published version cannot be replaced, and npm shows the email address of your account to everybody. Change the install command in the two `llms.txt`, the engine's README and `embed-dialog.tsx`.
