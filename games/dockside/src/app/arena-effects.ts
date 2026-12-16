import * as THREE from "three";
import { TURRETS, type World } from "../game/canal.js";
import { COLORS } from "./canal-scenery.js";
import type { MaterialLibrary } from "./arena-materials.js";

export function createLights({ scene, part, cube, cylinder }: MaterialLibrary) {
  const beams = TURRETS.map(() =>
    part(scene, "#fff09f", [0, 1, 0], [1, 0.12, 0.12]),
  );
  const effects = COLORS.map((teamColor) =>
    [teamColor, "#ffad56", "#e8a7ff"].map((c, i) => {
      const glow = new THREE.MeshBasicMaterial({
        color: c,
        transparent: true,
        opacity: 0.92,
      });
      const mesh = new THREE.Mesh(i === 2 ? cylinder : cube, glow);
      scene.add(mesh);
      return { mesh, glow };
    }),
  );

  return {
    beams,
    effects,
    dispose() {
      for (const team of effects) for (const e of team) e.glow.dispose();
    },
  };
}
type Lights = ReturnType<typeof createLights>;
export function updateBeams({ beams }: Lights, w: World) {
  const shooters = w.turrets.map((t, i) => ({ ...t, ...TURRETS[i]! }));
  shooters.forEach((p, i) => {
    const beam = beams[i]!;
    beam.visible = p.shotTick > 0 && w.tick - p.shotTick < 3;
    if (beam.visible) {
      const dx = (p.beamX - p.x) / 100,
        dz = (p.beamZ - p.z) / 100;
      beam.position.set((p.x + p.beamX) / 200, 0.86, (p.z + p.beamZ) / 200);
      beam.scale.x = Math.hypot(dx, dz);
      beam.rotation.y = -Math.atan2(dz, dx);
    }
  });
}
export function updateEffects({ effects }: Lights, w: World) {
  for (const [t, r] of w.rigs.entries())
    for (const [i, s] of r.shots.entries()) {
      const { mesh, glow } = effects[t]![i]!;
      const life = [4, 9, 7][i]!,
        age = w.tick - s.tick,
        progress = age / life;
      mesh.visible = !!s.tick && age < life;
      if (!mesh.visible) continue;
      const dx = (s.x - s.fromX) / 100,
        dz = (s.z - s.fromZ) / 100;
      const fraction = i === 0 ? 0.5 : i === 1 ? progress : 1;
      mesh.position.set(
        s.fromX / 100 + dx * fraction,
        i === 2 ? 0.4 : 1.4,
        s.fromZ / 100 + dz * fraction,
      );
      mesh.rotation.y = -Math.atan2(dz, dx);
      if (i === 0)
        mesh.scale.set(Math.max(0.2, Math.hypot(dx, dz)), 0.14, 0.18);
      else if (i === 1) {
        mesh.scale.set(1.6, 0.35, 0.35);
        mesh.position.y += Math.sin(progress * Math.PI) * 2;
      } else mesh.scale.set(1 + progress * 4, 0.32, 1 + progress * 4);
      glow.opacity = 1 - progress * 0.7;
    }
}
