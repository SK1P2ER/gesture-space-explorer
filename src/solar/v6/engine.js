import * as T from 'three'
import {createActivity} from './activity.js'
import {createFlow} from './flow.js'
import {createSurface} from './surface.js'
import {createCorona} from './corona.js'
import {createLoops} from './loops.js'
import {createVolumes} from './volume.js'

// All distances are in Sun radii. The host owns the renderer, clock, transforms and visibility.
export async function createEngine(renderer, mobile) {
  const tier = mobile || !renderer.extensions.has('EXT_color_buffer_float') ||
    renderer.capabilities.maxTextureSize < 4096 ? 'lite' : 'ultra'
  const group = new T.Group()
  group.name = 'Living Sun V6'
  const arcs = new T.Group(), gas = new T.Group()
  group.add(arcs, gas)
  const activity = createActivity(tier)
  let corona, volume, disposed = false
  function dispose() {
    if (disposed) return
    disposed = true
    group.removeFromParent()
    volume?.dispose?.()
    corona?.dispose?.()
    // The loop material owns the detached shell and releases its atlas.
    for (const mesh of [...arcs.children]) {
      if (mesh.name === 'Detached magnetic shells') continue
      mesh.material.dispose()
      mesh.geometry.dispose()
    }
    for (const mesh of group.children) {
      mesh.material?.dispose()
      mesh.geometry?.dispose()
    }
    activity.flow?.dispose()
    activity.map.dispose()
    group.clear()
  }

  try {
    const manager = new T.LoadingManager()
    const ready = new Promise((resolve, reject) => {
      manager.onLoad = resolve
      manager.onError = url => reject(new Error('Solar atlas unavailable: ' + url))
    })
    const surface = createSurface(group, tier, activity, new T.TextureLoader(manager))
    await ready
    // Lite uses analytic advection. Defer its strand atlas and ribbon buffers
    // until zoom makes the magnetic arches visible, then reuse across LOD changes.
    if (tier !== 'lite') activity.flow = createFlow(renderer, tier)
    corona = createCorona(group, tier, activity)
    let loops = tier === 'lite' ? null : createLoops(arcs, tier, activity)
    volume = createVolumes(gas, tier, activity)
    const spray = group.getObjectByName('Plasma ejecta')
    let last = -Infinity
    function update(t, lod) {
      if (disposed) return
      const advect = lod >= 2 && !!activity.flow?.enabled
      arcs.visible = lod >= 1
      spray.visible = lod >= 2
      gas.visible = lod >= 3 && advect
      // Mobile overview cadence is already gated by the app.
      if (mobile || lod > 0 || t < last || t - last >= 1 / 15) {
        activity.update(t)
        last = t
      }
      surface(t, lod)
      corona(t)
      if (advect) activity.flow.update(t, activity.regions[0])
      if (arcs.visible) {
        loops ??= createLoops(arcs, tier, activity)
        loops(t, advect)
      }
      if (gas.visible) volume(t, lod)
    }
    update(0, 0)
    return {
      group, update, dispose, root: activity.regions[0].root,
      get energy() {
        let max = 0
        for (const region of activity.regions) max = Math.max(max, region.energy)
        return Math.min(1, max)
      }
    }
  } catch (error) {
    dispose()
    throw error
  }
}
