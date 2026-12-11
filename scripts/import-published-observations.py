#!/usr/bin/env python3
"""Validate/merge independently sourced, reviewed real vehicle observations.

This is structurally validated data, not automatic proof that an observation is
real or that its license permits redistribution. Review the original public
evidence and permissions first. Never infer coordinates from published counts.
"""
import argparse, datetime as dt, json, math, pathlib, re
from urllib.parse import urlsplit

ROOT = pathlib.Path(__file__).resolve().parents[1]
DEST = ROOT / 'data/map/observations-published.json'
VEHICLES = {v['slug'] for v in json.loads((ROOT / 'data/catalog.json').read_text())['vehicles']}
FORMAT = 'fanxing-published-sightings-v1'
PROVENANCE = 'independent-reviewed'
ID = re.compile(r'[A-Za-z0-9_-]{1,100}')

def need(condition, message):
    if not condition:
        raise ValueError(message)

def text(value, limit):
    return isinstance(value, str) and bool(value.strip()) and len(value) <= limit

def url(value):
    if not text(value, 2000):
        return False
    parsed = urlsplit(value)
    return parsed.scheme in ('http', 'https') and bool(parsed.hostname) and not parsed.username and not parsed.password

def coordinate(value, low, high):
    return type(value) in (int, float) and math.isfinite(value) and low <= value <= high

def timestamp(value):
    if not isinstance(value, str):
        return False
    try:
        parsed = dt.datetime.fromisoformat(value.replace('Z', '+00:00'))
        return parsed.tzinfo is not None and parsed.utcoffset() == dt.timedelta(0)
    except ValueError:
        return False

def validate(data):
    need(isinstance(data, dict) and data.get('format') == FORMAT and data.get('provenance') == PROVENANCE, 'Unexpected independent reviewed dataset format.')
    sources, records = data.get('sources'), data.get('records')
    need(isinstance(sources, dict) and isinstance(records, list) and len(records)<=50000, 'Missing source metadata or observation limit exceeded (50,000).')
    for key, entry in sources.items():
        need(ID.fullmatch(key) and isinstance(entry, dict), 'Invalid source ID.')
        need(url(entry.get('url')), 'Missing public provenance URL: '+key)
        need(text(entry.get('license'), 300) and text(entry.get('description'), 1000), 'Missing reuse permission/license or provenance description: '+key)
    seen = {}
    for row in records:
        need(isinstance(row, dict), 'Invalid observation.')
        key = row.get('id')
        need(isinstance(key, str) and ID.fullmatch(key), 'Invalid observation ID.')
        need(key not in seen, 'Duplicate observation ID: '+key)
        need(row.get('vehicle') in VEHICLES, 'Unknown exact vehicle slug: '+key)
        need(coordinate(row.get('x'), -11008, 10112) and coordinate(row.get('y'), -9088, 11008), 'Invalid original GTA map coordinates: '+key)
        need(timestamp(row.get('observedAt')), 'Observation needs an actual UTC timestamp: '+key)
        need(row.get('method') in ('map-click', 'coordinate'), 'Missing observation coordinate method: '+key)
        need(isinstance(row.get('note', ''), str) and len(row.get('note', '')) <= 200, 'Invalid note: '+key)
        need(isinstance(row.get('sourceId'),str) and row['sourceId'] in sources, 'Missing documented observation source: '+key)
        if row.get('evidence'):
            need(url(row['evidence']), 'Invalid public evidence URL: '+key)
        seen[key] = row
    # Preserve actual repeated visits at different timestamps; only exact repeated
    # observations are rejected, never invent weights or reconstruct sightings.
    identities = [(r['vehicle'], r['x'], r['y'], dt.datetime.fromisoformat(r['observedAt'].replace('Z','+00:00')).isoformat(), r['sourceId']) for r in records]
    need(len(set(identities)) == len(identities), 'Repeated exact observations; deduplicate before import.')
    return data

def merge(original, incoming):
    sources = dict(original['sources'])
    for key, entry in incoming['sources'].items():
        need(key not in sources or sources[key] == entry, 'Conflicting source provenance: '+key)
        sources[key] = entry
    rows = {r['id']: r for r in original['records']}
    for r in incoming['records']:
        need(r['id'] not in rows or rows[r['id']] == r, 'Conflicting observation ID: '+r['id'])
        rows[r['id']] = r
    return validate({'format': FORMAT, 'provenance': PROVENANCE, 'sources': sources, 'records': sorted(rows.values(), key=lambda r: (r['vehicle'], r['observedAt'], r['id']))})

def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('dataset', type=pathlib.Path, nargs='?')
    ap.add_argument('--write', action='store_true', help='Write the merged dataset after checking real public evidence and reuse license.')
    ap.add_argument('--verify', action='store_true', help='Validate the committed independent dataset without editing.')
    args = ap.parse_args()
    try:
        committed = validate(json.loads(DEST.read_text()))
        if args.verify:
            need(not args.dataset and not args.write, '--verify cannot be combined with import.')
            print('PASS independent published sightings:', len(committed['records']), 'observations;', len(committed['sources']), 'sources')
            return
        need(args.dataset is not None, 'Pass a reviewed independent dataset or --verify.')
        merged = merge(committed, validate(json.loads(args.dataset.read_text())))
        print('Validated independent observations:', len(merged['records']), 'from', len(merged['sources']), 'sources. Metadata checks do not prove authenticity.')
        if args.write:
            tmp = DEST.with_suffix('.tmp')
            tmp.write_text(json.dumps(merged, ensure_ascii=False, separators=(',', ':'))+'\n')
            tmp.replace(DEST)
            print('Updated', DEST.relative_to(ROOT))
        else:
            print('Dry run; repository unchanged.')
    except (ValueError, OSError) as e:
        ap.exit(1, 'Invalid observation dataset: '+str(e)+'\n')

if __name__ == '__main__':
    main()
