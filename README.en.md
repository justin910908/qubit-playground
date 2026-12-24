# Qubit Playground

Interactive teaching material for quantum computing: one page per topic, each built around a simulation you can operate — move a parameter, watch the result, fix your intuition.

**Live site: <https://justin910908.github.io/qubit-playground/en/>**　·　[中文 README](README.md)

Good written introductions to quantum computing already exist. This site does not rewrite them; it offers what an article cannot: interaction. The site is in Traditional Chinese with a full English version.

## Topics

| # | Topic | What you can do |
|---|---|---|
| 1 | The qubit and the Bloch sphere | Drag the state, apply gates and see the rotation axis, measure and sample in the Z / X / Y bases |
| 2 | Interference | Tune a phase and watch two path amplitudes add or cancel; measure in the middle and the fringe disappears |
| 3 | Entanglement and CHSH | Build a Bell state with two gates, watch the reduced states shrink to the centre, push S beyond 2 |
| 4 | Deutsch's algorithm | Step gate by gate and see phase kickback happen |
| 5 | QFT, period finding and Shor | Turn a period into peaks; walk Shor for N = 15 and 21 all the way to the factors, failures included |
| 6 | Grover | Amplitude amplification, a rotation by 2θ per iteration, and what happens when you iterate too long |
| 7 | The dilution refrigerator and thermal photons | Set frequency and temperature, get the thermal photon number, see why GHz qubits live at mK |

Every page follows the same structure: goal → predict → widget → guided tasks → an analogy for engineers and its limits → misconceptions → self-check → math details → sources.

## Lecture mode

- Widgets go fullscreen (`F`) with text enlarged for projection.
- State is encoded in the URL: set up a scenario and copy its link; each page ships presets.
- Step-through topics accept `→` next, `←` back, `R` back to start (not while you are typing in an input field).
  In fullscreen the keys of a presenter clicker work too: `Space` / `Page Down` next, `Page Up` back, `Home` back to start;
  outside fullscreen these keys scroll the page as usual.
- After one online visit the site works offline (a service worker precaches everything; while there is a network, pages are still fetched from the server first, and the cached copy is used only if no answer arrives within 3 seconds).
  Without any network, run `npm run preview` locally.

## Physics correctness

"Physically correct, and visibly so" is the first priority.

- Conventions, formulas, assumptions, validity ranges and sources: [`docs/physics.md`](docs/physics.md) (Chinese)
- Cases you can verify with pen and paper: [`VERIFICATION.md`](VERIFICATION.md) (Chinese)
- Items still awaiting human review: [`NEEDS_REVIEW.md`](NEEDS_REVIEW.md) (Chinese)
- Four layers of tests: a fixed list of golden cases (`tests/golden.test.ts`); closed forms against brute-force simulation; random circuits compared one by one with Qiskit (pinned);
  and an independently written program that computed the answers to a separate set of 100 cases, which are compared one by one with this site's simulation core. That program was produced by an automated agent that was given only `docs/physics.md` and the inputs of these cases, never this code.
  The fourth layer is not a human review; human review of the physics is tracked in `NEEDS_REVIEW.md`.

Found a mistake? Please open an [issue](https://github.com/justin910908/qubit-playground/issues).

## Development

Node.js ≥ 22.23.4 (24 recommended).

```bash
npm ci
npm run dev        # dev server at http://localhost:4321/qubit-playground/
npm run check      # lint + type check + tests
npm run build      # writes dist/ (with the offline sw.js, and checks for external resources)
npm run preview    # serve the build
npm run smoke      # with build + preview running: open every page in a headless browser; fails on errors and on any request that leaves the site
```

`node tools/smoke.mjs --fullscreen --width 1280 --height 720` also checks that nothing sticks out sideways in lecture mode (fullscreen); content taller than the screen scrolls and is not reported;
`node tools/smoke.mjs --offline` cuts the network at the end and loads every page again from the offline cache.

`npm run preview` registers the offline service worker on `localhost:4321`. When you later run `npm run dev` on the same address,
the development pages remove it and reload once, so you do not see stale cached content.
Should old content still show up: browser DevTools → Application → Service Workers → Unregister (or clear the site data of `localhost:4321`).

### Deployment

Every push to `main` runs the GitHub Actions workflow [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml): lint → type check → tests → build → deploy to GitHub Pages; if any step fails, nothing is deployed.
Pull requests are checked but not deployed. The GitHub Pages source must be "GitHub Actions" (Settings → Pages).

Regenerating the Qiskit reference data (rarely needed):

```bash
python -m venv tools/.venv
tools/.venv/bin/pip install -r tools/requirements.txt      # Windows: tools/.venv/Scripts/pip
tools/.venv/bin/python tools/gen_reference.py
```

- Architecture and technology choices: [`PLAN.md`](PLAN.md) (Chinese) · decision log: [`DECISIONS.md`](DECISIONS.md) (Chinese)
- Adding a topic: [`MODULE_GUIDE.md`](MODULE_GUIDE.md) (Chinese; one new folder, no platform changes)
- The simulation core in `src/core/` is a UI-independent pure TypeScript library: state vector, density matrices and noise channels, stabilizer tableau / Pauli frame, Hermitian eigensolver, seedable RNG.

## Privacy

A purely static site: no backend, no login, no personal data, no tracking analytics, no external resources
(the last step of `npm run build` inspects the output and fails on any external resource; `npm run smoke` then confirms in a real browser that no request leaves the site).

## Licence

- Code: [MIT](LICENSE)
- Teaching content (text and figures): [CC BY-NC-SA 4.0](LICENSE-CONTENT.md)
- Third-party components (KaTeX and its fonts, Preact, Astro and others): [their own licences in full](public/THIRD-PARTY-LICENSES.txt)

© 2026 Yu-Che (Justin) Lee
