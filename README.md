<img src="logo.svg" width="96" alt="">

# Gleitschirm-Simulator

A paragliding simulator in the browser: <https://parasim.wbg.gg>

It can be installed as an app and works offline after the first visit.

## Controls

Each thumb is one hand: drag down to pull, drag sideways to shift weight. The buttons at the bottom choose which line that hand pulls:

| Line | One side | Both sides |
| --- | --- | --- |
| Bremse (brake) | turn | slow down, flare; too much stalls |
| Ohr (outer A line) | slight turn | big ears: about 2.7 m/s sink, steer with weight |
| A | collapse on that side | frontal collapse |
| B | hard turn | B-stall: about 7.5 m/s sink |
| C | flat turn without the brakes | slow flight; fully down stalls |

Keys: `A`/`D` pull left/right, `S` both, `←`/`→` weight, `1`-`5` line, `O` big ears, `W` speed bar, `C` view, `M` sound, `P` pause.

The start menu offers five canopy prints.

## Files

- `src/`: the source. `physics.js` is the flight model, `world.js` the valley and the air, `scenery.js` the landscape, `wing.js` canopy and lines, `prints.js` the canopy prints, `pilot.js`, `input.js`, `sound.js`, `main.js` the rest, `index.html` the page around it
- `index.html`: the built game in a single file, with [three.js](https://threejs.org) bundled in (MIT, see `THIRD-PARTY-three.js-LICENSE.txt`)
- `sw.js`, `manifest.webmanifest`: offline support and installation
- `logo.svg`, `icons/`: logo and the PNG icons rendered from it

Build with `npm install` and `npm run build`. `node tools/physics-test.mjs` prints speed and sink rate for each manoeuvre.

The canopy's cells, ribs and line cascade are adapted from the paraglider in the [Würzburg flyover](https://wuerzburg.wbg.gg).

## Publishing

GitHub Pages serves the `gh-pages` branch. To publish `main`:

```sh
git push origin main main:gh-pages
```

To try it locally: `python3 -m http.server`, then open <http://localhost:8000>.
