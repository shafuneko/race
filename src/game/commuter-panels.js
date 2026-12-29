import { BufferGeometry, Float32BufferAttribute, Vector3 } from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Refine the shared near body once at loading. Only split edges shared by
// two painted triangles. Material boundaries and sharp folds stay fixed.
export function refinePanels(positions, indices, occlusion) {
  const points=Array.from({length:positions.length/3},(_,i)=>new Vector3().fromArray(positions,3*i));
  const edges=new Map(), normals=[], triangles=[], shades=occlusion.slice();
  const stride=points.length;
  const key=(a,b)=>Math.min(a,b)*stride+Math.max(a,b);
  for(let i=0;i<indices.length;i+=3) {
    const [a,b,c]=indices.slice(i,i+3);
    const n=points[b].clone().sub(points[a]).cross(points[c].clone().sub(points[a])).normalize();
    const face=normals.push(n)-1;
    for(const [u,v,w] of [[a,b,c],[b,c,a],[c,a,b]]) {
      const id=key(u,v);
      if(!edges.has(id)) edges.set(id,{u,v,opposite:[],faces:[]});
      const e=edges.get(id);
      e.faces.push(face);
      e.opposite.push(w);
    }
  }
  const crease=Math.cos(1.04);
  for(const e of edges.values()) {
    const {u,v,opposite,faces}=e;
    if(faces.length!==2 || normals[faces[0]].dot(normals[faces[1]])<crease) continue;
    const a=points[u],b=points[v],length=a.distanceTo(b);
    if(length<.094) continue;
    const mid=a.clone().lerp(b,.5);
    const axis=normals[faces[0]].clone().add(normals[faces[1]]).normalize();
    // Restrict the subdivision displacement to the surface normal. Long,
    // skinny triangles would otherwise pull the edge sideways.
    const offset=points[opposite[0]].clone().add(points[opposite[1]]).addScaledVector(mid,-2);
    // Limit displacement by the smaller adjacent triangle's altitude too.
    const baseline=b.clone().sub(a);
    const altitude=Math.min(...opposite.map(i=>points[i].clone().sub(a).cross(baseline).length()/length));
    const limit=Math.min(.015,length*.069,altitude*.12);
    mid.addScaledVector(axis,Math.max(-limit,Math.min(limit,offset.dot(axis)*.125)));
    e.mid=points.push(mid)-1;
    shades.push((shades[u]+shades[v])*.5);
  }
  for(let i=0;i<indices.length;i+=3) {
    const v=indices.slice(i,i+3);
    const m=v.map((a,j)=>edges.get(key(a,v[(j+1)%3])).mid);
    const count=m.filter(x=>x!==undefined).length;
    if(count===0) triangles.push(...v);
    else if(count===3) triangles.push(v[0],m[0],m[2],m[0],v[1],m[1],m[2],m[1],v[2],...m);
    else {
      // Rotate so the unique split (or unique unsplit edge) comes first.
      const j=m.findIndex(x=>(x!==undefined)===(count===1));
      const a=v[j],b=v[(j+1)%3],c=v[(j+2)%3];
      if(count===1) triangles.push(a,m[j],c,m[j],b,c);
      else {
        const p=m[(j+1)%3],q=m[(j+2)%3];
        triangles.push(a,b,p,a,p,q,q,p,c);
      }
    }
  }
  const geometry=new BufferGeometry();
  geometry.setAttribute('position',new Float32BufferAttribute(points.flatMap(p=>p.toArray()),3));
  geometry.setIndex(triangles);
  return {geometry:toCreasedNormals(geometry,1.04),indices:triangles,shades};
}
