# Utraxis 3D · Web editor

The editor: text, drawings, pictures, SVG, models and solids become 3D objects.

## Work on it

From the root of the repository:

```sh
npm ci
npm run dev
```

It runs at [localhost:3000](http://localhost:3000) and uses the engine as a workspace dependency (`"utraxis3d": "file:../engine"`). Run `npm run dev:engine` in another terminal to rebuild the engine as you change it.

## Models

Open the [cathedral](http://localhost:3000/?demo=cathedral), the [locomotive](http://localhost:3000/?demo=locomotive), the [clock](http://localhost:3000/?demo=clock) or the [city](http://localhost:3000/?demo=city) for structures of 300 to 1,100 parts. The [launch pad](http://localhost:3000/?demo=launch-pad) and the [moon station](http://localhost:3000/?demo=moon-station) are simpler, to try the assembly tools. [Project files and exports](../../examples/README.md).

The large structures are written as code in [`src/lib/scenes`](src/lib/scenes), with the helpers of `kit.ts`: a column, a window or a wheel is a function, and the scene is what it returns.

## News and versions

[`src/lib/releases.json`](src/lib/releases.json) is the only place where a version is written. `npm run release` copies it to the other files, and the app shows it under **What's new**. [How a release reaches everybody](../../docs/DEPLOY.md#updates-for-everybody).

## Production

From the root, run `npm run build` then `npm run start:web`. Set the public address before you build a hosted copy. [Deployment guide](../../docs/DEPLOY.md#website).

## Built with

| Library | For |
| --- | --- |
| [Next.js 16](https://nextjs.org/) | App framework |
| [React Three Fiber](https://docs.pmnd.rs/react-three-fiber) | three.js in React |
| [Framer Motion](https://www.framer.com/motion/) | Interface animations |
| [FFmpeg WASM](https://ffmpegwasm.netlify.app/) | Video conversion |
| [shadcn/ui](https://ui.shadcn.com/) | Interface components |
| [Tailwind CSS v4](https://tailwindcss.com/) | Styling |

## License

[MIT](../../LICENSE)
