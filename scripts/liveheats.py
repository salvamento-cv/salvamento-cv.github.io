"""Españoles en competiciones internacionales publicadas en Liveheats (p. ej. el Mundial de la ILS).

Usa la API pública de Liveheats con la clave del proyecto registrado como no comercial
(secreto LIVEHEATS_TOKEN en GitHub). Sin clave no hace nada.

Qué competiciones: las de datos/previstas.json que tengan el campo "liveheats" con la lista de
organizaciones de Liveheats (p. ej. ["ils"]) o de ids de eventos (p. ej. ["123456"]). Se consulta desde
un día antes del inicio hasta dos días después del final.

Guarda en datos/liveheats.json, por competición: los eventos, las pruebas con sus series y solo las filas
de deportistas españoles (más el ganador de la serie como referencia) y la clasificación por países.
La primera vez guarda también una muestra en bruto en datos/diagnostico/liveheats-muestra.json para
comprobar el formato de los tiempos.

Uso: python scripts/liveheats.py   (lo llama robot.py)
"""
import json, os, re, time, unicodedata
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib.request import Request, urlopen

API = "https://liveheats.com/api/graphql"
DATOS = Path(__file__).resolve().parent.parent / "datos"
SALIDA = DATOS / "liveheats.json"
MUESTRA = DATOS / "diagnostico" / "liveheats-muestra.json"
ESPANA = {"ESP", "ES", "SPAIN", "ESPANA", "SPANISH"}

Q_EVENTOS = """query($s: String, $f: ISO8601DateTime, $t: ISO8601DateTime) {
  organisationByShortName(shortName: $s) { name events(from: $f, to: $t) { id name date status } } }"""

Q_EVENTO = """query($id: ID!) { event(id: $id) { id name date status
  eventDivisions { id status order division { name }
    heats { id round roundPosition position scheduledTime startTime endTime
      config { inputFormat calculator usesLanes runBased isTeams }
      competitors { id position bib teamName athlete { name nationality }
        result { place total rides } } } } } }"""

Q_PAISES = """query($id: ID!) { event(id: $id) { teamLeaderboard { result { place total team { name } } } } }"""


def _n(s):
    s = unicodedata.normalize("NFD", (s or "").upper())
    return re.sub(r"[^A-Z ]", "", "".join(c for c in s if unicodedata.category(c) != "Mn")).strip()


def consulta(q, variables, token):
    req = Request(API, data=json.dumps({"query": q, "variables": variables}).encode(),
                  headers={"Content-Type": "application/json", "Authorization": f"Bearer {token}",
                           "User-Agent": "SalvamentoCV/1.0 (non-commercial, https://salvamento-cv.github.io)"})
    with urlopen(req, timeout=40) as r:
        res = json.loads(r.read().decode("utf-8"))
    time.sleep(1)  # sin prisa: unas pocas consultas cada 15 minutos
    if res.get("errors"):
        raise RuntimeError("; ".join(e.get("message", "?") for e in res["errors"])[:300])
    return res["data"]


def es_espanol(c):
    nac = _n((c.get("athlete") or {}).get("nationality"))
    equipo = _n(c.get("teamName"))
    return nac in ESPANA or equipo in ESPANA or equipo.startswith("SPAIN") or equipo.startswith("ESPANA")


def fila(c):
    r = c.get("result") or {}
    atleta = (c.get("athlete") or {}).get("name")
    return {"nombre": atleta or c.get("teamName") or "", "relevo": not atleta,
            "equipo": c.get("teamName"), "calle": c.get("position"), "dorsal": c.get("bib"),
            "puesto": r.get("place"), "total": r.get("total"), "parciales": r.get("rides")}


