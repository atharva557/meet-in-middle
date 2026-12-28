# © 2026 Atharva · https://github.com/atharva557/meet-in-middle
"""Builds src/data/places-open.json: the many cafes and restaurants we don't list by hand.

    npm run fetch-places            (needs Python with `pip install pyarrow`; takes about a minute)

Source: Overture Maps "places" (https://docs.overturemaps.org/guides/places/), read straight
from its public bucket: no key, no account. It is refreshed monthly, and re-running this picks
up the newest release. Not Google: its terms forbid storing place names or showing its places
on another company's map.

The raw data is wide but messy, so most of this file is about what to throw away. Its
`confidence` says how likely a place is to exist, not whether anyone would want to meet there.
"""
import collections
import difflib
import json
import math
import re
import sys
import unicodedata
from pathlib import Path

import pyarrow.compute as pc
import pyarrow.dataset as ds
import pyarrow.fs as fs

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'src/data/places-open.json'
BUCKET = 'overturemaps-us-west-2/release/'

MIN_CONFIDENCE = 0.8
# Street-food counters dominate this category, so ask for more evidence.
MIN_CONFIDENCE_QUICK = 0.9
# Many listings were never pinned by their owner and sit on a default point (about a thousand
# "businesses" share one spot by the railway station). Real neighbours rarely match exactly.
MAX_SAME_PIN = 6
# A listing whose address names one area but whose pin is this far from it is misplaced.
MAX_AREA_KM = 3.5
SAME_PLACE_M = 600
# Inside the airport terminals: you need a boarding pass to meet there.
AIRPORT = (23.068, 72.616, 23.080, 72.628)

# One licence for the whole file, compatible with redistributing it here.
LICENSES = {'CDLA-Permissive-2.0', 'CC0-1.0'}

CAFE = {'cafe', 'coffee_shop'}
QUICK = {'fast_food_restaurant', 'sandwich_shop', 'food_court'}
NOT_SIT_DOWN = {'cafeteria', 'airport_lounge', 'internet_cafe', 'food_truck_stand', 'bar', 'hookah_bar'}

# Shops, stalls, kitchens without tables, and event venues that get filed under food.
JUNK = re.compile(
    r"\b(stall|lari|larri|rath|cart|truck|van|kiosk|counter|juice|cold ?drinks?|soda|sharbat|lassi|gola|pan|paan|"
    r"parlou?r|cyber|internet|gaming|snooker|gath?iya|ganthiya|farsan|namkeen|chavana|chawana|khaman|dhokla|locho|"
    r"dal ?vada|dalwada|bhaj[iy]+a|fafda|khakhra|papad|pickle|masala (house|store|bhandar)|sweets?|mithai|dairy|milk|"
    r"bak(e|ery|ers|es|ing)|cakes?|chocolates?|ice ?creams?|kulfi|catere?rs?|catering|banquets?|party plot|"
    r"hostel|canteen|mess|tiffins?|dabba|cloud kitchen|home ?made|home food|kirana|provision|super ?market|mart|stores?|"
    r"traders?|trading|industr(y|ies)|enterprises?|pvt|ltd|llp|office|academy|classes|institute|events?|decorators?|"
    r"guest house|resort|temple|mandir|hospital|society|apartments?|circle|cross ?roads?|bus stop|station|"
    r"bhel|pakod[ia]|pakori|dabeli|vada ?pav|bhaji ?pav|samosa|pani ?puri|cha+t|nashta|snacks?|fry cent(er|re)|eggs?|"
    r"wow! momo|food (corner|point|zone|junction|centre|center)|kharek|dudhwala|parcel|juices|"
    r"immigration|marriage|bureau|studio|pickleball|training|travels?|"
    r"tea ?stall|tea ?house|chai ?wal[ae]|kitli|delivery|online|service|suppliers?|wholesale|franchise|consult\w*)\b",
    re.I,
)
# Too generic to recognise on a map or find on arrival.
GENERIC = {'cafe', 'the cafe', 'coffee', 'restaurant', 'the restaurant', 'hotel', 'food', 'foods', 'fast food', 'pizza',
           'dhaba', 'kathiyawadi', 'punjabi', 'chinese', 'south indian', 'coffee shop', 'cafeteria', 'dining hall', 'lounge'}

