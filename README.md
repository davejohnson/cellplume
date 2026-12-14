# Cellplume

Explore single-cell expression locally in your browser. WebGPU accelerates dense 2D maps. WebGL 2 handles 3D, VR and browsers without WebGPU. Search for **TTN** in the adult heart map and choose **Compare** to see which groups express it. The two maps pan and zoom together.

![Adult human heart cell types alongside TTN expression](docs/compare.png)

## Open it

[Visit Cellplume](https://davejohnson.github.io/cellplume/) or [open the explorer directly](https://davejohnson.github.io/cellplume/explore.html).

If you have the portable folder, open **offline/index.html** in Chrome. Keep its assets together. There is no server, account or installation. If you have the source checkout, use the Node version in `.nvmrc` to create the folder once.

```sh
npm ci --ignore-scripts
npm run offline
```

For development run `npm run dev`. For static hosting run `npm run build` and serve the contents of `dist` over HTTPS. Use `npm run preview` for a local preview. Only the served version supports the recommended WebXR setup. The offline build inlines the worker and its codecs, adding about 7 MB of JavaScript. The served version loads the codecs only when a file needs them.

## Explore

- The [heart map](docs/desktop.png) opens in 3D using saved PCA coordinates. Choose **2D** for UMAP. The excerpt contains 486,134 cells and nuclei and 24 genes. A missing search result only means the feature is outside this excerpt.
- Check the desktop footer for the active renderer. In WebGPU mode, one cell represents each occupied pixel. Selected cells take priority, then stronger expression. Turn on **Display → Blend overlapping cells** to see overlapping marks with WebGL 2. Selection counts and CSVs always use the underlying rows.
- Choose a gene from search, the pinned list, a profile or a summary column to zoom to the area with the highest total positive expression. Click the current gene name to refocus. With a selection, only selected cells guide the camera. If none of the eligible cells has a positive value, the view stays put. This is a navigation aid. Other expressing cells can lie outside the view.
- Click a group label on the map or a row in the legend to zoom to the main cluster. The selection includes the entire group. **Fit selection** smoothly frames every selected cell while keeping the current viewing angle. With reduced motion enabled, it goes straight to the final view. Click an individual point to center it and see its coordinates and gene profile.
- When you switch genes, groups or points, the map pans and zooms together. Nearby targets stay in close view. Longer moves pull back farther before returning to the same detail level. The default is 300%. Drag the zoom slider, scroll, pinch or use the zoom buttons to set a different level above 100%. Choose **Fit map**, double-click the plot or press **0** to restore the overview and default zoom behavior.
- Drag a box or lasso across the map. Add, intersect or subtract selections. Use Ctrl or ⌘ with Z to undo and Shift Z to redo. Click the nonzero percentage to select cells with a finite, nonzero value.
- Choose **Custom scatter** from the map menu to plot genes, numeric annotations or row number. Pin multiple genes and compare by group. Summary colors scale separately for each gene. Dot area shows the nonzero fraction among finite measurements. Summaries include all cells.
- The explorer opens the first available [3D map](docs/pca.png). Datasets with only two coordinates open in 2D. In 3D, drag to rotate and hold Ctrl or ⌘ to pan. A 3D brush selects through the volume. On a compatible WebXR headset, open the HTTPS site and choose **VR** in 3D. Look around the map and use the controller trigger to turn it.
- Choose **Export** to save the active point layer at 2× as PNG or save selected rows as CSV. With no selection the CSV includes every row. Missing numeric values are blank. Formula-like strings receive a leading apostrophe.
- On a [phone](docs/mobile.png), use the top-left drawer for groups and display controls. Pinch to zoom.

## Bring data

Open a local H5AD file or Zarr folder through **Open**. You can also drop an H5AD onto the plot. Files stay local. A worker reads HDF5 through WebAssembly and Zarr through Zarrita. Dense, CSR and CSC matrices, compatible layers and a raw matrix fallback are supported. Values are read as Float32. The log color scale leaves the stored values unchanged.

The viewer prefers UMAP, t-SNE, PCA and spatial maps in AnnData `obsm`. It reads up to the first three components. Without a saved map it plots the first two genes or a gene against row number. It does not calculate embeddings. A numeric map must have finite coordinates. The viewer limits inputs to 20 million rows and 8,192 groups per field. Device memory, compression and file layout can impose much lower limits. HDF5 plugins and arbitrary Zarr codecs are outside the tested scope. Use trusted files.

The catalog has 52 full-coordinate maps including the [2.28 million-cell lung atlas](docs/lung.png). Maps carry annotations and sequential row IDs. For expression and original IDs, download the full H5AD from the publisher using the size-labeled link and open the file locally. That action contacts the publisher. The browser manages the download. The app has no upload, analytics or server endpoints.

This is an independent implementation inspired by [Cellglass for Mac](https://github.com/arshamg/cellglass). It is for research visualization. There is no persistent on-disk gene index, linked gene embedding, pair-matrix view or native download manager. Repeated genes use a memory cache. Large CSR column scans and CSC row scans can take time. See [credits and licenses](CREDITS.md).

## Verify

```sh
npx playwright install chromium --only-shell
npm test
```

The suite builds both distributions and exercises local file reads, browser controls, export, map integrity and rendering. To also use the original heart excerpt for the H5AD import test, set `HEART_H5AD` to the absolute path of the original `Heart.h5ad` before running the suite. The default test makes a dense H5AD from the real heart UMAP, annotations and TTN values.

[Performance measurements, browser coverage and data reproduction](docs/verification.md)
