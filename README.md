<img src="logo.svg" width="96" alt="">

# Gleitschirm-Simulator

A paragliding simulator in the browser: <https://parasim.wbg.gg>

It can be installed as an app and works offline after the first visit.

- `index.html`: the whole game, with [three.js](https://threejs.org) bundled in (MIT, see `THIRD-PARTY-three.js-LICENSE.txt`)
- `sw.js`, `manifest.webmanifest`: offline support and installation
- `logo.svg`, `icons/`: logo and the PNG icons rendered from it

GitHub Pages serves the `gh-pages` branch. To publish `main`:

```sh
git push origin main main:gh-pages
```

To try it locally: `python3 -m http.server`, then open <http://localhost:8000>.
