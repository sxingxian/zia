// How three.js 0.184 plays recorded tiles (THREE.BundleGroup) back, made cheap enough for a phone's JavaScript.
import type * as THREE from 'three/webgpu';

type Bundle = { bundleGPU?: object; version?: number };
type Inside = {
  _currentRenderBundle: object | null;
  _currentRenderContext: object;
  _renderBundle(...a: unknown[]): void;
  _projectObject(o: THREE.Object3D, camera: THREE.Camera, order: number, list: { pushBundle(b: object): void }, clip: unknown): void;
  _bundles: { get(g: THREE.Object3D, camera: THREE.Camera, context: object): object };
  backend: { get(o: object): Bundle };
};

// `still`: a tile's group, which nothing inside of ever moves. `casts`: whether it is wanted when the shadows are drawn, in sight or not.
export class Recorded {
  private casts = new WeakMap<THREE.Object3D, boolean>();

  constructor(renderer: THREE.WebGPURenderer, shadows: THREE.Camera) {
    const inside = renderer as unknown as Inside;
    // It draws the shadows in the middle of recording the first tile, and then forgets to note the rest of that tile.
    // What it did not note keeps an old camera: treetops beside their trunks, bare land through the grass.
    const record = inside._renderBundle;
    inside._renderBundle = function (...a) {
      const outer = this._currentRenderBundle;
      record.apply(this, a);
      this._currentRenderBundle = outer;
    };
    // It goes through every mesh of a recorded tile in every picture, only to play the same recording again
    const project = inside._projectObject;
    const casts = this.casts;
    inside._projectObject = function (o, camera, order, list, clip) {
      const cast = casts.get(o);
      if (cast === undefined) return project.call(this, o, camera, order, list, clip);
      if (!(camera === shadows ? cast : o.visible)) return;
      const made = this.backend.get(this._bundles.get(o, camera, this._currentRenderContext));
      if (made.bundleGPU && made.version === (o as THREE.BundleGroup).version) return list.pushBundle({ bundleGroup: o, camera, renderList: null });
      const seen = o.visible;
      o.visible = true;
      project.call(this, o, camera, order, list, clip);
      o.visible = seen;
    };
  }

  still(group: THREE.BundleGroup) {
    this.casts.set(group, false);
    group.matrixAutoUpdate = false;
    group.updateMatrixWorld = () => undefined;
  }
  cast(group: THREE.BundleGroup, on: boolean) { this.casts.set(group, on); }

  // Tell a tile that it stands somewhere else
  moved(group: THREE.BundleGroup) {
    group.updateMatrix();
    group.matrixWorld.copy(group.matrix); // tiles stand in the scene itself, which never moves
    for (const o of group.children) o.matrixWorld.multiplyMatrices(group.matrix, o.matrix);
    group.needsUpdate = true;
  }
}