# Neighbourhoods as people write them in addresses -> how we show them.
AREAS = {
    'south bopal': 'South Bopal', 'bopal': 'Bopal', 'ghuma': 'Ghuma', 'shela': 'Shela', 'shilaj': 'Shilaj', 'ambli': 'Ambli',
    'sindhu bhavan': 'Sindhu Bhavan Road', 'sindhubhavan': 'Sindhu Bhavan Road', 'sbr': 'Sindhu Bhavan Road',
    'science city': 'Science City', 'thaltej': 'Thaltej', 'bodakdev': 'Bodakdev', 'vastrapur': 'Vastrapur',
    'prahlad nagar': 'Prahlad Nagar', 'prahladnagar': 'Prahlad Nagar', 'satellite': 'Satellite', 'jodhpur': 'Jodhpur',
    'makarba': 'Makarba', 'sarkhej': 'Sarkhej', 'juhapura': 'Juhapura', 'vejalpur': 'Vejalpur', 'jivraj': 'Jivraj Park',
    'vasna': 'Vasna', 'paldi': 'Paldi', 'ellis ?bridge': 'Ellis Bridge', 'ambawadi': 'Ambawadi', 'navrangpura': 'Navrangpura',
    'c\\.? ?g\\.? road': 'CG Road', 'law garden': 'Law Garden', 'mithakhali': 'Mithakhali', 'usmanpura': 'Usmanpura',
    'ashram road': 'Ashram Road', 'naranpura': 'Naranpura', 'memnagar': 'Memnagar', 'gurukul': 'Gurukul', 'drive ?in': 'Drive-In Road',
    'ghatlodi[ay]a?': 'Ghatlodia', 'chandlodi[ay]a?': 'Chandlodia', 'sola': 'Sola', 'gota': 'Gota', 'ranip': 'Ranip',
    'vadaj': 'Vadaj', 'sabarmati': 'Sabarmati', 'motera': 'Motera', 'chandkheda': 'Chandkheda', 'zundal': 'Zundal',
    'shahibaug': 'Shahibaug', 'shahibag': 'Shahibaug', 'asarwa': 'Asarwa', 'meghani ?nagar': 'Meghaninagar', 'hansol': 'Hansol',
    'nava naroda': 'Nava Naroda', 'naroda': 'Naroda', 'bapunagar': 'Bapunagar', 'nikol': 'Nikol', 'odhav': 'Odhav',
    'vastral': 'Vastral', 'amraiwadi': 'Amraiwadi', 'hatkeshwar': 'Hatkeshwar', 'khokhra': 'Khokhra', 'maninagar': 'Maninagar',
    'mani nagar': 'Maninagar', 'kankaria': 'Kankaria', 'ghodasar': 'Ghodasar', 'isanpur': 'Isanpur', 'vatva': 'Vatva',
    'narol': 'Narol', 'jamalpur': 'Jamalpur', 'raipur': 'Raipur', 'kalupur': 'Kalupur', 'lal darwaj?a': 'Lal Darwaja',
    'khanpur': 'Khanpur', 'mirzapur': 'Mirzapur', 'gulbai tekra': 'Gulbai Tekra', 'panchvati': 'Panchvati',
}
AREA_RES = [(re.compile(rf'\b{k}\b', re.I), v) for k, v in AREAS.items()]


def meters(a, b, c, d):
    return math.hypot((c - a) * 111195, (d - b) * 111195 * math.cos(math.radians(a)))


def city_bbox():
    """The app's own box, so there is one place to change it."""
    m = re.search(r'bbox:\s*\[([^\]]+)\]', (ROOT / 'src/config.ts').read_text(encoding='utf-8'))
    s, w, n, e = (float(x) for x in m.group(1).split(','))
    return s, w, n, e


def download():
    s3 = fs.S3FileSystem(anonymous=True, region='us-west-2')
    release = sorted(i.base_name for i in s3.get_file_info(fs.FileSelector(BUCKET)))[-1]
    print(f'Reading Overture places {release}...', flush=True)
    s, w, n, e = city_bbox()
    inside = ((pc.field('bbox', 'xmin') >= w) & (pc.field('bbox', 'xmax') <= e)
              & (pc.field('bbox', 'ymin') >= s) & (pc.field('bbox', 'ymax') <= n))
    table = ds.dataset(f'{BUCKET}{release}/theme=places/type=place/', filesystem=s3, format='parquet').to_table(
        columns=['bbox', 'names', 'confidence', 'taxonomy', 'operating_status', 'addresses', 'sources', 'websites'], filter=inside)
    return release, table.to_pylist()


def kind_of(row):
    tax = row['taxonomy'] or {}
    primary, path = tax.get('primary'), tax.get('hierarchy') or []
    if primary in NOT_SIT_DOWN:
        return None
    if primary in CAFE:
        return 'cafe'
    if primary in QUICK:
        return 'food'
    return 'restaurant' if 'restaurant' in path else None


def clean_name(raw):
    """'THE CHAI POINT 🍵 | Vastrapur' -> 'The Chai Point'. None when nothing usable is left."""
    s = unicodedata.normalize('NFC', raw)
    s = re.split(r'\s*[|•~(\[/:]|\s[-–—]+\s|,', s)[0]
    s = ''.join(c for c in s if c.isascii() or unicodedata.name(c, '').startswith('LATIN') or c in '’‘–')
    s = re.sub(r"[™®*_\"]+", ' ', s)
    s = re.sub(r"\b(in )?(ahmedabad|ahemdabad|amdavad|gujarat)\b", ' ', s, flags=re.I)
    s = re.sub(r"\b(private limited|official)\b", ' ', s, flags=re.I)
    s = re.sub(r"(?<=[a-z])'S\b", "'s", s)
    s = re.sub(r'\s+', ' ', s).strip(" .-–&'")
    if len(re.sub(r'[^A-Za-zÀ-ÿ]', '', s)) < 3 or len(s) > 34:
        return None
    if ' ' not in s and s.islower() and len(s) > 9:
        return None  # a social media handle
    if s.isupper() and len(s) > 4 or s.islower():
        s = re.sub(r"[A-Za-zÀ-ÿ’']+", lambda m: m.group(0).capitalize(), s)
    return None if s.lower() in GENERIC else s


