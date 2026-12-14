# Verification

## Browser rendering

Chromium 153 headless via ANGLE Metal on an Apple M3 Pro, 14 December 2026. Each run drew to a 1,920 × 1,440 WebGL 2 canvas at 2× using 1.8 CSS-pixel marks, 80% opacity and 16 repeating colors. All rows were sent to the GPU. The heart and lung inputs use published coordinates. The 10 million points are deterministic uniform synthetic data.

Times in milliseconds from one run. The timer starts immediately before rendering and stops after a synchronous one-pixel readback. The first draw includes the buffer upload. All other columns are medians.

| Input | First draw | Short pan | Moving zoom | Full redraw |
| --- | ---: | ---: | ---: | ---: |
| Heart, 486,134 | 18.2 | 0.8 | 0.8 | 3.5 |
| Lung, 2,282,447 | 35.3 | 0.6 | 0.6 | 15.6 |
| Synthetic, 10,000,000 | 157.1 | 0.6 | 0.6 | 77.4 |

The benchmark in `tests/benchmark.spec.js` runs with `npm test`. It alternates a 40 CSS-pixel horizontal pan for 40 frames, draws 40 zoom previews from 1.05× through 1.245× and changes the zoom between 1.02× and 1× for 11 full redraws. GPU timing varies. In three runs, 10 million points took 0.6–0.7 ms for short pans and 77.4–88.5 ms for a full redraw.

At 100,000 or more points, the 2D renderer retains 192 extra physical pixels at each edge. Whole-pixel pans inside that margin reuse the image. Wheel and pinch gestures may temporarily resample that image. The map reprojects the original points when it leaves the cached area or after 100 ms without a zoom input. Color, selection and size changes invalidate the cache. A pixel regression compares cached panning to a new render and checks that the settled zoom matches a fresh draw. Selection and export use original coordinates.

These are renderer timings. They exclude download, file parsing, CPU color assignment, labels, browser event scheduling, compositing and physical display. They do not imply display frame rates. The [Mac benchmarks](https://github.com/arshamg/cellglass/blob/2581c408c0b3da45ec09e572ef5c5b996718e5d0/Docs/Performance.md) used an M4 Max and different rendering and timing methods. No head-to-head speed advantage has been demonstrated.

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
