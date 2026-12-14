"""Fetch the MOA feed, validate it, then atomically replace the static snapshot."""
import datetime as dt
import json
from pathlib import Path
import time
import urllib.request

ROOT = Path(__file__).resolve().parent
URL = 'https://data.moa.gov.tw/Service/OpenData/TransService.aspx?UnitId=QcbUEzN6E6DL&IsTransData=1'
TAIPEI = dt.timezone(dt.timedelta(hours=8))
FIELDS = ('animal_id animal_subid animal_kind animal_Variety animal_sex animal_age '
          'animal_bodytype animal_colour shelter_name shelter_tel shelter_address album_file '
          'animal_sterilization animal_bacterin animal_remark animal_update animal_place '
          'animal_closeddate animal_createtime animal_opendate').split()
KEYS = ('id code kind breed sex age size color home tel address photo fixed vaccine '
        'note updated place end created start').split()


def build(rows, now):
    if not isinstance(rows, list) or not rows:
        raise ValueError('Expected a nonempty list')
    today = now.date().isoformat()
    photos = {f.name for f in (ROOT / 'photos').glob('*')}
    pets = []
    for row in rows:
        if row['animal_kind'] not in ('狗', '貓') or row['animal_status'] != 'OPEN':
            continue
        pet = {k: str((row.get(f) if k in ('start', 'vaccine', 'fixed') else row[f]) or '').strip() for k, f in zip(KEYS, FIELDS)}
        if not pet['id'].isdigit() or not pet['home'] or not pet['code']:
            raise ValueError('Missing animal or shelter identifier')
        try:
            if dt.date.fromisoformat(pet['start']).isoformat() != pet['start']:
                pet['start'] = ''
        except ValueError:
            pet['start'] = ''
        if pet['end']:
            pet['end'] = dt.date.fromisoformat(pet['end']).isoformat()
        if pet['start'] > today or (pet['end'] and pet['end'] < today):
            continue
        name = pet['photo'].split('/')[-1]
        if name in photos:
            pet['photo'] = 'photos/' + name
        pets.append(pet)

    # Conservative bounds for this nationwide dataset. Review if coverage changes.
    if (len(pets) < 5000 or len({p['home'][:3] for p in pets}) < 20
            or {p['kind'] for p in pets} != {'狗', '貓'}
            or len({p['id'] for p in pets}) != len(pets)):
        raise ValueError('Unexpected coverage or duplicate IDs. Check the feed before publishing.')
    return dict(date=today, fetchedAt=now.isoformat(timespec='minutes'), pets=pets)


def refresh(target, attempts=3):
    for attempt in range(attempts):
        try:
            with urllib.request.urlopen(URL, timeout=90) as response:
                data = build(json.load(response), dt.datetime.now(TAIPEI))
            break
        except (OSError, ValueError, TypeError, KeyError) as exc:
            print('Attempt', attempt + 1, 'failed:', exc, flush=True)
            if attempt + 1 == attempts:
                raise
            time.sleep(15 * (attempt + 1))
    temp = target.with_suffix('.tmp')
    temp.write_text('const snapshot=' + json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf8')
    temp.replace(target)
    print(data['fetchedAt'], len(data['pets']), 'listings validated')


if __name__ == '__main__':
    refresh(ROOT / 'data.js')
