import * as THREE from 'three';

/**
 * Remembers which meshes of a loaded model show, and their index buffers, so that a design that hides or trims them can
 * be taken out again. @returns puts the model back as it was
 */
export function rememberMeshes(model: THREE.Object3D): () => void {
  const saved: { mesh: THREE.Mesh; index: THREE.BufferAttribute | null; visible: boolean }[] = [];
  model.traverse((node) => {
    if (node instanceof THREE.Mesh) saved.push({ mesh: node, index: node.geometry.getIndex(), visible: node.visible });
  });
  return () => {
    for (const { mesh, index, visible } of saved) {
      mesh.visible = visible;
      if (mesh.geometry.getIndex() === index) continue;
      mesh.geometry.dispose(); // frees the trimmed index's buffer too; the geometry uploads again when next drawn
      mesh.geometry.setIndex(index);
    }
  };
}
