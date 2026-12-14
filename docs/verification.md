# Verification

## Browser rendering

On this Apple M3 Pro, full redraws of the clustered 10 million cells took **2.6 ms with WebGPU and 53.8 ms with WebGL 2**. A short pan took 0.5 and 0.6 ms respectively. WebGPU draws a representative cell per occupied pixel. WebGL blends overlapping marks, so the two modes produce different images. The advantage depends on point distribution, display size and GPU.

### 2D measurements in milliseconds

Each entry is the median of [three runs](browser-benchmark.json) of [the same browser benchmark](../tests/benchmark.spec.js) on 14 December 2026. Each run used headless Chromium 153 on macOS, hardware WebGPU and ANGLE Metal for WebGL. The canvas measured 1,920 × 1,440 physical pixels at 2×, with 1.8 CSS-pixel marks and 80% opacity.

| Input | Renderer | First draw | Short pan | Moving zoom | Full redraw | Redraw p95 |
|---|---|---:|---:|---:|---:|---:|
| Heart, 486,134 | WebGPU | 18.3 | 0.5 | 1.1 | 1.1 | 1.2 |
| Heart, 486,134 | WebGL 2 | 13.2 | 0.6 | 0.6 | 2.2 | 2.5 |
| Lung, 2,282,447 | WebGPU | 13.4 | 0.5 | 1.5 | 1.4 | 1.6 |
| Lung, 2,282,447 | WebGL 2 | 22.9 | 0.6 | 0.6 | 11.8 | 12.9 |
| Uniform, 10 million | WebGPU | 66.5 | 0.5 | 6.2 | 5.2 | 5.8 |
| Uniform, 10 million | WebGL 2 | 125.1 | 0.6 | 0.6 | 52.8 | 58.9 |
| Clustered, 10 million | WebGPU | 47.6 | 0.5 | 2.7 | 2.6 | 2.8 |
| Clustered, 10 million | WebGL 2 | 69.8 | 0.6 | 0.6 | 53.8 | 74.0 |

Each timer starts before issuing draw commands and ends after reading one pixel from the finished frame. WebGL uses readPixels. WebGPU copies to a buffer and waits for it to map. These calls have different overheads. Timings exclude file access, color assignment, labels, event handling, compositing and display. They cannot establish the visible frame rate.

- The first draw includes buffer upload with the pipelines already created. WebGL goes first for this single sample per run. Heart startup varied and WebGL had the faster median.
- For each phase the two renderers alternate order across 40 samples. Short pans alternate between zero and 40 CSS pixels. Moving zoom goes from 1.05× to 1.245×. WebGL can rescale the previous image during the gesture and reprojects after 100 ms of inactivity. WebGPU reprojects every zoom step, which takes longer and keeps fine detail current.
- Full redraws start after a warm-up. Each step increases zoom by 0.002 and moves the center by 0.003 world units. The table reports the median and the 38th sorted sample per run, then the median of each across runs.

### Compare with Cellglass for Mac

