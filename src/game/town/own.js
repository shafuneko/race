import * as THREE from 'three';
import { CARS } from '../../sim/cars.js';
import { CarView, prepareCarModel } from '../carview.js';
import { cockpitFrame } from '../cockpit/gt86.js';

export class OwnCar {
  constructor(scene, car, signal) {
    this.frame = new THREE.Matrix4();
    this.lamps = { value: new THREE.Vector2() };
    this.ready = this.load(scene, car, signal);
  }

  async load(scene, car, signal) {
    const model = CARS[car.spec.carId];
    await prepareCarModel(model.model, signal);
    signal.throwIfAborted();
    const view = this.view = new CarView(car, { glb: model.model, paint: model.paint });
    await view.ready;
    signal.throwIfAborted();
    if (!view.glbRoot) throw new Error('86 GT のモデルを読み込めませんでした');
    scene.add(view.root, view.blobRoot);
    // Add independent left/right indicators to the race car's existing lamp mask.
    const mat = view.tailMat;
    if (!mat?.defines?.STOCK_STOP_LENS) return;
    const base = mat.onBeforeCompile;
    mat.onBeforeCompile = (shader, renderer) => {
      base.call(mat, shader, renderer);
      shader.uniforms.uIndicators = this.lamps;
      shader.fragmentShader = 'uniform vec2 uIndicators;\n' + shader.fragmentShader.replace(
        '#include <opaque_fragment>', `
          float blink = vStopLensPosition.x > 0. ? uIndicators.x : uIndicators.y;
          if (abs(vStopLensPosition.x) > .12 && blink > .5)
            outgoingLight = mix(outgoingLight, vec3(2.2,.56,.005), cover);
          #include <opaque_fragment>`);
    };
    mat.customProgramCacheKey = () => 'gt86-indicators';
  }

  place(car, driver) {
    this.view.update(car);
    this.lamps.value.set(driver.left, driver.right);
    return cockpitFrame(this.frame, car);
  }

  inside(yes) {
    this.hidden = yes;
    this.view.root.visible = !yes;
  }

  dispose() {
    if (!this.view) return;
    this.view.root.removeFromParent();
    this.view.blobRoot.removeFromParent();
    this.view.dispose();
  }
}