def core(name):
    """What identifies a place once filler words are gone, for spotting duplicates."""
    s = unicodedata.normalize('NFKD', name).encode('ascii', 'ignore').decode().lower().replace("'", '')
    words = re.findall(r'[a-z0-9]+', s)
    return ''.join(w for w in words if w not in {'the', 'restaurant', 'restaurants', 'cafe', 'and', 'coffee', 'hotel', 'by', 'resto', 'restro'}) or ''.join(words)


def same_name(a, b):
    a, b = core(a), core(b)
    return a.startswith(b) or b.startswith(a) or difflib.SequenceMatcher(None, a, b).ratio() > 0.85


def area_in(address):
    return next((v for rx, v in AREA_RES if rx.search(address)), None)


def main():
    release, rows = download()
    pins = collections.Counter()
    for r in rows:
        r['lat'], r['lon'] = (r['bbox']['ymin'] + r['bbox']['ymax']) / 2, (r['bbox']['xmin'] + r['bbox']['xmax']) / 2
        r['pin'] = (round(r['lat'], 5), round(r['lon'], 5))
        r['said'] = area_in((r['addresses'] or [{}])[0].get('freeform') or '')
        pins[r['pin']] += 1

    # Where each area really is: the median of every business (not just food) that names it.
    by_area = collections.defaultdict(list)
    for r in rows:
        if r['said'] and pins[r['pin']] <= MAX_SAME_PIN:
            by_area[r['said']].append(r)
    centre = {}
    for a, rs in by_area.items():
        if len(rs) >= 15:
            centre[a] = (sorted(r['lat'] for r in rs)[len(rs) // 2], sorted(r['lon'] for r in rs)[len(rs) // 2])

    dropped, kept = collections.Counter(), []
    for r in rows:
        kind = kind_of(r)
        if not kind:
            continue
        name = clean_name(r['names']['primary'] or '')
        here = centre.get(r['said'])
        reason = (
            'closed' if r['operating_status'] not in (None, 'open')
            else 'other licence' if any(s['license'] not in LICENSES for s in r['sources'])
            else 'low confidence' if r['confidence'] < (MIN_CONFIDENCE_QUICK if kind == 'food' else MIN_CONFIDENCE)
            else 'in the airport' if AIRPORT[0] < r['lat'] < AIRPORT[2] and AIRPORT[1] < r['lon'] < AIRPORT[3]
            else 'default pin' if pins[r['pin']] > MAX_SAME_PIN
            else 'pin far from address' if here and meters(r['lat'], r['lon'], *here) > MAX_AREA_KM * 1000
            else 'not a hangout' if JUNK.search(r['names']['primary']) or (kind == 'food' and not r['websites'])
            else 'unusable name' if not name
            else None)
        if reason:
            dropped[reason] += 1
            continue
        area = r['said']
        if not area:
            near = min(centre, key=lambda a: meters(r['lat'], r['lon'], *centre[a]))
            area = near if meters(r['lat'], r['lon'], *centre[near]) < 1500 else ''
        kept.append({'name': name, 'kind': kind, 'area': area, 'lat': r['lat'], 'lon': r['lon'], 'conf': r['confidence']})

    # The same place is often listed several times: keep the best-supported entry.
    kept.sort(key=lambda p: -p['conf'])
    out = []
    for p in kept:
        if any(meters(p['lat'], p['lon'], q['lat'], q['lon']) < SAME_PLACE_M and same_name(p['name'], q['name']) for q in out):
            dropped['duplicate'] += 1
            continue
        out.append(p)

    out.sort(key=lambda p: (p['name'].lower(), p['lat']))
    body = ',\n'.join(json.dumps([p['name'], p['kind'], p['area'], round(p['lat'], 5), round(p['lon'], 5)], ensure_ascii=False) for p in out)
    OUT.write_text(
        '{\n"about": "Generated by scripts/fetch-places.py. Do not edit: list a place in places.ts, or hide it there with HIDDEN.",\n'
        f'"source": "Overture Maps Foundation, places {release}",\n'
        '"license": "https://cdla.dev/permissive-2-0/",\n'
        f'"places": [\n{body}\n]\n}}\n', encoding='utf-8', newline='\n')
    print('left out:', ', '.join(f'{n} {why}' for why, n in dropped.most_common()))
    print(f'wrote {len(out)} places to {OUT.relative_to(ROOT)}:', dict(collections.Counter(p['kind'] for p in out)))


if __name__ == '__main__':
    sys.exit(main())
