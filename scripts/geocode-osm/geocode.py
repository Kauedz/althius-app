#!/usr/bin/env python3
"""Offline OSM geocoder for Receita establishments (no paid service).

Reads the address CSV that run.sh exports and one Geofabrik regional PBF, and writes
`cnpj,lat,lng,method` (method: exact | interpolated | metric), which run.sh inserts into cnpj_geocodes.

  exact        an OSM address point with the same street and number
  interpolated between the nearest lower and higher numbered points on the street (same parity)
  metric       the middle of the nearest street of that name (no usable number)

Candidates are always taken nearest to the reference point of the row (its CEP centroid, else its city).
Only streets present in the CSV are kept in memory.
"""
import csv
import math
import re
import sys
import unicodedata

STOP = {"de", "da", "do", "dos", "das", "e"}
TYPES = {
    "rua", "r", "avenida", "av", "alameda", "al", "travessa", "tv", "trav", "estrada", "est", "rodovia",
    "rod", "praca", "pca", "pc", "largo", "lg", "viela", "vl", "beco", "bc", "via", "caminho",
}
TITLES = {
    "dr": "doutor", "dra": "doutora", "prof": "professor", "profa": "professora", "cel": "coronel",
    "gen": "general", "eng": "engenheiro", "pres": "presidente", "min": "ministro", "cap": "capitao",
    "sen": "senador", "dep": "deputado", "pe": "padre", "sto": "santo", "sta": "santa", "s": "sao",
    "mal": "marechal", "ten": "tenente", "vereador": "vereador", "ver": "vereador",
}
CEP_RADIUS_KM = 3.0
CITY_RADIUS_KM = 30.0


def street_key(name):
    text = unicodedata.normalize("NFKD", name or "").encode("ascii", "ignore").decode().lower()
    words = [w for w in re.sub(r"[^a-z0-9 ]", " ", text).split() if w not in STOP]
    while words and words[0] in TYPES:
        words.pop(0)
    return " ".join(TITLES.get(w, w) for w in words)


def house_number(raw):
    match = re.match(r"^\s*(\d{1,6})\s*$", raw or "")
    return int(match.group(1)) if match else None


def km(a, b):
    dlat = (a[0] - b[0]) * 111.0
    dlng = (a[1] - b[1]) * 111.0 * math.cos(math.radians((a[0] + b[0]) / 2))
    return math.hypot(dlat, dlng)


def nearest(points, ref, limit):
    best = min(points, key=lambda p: km(p, ref), default=None)
    return best if best is not None and km(best, ref) <= limit else None


def locate(index, key, number, ref, limit):
    """index: {"addr": {key: {number: [(lat, lng)]}}, "ways": {key: [(lat, lng)]}}"""
    numbers = index["addr"].get(key, {})
    if number is not None:
        hit = nearest(numbers.get(number, []), ref, limit)
        if hit:
            return hit[0], hit[1], "exact"
        # Neighbours on the same side of the street, both within the radius of the reference point.
        sides = [
            (n, p) for n, pts in numbers.items() if n % 2 == number % 2
            for p in [nearest(pts, ref, limit)] if p
        ]
        lower = max((s for s in sides if s[0] < number), key=lambda s: s[0], default=None)
        upper = min((s for s in sides if s[0] > number), key=lambda s: s[0], default=None)
        if lower and upper and km(lower[1], upper[1]) <= 1.0:
            t = (number - lower[0]) / (upper[0] - lower[0])
            return (
                lower[1][0] + t * (upper[1][0] - lower[1][0]),
                lower[1][1] + t * (upper[1][1] - lower[1][1]),
                "interpolated",
            )
    way = nearest(index["ways"].get(key, []), ref, limit)
    return (way[0], way[1], "metric") if way else None


def build_index(pbf, wanted):
    import osmium  # pyosmium, installed in the throwaway venv only

    index = {"addr": {}, "ways": {}}

    class Handler(osmium.SimpleHandler):
        def node(self, n):
            street = n.tags.get("addr:street")
            if street and n.tags.get("addr:housenumber"):
                self.addr(street, n.tags["addr:housenumber"], n.location.lat, n.location.lon)

        def way(self, w):
            tags = w.tags
            if tags.get("addr:street") and tags.get("addr:housenumber") and len(w.nodes) > 0:
                mid = w.nodes[len(w.nodes) // 2]
                if mid.location.valid():
                    self.addr(tags["addr:street"], tags["addr:housenumber"], mid.lat, mid.lon)
            elif tags.get("highway") and tags.get("name") and len(w.nodes) > 1:
                key = street_key(tags["name"])
                mid = w.nodes[len(w.nodes) // 2]
                if key in wanted and mid.location.valid():
                    index["ways"].setdefault(key, []).append((mid.lat, mid.lon))

        def addr(self, street, raw_number, lat, lng):
            key, number = street_key(street), house_number(raw_number)
            if key in wanted and number is not None:
                index["addr"].setdefault(key, {}).setdefault(number, []).append((lat, lng))

    Handler().apply_file(pbf, locations=True)
    return index


def main(addresses_csv, pbf, out_csv):
    with open(addresses_csv, newline="", encoding="utf-8") as handle:
        rows = list(csv.DictReader(handle))
    wanted = {street_key(r["street"]) for r in rows} - {""}
    index = build_index(pbf, wanted)
    done = 0
    with open(out_csv, "w", newline="", encoding="utf-8") as out:
        writer = csv.writer(out)
        writer.writerow(["cnpj", "lat", "lng", "method"])
        for r in rows:
            key = street_key(r["street"])
            if not key:
                continue
            ref = (float(r["ref_lat"]), float(r["ref_lng"]))
            limit = CEP_RADIUS_KM if r["ref_kind"] == "cep" else CITY_RADIUS_KM
            found = locate(index, key, house_number(r["number"]), ref, limit)
            if found:
                writer.writerow([r["cnpj"], f"{found[0]:.6f}", f"{found[1]:.6f}", found[2]])
                done += 1
    print(f"geocoded {done} of {len(rows)} rows", file=sys.stderr)


if __name__ == "__main__":
    main(*sys.argv[1:4])
