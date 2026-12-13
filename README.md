# Vega Editor (Takosumi / Takoform Edge)

Interactive IDE for authoring, debugging, and visualizing Vega and Vega-Lite chart specifications directly in the browser.

This repository packages the upstream [vega/editor](https://github.com/vega/editor) client-side web application built from source for one-click deployment on **Takosumi** and **Takoform Edge** using a **static-only `WorkerVersion`** (`handlers = []`, zero Worker code bundles, zero WfP scripts).

## Upstream Attribution & License

- **Upstream project**: [vega/editor](https://github.com/vega/editor)
- **Upstream author**: Vega / Interactive Data Lab (University of Washington)
- **License**: `BSD-3-Clause` (see the upstream `LICENSE` file in this repository)

## Deployment Architecture

The OpenTofu module under [`deploy/takoform-edge-v1/`](deploy/takoform-edge-v1/) provisions a pure static-asset Edge Worker using `registry.opentofu.org/takos-inc/edge` (`v1.0.1`):

- `edge_module_worker.app`
- `edge_static_asset_bundle.assets` (immutable `StaticAssetBundle/1.0.0` pinned by Git commit SHA and SHA-256 digest)
- `edge_worker_version.app` (`handlers = []`, `run_worker_first = false`, `not_found_handling = "single_page_application"`, zero Worker scripts)
- `edge_worker_deployment.app` (`weight = 10000`)
- `edge_worker_endpoint.app`

## Build Notes

Built from upstream source with Vite (`vite build --base=/`) for root-origin hosting. All 75 Vega datasets plus a curated cross-category gallery of 44 Vega and 51 Vega-Lite examples (with matching preview thumbnails compiled into `index.json`) are included to fit cleanly within `StaticAssetBundle/1.0.0` limits (`<= 512` files, `<= 128 MiB`).

## Validation

```sh
cd deploy/takoform-edge-v1
tofu init -backend=false
tofu validate
```
