import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

// The setback a floor below closes the view under the window when looking
// nearly straight down. One instanced strip forms the standing seams.
export function addLedge(group, slate) {
  const sheet = new THREE.MeshStandardMaterial({
    color: 0x888e94,
    metalness: 0.55,
    roughness: 0.49,
    normalMap: slate.normalMap,
    normalScale: new THREE.Vector2(0.08, 0.08),
  });
  const roof = new THREE.Mesh(new THREE.BoxGeometry(28, 0.14, 1.61), sheet);
  roof.position.set(0, -3.22, -2.636);
  const edge = new THREE.MeshStandardMaterial({ color: 0x707478, metalness: 0.72, roughness: 0.31 });
  const ribs = new THREE.InstancedMesh(new THREE.BoxGeometry(0.024, 0.044, 1.6), edge, 55);
  const m = new THREE.Matrix4();
  for (let i = 0; i < 55; i++) ribs.setMatrixAt(i, m.makeTranslation((i - 27) * 0.51, -3.141, -2.636));
  const lip = new THREE.Mesh(new THREE.BoxGeometry(28, 0.095, 0.094), edge);
  lip.position.set(0, -3.16, -3.44);
  group.add(roof, ribs, lip);
  return (weather) => {
    // Water catches the sky. Snow masks the zinc and softens its highlights.
    sheet.roughness = 0.49 - 0.27 * weather.wetness + 0.52 * weather.snow;
    sheet.metalness = 0.55 * (1 - weather.snow);
    sheet.color.setScalar(0.24 - 0.085 * weather.wetness + 0.66 * weather.snow);
  };
}
