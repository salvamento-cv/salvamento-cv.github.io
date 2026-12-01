# Salvamento CV

App web **no oficial** para consultar circulares, series y resultados de las competiciones de salvamento y socorrismo de la Comunitat Valenciana.

- Fuente: documentos públicos de la [FSSCV](https://fsscv.es/proximas-competiciones/). Cada página enlaza al PDF oficial; si algo no cuadra, manda el documento oficial.
- Sin relación con la FSSCV ni la RFESS.
- No usa cuentas, cookies ni datos personales de quien la usa. Lo que eliges seguir se guarda solo en tu móvil.
- No se indexa en buscadores. Si quieres que se retire algún dato, abre un aviso en este repositorio.

## Estructura
- `index.html`, `app.js`, `theme.js`: la app (PWA).
- `data/data.js`: datos que usa la app, generados con `scripts/build_data.py`.
- `datos/`: una competición por archivo JSON y `calendario.json`.
- `scripts/parser.py`: lector de los PDFs de la federación (formato RFESS).
