# Contribute to Utraxis 3D

## Start

With Node.js 22 or later, at the root of the repository:

```sh
npm ci
npm run dev
```

The engine is built at the start. To work on it, open another terminal with `npm run dev:engine`. The map of the source files is in [CLAUDE.md](.claude/CLAUDE.md), which coding assistants read too.

## Propose a change

1. Say what a person was doing, and name the system, the browser or the kind of package.
2. Give the steps that show the problem, with an invented project or a small file that can be shared.
3. Cover important defects with a test. When the project format changes, check that old files still open, that undo works, and that a saved project opens again.
4. For a visible change, join a picture at the size of screen concerned. For an export, read the file back and give the sizes that you measured.
5. In the pull request, name the commands that you ran and the devices that you really tried.

## Checks

```sh
npm run build:engine
npx tsc --noEmit -p packages/engine
npx tsc --noEmit -p packages/web
npm test
npm run build
```

Five tests of the engine need the fonts that the desktop build downloads. They are skipped until you have run `npm --workspace=packages/desktop run build:web` once.

| Level | Command | Looks at |
| --- | --- | --- |
| Engine and editor | `npm test` | Watertight shapes, files, projects, undo, translations |
| Desktop shell | `cargo test` in `packages/desktop/src-tauri` | Files opened and written |
| Windows app | `npm run test:desktop`, after `npm run build:desktop` | The compiled app, driven like a person would. All of its checks have to pass on a computer with a graphics card before a release: GitHub, which has none, only runs the `essentials` |
| Linux app | `npm --workspace=packages/desktop run test:linux` | The installed package |
| An update | [Trying an update](docs/DEPLOY.md#trying-an-update) | From an old version to a new one |

## Speed

`node tools/bench/bench.mjs` measures the shapes and the editor. Run it before and after a change, on the same computer, with the other programs closed, and join both tables.

## Words

The editor is written in English. Every text on screen goes through `t("…")`, with its French words in [french.ts](packages/web/src/lib/french.ts): a test fails when one is missing.

## Pictures

After a change of the rendering or of a model, make the pictures again, then look at them.

```sh
CHROME=/path/to/chrome node tools/atelier/atelier.mjs plates thumbs cathedral
```

| Word | Makes |
| --- | --- |
| `plates` | The workshop sheets |
| `flat`, `raise` | The plate and the film "From flat to 3D" |
| `thumbs` | The small pictures of the editor |
| `social` | The picture of shared links |
| `film` | The film of the home page |

The name of a model limits the work to that one.

The project is under the [MIT license](LICENSE). Keep the notices and credits when you add a dependency or a resource.
