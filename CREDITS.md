# Credits

Cellglass Web is an independent browser implementation inspired by
[Arsham Ghahramani’s Cellglass](https://github.com/arshamg/cellglass/tree/2581c408c0b3da45ec09e572ef5c5b996718e5d0).
The original project supplied the heart excerpt, dataset locations, HDF5 chunk
offsets, category labels and reference checksums. No endorsement is implied.

## Data

The datasets were curated and distributed through [CZ CELLxGENE Discover](https://cellxgene.cziscience.com/)
under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
The initial heart excerpt retains 486,134 cells and nuclei, the UMAP, first
three PCA components, selected annotations and 24 gene expression columns.
The 52 catalog maps retain published UMAPs and categorical fields. These are
overlapping datasets. Map and excerpt row IDs are sequential. We separated
and compressed the arrays for on-demand reads. No embeddings were inferred.

- [Heart Cell Atlas](https://cellxgene.cziscience.com/collections/b52eb423-5d0d-4645-b217-e1c6d38b2e72).
  Litviňuková, M., Talavera-López, C., Maatz, H. et al.
  [Cells of the adult human heart](https://doi.org/10.1038/s41586-020-2797-4).
- [Human Lung Cell Atlas](https://cellxgene.cziscience.com/collections/6f6d381a-7701-4781-935c-db10d30de293).
  Sikkema, L. et al. [An integrated cell atlas of the lung in health and disease](https://doi.org/10.1038/s41591-023-02327-2).
- [Tabula Sapiens Consortium](https://cellxgene.cziscience.com/collections/e5f58829-1a66-40b5-a624-9046778e74f5).
  [The Tabula Sapiens](https://doi.org/10.1126/science.abl4896).
- [Human Retina Atlas](https://cellxgene.cziscience.com/collections/af893e86-8e9f-41f1-a474-ef05359b1fb7).
  Liang, Q. et al. [A multi-omics atlas of the human retina at single-cell resolution](https://doi.org/10.1016/j.xgen.2023.100298).

## Software

HDF5 support uses h5wasm from the National Institute of Standards and Technology
(NIST). The web build includes the original h5wasm and HDF5 notices, along
with the licenses for the other bundled dependencies. Inter is supplied by
Fontsource and the interface icons are from Lucide.
