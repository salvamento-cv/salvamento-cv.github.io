"""Lector del Ranking Nacional de la RFESS (PDF públicos de https://rfess.es/deporte/ranking/).

Cada PDF trae, prueba a prueba, el puesto, nombre, año, club, tipo de cronometraje, marca y localidad.
Resultado en datos/ranking-rfess.json:
  {"temporada": "2026/27", "pagina": URL, "categorias": {"juvenil": {"fecha", "url"}, ...},
   "pruebas": {"25 m remolque de maniquí|juvenil|femenina|25": [[puesto, nombre, año, club, segundos, localidad], ...]}}

Uso a mano:  python3 scripts/ranking_rfess.py datos/ranking-rfess.json PDF [PDF...]
"""
import json, re, sys
from pathlib import Path

import pdfplumber

PAGINA = "https://rfess.es/deporte/ranking/"
CABECERA = re.compile(r"^(\d+ m\. .+?) (benjamín|alevín|infantil|cadete|juvenil|j[úu]nior|absolut[oa]|máster)(?: [\w/+-]+)? ([FMX]) · (25|50) m\s*$", re.I)
FILA = re.compile(r"^(\d+)\s+(.+?)\s+(\d{4})\s+(.+?)\s+([EM]\d{2})\s+(\d{2}):(\d{2})[,.](\d{2})\s*(.*)$")
SEXO = {"F": "femenina", "M": "masculina", "X": "mixta"}


def categoria(c):
    c = c.lower().replace("júnior", "junior")
    return "absoluto" if c.startswith("absolut") else c


def leer(pdf):
    """Devuelve (temporada, fecha 'AAAA-MM-DD', {clave: filas})."""
    temporada = fecha = None
    pruebas, actual = {}, None
    with pdfplumber.open(pdf) as p:
        for page in p.pages:
            for l in (page.extract_text() or "").splitlines():
                l = l.strip()
                if not temporada and (m := re.match(r"Temporada (\d{4}/\d{2})", l)):
                    temporada = m.group(1)
                if not fecha and (m := re.match(r"Fecha (\d{2})-(\d{2})-(\d{4})", l)):
                    fecha = f"{m.group(3)}-{m.group(2)}-{m.group(1)}"
                if m := CABECERA.match(l):
                    nombre = m.group(1).replace(" m. ", " m ")
                    actual = f"{nombre}|{categoria(m.group(2))}|{SEXO[m.group(3).upper()]}|{m.group(4)}"
                    pruebas.setdefault(actual, [])
                    continue
                if actual and (m := FILA.match(l)):
                    seg = round(int(m.group(6)) * 60 + int(m.group(7)) + int(m.group(8)) / 100, 2)
                    pruebas[actual].append([int(m.group(1)), m.group(2).strip(), int(m.group(3)),
                                            m.group(4).strip().rstrip("…").strip(), seg, m.group(9).strip()])
    return temporada, fecha, pruebas


def fusionar(destino, pdf, url=None):
    """Añade un PDF al archivo de ranking. Si cambia la temporada, empieza de cero."""
    temporada, fecha, pruebas = leer(pdf)
    if not temporada or not pruebas:
        raise ValueError(f"no parece un ranking de la RFESS: {pdf}")
    d = json.loads(Path(destino).read_text(encoding="utf-8")) if Path(destino).exists() else {}
    if d.get("temporada") != temporada:
        d = {"temporada": temporada, "pagina": PAGINA, "categorias": {}, "pruebas": {}}
    cats = {k.split("|")[1] for k in pruebas}
    for k in [k for k in d["pruebas"] if k.split("|")[1] in cats]:   # sustituye las categorías de este PDF
        del d["pruebas"][k]
    d["pruebas"].update(pruebas)
    for c in cats:
        d["categorias"][c] = {"fecha": fecha, "url": url or PAGINA}
    Path(destino).write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return temporada, fecha, sorted(cats), sum(len(v) for v in pruebas.values())


if __name__ == "__main__":
    for f in sys.argv[2:]:
        print(f, fusionar(sys.argv[1], f))
