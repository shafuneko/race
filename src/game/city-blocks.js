// Local index for the expressway district. Coordinates are world metres.
export function cityBlocks() {
  const cells=new Map(), pitch=48;
  function visit(x,z,rx,rz,fn) {
    for(let i=Math.floor((x-rx)/pitch);i<=Math.floor((x+rx)/pitch);i++)
      for(let j=Math.floor((z-rz)/pitch);j<=Math.floor((z+rz)/pitch);j++)
        if(fn(i+','+j)) return true;
    return false;
  }
  function reserve(x,z,w,d,yaw=0) {
    const c=Math.abs(Math.cos(yaw)),s=Math.abs(Math.sin(yaw));
    const rx=(w*c+d*s)/2,rz=(w*s+d*c)/2;
    const rect={x,z,rx,rz};
    if(visit(x,z,rx,rz,key=>cells.get(key)?.some(b=>
      Math.abs(b.x-x)<rx+b.rx && Math.abs(b.z-z)<rz+b.rz))) return false;
    visit(x,z,rx,rz,key=>{
      if(!cells.has(key)) cells.set(key,[]);
      cells.get(key).push(rect);
    });
    return true;
  }
  return {reserve};
}

// One four-bit tenant per bay, packed into one float per facade (+X,-X,+Z,-Z).
// Vacant bays keep the building's ordinary office windows.
export function shopTenants(blocks, onShop) {
  const zones=Array.from({length:8},cityBlocks);
  const ids=new Float32Array(blocks.length*4);
  blocks.forEach(([x,,z,w,,d,yaw],index)=>{
    const c=Math.cos(yaw),s=Math.sin(yaw);
    for(let face=0;face<4;face++) {
      const sign=face%2?-1:1;
      const width=face<2?d:w;
      const count=Math.max(1,Math.floor(width/11));
      for(let j=0;j<count;j++) {
        const offset=((j+.5)/count-.5)*width;
        const dx=sign*(face<2?w/2:offset),dz=sign*(face<2?-offset:d/2);
        const px=x+c*dx+s*dz,pz=z-s*dx+c*dz;
        let id=8;
        const first=Math.floor(px*13+pz*7+face*5);
        for(let k=0;k<8;k++) {
          const candidate=(first+3*k)&7;
          if(zones[candidate].reserve(px,pz,48,48)) {
            id=candidate;
            break;
          }
        }
        ids[index*4+face]+=id*16**j;
        if(id<8 && onShop) {
          const nx=sign*(face<2?c:s),nz=sign*(face<2?-s:c);
          const along=width/count*.34;
          onShop(index,px+nx*1.35+nz*along,pz+nz*1.35-nx*along,px,pz,nx,nz,id);
        }
      }
    }
  });
  return ids;
}

// A terrace at a whole storey, with sufficient space for rooftop plant.
export function towerSetback(w,h,d,index) {
  const floors=Math.floor(h/3.35);
  if(floors<5 || index%5===4 || Math.min(w,d)<15) return null;
  const upperW=Math.min(w,Math.max(14,w*(index%3===0?.68:.85)));
  const upperD=Math.min(d,Math.max(14,d*(index%3===1?.66:.84)));
  if(Math.max(w-upperW,d-upperD)<3) return null;
  const baseFloors=index%2 ? Math.min(3,floors-2) : Math.ceil(floors*.58);
  return {base:h*baseFloors/floors,w:upperW,d:upperD};
}

// The same dimensions anchor the service room, its cap and the aerial.
export function roofLayout(w,d,h,random) {
  const side=random()<.5?-1:1;
  return {
    x:side*w*(.14+random()*.13),z:d*(random()-.5)*.39,
    w:Math.min(9,w*(.19+random()*.15)),
    d:Math.min(12,d*(.22+random()*.19)),
    h:Math.min(h*.29,2.7+random()*3.2),
    units:1+Math.floor(random()*3),side
  };
}