def leer_evento(ev_id, token, muestra):
    ev = consulta(Q_EVENTO, {"id": str(ev_id)}, token)["event"]
    if muestra and not MUESTRA.exists():
        MUESTRA.parent.mkdir(parents=True, exist_ok=True)
        uno = json.loads(json.dumps(ev))
        for d in uno.get("eventDivisions", []):
            for h in d.get("heats", []):
                h["competitors"] = h.get("competitors", [])[:3]
            d["heats"] = d.get("heats", [])[:2]
        uno["eventDivisions"] = uno.get("eventDivisions", [])[:3]
        MUESTRA.write_text(json.dumps(uno, ensure_ascii=False, indent=1), encoding="utf-8")
    pruebas = []
    for d in sorted(ev.get("eventDivisions") or [], key=lambda d: d.get("order") or 0):
        series = []
        for h in d.get("heats") or []:
            comp = h.get("competitors") or []
            esp = [fila(c) for c in comp if es_espanol(c)]
            if not esp:
                continue
            ganador = next((fila(c) for c in comp if (c.get("result") or {}).get("place") == 1), None)
            cfg = h.get("config") or {}
            series.append({"ronda": h.get("round"), "orden_ronda": h.get("roundPosition"), "serie": h.get("position"),
                           "hora": h.get("scheduledTime") or h.get("startTime"), "fin": h.get("endTime"),
                           "formato": cfg.get("inputFormat") or cfg.get("calculator"), "calles": cfg.get("usesLanes"),
                           "equipos": cfg.get("isTeams"), "participantes": len(comp),
                           "ganador": {k: ganador[k] for k in ("nombre", "equipo", "total")} if ganador else None,
                           "espanoles": esp})
        if series:
            series.sort(key=lambda s: (s["orden_ronda"] or 0, s["serie"] or 0))
            pruebas.append({"prueba": (d.get("division") or {}).get("name", ""), "estado": d.get("status"), "series": series})
    paises = []
    try:
        tl = (consulta(Q_PAISES, {"id": str(ev_id)}, token)["event"] or {}).get("teamLeaderboard") or {}
        paises = [{"puesto": r.get("place"), "pais": (r.get("team") or {}).get("name"), "puntos": r.get("total")}
                  for r in tl.get("result") or []]
    except Exception as ex:  # la clasificación por países es opcional: si falla, sigue lo demás
        paises = {"error": f"{type(ex).__name__}: {ex}"[:200]}
    return {"id": ev["id"], "nombre": ev.get("name"), "fecha": ev.get("date"), "estado": ev.get("status"),
            "url": f"https://liveheats.com/events/{ev['id']}", "pruebas": pruebas, "paises": paises}


def actualizar(ahora=None, log=None):
    """Devuelve True si ha cambiado algo en datos/liveheats.json."""
    token = os.environ.get("LIVEHEATS_TOKEN")
    if not token:
        return False
    log = log if log is not None else {"errores": []}
    hoy = (ahora or datetime.now(timezone.utc)).date()
    prev = json.loads((DATOS / "previstas.json").read_text(encoding="utf-8"))["competiciones"]
    anterior = json.loads(SALIDA.read_text(encoding="utf-8")) if SALIDA.exists() else {"competiciones": {}}
    salida = {"competiciones": dict(anterior.get("competiciones", {}))}
    for x in prev:
        fuentes = x.get("liveheats")
        if not fuentes:
            continue
        ini, fin = date.fromisoformat(x["inicio"]), date.fromisoformat(x.get("fin") or x["inicio"])
        if not (ini - timedelta(days=1) <= hoy <= fin + timedelta(days=2)):
            continue
        clave = f"{x['inicio']}|{x['titulo']}"
        eventos = []
        for f in fuentes:
            try:
                if str(f).isdigit():
                    ids = [f]
                else:
                    org = consulta(Q_EVENTOS, {"s": f, "f": f"{ini - timedelta(days=1)}T00:00:00Z",
                                               "t": f"{fin + timedelta(days=1)}T23:59:59Z"}, token)["organisationByShortName"] or {}
                    ids = [e["id"] for e in org.get("events") or []]
                for i in ids:
                    eventos.append(leer_evento(i, token, muestra=True))
            except Exception as ex:
                log["errores"].append({"url": f"liveheats:{f}", "error": f"{type(ex).__name__}: {ex}"[:300]})
        if eventos:
            salida["competiciones"][clave] = {"titulo": x["titulo"], "eventos": eventos}
    if json.dumps(salida["competiciones"], sort_keys=True) == json.dumps(anterior.get("competiciones", {}), sort_keys=True):
        return False
    salida["actualizado"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
    SALIDA.write_text(json.dumps(salida, ensure_ascii=False, indent=1), encoding="utf-8")
    return True


if __name__ == "__main__":
    log = {"errores": []}
    print("Cambios:", actualizar(log=log), log)
