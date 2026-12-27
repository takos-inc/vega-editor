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

Build the root-origin bundle with `npm run vendor` followed by `npm run build:only -- --base=/`. The vendoring step copies the lockfile-selected Monaco Editor assets to `public/monaco/vs`; the editor loads those local files instead of requesting Monaco from a CDN. Monaco Editor, its React wrapper, and its loader license texts are copied under `public/licenses/` and included in the static output. The Edge asset manifest must include the generated Monaco files and stay within the provider's `<= 512` files and `<= 128 MiB` limits.

The v1 artifact and v2.0.0 tag remain immutable historical releases. This local candidate's Edge v2 module pins a new manifest after the generated files under `deploy/takoform-edge-v2/artifacts/assets` have been committed. For later updates, run `node scripts/generate-edge-v2-manifest.mjs --asset-commit <commit-sha>`; the generator verifies that candidate assets match that Git commit, reuses pinned v1 data, examples, and images, checks digests, and rejects bundles beyond the Edge limits. Do not rewrite existing manifests or tags.

## Validation

```sh
cd deploy/takoform-edge-v1
tofu init -backend=false
tofu validate
```
