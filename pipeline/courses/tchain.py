# chain the named road's ways into one polyline and print its ends
import pickle, math, sys, collections
def chain(k, match, start_near=None):
    nodes, ways = pickle.load(open(f'osm/t/{k}.pkl', 'rb'))
    sel = {wid: (nd, t) for wid, (nd, t) in ways.items() if match(t)}
    adj = collections.defaultdict(list)
    for wid, (nd, t) in sel.items():
        for a, b in zip(nd, nd[1:]):
            if a in nodes and b in nodes: adj[a].append(b); 
            if a in nodes and b in nodes and t.get('oneway') != 'yes': adj[b].append(a)
    deg = {n: len(set(v)) for n, v in adj.items()}
    ends = [n for n, d in deg.items() if d == 1]
    return nodes, sel, adj, ends
if __name__ == '__main__':
    for k, m in [('turnpike', lambda t: 'ターンパイク' in t.get('name', '') or t.get('ref') == 'D18a'), ('haruna', lambda t: t.get('ref') == '33')]:
        nodes, sel, adj, ends = chain(k, m)
        print(k, 'ways', len(sel), 'nodes', len(adj), 'ends', [(e, nodes[e]) for e in ends][:12])
        for wid, (nd, t) in list(sel.items())[:40]: print('   ', wid, t.get('name'), t.get('oneway'), t.get('lanes'), t.get('bridge'), t.get('tunnel'), len(nd), nodes.get(nd[0]), nodes.get(nd[-1]))
