"""Answer map requests with WX4 codes.

    python3 weather.py list
    python3 weather.py map wind             (whole map, next 24 hours: ECMWF, every 25 km cell)
    python3 weather.py map wind sooke       (all those hours, but only the piece of the map with Sooke: 1 message)
    python3 weather.py map wind 6pm         (whole map, one time)
    python3 weather.py map wind sooke close (HRDPS, every 2.5 km cell around Sooke)
    python3 weather.py map radar

Values are the model's own cells: no averaging, no smoothing, no elevation correction.
They are only rounded to the step in variables.json (1 knot, 0.5 degrees C and so on).

A mesh bot only needs reply(text): it returns the messages to send back.
Forecasts: ECMWF open data, and HRDPS (Environment and Climate Change Canada), via Open-Meteo.com, CC BY 4.0,
free for non-commercial use. Radar: "Weather data by RainViewer" (rainviewer.com), free for
personal, educational and small community use with that credit. Needs numpy and Pillow.
"""
import base64
import io
import json
import math
import re
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import numpy as np
from PIL import Image

from wx4 import GRIDS, SEEN, VARS, encode_idx, from_cell, piece, to_16, to_cell, to_idx

ZONE = ZoneInfo("America/Vancouver")
METEO, RADAR = "https://api.open-meteo.com", "https://api.rainviewer.com/public/weather-maps.json"
BY_KEY = {v["key"]: k for k, v in VARS.items()}
ALSO = {"temperature": "temp", "clouds": "cloud", "winds": "wind", "press": "pressure"}
MOST, WHOLE = 6, 8                                              # most messages in one answer; for the whole map
PLACES = {"victoria": (48.43, -123.37), "sooke": (48.37, -123.73), "renfrew": (48.55, -124.42), "sidney": (48.65, -123.40),
          "duncan": (48.78, -123.71), "nanaimo": (49.17, -123.94), "vancouver": (49.26, -123.11), "racerocks": (48.30, -123.53),
          "angeles": (48.12, -123.43), "friday": (48.53, -123.01), "bellingham": (48.75, -122.48)}
CLOSE = ("close", "closeup", "close-up")
SHORT = {"vic": "victoria", "van": "vancouver", "bham": "bellingham"}
_cache = {}


def _get(url):
    for wait in (2, 6, None):
        try:
            with urllib.request.urlopen(url, timeout=30) as r:
                return r.read()
        except OSError as e:                                    # the free service sometimes times out: try again
            if wait is None or getattr(e, "code", 500) < 500:
                raise
            time.sleep(wait)


def _cached(name, seconds, make):
    if name not in _cache or time.time() - _cache[name][0] > seconds:
        _cache[name] = time.time(), make()
    return _cache[name][1]


# --- forecast
def area(place):
    """(model, grid, column, row, columns, rows): all of ECMWF's cells on the map, or 24 x 18 HRDPS cells around a place."""
    if not place:
        return "ecmwf_ifs025", 6, 0, 0, *GRIDS[6]
    i, j = to_cell(*PLACES[place])
    return "cmc_gem_hrdps", 2, max(0, min(90 - 24, i - 12)), max(0, min(73 - 18, j - 9)), 24, 18


def forecast_url(model, pts):
    """Raw values of exactly these model cells. nan and nearest switch off the service's own elevation
    correction and its preference for land cells."""
    start = time.time() // 10800 * 10800
    names = [v[k] for v in VARS.values() for k in ("source", "direction") if k in v]
    return f"{METEO}/v1/forecast?" + urllib.parse.urlencode({
        "latitude": ",".join(f"{a:.3f}" for a, _ in pts), "longitude": ",".join(f"{b:.3f}" for _, b in pts),
        "elevation": ",".join(["nan"] * len(pts)), "cell_selection": "nearest",
        "hourly": ",".join(names), "models": model, "wind_speed_unit": "kn",
        "start_hour": time.strftime("%Y-%m-%dT%H:%M", time.gmtime(start)),
        "end_hour": time.strftime("%Y-%m-%dT%H:%M", time.gmtime(start + 27 * 3600)),
        "timeformat": "unixtime", "timezone": "UTC"}, safe=",")


