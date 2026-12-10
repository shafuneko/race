import xml.etree.ElementTree as ET, glob, pickle, sys, collections
def load(k):
    nodes, ways = {}, {}
    for f in glob.glob(f'osm/t/{k}_*.xml'):
        try: r = ET.parse(f).getroot()
        except Exception as e: print('bad', f, e); continue
        for n in r.iter('node'): nodes[int(n.get('id'))] = (float(n.get('lat')), float(n.get('lon')))
        for w in r.iter('way'):
            t = {x.get('k'): x.get('v') for x in w.iter('tag')}
            if 'highway' not in t: continue
            ways[int(w.get('id'))] = ([int(x.get('ref')) for x in w.iter('nd')], t)
    return nodes, ways
if __name__ == '__main__':
    for k in ['turnpike', 'haruna']:
        nodes, ways = load(k)
        c = collections.Counter()
        for wid, (nd, t) in ways.items():
            if t['highway'] in ('motorway','trunk','primary','secondary','tertiary','unclassified','motorway_link','trunk_link','primary_link','secondary_link'):
                c[(t.get('name',''), t.get('ref',''), t['highway'])] += len(nd)
        print(k, len(nodes), len(ways)); [print('  ', x, n) for x, n in c.most_common(25)]
        pickle.dump((nodes, ways), open(f'osm/t/{k}.pkl', 'wb'))
