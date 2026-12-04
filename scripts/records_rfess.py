"""Lector de los Récords de España de la RFESS (PDF de https://rfess.es/deporte/records-en-vigor/).

Cada página individual tiene dos columnas (femenina a la izquierda, masculina a la derecha) y las pruebas
siempre en el mismo orden según la categoría. El texto del PDF sale desordenado, pero las marcas no:
se leen en orden por columna y se asignan a las pruebas de esa página. Si el número de marcas no cuadra,
la página se descarta (mejor no poner un récord que poner uno equivocado).

Resultado en datos/records-rfess.json:
  {"fecha": "2026-10-01", "fuentes": [...], "records": {"100 m socorrista|infantil|femenina|25": 60.31, ...}}
Uso a mano:  python3 scripts/records_rfess.py datos/records-rfess.json PDF [PDF...]
"""
import json, re, sys
from pathlib import Path

PAGINA = "https://rfess.es/deporte/records-en-vigor/"
ORDEN = {
    "infantil": ["100 m natación con obstáculos", "100 m remolque de maniquí con aletas", "50 m remolque de maniquí", "100 m socorrista"],
    "cadete": ["200 m natación con obstáculos", "100 m remolque de maniquí con aletas", "100 m combinada de salvamento",
               "50 m remolque de maniquí", "200 m supersocorrista"],
    "mayores": ["200 m natación con obstáculos", "100 m remolque de maniquí con aletas", "100 m combinada de salvamento",
                "50 m remolque de maniquí", "100 m socorrista", "200 m supersocorrista"],
    "cortas": ["50 m natación con obstáculos", "50 m remolque de maniquí con aletas", "50 m combinada de salvamento",
               "25 m remolque de maniquí", "50 m socorrista", "100 m supersocorrista"],
}
MARCA = re.compile(r"(\d{2}):(\d{2})[;,.](\d{2})")


def junto(t):
    return re.sub(r"\s+", "", t).upper()


def categoria(cab):
    for k, c in (("INFANTI", "infantil"), ("CADETE", "cadete"), ("JUVENI", "juvenil"), ("JÚNIO", "junior"),
                 ("JUNIO", "junior"), ("ABSOLUT", "absoluto"), ("MÁSTER", None), ("MASTER", None)):
        if k in cab:
            return c
    return None


def leer_pagina(texto):
    """Devuelve ({clave: segundos}, aviso). Texto con disposición (pdfplumber extract_text(layout=True))."""
    j = junto(texto)
    if "INDIVIDUALES" not in j or "RELEVOS" in j:
        return {}, None
    lineas = texto.splitlines()
    cab = next((junto(l) for l in lineas if "MENIN" in junto(l) or "SCULIN" in junto(l)), "")   # letras a veces cambiadas: "FAEMENIN A"
    cat = categoria(cab)
    if not cat:
        return {}, None
    cortas = "DISTANCIASCORTAS" in j
    orden = ORDEN["cortas" if cortas else cat if cat in ("infantil", "cadete") else "mayores"]
    ancho = max((len(l) for l in lineas), default=80)
    lado = {"femenina": [], "masculina": []}
    for l in lineas:
        vistas = set()
        for m in MARCA.finditer(l):
            s = "femenina" if m.start() < ancho * 0.45 else "masculina"
            seg = round(int(m.group(1)) * 60 + int(m.group(2)) + int(m.group(3)) / 100, 2)
            if (s, seg) in vistas:      # empate: dos plusmarquistas con la misma marca en la misma línea
                continue
            vistas.add((s, seg))
            lado[s].append(seg)
    if any(len(v) != len(orden) for v in lado.values()):
        return {}, f"{cat}{' (cortas)' if cortas else ''}: marcas {len(lado['femenina'])}/{len(lado['masculina'])}, pruebas {len(orden)}"
    out = {}
    for s, v in lado.items():
        for prueba, seg in zip(orden, v):
            out[f"{prueba}|{cat}|{s}|25"] = seg
    return out, None


def leer(pdf):
    import pdfplumber
    recs, avisos, fecha = {}, [], None
    with pdfplumber.open(pdf) as p:
        for pg in p.pages:
            t = pg.extract_text(layout=True) or ""
            if not fecha and (m := re.search(r"Actualizado a (\d{1,2}) de (\w+) de (\d{4})", t)):
                meses = "enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre".split()
                if m.group(2).lower() in meses:
                    fecha = f"{m.group(3)}-{meses.index(m.group(2).lower()) + 1:02d}-{int(m.group(1)):02d}"
            r, aviso = leer_pagina(t)
            recs.update(r)
            if aviso:
                avisos.append(aviso)
    return recs, avisos, fecha


def guardar(destino, pdfs_urls):
    """pdfs_urls: [(ruta_pdf, url)]. Sustituye el archivo con lo leído de todos."""
    recs, avisos, fechas = {}, [], []
    for ruta, url in pdfs_urls:
        r, a, f = leer(ruta)
        recs.update(r); avisos += a
        if f:
            fechas.append(f)
    d = {"fecha": max(fechas) if fechas else None, "pagina": PAGINA, "fuentes": [u for _, u in pdfs_urls], "records": recs}
    Path(destino).write_text(json.dumps(d, ensure_ascii=False, indent=1), encoding="utf-8")
    return len(recs), avisos


if __name__ == "__main__":
    print(guardar(sys.argv[1], [(f, f) for f in sys.argv[2:]]))
