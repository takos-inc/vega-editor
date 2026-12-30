# Vega Editor (Takosumi / Takoform Edge)

Interactive IDE for authoring, debugging, and visualizing Vega and Vega-Lite chart specifications directly in the browser.

This repository packages the upstream [vega/editor](https://github.com/vega/editor) client-side web application built from source for one-click deployment on **Takosumi** and **Takoform Edge** using a **static-only `WorkerVersion`** (`handlers = []`, zero Worker code bundles, zero WfP scripts).

## Upstream Attribution & License

- **Upstream project**: [vega/editor](https://github.com/vega/editor)
- **Upstream author**: Vega / Interactive Data Lab (University of Washington)
- **License**: `BSD-3-Clause` (see the upstream `LICENSE` file in this repository)

## Deployment Architecture

The OpenTofu module under [`deploy/takoform-edge-v1/`](deploy/takoform-edge-v1/) provisions a pure static-asset Edge Worker using `registry.opentofu.org/takos-inc/edge` (`v1.0.1`). The [`deploy/takoform-edge-v2/`](deploy/takoform-edge-v2/) module uses the same immutable asset-manifest flow with the Edge v2 provider:

- `edge_module_worker.app`
- `edge_static_asset_bundle.assets` (immutable `StaticAssetBundle/1.0.0` pinned by Git commit SHA and SHA-256 digest)
- `edge_worker_version.app` (`handlers = []`, `run_worker_first = false`, `not_found_handling = "single_page_application"`, zero Worker scripts)
- `edge_worker_deployment.app` (`weight = 10000`)
- `edge_worker_endpoint.app`

## Build Notes

Build the root-origin bundle with `npm run vendor` followed by `npm run build:only -- --base=/`. The build collects the original text of every Vega and Vega-Lite example into one catalog per mode. Selecting an example downloads only its mode's catalog; the menu metadata stays in the app bundle. `npm run start` also regenerates the catalogs after vendoring for local development. Monaco is bundled from its ESM source by Vite; the bundled sanitizer resolves to the pinned `dompurify` dependency. Vite preserves the checkout's ignored `public/monaco` cache but omits its copied AMD files from `dist/`. Monaco Editor, its React wrapper, and its loader license texts are copied under `public/licenses/`; the DOMPurify Apache license is emitted from the pinned package into the static output.

The v1 artifact and v2.0.0 tag remain immutable historical releases. To see the exact asset selection before assembling a candidate, run `node scripts/generate-edge-v2-manifest.mjs --plan-output <path-outside-repo>`. It selects the built app assets, both catalogs, all data files, and every thumbnail actually named by the example menus. The plan lists `newFiles` to copy from `dist/`; it reuses v1 files only when their bytes match this build. Individual spec files and thumbnails outside the menus are not needed in the Edge bundle. After the selected new files under `deploy/takoform-edge-v2/artifacts/assets` have been committed, run `node scripts/generate-edge-v2-manifest.mjs --asset-commit <commit-sha>`. The generator verifies those bytes against both `dist/` and the Git commit, rejects missing or extra candidate assets, and enforces `<= 512` files and `<= 128 MiB`. Do not rewrite existing manifests or tags.

## Validation

```sh
npm run lint
npx tsc --noEmit
npx vitest run
npm run build:only -- --base=/
VEGA_E2E_BUILT=1 npx playwright test tests/e2e/test-runtime/offline-monaco.test.ts --project=chromium

cd deploy/takoform-edge-v1
tofu init -backend=false
tofu validate
```
