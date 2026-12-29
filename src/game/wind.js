// Three clones built-in uniform sets per material. A plain vector-shaped
// object keeps one shared clock even for late-loaded cars and trees.
export const wind = { value: { x: 0, y: 0, z: 0 } };

export function setWindTime(seconds) {
  const t = Number.isFinite(seconds) ? seconds : 0;
  const travel = 2.15*t + 1.7*Math.sin(.24*t);
  wind.value.x = .8*travel;
  wind.value.y = .6*travel;
  wind.value.z = t;
}

// Convert a world-space displacement into the instance's rotated axes.
// Roots stay fixed. Nearby plants share the gust but have distinct flutter.
export function windShader(shader, grass = false) {
  shader.uniforms.uCourseWind = wind;
  shader.vertexShader = 'uniform vec3 uCourseWind;\n' + shader.vertexShader.replace(
    '#include <begin_vertex>', `#include <begin_vertex>
    #ifdef USE_INSTANCING
      vec2 root = instanceMatrix[3].xz;
      vec2 dir = vec2(.8,.6);
      float phase = dot(root,dir);
      float gust = sin(.092*phase - uCourseWind.z*1.09);
      float flutter = sin(dot(root,vec2(.71,.31)) - uCourseWind.z*${grass ? '4.3' : '2.37'});
      float bend = ${grass ? '.09 + .065*gust + .036*flutter' : '.008 + .007*gust + .003*flutter'};
      vec2 ax = instanceMatrix[0].xz, az = instanceMatrix[2].xz;
      vec2 local = vec2(dot(dir,ax)/max(.0001,dot(ax,ax)),dot(dir,az)/max(.0001,dot(az,az)));
      transformed.xz += local * instanceMatrix[1].y * bend * position.y * position.y;
    #endif`);
}
