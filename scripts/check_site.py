#!/usr/bin/env python3
"""Check the generated data files and the static site before publishing. Exits 1 on any problem."""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
REQUIRED = ("id", "no", "kind", "sex", "age", "body", "color", "fixed", "open", "s", "photo")
DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def main():
    errors = []
    meta = json.loads((DATA / "meta.json").read_text(encoding="utf-8"))
    total, ids, shelters, cities, areas = 0, set(), 0, 0, {}
    for county in meta["counties"]:
        path = DATA / "city" / f"{county['slug']}.json"
        if county["count"] == 0:
            if path.exists():
                errors.append(f"{path.name}: file exists but meta count is 0")
            continue
        area = county.get("area")
        if type(area) is not int or area <= 0:
            errors.append(f"meta.json {county['slug']}: missing area id (needed for the live data request)")
        elif area in areas:
            errors.append(f"meta.json: area id {area} used by both {areas[area]} and {county['slug']}")
        else:
            areas[area] = county["slug"]
        if not path.exists():
            errors.append(f"{path.name}: missing")
            continue
        payload = json.loads(path.read_text(encoding="utf-8"))
        animals = payload["animals"]
        cities += 1
        shelters += len(payload["shelters"])
        if len(animals) != county["count"]:
            errors.append(f"{path.name}: {len(animals)} animals but meta says {county['count']}")
        for a in animals:
            missing = [key for key in REQUIRED if key not in a]
            if missing:
                errors.append(f"{path.name} id {a.get('id')}: missing {missing}")
                continue
            if a["id"] in ids:
                errors.append(f"duplicate id {a['id']}")
            ids.add(a["id"])
            if not 0 <= a["s"] < len(payload["shelters"]):
                errors.append(f"{path.name} id {a['id']}: shelter index out of range")
            if a["open"] is not None and not DATE.match(a["open"]):
                errors.append(f"{path.name} id {a['id']}: bad open date {a['open']}")
            if a["photo"] and not a["photo"].startswith("https://"):
                errors.append(f"{path.name} id {a['id']}: photo is not https")
        total += len(animals)
    if total != meta["total"]:
        errors.append(f"sum of county files {total} != meta total {meta['total']}")
    if shelters != meta["shelters"]:
        errors.append(f"shelter count {shelters} != meta {meta['shelters']}")

    page = (ROOT / "index.html").read_text(encoding="utf-8")
    for ref in re.findall(r'(?:href|src)="(assets/[^"?]+)', page):
        if not (ROOT / ref).exists():
            errors.append(f"index.html references missing {ref}")
    if page.count("<h1") != 1:
        errors.append("index.html should have exactly one h1")

    if 'id="sourceNote"' not in page:
        errors.append("index.html: the data source note (id=sourceNote) is missing")
    source = re.search(r'^SOURCE_URL = "([^"]+)"', (ROOT / "scripts" / "update_data.py").read_text(encoding="utf-8"), re.M)
    app = (ROOT / "assets" / "app.js").read_text(encoding="utf-8")
    if not source or f"const LIVE_API = '{source.group(1)}';" not in app:
        errors.append("assets/app.js: LIVE_API must be the same URL as SOURCE_URL in update_data.py")

    author_bar = ["吳登雄", "P16157020", "國立成功大學 NCKU", "Final Project", 'id="clock"']
    if any(item not in page for item in author_bar):
        errors.append("index.html: the author bar (school, name, student ID, Final Project, clock) is missing")
    private = re.compile(
        r"[A-Za-z0-9._%+-]+@(?!users\.noreply\.github\.com)[A-Za-z0-9.-]+\.[A-Za-z]{2,}"
        r"|[A-Za-z]:\\Users\\|/Users/[^/\s]+/"
    )
    for path in [ROOT / "index.html", ROOT / "README.md", ROOT / "AGENTS.md", *(ROOT / "assets").glob("*")]:
        if path.exists():
            found = private.search(path.read_text(encoding="utf-8"))
            if found:
                errors.append(f"{path.name}: looks like private data ({found.group(0)[:40]})")

    if errors:
        print("FAILED")
        for error in errors[:40]:
            print(" -", error)
        sys.exit(1)
    print(f"OK: {total:,} animals, {shelters} shelters, {cities} county files, data date {meta['data_date']}")


if __name__ == "__main__":
    main()
