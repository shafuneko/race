import * as T from 'three';

// Position along the axle is measured from the outer shoulder in tyre radii.
// Keep the whole wheel in the vehicle batch. Part 8 spins, part 13 stays
// attached to the upright, and part 7 is the rotationally symmetric rubber.
export function commuterWheel(part,type,side,edge,r,z) {
  const spokes=[7,6,5,5][type], lip=[.69,.62,.60,.66][type];
  function place(g,color,id=8) {
    part(g.translate(side*edge,r,z),color,id);
  }
  function turn(profile,color,id=8,steps=24) {
    const section=profile.map(([width,radius])=>new T.Vector2(radius*r,width*r));
    place(new T.LatheGeometry(section,steps).rotateZ(-side*Math.PI/2),color,id);
  }
  turn([[-.65,0],[-.65,.9],[-.53,1],[-.14,1],
    [-.05,.974],[.019,.851],[.005,lip]],0x202024,7,28);
  // A dark liner behind the tyre closes the visible gap into the chassis.
  place(new T.CircleGeometry(r*1.15,20,0,Math.PI)
    .rotateY(side*Math.PI/2).translate(-side*.66*r,0,0),0x09090b,7);
  // Recessed barrel, machined outer lip, brushed brake disc and hub.
  turn([[.004,lip+.018],[.027,lip],[.022,lip-.044],[-.16,lip-.062]],0x92989c);
  turn([[-.16,lip-.058],[-.16,0]],0x17191d,13,16);
  turn([[-.11,.49],[-.106,.25],[-.085,.21]],0x515357,13,20);
  turn([[-.12,.21],[.016,.195],[.028,.12],[.028,0]],0x75797e,8,14);
  place(new T.BoxGeometry(.078*r,.33*r,.151*r)
    .translate(-side*.059*r,0,.435*r),0x45474b,13);
  const split=type===0 || type===3;
  for(let k=0;k<spokes;k++) {
    const angle=k*2*Math.PI/spokes;
    for(const branch of split?[-1,1]:[0]) {
      const g=new T.BoxGeometry(1,1,1,1,2,1),p=g.attributes.position;
      for(let i=0;i<p.count;i++) {
        const t=p.getY(i)+.5;
        const width=split ? .067-.024*t : .145-.058*t;
        const bow=.036*Math.sin(Math.PI*t);
        p.setXYZ(i,r*(.052*p.getX(i)+side*(bow-.019*t)),
          r*(.148+t*(lip-.174)),r*(width*p.getZ(i)+branch*(.018+.073*t*t)));
      }
      g.computeVertexNormals();
      place(g.rotateX(angle),type===3?0x767d85:0x9b9ea4);
    }
  }
  for(let i=0;i<(type===2?4:5);i++) {
    const angle=i*Math.PI*2/(type===2?4:5);
    place(new T.CylinderGeometry(.028*r,.028*r,.03*r,6).rotateZ(Math.PI/2)
      .translate(side*.03*r,.144*r*Math.cos(angle),.144*r*Math.sin(angle)),0x383b40);
  }
}
