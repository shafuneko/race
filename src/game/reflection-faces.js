// Every face is captured synchronously from the same posed scene. Keep the normal
// renderer (culling, materials, all six faces and mipmaps), but do not repeat
// its full scene-matrix traversal for each face.
export function renderReflectionFaces(renderer, scene, cubeCamera) {
  const matrixAuto = scene.matrixWorldAutoUpdate;
  const shadowAuto = renderer.shadowMap.autoUpdate;
  renderer.shadowMap.autoUpdate = false;
  try {
    if (matrixAuto) {
      scene.updateMatrixWorld();
      scene.matrixWorldAutoUpdate = false;
    }
    cubeCamera.update(renderer, scene);
  } finally {
    scene.matrixWorldAutoUpdate = matrixAuto;
    renderer.shadowMap.autoUpdate = shadowAuto;
  }
}
