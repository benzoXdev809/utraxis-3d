# Utraxis 3D · Desktop

The [Utraxis 3D editor](../web/) as a desktop app. It carries its fonts, emojis, geometry kernel, video converter, CAD reader and the decoder of compressed models: it works without a network.

Built with [Tauri 2](https://tauri.app): a small Rust shell around the same editor as the website, shown by the system's own web view.

## Open with

The installer adds the app to the "Open with" menu of the pictures and 3D files it reads. It never becomes their default app. An OBJ or glTF file opened this way brings the materials and textures it names from its own folder. Opening a file while the app runs sends it to the open window.

## Updates

A released copy looks for a new version at start, then when its window comes back, twice a day at most. It shows what is new and installs it once the person agrees, after checking that the author signed it. The project is saved first and comes back. This is the only use of the network, and **Settings → Project** turns it off. A copy built by hand has no address and never looks. [Release and update guide](../../docs/DEPLOY.md#updates-for-everybody).

## Build for Windows

You need [Rust](https://rustup.rs) and the Visual Studio C++ build tools. From the root of the repository:

```sh
npm ci
npm run build:desktop
npm run test:desktop    # drives the compiled app; close other copies of the app first
SOFTWARE=1 npm run test:desktop -- essentials    # without the graphics card, as on GitHub
```

The installer is written to `packages/desktop/src-tauri/target/release/bundle/nsis/`. It carries no publisher signature: SmartScreen shows a warning. [Microsoft guidance](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation).

## Build for Linux

On Ubuntu 22.04 x86-64, install the [Linux prerequisites](../../docs/DEPLOY.md#linux) first.

```sh
npm ci
npm run build:linux
```

The packages are written to `src-tauri/target/release/bundle/deb/` and `src-tauri/target/release/bundle/appimage/`. Install the `.deb`, then let the test drive it. It uses a throwaway profile, so your own projects are not touched.

```sh
sudo apt install ./utraxis-3d.deb webkit2gtk-driver
npm --workspace=packages/desktop run test:linux
```

[Desktop apps](../../.github/workflows/desktop.yml) builds the three systems on GitHub without releasing anything. [Release](../../.github/workflows/release.yml) prepares a signed release.

## License

[MIT](../../LICENSE)
