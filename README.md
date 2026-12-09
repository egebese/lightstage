# Lightstage

Relight any photo in your browser. Place lights around a picture the way you would on a set, watch it change as you
drag, then let Nano Banana 3 render the final image.

[![Lightstage: a light dragged across a product photo, then the same photo under different looks](docs/demo.gif)](https://egebese.github.io/lightstage/launch.mp4)

**[Open the app](https://egebese.github.io/lightstage/)** · **[Watch the launch film (50 s)](https://egebese.github.io/lightstage/launch.mp4)**

Lightstage runs entirely in the browser on your own [fal](https://fal.ai) key. There is no server and no account.

## What it does

- **Start from a prompt or a photo.** Generate a picture with Nano Banana 3, or open or drop your own.
- **Reads the shape of the scene.** Nano Banana 3 draws the photo's surface normals and depth once. Every light after
  that is computed live in WebGL, so dragging a light costs nothing.
- **A light rig.** Up to four lights, each a lamp or a distant source, in front of the subject or behind it. Drag the
  handles on the photo or use the dials: azimuth, elevation, distance, intensity, temperature, gel, softness, focus,
  shadows.
- **23 looks to start from**, in four groups: Portrait (Rembrandt, Loop, Butterfly, Split…), Daylight (Golden hour,
  Dawn, Backlit…), Night (Blue hour, Moonlight, Storm) and Lamps (Studio, Noir, Neon night, Candlelight…).
- **Scene and grade.** Ambient light with sky and ground colours, bounce, rim glow and relief; then white balance,
  tone, presence and three colour wheels.
- **Render.** The preview and the original go to Nano Banana 3 with a description of the rig. What comes back is a
  new photo in the filmstrip, ready to be relit again.
- **Edit with words.** "Make the bag deep green."
- **Split into layers.** The photo's things cut out as layers, the background painted in behind them. Hide, move,
  scale or fade each one, then light the result.
- **Draw vectors.** A poster or graphic as a layered SVG whose text you can retype and recolour, and download.

![The app: a product photo under the Rembrandt look, the light's handle on the photo and its dials on the right](docs/screenshot.jpg)

## Your fal key

Lightstage calls fal straight from the browser with a key you paste in.

- The key is kept in this browser's `localStorage` and is sent only to fal.
- Every generate, geometry read (two requests: normals and depth), render, edit, layer split and SVG is a fal request
  billed to that key. Moving lights, looks and the grade are free.
- A key in a browser can be read by anything that runs on the page. Use a key you can revoke, and remove it from the
  key dialog on a shared machine.

Create a key at [fal.ai/dashboard/keys](https://fal.ai/dashboard/keys).

## Run it locally

Needs [Bun](https://bun.sh).

```sh
git clone https://github.com/egebese/lightstage.git
cd lightstage
bun install
bun run dev        # http://localhost:5317
```

| Command | What it does |
| --- | --- |
| `bun run dev` | Dev server on port 5317 |
| `bun run build` | Typecheck, then build to `dist/` |
| `bun run typecheck` | `tsc --noEmit` |
| `bun test src` | Unit tests |
| `bun run preview` | Serve the build |

The build uses relative asset paths, so `dist/` can be served from any path. Pushes to `main` are deployed to GitHub
Pages by `.github/workflows/pages.yml`.

## Keys

| Key | Action |
| --- | --- |
| `⌘/Ctrl` + `Z`, with `Shift` | Undo, redo |
| `\` | Show the original |
| `Y` | Compare, split |
| `Delete` | Remove the selected light |
| `Esc` | Deselect the layer or the light |
| `⌘/Ctrl` + `Enter` | Run the prompt |
| `⌘/Ctrl` + scroll | Zoom |

## How it works

1. **Geometry.** `google/nano-banana-3/dense-perception` returns a surface-normal map and a metric depth map for the
   photo. Which way the normals point is read off the depth map, so no convention is assumed.
2. **Preview.** A WebGL2 renderer lights the full-resolution normals with the rig, marches each light's shadow through
   the depth map at half size, blurs it into a penumbra, then tone-maps and grades.
3. **Render.** The preview is uploaded beside the source and sent to `google/nano-banana-3/edit` with the rig put into
   words. The model redraws the light properly: real shadows, speculars, colour.

| Step | fal endpoint |
| --- | --- |
| Generate | `google/nano-banana-3` |
| Edit, render | `google/nano-banana-3/edit` |
| Normals, depth | `google/nano-banana-3/dense-perception` |
| Layers | `google/nano-banana-3/layer-decomposition` |
| Vectors | `google/nano-banana-3/svg-layering` |

```
src/
  engine/      WebGL renderer, shaders, reading the maps, composing layers
  lib/         fal calls, the rig's maths, the looks, layer and SVG helpers
  components/  the panels, the viewport, the light rig
  actions.ts   what the buttons do
  store.ts     state (zustand), persisted to localStorage
```

## Limits

- The preview is an estimate made from model-drawn geometry. It is there to place light; the render is the picture.
- A light put below or behind a surface that would hide it shows as blotched or stepped shadow in the preview.
- Splitting into layers redraws what it cuts, so layers come out near the photo, not identical to it.
- Moving a layer leaves the normals and depth behind. Read the geometry again before lighting.
- Layer and text edits are not in the undo history.
- The scale of depth is assumed; the Depth slider corrects it.

## Contributing

Issues and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE) © Ege Beşe
