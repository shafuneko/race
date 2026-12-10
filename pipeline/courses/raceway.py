import xml.etree.ElementTree as ET, sys, collections, json
for k in json.load(open('circuits.json')):
    r = ET.parse(f'osm/{k}.xml').getroot()
    ws = []
    for w in r.iter('way'):
        t = {x.get('k'): x.get('v') for x in w.iter('tag')}
        if t.get('highway') == 'raceway': ws.append((w.get('id'), t, len(list(w.iter('nd')))))
    print(k, len(ws), collections.Counter((t.get('oneway'), t.get('raceway') or t.get('service'), (t.get('name') or '')[:20]) for _, t, _ in ws).most_common(8))
