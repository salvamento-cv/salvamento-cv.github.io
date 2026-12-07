"""Españoles en competiciones internacionales publicadas en Liveheats (p. ej. el Mundial de la ILS).

Usa la API pública de Liveheats con el proyecto registrado como no comercial. Liveheats da un ID de cliente
y una clave secreta (secretos LIVEHEATS_CLIENT_ID y LIVEHEATS_CLIENT_SECRET en GitHub); con ellos se pide
un token OAuth ("client credentials", ámbito "public") en cada ejecución. Sin esos secretos no hace nada.

Qué competiciones: las de datos/previstas.json que tengan el campo "liveheats" con la lista de
organizaciones de Liveheats (p. ej. ["ils"]) o de ids de eventos (p. ej. ["123456"]). Se consulta desde
un día antes del inicio hasta dos días después del final.

Guarda en datos/liveheats.json, por competición: los eventos, las pruebas con sus series y solo las filas
de deportistas españoles (más el ganador de la serie como referencia) y la clasificación por países.
La primera vez guarda también una muestra en bruto en datos/diagnostico/liveheats-muestra.json para
comprobar el formato de los tiempos.

Uso: python scripts/liveheats.py   (lo llama robot.py)
"""
import base64, json, os, re, time, unicodedata
from urllib.parse import urlencode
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
        teamMembers { order athlete { name nationality } }
        result { place total rides } } } } } }"""

Q_PAISES = """query($id: ID!) { event(id: $id) { teamLeaderboard { result { place total team { name } } } } }"""


TOKEN_URL = "https://liveheats.com/oauth/token"


def hay_clave():
    return bool((os.environ.get("LIVEHEATS_CLIENT_ID") and os.environ.get("LIVEHEATS_CLIENT_SECRET"))
                or os.environ.get("LIVEHEATS_TOKEN"))


def pedir_token():
    """Token OAuth con las credenciales de cliente; si ya hay LIVEHEATS_TOKEN, se usa tal cual."""
    if os.environ.get("LIVEHEATS_TOKEN"):
        return os.environ["LIVEHEATS_TOKEN"]
    cid, sec = os.environ["LIVEHEATS_CLIENT_ID"], os.environ["LIVEHEATS_CLIENT_SECRET"]
    basic = base64.b64encode(f"{cid}:{sec}".encode()).decode()
    req = Request(TOKEN_URL, data=urlencode({"grant_type": "client_credentials", "scope": "public"}).encode(),
                  headers={"Authorization": f"Basic {basic}", "Content-Type": "application/x-www-form-urlencoded",
                           "User-Agent": "SalvamentoCV/1.0 (non-commercial, https://salvamento-cv.github.io)"})
    with urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode("utf-8"))["access_token"]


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


# Red de seguridad por si Liveheats no marca la nacionalidad (p. ej. clubes españoles en el interclubes):
# se comparan nombres de deportistas y de clubes con los que ya conocemos (ranking nacional de la RFESS y FSSCV).
VACIAS = {"CLUB", "CD", "C", "D", "CN", "DE", "DEL", "LA", "EL", "Y", "I", "NATACION", "SALVAMENTO", "SOCORRISMO",
          "DEPORTIVO", "ACUATICO", "SOS", "SS", "CDSS", "ASOCIACION", "DEPORTIVA"}
def _nucleo(club):
    return frozenset(t for t in _n(club).split() if t not in VACIAS and len(t) > 1)

def conocidos():
    nombres, clubes = set(), set()
    rk = DATOS / "ranking-rfess.json"
    if rk.exists():
        for filas in json.loads(rk.read_text(encoding="utf-8")).get("pruebas", {}).values():
            for f in filas:
                nombres.add(frozenset(_n(f[1]).split())); clubes.add(_nucleo(f[3]))
    for f in DATOS.glob("*.json"):           # competiciones de la FSSCV: solo los clubes
        try:
            d = json.loads(f.read_text(encoding="utf-8"))
        except ValueError:
            continue
        if isinstance(d, dict) and isinstance(d.get("pruebas"), list):
            for p in d["pruebas"]:
                for r in (p.get("resultados") or []) if isinstance(p, dict) else []:
                    if r.get("club"): clubes.add(_nucleo(r["club"]))
    clubes = {c for c in clubes if c and sum(map(len, c)) >= 5}
    return [n for n in nombres if len(n) >= 2], clubes

CONOCIDOS = None
def por_nombre(nombre, equipo):
    global CONOCIDOS
    if CONOCIDOS is None:
        CONOCIDOS = conocidos()
    nombres, clubes = CONOCIDOS
    t = frozenset(_n(nombre).split())
    if len(t) >= 2 and any(t <= n for n in nombres):   # "María García" cuadra con "MARIA GARCIA LOPEZ"
        return True
    return bool(equipo) and _nucleo(equipo) in clubes

def es_espanol(c):
    atleta = c.get("athlete") or {}
    nac = _n(atleta.get("nationality"))
    equipo = _n(c.get("teamName"))
    if nac in ESPANA or equipo in ESPANA or equipo.startswith(("SPAIN", "ESPANA", "ESP ")):   # "ESP - Club..."
        return True
    if nac and nac not in ESPANA:                      # tiene otra nacionalidad: no se adivina
        return False
    socios = [m.get("athlete") or {} for m in c.get("teamMembers") or []]
    if socios:                                         # relevos: español si la mayoría de sus componentes lo es
        esp = sum(_n(a.get("nationality")) in ESPANA or (not a.get("nationality") and por_nombre(a.get("name") or "", None)) for a in socios)
        if esp * 2 > len(socios):
            return True
    return por_nombre(atleta.get("name") or "", c.get("teamName"))


def fila(c):
    r = c.get("result") or {}
    atleta = (c.get("athlete") or {}).get("name")
    miembros = [(m.get("athlete") or {}).get("name") for m in sorted(c.get("teamMembers") or [], key=lambda m: m.get("order") or 0)]
    equipo_ = not atleta or " Team " in atleta          # Liveheats nombra los equipos "ESP - Spain Team A - ..."
    return {"nombre": atleta or c.get("teamName") or "", "relevo": equipo_, "miembros": [m for m in miembros if m],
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
                           "espanoles": esp,
                           # toda la serie (solo las series con españoles), para la página de la prueba
                           "todos": sorted(({"n": f["nombre"], "e": f["equipo"], "p": f["puesto"], "t": f["total"],
                                             "c": f["calle"], "esp": es_espanol(c), "eq": f["relevo"]}
                                            for c, f in ((c, fila(c)) for c in comp)),
                                           key=lambda x: (x["p"] or 99, x["c"] or 0))})
        if series:
            series.sort(key=lambda s: (s["orden_ronda"] or 0, s["serie"] or 0))
            pruebas.append({"prueba": (d.get("division") or {}).get("name", ""), "id": d.get("id"), "estado": d.get("status"), "series": series})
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
    if not hay_clave():
        return False
    log = log if log is not None else {"errores": []}
    token = None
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
        if token is None:
            try:
                token = pedir_token()
            except Exception as ex:
                log["errores"].append({"url": "liveheats:token", "error": f"{type(ex).__name__}: {ex}"[:300]})
                return False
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


Q_ORG = """query($s: String, $f: ISO8601DateTime, $t: ISO8601DateTime) {
  organisationByShortName(shortName: $s) { name events(from: $f, to: $t) { id name date status
    eventDivisions { division { name } } } } }"""


def listar(org, desde="2025-01-01", hasta="2027-12-31"):
    """Imprime los eventos de una organización de Liveheats (para saber qué tiene, sin guardar nada)."""
    token = pedir_token()
    o = consulta(Q_ORG, {"s": org, "f": f"{desde}T00:00:00Z", "t": f"{hasta}T23:59:59Z"}, token)["organisationByShortName"]
    if not o:
        print(f"Liveheats: no existe la organización '{org}'"); return
    evs = o.get("events") or []
    print(f"Liveheats {org} ({o.get('name')}): {len(evs)} eventos")
    for e in sorted(evs, key=lambda e: e.get("date") or ""):
        divs = [(d.get("division") or {}).get("name", "") for d in e.get("eventDivisions") or []]
        print(f"  {e['date'][:10] if e.get('date') else '?'} | {e['id']} | {e['name']} | {e.get('status')} | {len(divs)} pruebas: {'; '.join(divs[:6])}")


if __name__ == "__main__":
    log = {"errores": []}
    print("Cambios:", actualizar(log=log), log)
