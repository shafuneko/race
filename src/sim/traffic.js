// Kinematic traffic, independent of the player's millisecond physics loop.
export const highwayLanes = halfWidth => Math.max(1, Math.round(2*halfWidth/3.4));
const clamp = (x,a,b) => Math.max(a,Math.min(x,b));
const wrap = (s,l) => s - l*Math.floor(s/l);
const smooth = t => t*t*(3-2*t);

export class Traffic {
  constructor(track) {
    this.track = track;
    this.length = track.length;
    this.lanes = highwayLanes(track.hw[0]);
    this.width = 2*track.hw[0]/this.lanes;
    this.reset(track.layout.spawnS);
  }
  center(lane) { return ((this.lanes-1)/2-lane)*this.width; }
  reset(origin) {
    this.time = this.acc = 0;
    let seed = 793;
    const rand = () => (seed = 16807*seed%2147483647)/2147483647;
    this.cars = Array.from({length:132},(_,i)=>{
      const lane = i < 4 ? [0,2,1,3][i] : Math.floor(rand()*this.lanes);
      const offset = i < 4 ? [22,38,67,84][i] : 110+(i-4+rand()*.61)*(this.length-178)/128;
      const cruise = 17+lane*3.2+rand()*7;
      return {id:i,lane,target:lane,d:this.center(lane),s:wrap(origin+offset,this.length),
        v:cruise,cruise,wait:1+rand()*7,phase:0,brake:false};
    });
  }
  delta(a,b) { return wrap(a-b+this.length/2,this.length)-this.length/2; }
  gaps(car,lane,player) {
    let front = 250, rear = 250, speed = 40, behind = 0;
    for (let i=0;i<=this.cars.length;i++) {
      const other = this.cars[i] || player;
      if (other===car) continue;
      if (other===player ? Math.abs(player.d-this.center(lane))>2.15 :
          other.lane!==lane && other.target!==lane) continue;
      const gap = this.delta(other.s,car.s);
      if (gap>=0 && gap<front) { front=gap; speed=other.v; }
      if (gap<0 && -gap<rear) { rear=-gap; behind=other.v; }
    }
    return {front,rear,speed,behind};
  }
  tick(player) {
    const tr = this.track;
    for (const c of this.cars) {
      let lead = this.gaps(c,c.lane,player);
      c.wait -= .1;
      if (c.target===c.lane && c.wait<=0) {
        const pass = lead.front < 22+c.v*1.65 && lead.speed < c.cruise-1;
        const lane = c.lane + (pass && c.lane<this.lanes-1 ? 1 : -1);
        if (lane>=0 && (pass || lead.front>80)) {
          const next = this.gaps(c,lane,player);
          const clear = next.rear>12+next.behind*.48+Math.max(0,next.behind-c.v)*4 &&
            next.front>14+c.v*.62+Math.max(0,c.v-next.speed)*3;
          if (clear && (pass ? next.front>lead.front+7 : next.front>70 && next.speed>=c.cruise-1)) {
            c.target=lane;
            c.phase=0;
          }
        }
        c.wait=1.2+(c.id%7)*.14;
      }
      if (c.target!==c.lane) {
        const next = this.gaps(c,c.target,player);
        if (next.front < lead.front) lead=next;
        c.phase+=.1;
        const t=clamp((c.phase-.7)/3.2,0,1);
        c.d=this.center(c.lane)+(this.center(c.target)-this.center(c.lane))*smooth(t);
        if (t===1) { c.lane=c.target; c.wait=6+c.id%5; }
      }
      const ahead = Math.floor(wrap(c.s+c.v*2.2,this.length)/tr.ds)%tr.N;
      const limit = Math.sqrt(3.7/Math.max(.0001,Math.abs(tr.k[ahead])));
      const desired = Math.min(c.cruise,limit,lead.speed+(lead.front-8-c.v*1.32)*.55);
      const accel = clamp((desired-c.v)*.92,-6,1.7);
      c.nextV = Math.max(0,Math.min(c.v+accel*.1,(lead.front-5.6)*10));
      c.brake = c.nextV < c.v-.085 || c.nextV<.2;
    }
    for (const c of this.cars) { c.v=c.nextV; c.s=wrap(c.s+c.v*.1,this.length); }
  }
  advance(dt,player) {
    this.time+=dt;
    this.acc+=dt;
    while (this.acc>=.1) { this.tick(player); this.acc-=.1; }
  }
}
