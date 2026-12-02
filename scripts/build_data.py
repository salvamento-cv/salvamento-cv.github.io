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
    if p.name in ("calendario.json", "estado.json", "robot-log.json", "previstas.json"):
        continue
    c = json.loads(p.read_text(encoding="utf-8"))
    c["id"] = p.stem
    comps.append(c)
ids = {c["id"] for c in comps}
for e in cal:
    e["conDatos"] = e["id"] in ids

# Calendario anual de la federación (PDF): añade el plazo de inscripción a las que ya tienen página
# y crea como "previstas" las que aún no la tienen.
from datetime import date, timedelta
prev_p = src / "previstas.json"
if prev_p.exists():
    prev = json.loads(prev_p.read_text(encoding="utf-8"))
    d = lambda s: date.fromisoformat(s)
    web = list(cal)  # solo las que tienen página en la federación
    for x in prev["competiciones"]:
        gemela = next((e for e in web if abs((d(e["inicio"]) - d(x["inicio"])).days) <= 1
                       and (x["medio"] == "playa") == ("playa" in e["titulo"].lower())), None)
        if gemela:
            if x.get("inscripcion"): gemela.setdefault("inscripcion", x["inscripcion"])
            continue
        y, m = int(x["inicio"][:4]), int(x["inicio"][5:7])
        slug = "".join(c if c.isalnum() else "-" for c in x["titulo"].lower())[:40].strip("-")
        cal.append({"id": f"prev-{x['inicio']}-{slug}", "temporada": prev["temporada"], "inicio": x["inicio"], "fin": x["fin"],
                    "horario": "", "titulo": x["titulo"], "categorias": x["categorias"], "lugar": x["lugar"],
                    "url": prev["pagina"], "cartel": None, "prevista": True, "inscripcion": x.get("inscripcion"), "conDatos": False})
out.parent.mkdir(parents=True, exist_ok=True)
robot = {}
log_p = src / "robot-log.json"
if log_p.exists():
    lg = json.loads(log_p.read_text(encoding="utf-8"))
    robot = {k: (len(v) if isinstance(v, list) else v) for k, v in lg.items() if k in ("fin", "modo", "competiciones_revisadas", "nuevas", "procesadas", "pendientes", "errores")}
out.write_text("window.DATA = " + json.dumps({"calendario": cal, "competiciones": comps, "robot": robot}, ensure_ascii=False) + ";\n", encoding="utf-8")
print(f"{len(cal)} en calendario, {len(comps)} con datos -> {out}")