def _fetch(place):
    model, g, x, y, w, h = area(place)
    cells = [(x + i, y + j) for j in range(h) for i in range(w)]
    pts = [(49.25 - j / 4, -125 + i / 4) if g == 6 else from_cell(i, j) for i, j in cells]
    data = [p for n in range(0, len(pts), 220) for p in json.loads(_get(forecast_url(model, pts[n:n + 220])))]
    if any(math.dist((p["latitude"], p["longitude"]), c) > .005 for p, c in zip(data, pts, strict=True)):
        raise ValueError("the service answered for other cells")
    times = data[0]["hourly"]["time"]
    if any(len(v) != len(times) for p in data for v in p["hourly"].values()):
        raise ValueError("the service left out some times")
    # Every 3rd hour. That is ECMWF's own time step, so its made-up hours in between are never used.
    keep = [n for n, t in enumerate(times) if t % 10800 == 0]
    field = {name: np.array([p["hourly"][name] for p in data], float).T[keep].reshape(len(keep), h, w)
             for name in data[0]["hourly"] if name != "time"}
    return [times[n] for n in keep], field


def _forecast(place):
    """Kept until a new model run or a new 3-hour step, because the free service limits cells per day."""
    model = area(place)[0]
    run = _cached(model, 600, lambda: json.loads(_get(f"{METEO}/data/{model}/static/meta.json")))["last_run_initialisation_time"]
    key = run, int(time.time() // 10800)
    if _cache.get(("fc", place), (None,))[0] != key:
        _cache["fc", place] = key, _fetch(place)
    return (*_cache["fc", place][1], run)


def forecast_codes(var, place, times, field, run, want=None):
    """All the coming times, or the one nearest `want`, in at most MOST (or WHOLE) messages.
    If it doesn't fit: a smaller area (close-ups), then fewer hours. Never a blend."""
    v = VARS[var]
    ks = [k for k, t in enumerate(times) if t >= time.time() - 5400][:9]
    if want is not None:
        ks = [min(range(len(times)), key=lambda n: abs(times[n] - want))]
    _, _, x, y, w, h = area(place)
    idx, d = to_idx(var, field[v["source"]][ks]), to_16(field[v["direction"]][ks]) if "direction" in v else None

    def send(grid, at, part, n):
        return encode_idx(var, times[ks[0]] // 60, max(0, (times[ks[0]] - run) // 3600), idx[(slice(n), *part)],
                          None if d is None else d[(slice(n), *part)], None, 180, MOST if place else WHOLE, grid, at)
    if place:
        i, j = to_cell(*PLACES[place])
        cuts = []
        for a, b in ((24, 18), (20, 15), (16, 12), (12, 9)):
            p, q = max(0, min(w - a, i - x - a // 2)), max(0, min(h - b, j - y - b // 2))
            cuts.append((2, (x + p, y + q), (slice(q, q + b), slice(p, p + a))))
    else:
        cuts = [(6, (0, 0), (slice(None), slice(None)))]
    for c in cuts:
        if out := send(*c, len(ks)):
            return out
    return next(out for n in range(len(ks) - 1, 0, -1) if (out := send(*cuts[-1], n)))


def piece_with(codes, place):
    """The one message whose piece of the whole map holds this place. It fits with the others, whenever they come."""
    la, lo = PLACES[place]
    i, j = round((lo + 125) * 4), round((49.25 - la) * 4)
    for c in codes:
        d = base64.urlsafe_b64decode(c[4:] + "=" * (-len(c[4:]) % 4))
        x, y, w, h = piece(6, int.from_bytes(d[7:9], "big"))
        if x <= i < x + w and y <= j < y + h:
            return [c]
    raise ValueError("no piece holds " + place)


# --- radar
COLOURS = """88ddee 6cd1eb 51c5e8 36bae5 1baee2 00a3e0 009ad5 0091ca 0088bf 007fb4 0077aa 0070a3 00699c 006295 005b8e
005588 005180 004e78 004a70 004768 ffee00 ffe000 ffd200 ffc500 ffb700 ffaa00 ff9f00 ff9500 ff8b00 ff8100 ff4400 f23600
e62800 d91b00 cd0d00 c10000 a80000 8f0000 760000 5d0000 ffaaff ff9fff ff95ff ff8bff ff81ff ff77ff ff6cff ff62ff ff58ff
ff4eff""".split()                                               # 15 to 64 dBZ; weaker echoes are see-through
RGB = np.array([[int(c[i:i + 2], 16) for i in (0, 2, 4)] for c in COLOURS], int)
RATE = (10 ** (np.arange(15, 65) / 10) / 200) ** (1 / 1.6)      # mm/h, Marshall-Palmer


def radar_cells(rate):
    """The picture's own pixel at the middle of each of 96 x 72 cells. The picture is 512 x 512, zoom 7, centred on 48.7, -123.6."""
    def merc(lat):
        return math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))
    x = 256 + (-125 + (np.arange(96) + .5) * 2.8 / 96 + 123.6) / 2.8125 * 512
    k = 512 / math.radians(2.8125)
    y = np.array([256 - (merc(49.4 - (j + .5) * 1.4 / 72) - merc(48.7)) * k for j in range(72)])
    return rate[np.floor(y).astype(int)][:, np.floor(x).astype(int)]


def rate_from_png(data):
    a = np.array(Image.open(io.BytesIO(data)).convert("RGBA"), int)
    return np.where(a[..., 3] == 255, RATE[np.abs(a[..., None, :3] - RGB).sum(-1).argmin(-1)], 0)


def _shift(old, new, minutes):
    best, r = (-1, 0, 0), min(24, int(90 * minutes / 60 / 2.15))
    for dy in range(-r, r + 1):
        for dx in range(-r, r + 1):
            a = old[max(0, -dy):72 - max(0, dy), max(0, -dx):96 - max(0, dx)]
            b = new[max(0, dy):72 - max(0, -dy), max(0, dx):96 - max(0, -dx)]
            a, b = a - a.mean(), b - b.mean()
            n = math.sqrt((a * a).sum() * (b * b).sum())
            c = (a * b).sum() / n if n else -1
            if c > best[0] + 1e-12:
                best = c, dx, dy
    return None if best[0] < .45 else (best[1] * 2.144 * 60 / minutes, -best[2] * 2.162 * 60 / minutes)


def motion(a, b, c, minutes):
    """(km/h, degrees towards) from three maps, or None unless every pair agrees."""
    v = [_shift(a, b, minutes), _shift(b, c, minutes), _shift(a, c, 2 * minutes)]
    if None in v or any(math.dist(v[2], w) > 12 for w in v[:2]):
        return None
    e, n = v[2]
    return math.hypot(e, n), math.degrees(math.atan2(e, n)) % 360


def radar_codes(maps, minute, move, place=None):
    """The last hour if it fits, otherwise the newest map: every cell if possible, else every 2nd.
    Around a place: always every cell, 48 x 36 of them (about 100 km across) or fewer."""
    s = to_idx(2, maps)
    cuts = [(0, (0, 0), slice(None), slice(None)), (1, (0, 0), slice(None, None, 2), slice(None, None, 2))]
    if place:
        la, lo = PLACES[place]
        i, j, cuts = int((lo + 125) / 2.8 * 96), int((49.4 - la) / 1.4 * 72), []
        for a, b in ((48, 36), (32, 24), (24, 18)):
            p, q = max(0, min(96 - a, i - a // 2)), max(0, min(72 - b, j - b // 2))
            cuts.append((0, (p, q), slice(q, q + b), slice(p, p + a)))
    for g, at, r, c in cuts:
        for n in dict.fromkeys((len(s), 1)):
            if out := encode_idx(2, minute - 10 * (n - 1), SEEN, s[-n:, r, c], None, move, 10, MOST, g, at):
                return out
    return encode_idx(2, minute, SEEN, s[-1:, r, c], None, move, 10, 15, g, at)


def _radar():
    j = json.loads(_get(RADAR))
    f = j["radar"]["past"][-7:]
    m = [radar_cells(rate_from_png(_get(f"{j['host']}{x['path']}/512/7/48.7/-123.6/2/0_0.png"))) for x in f]
    move = motion(*(to_idx(2, m[i]) for i in (0, 3, 6)), (f[6]["time"] - f[3]["time"]) / 60)
    if any(b["time"] - a["time"] != 600 for a, b in zip(f, f[1:])):
        m = m[-1:]                                              # a gap: the times aren't evenly spaced
    return np.array(m), f[-1]["time"] // 60, move


# --- requests
def when(words, now=None):
    """'6pm', '18:00', '+3h' or nothing -> unix seconds. The next time the clock shows it."""
    now = now or datetime.now(ZONE)
    s = "".join(words).lower()
    if s in ("", "now"):
        return now.timestamp()
    if m := re.fullmatch(r"\+?(\d{1,2})h", s):
        return now.timestamp() + int(m[1]) * 3600
    m = re.fullmatch(r"(\d{1,2})(?::(\d\d))?(am|pm)?", s)
    if not m or not (m[2] or m[3]) or int(m[1]) > (12 if m[3] else 23) or int(m[2] or 0) > 59 or (m[3] and m[1] in ("0", "00")):
        return None
    h = int(m[1]) % 12 + (12 if m[3] == "pm" else 0) if m[3] else int(m[1])
    t = now.replace(hour=h, minute=int(m[2] or 0), second=0, microsecond=0)
    return (t if t > now - timedelta(minutes=90) else t + timedelta(days=1)).timestamp()


def reply(text):
    """Messages to send back for a request, or [] if the text isn't one."""
    w = text.lower().split()
    if w and w[0] in ("list", "help"):
        return ["Maps: " + ", ".join(BY_KEY) + ". Try: map wind sooke, map wind, or map wind 6pm"]
    if not w or w[0] != "map":
        return []
    key = ALSO.get(w[1], w[1]) if len(w) > 1 else ""
    if key not in BY_KEY:
        return ["Which map? " + ", ".join(BY_KEY) + ". Try: map temp 6pm"]
    if w[-1] in ("places", "place"):
        return ["Places: " + ", ".join(PLACES)]
    place = next((SHORT.get(x, x) for x in w[2:] if SHORT.get(x, x) in PLACES), None)
    close = any(x in CLOSE for x in w[2:])
    clock = [x for x in w[2:] if SHORT.get(x, x) not in PLACES and x not in CLOSE]
    if close and not place:
        return ["Close-up of where? Try: map " + key + " sooke close"]
    want = when(clock) if clock else None
    if want is None and clock:
        return ["Place or time not understood. Try: map " + key + " sooke, or map " + key + " sooke 6pm. Send: map " + key + " places"]
    if want and want > time.time() + 24 * 3600:
        return ["Forecasts go 24 hours ahead."]
    try:
        if key == "radar":
            return radar_codes(*_cached("radar", 300, _radar), place)
        if place and not close:
            return piece_with(forecast_codes(BY_KEY[key], None, *_forecast(None), want), place)
        return forecast_codes(BY_KEY[key], place, *_forecast(place), want)
    except Exception as e:                                      # a bot should answer, not crash
        print("weather.py:", repr(e), file=sys.stderr)
        return ["Couldn't get that map right now. Try again later."]


if __name__ == "__main__":
    print("\n".join(reply(" ".join(sys.argv[1:])) or ["Try: list"]))
