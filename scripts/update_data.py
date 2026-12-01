#!/usr/bin/env python3
"""Download the 農業部「動物認領養」open data and split it into small per-county JSON files.

Usage:
    python scripts/update_data.py                 # download from the open-data API
    python scripts/update_data.py --source x.json # use a file downloaded by hand

Only the standard library is used. The new files are written to a temporary folder first;
the existing data/ folder is replaced only when the download looks complete, so a failed
run leaves the published data untouched.
"""
import argparse
import json
from collections import Counter
import re
import shutil
import sys
import tempfile
import time
import urllib.request
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

SOURCE_URL = "https://data.moa.gov.tw/Service/OpenData/TransService.aspx?UnitId=QcbUEzN6E6DL&IsTransData=1"
DATASET_URL = "https://data.gov.tw/dataset/85903"
LICENSE = "政府資料開放授權條款－第1版"
ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
TAIPEI = timezone(timedelta(hours=8))
MIN_RECORDS = 1000

COUNTIES = [
    ("臺北市", "taipei"), ("新北市", "new-taipei"), ("基隆市", "keelung"), ("桃園市", "taoyuan"),
    ("新竹市", "hsinchu-city"), ("新竹縣", "hsinchu-county"), ("苗栗縣", "miaoli"), ("臺中市", "taichung"),
    ("彰化縣", "changhua"), ("南投縣", "nantou"), ("雲林縣", "yunlin"), ("嘉義市", "chiayi-city"),
    ("嘉義縣", "chiayi-county"), ("臺南市", "tainan"), ("高雄市", "kaohsiung"), ("屏東縣", "pingtung"),
    ("宜蘭縣", "yilan"), ("花蓮縣", "hualien"), ("臺東縣", "taitung"), ("澎湖縣", "penghu"),
    ("金門縣", "kinmen"), ("連江縣", "lienchiang"),
]
COUNTY_NAMES = [name for name, _ in COUNTIES]


def clean(value):
    return re.sub(r"\s+", " ", str(value if value is not None else "")).strip()


def normalise(text):
    return clean(text).replace("台", "臺")


def parse_date(value):
    match = re.match(r"^(\d{4})[-/](\d{1,2})[-/](\d{1,2})", clean(value))
    if not match:
        return None
    try:
        day = date(int(match.group(1)), int(match.group(2)), int(match.group(3)))
    except ValueError:
        return None
    return day.isoformat() if day.year >= 2000 else None


def county_of(record):
    address = normalise(record.get("shelter_address")).replace(" ", "")
    for name in COUNTY_NAMES:
        if address.startswith(name):
            return name
    for field in ("shelter_name", "animal_place"):
        text = normalise(record.get(field))
        for name in COUNTY_NAMES:
            if text.startswith(name):
                return name
    for name in COUNTY_NAMES:
        if name in address:
            return name
    return None


def area_id(value):
    """農業部的縣市代碼 animal_area_pkid; the browser uses it to ask the API for one county."""
    text = clean(value)
    return int(text) if text.isdigit() else None


def photo_url(value):
    url = clean(value)
    if not url.lower().startswith(("http://", "https://")):
        return ""
    if url.lower().startswith("http://"):
        url = "https://" + url[7:]
    return url


def download(retries=3):
    request = urllib.request.Request(SOURCE_URL, headers={"User-Agent": "Mozilla/5.0 (compatible; open-data-fetch/1.0)"})
    last_error = None
    for attempt in range(1, retries + 1):
        try:
            with urllib.request.urlopen(request, timeout=90) as response:
                return response.read()
        except Exception as error:  # network errors, timeouts, HTTP errors
            last_error = error
            print(f"download attempt {attempt} failed: {error}", file=sys.stderr)
            time.sleep(5 * attempt)
    raise SystemExit(f"could not download the open data: {last_error}")


