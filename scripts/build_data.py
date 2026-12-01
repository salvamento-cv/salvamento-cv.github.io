"""Junta el calendario y las competiciones procesadas en app/data.js.

Uso: python build_data.py datos app/data.js
- datos/calendario.json: lista de competiciones de la web de la federación (fecha, lugar, cartel, PDFs).
- datos/<id>.json: datos extraídos de los PDFs con parser.py; el nombre del archivo es el id del calendario.
"""
import json, sys
from pathlib import Path

src, out = Path(sys.argv[1]), Path(sys.argv[2])
cal = json.loads((src / "calendario.json").read_text(encoding="utf-8"))
comps = []
for p in sorted(src.glob("*.json")):
    if p.name in ("calendario.json", "estado.json", "robot-log.json"):
        continue
    c = json.loads(p.read_text(encoding="utf-8"))
    c["id"] = p.stem
    comps.append(c)
ids = {c["id"] for c in comps}
for e in cal:
    e["conDatos"] = e["id"] in ids
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text("window.DATA = " + json.dumps({"calendario": cal, "competiciones": comps}, ensure_ascii=False) + ";\n", encoding="utf-8")
print(f"{len(cal)} en calendario, {len(comps)} con datos -> {out}")
