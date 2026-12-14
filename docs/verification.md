# Verification

## Browser rendering

On this Apple M3 Pro, full redraws of the clustered 10 million cells took **2.6 ms with WebGPU and 53.8 ms with WebGL 2**. A short pan took 0.5 and 0.6 ms respectively. WebGPU draws a representative cell per occupied pixel. WebGL blends overlapping marks, so the two modes produce different images. The advantage depends on point distribution, display size and GPU.

### Measurements in milliseconds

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

The [native report](https://github.com/arshamg/cellglass/blob/2581c408c0b3da45ec09e572ef5c5b996718e5d0/Docs/Performance.md#native-graphics-and-selection) gives **0.911 ms** for heart preview and **1.09 ms** for the clustered 10 million points on an M4 Max. The corresponding WebGPU times here were **1.1 ms** and **2.6 ms** on an M3 Pro. The browser has not demonstrated a speed advantage over native.

We matched the [camera steps](https://github.com/arshamg/cellglass/blob/2581c408c0b3da45ec09e572ef5c5b996718e5d0/Tests/Harness.swift#L660-L669), resolution and scale. The browser verifies both inputs against the [published CRC32 values](https://github.com/arshamg/cellglass/blob/2581c408c0b3da45ec09e572ef5c5b996718e5d0/Docs/measurements.json) for Float32 positions and cell-type codes. The clustered case recreates the map portion of the synthetic fixture. The uniform case is a separate stress test. The Mac uses different default styling, framing and rendering thresholds, and waits for Metal completion without a pixel readback. Compare both apps on one machine with the same styling and timing boundaries before drawing conclusions about the platforms.

Run `npm test` after the [setup steps](../README.md#verify) for heart, lung and uniform data. For the additional clustered input, run `uv run tools/native-input.py` first, or run the script with Python 3.12 and NumPy 2.5.5. This produces a local 90 MB file outside both app distributions. The test prints the driver, adapter and timing summaries. On headless Linux use `xvfb-run -a npm test`. The test browser uses a virtual display and SwiftShader for software Vulkan and WebGPU. Use hardware results for performance comparisons.

### What the renderer shows

WebGPU runs on eligible 2D maps from 100,000 through 16,777,216 rows, with marks at most eight physical pixels across and buffers within device limits. Every point is projected. For coincident centers, selected cells take priority, then higher color intensity, then later row number. Opacity applies to the representative. Empty pixels can take color from a nearby center within the point radius. Inspect and brush operations use the original point coordinates.

Use **Display → Blend overlapping cells** for WebGL 2. The app also uses WebGL for unsupported browsers, larger marks, out-of-range buffers, small maps, 3D and WebXR. A WebGPU device error displays a warning and switches the view to WebGL. Both renderers cache up to 192 extra physical pixels on each edge of dense maps for panning. Changes to the data, colors, selection, size or opacity invalidate the cache.

## Scope of testing

- Chromium on macOS drew the heart, lung and 3D maps. The original 38,220,940-byte CSC heart excerpt opened with h5wasm through the file picker. Both that input and the packed map showed 49.7% nonzero TTN values. The packed TTN column has 241,824 nonzero entries.
- The served version initially reads 3,889,072 bytes of positions and 486,134 bytes of group codes. Other fields, genes and maps load on demand. The offline build uses local script files to avoid file-origin fetch restrictions. A direct file launch, gene lookup and local H5AD import made no HTTP requests.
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