We also ran the [Cellglass v1.0.0 Metal renderer](https://github.com/arshamg/cellglass/blob/v1.0.0/Sources/Renderer.swift) on the **same M3 Pro**. The table compares median full redraw times in milliseconds. The [published v1.0.0 report](https://github.com/arshamg/cellglass/blob/v1.0.0/Docs/Performance.md#native-graphics-and-selection) used a different Mac.

| Input | WebGPU, M3 Pro | Metal, M3 Pro | Published Metal, M4 Max |
|---|---:|---:|---:|
| Heart preview, 486,134 | 1.1 | 1.79 | 0.911 |
| Clustered, 10 million | 2.6 | 2.02 | 1.09 |

The local Metal measurement used a temporary release-mode Swift test. It loaded the same Float32 coordinates and group codes into the upstream shared buffers and called PlotRenderer with the default Style, no mask or focus, and a 1,920 × 1,440 offscreen texture at 2×. The downloaded app's heart file and Cells.metal matched the source assets byte for byte. The renderer and shader were unchanged. This test excluded the file reader, the app window and display. The desktop binary was not launched.

For each of three runs, one warm-up preceded the 40 [pan and zoom steps](https://github.com/arshamg/cellglass/blob/v1.0.0/Tests/Harness.swift#L660-L669). Local Metal run medians in milliseconds were 1.823, 1.778 and 1.788 for heart, and 2.038, 2.017 and 2.005 for 10 million. The web and native trials ran separately. The browser verifies both inputs against the [published CRC32 values](https://github.com/arshamg/cellglass/blob/v1.0.0/Docs/measurements.json) for Float32 positions and cell-type codes. The clustered case recreates the map portion of the synthetic fixture. The uniform case is a separate stress test.

The browser was faster on the heart input and Metal was faster on the larger input in these runs. On heart, the native default blends individual marks and WebGPU chooses one representative per pixel. At 10 million both use a grid. Mark sizes and framing differ. The native clock stops on Metal completion and the browser waits for a pixel readback. The [published window test](https://github.com/arshamg/cellglass/blob/v1.0.0/Docs/Performance.md#panning-in-a-real-window) measures a different part of the interaction. We haven't measured input-to-display latency for the browser app.

Run `npm test` after the [setup steps](../README.md#verify) for heart, lung and uniform data. For the additional clustered input, run `uv run tools/native-input.py` first, or run the script with Python 3.12 and NumPy 2.5.5. This produces a local 90 MB file outside both app distributions. The test prints the driver, adapter and timing summaries. On headless Linux use `xvfb-run -a npm test`. The test browser uses a virtual display and SwiftShader for software Vulkan and WebGPU. Use hardware results for performance comparisons.

### What the renderer shows

WebGPU runs on eligible 2D maps from 100,000 through 16,777,216 rows, with marks at most eight physical pixels across and buffers within device limits. Every point is projected. For coincident centers, selected cells take priority, then higher color intensity, then later row number. Opacity applies to the representative. Empty pixels can take color from a nearby center within the point radius. Inspect and brush operations use the original point coordinates.

Use **Display → Blend overlapping cells** for WebGL 2. The app also uses WebGL for unsupported browsers, larger marks, out-of-range buffers, small maps, 3D and WebXR. A WebGPU device error displays a warning and switches the view to WebGL. Both renderers cache up to 192 extra physical pixels on each edge of dense maps for panning. Changes to the data, colors, selection, size or opacity invalidate the cache.

### 3D zoom and Fit selection

The slider covers 10% to 30,000% on a logarithmic scale. Input events share one scheduled frame with the wheel and pinch controls. For dense 3D maps, WebGL can rescale the last depth-tested image while zooming. Larger changes refresh that image. Release or a 100 ms pause triggers a full redraw.

On the 486,134-cell heart PCA, a [Chromium rendering test](../tests/renderer.spec.js) measured **0.7 ms per preview** in both runs on the M3 Pro. Full draws took **2.5 ms and 2.2 ms**. These are per-run medians at 1,920 × 1,440 pixels. Each mode warmed up once, then zoomed from 101% to 121% in 21 steps. The test used uniform white marks and waited for a pixel readback after every step. This measures rendering, excluding input handling, labels and display time. The final frame matched a fresh draw pixel for pixel.

Fit selection computes bounds in the current viewing plane and pans and zooms together over 420 ms. The fitted region becomes the 100% view. Tests cover a small off-center box, a rotated group, interruption and reduced motion.

### Click to zoom

The camera divides each coordinate range into 12 bins. It finds the three-bin-wide neighborhood in each dimension with the greatest total positive expression or, for groups, the highest cell count. The center is the weighted mean inside that neighborhood. Existing selections constrain gene focus.

The first click centers a gene, group or point at 300% in 300 ms. When switching targets from a zoomed view, the camera pans and zooms in one 480 ms motion. The distance on screen controls how far the camera pulls back. Manual zoom above 100% sets the next destination scale. A reset clears it. Reduced motion goes straight to the destination.

The previous route stopped at the map center. After a manual pan on the heart map at the old 250% zoom, this took the next cell 234 pixels off the direct path in a Chromium test. The test now checks that the marker stays within one pixel of the line at each sampled frame and continues approaching the center through the widest point. It also checks that nearby cells stay above 240% when starting at 300%. Separate browser checks cover the wider view between TTN and PECAM1, rapid changes at a custom scale, cancellation and reduced motion.

The center calculation for TTN alone took 3.24 ms median and 7.94 ms p95 in Node on this M3 Pro, with one warm-up and 40 passes through 486,134 heart rows. This excludes gene loading, color calculation, rendering and the transition. Browser tests check the location in both comparison panes, the individual cell marker, mobile controls, selection counts and cancellation by drag or reset.

## Scope of testing

- Chromium on macOS drew the heart, lung and 3D maps. The original 38,220,940-byte CSC heart excerpt opened with h5wasm through the file picker. Both that input and the packed map showed 49.7% nonzero TTN values. The packed TTN column has 241,824 nonzero entries.
- The served version initially reads 5,833,608 bytes of 3D positions and 486,134 bytes of group codes. Other fields, genes and maps load on demand. The offline build uses local script files to avoid file-origin fetch restrictions. A direct file launch, gene lookup and local H5AD import made no HTTP requests.
- The suite checks dense, compressed CSR and CSC HDF5 fixtures, fixed-width labels and CSV IDs in a Zarr 2 directory, and a numeric Zarr 3 map. A fixed-width string fixture caught a reader that treated an iterable as a numeric array and merged two groups. The corrected reader keeps the two selected IDs and associated values.
- A browser check of the lung dataset host found cross-origin range reads blocked. The catalog therefore ships repacked map files. All 52 coordinate and group arrays match the upstream checksums. This does not verify full-matrix loading for every publisher file.
- Desktop and phone-width screenshots were inspected. A separate screenshot review flagged the hidden mobile legend, the gene limit and map-only data. The UI now names the mobile drawer, shows the search count and links map-only views to their full datasets.
- Physical headsets, Safari, Firefox, mobile hardware and the complete multi-gigabyte matrices have not been validated. The unsupported-VR path is covered in Chromium.

## Reproduce packaged data

Use the [original checkout](https://github.com/arshamg/cellglass/tree/2581c408c0b3da45ec09e572ef5c5b996718e5d0) at the linked commit. From the browser project, after installing dependencies, run the following with its path. The second command reads about 61 MB of version-checked binary ranges from CZ CELLxGENE. It verifies the position and cell-type CRC32 values before writing the catalog.

```sh
node tools/pack.js /path/to/cellglass/Resources/Heart.h5ad
node tools/catalog.js /path/to/cellglass
```

See [data sources and credits](../CREDITS.md).
