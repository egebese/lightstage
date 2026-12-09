# Contributing

Thanks for wanting to make Lightstage better. Bug reports, fixes, new looks and ideas are all welcome.

## Before you start

- **A bug:** open an issue with what you did, what you expected and what happened. A screenshot of the Lit and the
  Normals view helps a lot with lighting bugs, as does the browser and GPU.
- **A feature:** open an issue first if it is more than a small change, so we can agree on the shape before you
  write it.
- **A security problem** (anything about how the fal key is kept or sent): do not open a public issue. Use
  [Report a vulnerability](https://github.com/egebese/lightstage/security/advisories/new).

## Setup

Needs [Bun](https://bun.sh).

```sh
git clone https://github.com/egebese/lightstage.git
cd lightstage
bun install
bun run dev        # http://localhost:5317
```

You need your own fal key to generate, read geometry or render. Lighting a photo whose maps are already read costs
nothing, so most work on the rig and the renderer needs only a few requests.

## Checks

Run these before you open a pull request. CI runs the same ones.

```sh
bun run typecheck
bun test src
bun run build
```

## Guidelines

- Keep a change to one thing. Unrelated clean-up goes in its own pull request.
- Follow the code that is there: TypeScript, React function components, state in `src/store.ts`, fal calls only in
  `src/lib/fal.ts`, what a button does in `src/actions.ts`.
- Comments say why, not what.
- No new dependency without a reason given in the pull request.
- A change to how something looks or lights needs a before and after screenshot.
- Add a test for logic that can be tested without a GPU or the network (`src/lib`).
- Never commit a key, and never log one.

## A new look

Looks live in `src/lib/presets.ts`. A look is a rig: its lights, ambient, bounce and rim. Add it to its group, give
it the two swatch colours of its key and its shade, and check it on a portrait and on an object.

## Pull requests

1. Fork, and branch from `main`.
2. Make the change and run the checks.
3. Open the pull request with what changed and why, and how you checked it.

## License

By contributing you agree that your contribution is licensed under the [MIT License](LICENSE).