def build(records):
    groups = {name: {"shelters": [], "index": {}, "animals": [], "areas": Counter()} for name in COUNTY_NAMES}
    seen, skipped, no_photo, data_dates = set(), [], 0, set()
    for record in records:
        if clean(record.get("animal_status")).upper() != "OPEN":
            continue
        animal_id = clean(record.get("animal_id"))
        if not animal_id or animal_id in seen:
            continue
        county = county_of(record)
        if county is None:
            skipped.append(animal_id)
            continue
        seen.add(animal_id)
        group = groups[county]
        area = area_id(record.get("animal_area_pkid"))
        if area is not None:
            group["areas"][area] += 1
        shelter_name = clean(record.get("shelter_name"))
        if shelter_name not in group["index"]:
            group["index"][shelter_name] = len(group["shelters"])
            group["shelters"].append({
                "name": shelter_name,
                "addr": clean(record.get("shelter_address")),
                "tel": clean(record.get("shelter_tel")),
            })
        photo = photo_url(record.get("album_file"))
        no_photo += 0 if photo else 1
        notes = [clean(record.get("animal_remark")), clean(record.get("animal_caption"))]
        animal = {
            "id": animal_id,
            "no": clean(record.get("animal_subid")),
            "kind": clean(record.get("animal_kind")),
            "breed": clean(record.get("animal_Variety")),
            "sex": clean(record.get("animal_sex")).upper(),
            "age": clean(record.get("animal_age")).upper(),
            "body": clean(record.get("animal_bodytype")).upper(),
            "color": clean(record.get("animal_colour")),
            "fixed": clean(record.get("animal_sterilization")).upper(),
            "open": parse_date(record.get("animal_opendate")),
            "s": group["index"][shelter_name],
            "photo": photo,
        }
        note = "\n".join(text for text in notes if text)
        if note:
            animal["note"] = note
        place = clean(record.get("animal_place"))
        if place and place != shelter_name:
            animal["place"] = place
        groups[county]["animals"].append(animal)
        data_date = parse_date(record.get("cDate"))
        if data_date:
            data_dates.add(data_date)
    return groups, skipped, no_photo, max(data_dates) if data_dates else None


def write(groups, no_photo, data_date):
    total = sum(len(group["animals"]) for group in groups.values())
    if total < MIN_RECORDS:
        raise SystemExit(f"only {total} animals parsed (expected at least {MIN_RECORDS}); data/ left unchanged")
    now = datetime.now(TAIPEI)
    meta = {
        "updated": now.isoformat(timespec="seconds"),
        "data_date": data_date or now.date().isoformat(),
        "provider": "農業部",
        "dataset": DATASET_URL,
        "source": SOURCE_URL,
        "license": LICENSE,
        "total": total,
        "shelters": sum(len(group["shelters"]) for group in groups.values()),
        "no_photo": no_photo,
        "counties": [],
    }
    temp = Path(tempfile.mkdtemp(prefix="data-", dir=ROOT))
    try:
        (temp / "city").mkdir()
        for name, slug in COUNTIES:
            group = groups[name]
            animals = group["animals"]
            entry = {
                "name": name,
                "slug": slug,
                "count": len(animals),
                "dogs": sum(1 for a in animals if a["kind"] == "狗"),
                "cats": sum(1 for a in animals if a["kind"] == "貓"),
            }
            if group["areas"]:
                entry["area"] = group["areas"].most_common(1)[0][0]
            meta["counties"].append(entry)
            if animals:
                payload = {"county": name, "slug": slug, "shelters": group["shelters"], "animals": animals}
                (temp / "city" / f"{slug}.json").write_text(
                    json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        (temp / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
        swap_in(temp)
    finally:
        if temp.exists():
            shutil.rmtree(temp, ignore_errors=True)
    return meta


def retry(action, attempts=5):
    """On Windows, antivirus or indexing can lock freshly written files for a moment."""
    for attempt in range(attempts):
        try:
            return action()
        except PermissionError:
            if attempt == attempts - 1:
                raise
            time.sleep(1 + attempt)


def swap_in(temp):
    """Replace data/ with the new folder; if that fails, put the old data/ back."""
    backup = ROOT / "data.old"
    if backup.exists():
        shutil.rmtree(backup)
    moved = False
    try:
        if DATA.exists():
            retry(lambda: DATA.rename(backup))
            moved = True
        retry(lambda: temp.rename(DATA))
    except OSError:
        if moved and not DATA.exists():
            backup.rename(DATA)
        raise
    if backup.exists():
        shutil.rmtree(backup, ignore_errors=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--source", type=Path, help="read a JSON file downloaded by hand instead of the API")
    args = parser.parse_args()
    raw = args.source.read_bytes() if args.source else download()
    records = json.loads(raw.decode("utf-8-sig"))
    if not isinstance(records, list):
        raise SystemExit("unexpected JSON shape: expected a list of records")
    groups, skipped, no_photo, data_date = build(records)
    meta = write(groups, no_photo, data_date)
    print(f"raw {len(raw):,} bytes, {len(records):,} records -> {meta['total']:,} open animals in "
          f"{meta['shelters']} shelters, {no_photo:,} without photo, data date {meta['data_date']}")
    if skipped:
        print(f"skipped {len(skipped)} records without a recognisable county: {skipped[:10]}")
    sizes = sorted(((p.stat().st_size, p.name) for p in (DATA / "city").glob("*.json")), reverse=True)
    print("largest county files:", ", ".join(f"{name} {size / 1024:.0f} KB" for size, name in sizes[:4]))


if __name__ == "__main__":
    main()
