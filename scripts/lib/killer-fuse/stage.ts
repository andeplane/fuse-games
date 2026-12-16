import {
  FROST,
  GOLD,
  NAVY,
  TEAMS,
} from "../../../games/killer-fuse/art/assets.ts";
import {
  alpha,
  flipX,
  img,
  put,
  rgbAt,
  scaleUp,
  trim,
  type Img,
} from "../../../games/killer-fuse/art/pixel.ts";
import {
  berryPop,
  clash,
  flapPuff,
  respawn,
  tile,
  TILES,
} from "../../../games/killer-fuse/art/procedural.ts";
import {
  berries,
  egg,
  emerge,
  fallenQueen,
  EMERGE,
  gate,
  GATE,
  goalNet,
  hive,
  HIVE_SIZES,
  hiveHole,
  pile,
  PILE,
} from "../../../games/killer-fuse/art/arcade.ts";
import { ART, OUT, read, write } from "./io.js";
import { PLAYING, same, isShell } from "./colors.js";
import { outlined, centred, assets, emit } from "./sheets.js";

export const buildGates = () => {
  for (const team of PLAYING)
    for (const speed of [false, true])
      emit(
        `gate-emerge-${speed ? "speed-" : ""}${team}`,
        `effects/gate-emerge-${speed ? "speed-" : ""}${team}.png`,
        emerge(TEAMS[team], speed).map((cell) => outlined(cell)),
        ["0", "1", "2", "3", "4", "5"],
        [Math.floor(EMERGE.cell[0] / 2), EMERGE.cell[1] - 1],
        {
          fps: 12,
          note: "A new warrior rising out of the top of a warrior gate, sword first, with chips of stone: draw over the gate, anchored like it, once (half a second), then put the warrior in flight with its feet 13 pixels above the gate's anchor. The worker is not drawn while it plays: it has gone into the dark doorway.",
        },
      );
  for (const kind of GATE.kinds) {
    const frames: Img[] = [];
    const names: string[] = [];
    for (const active of [false, true])
      for (const owner of ["neutral", ...PLAYING] as const) {
        frames.push(outlined(gate(kind, owner, active)));
        names.push(active ? `${owner}Active` : owner);
      }
    emit(
      `gate-${kind}`,
      `gates/${kind}.png`,
      frames,
      names,
      [Math.floor(GATE.cell[0] / 2), GATE.cell[1] - 1],
      {
        note: "Stands on the anchor: grey stone pillars with a white ornament (wings for the warrior gate, crossed blades for the speed gate) that takes the owner's colour. <owner>Active is the gate in use: draw the worker standing on the anchor between the pillars; its berry is already in the socket above.",
      },
    );
  }
};

// ---------------------------------------------------------------------------------------------------------------
// hand-pixelled sheets

export const buildProcedural = () => {
  emit(
    "berry",
    "berries/berry.png",
    berries(),
    ["pile", "carried", "loose1", "loose2"],
    [2, 2],
    {
      animations: {
        loose: { frames: ["loose1", "loose2"], fps: 8, loop: true },
      },
    },
  );
  const counts = [0, 1, 2, 3, 4, 5, 6];
  emit(
    "berry-pile",
    "berries/pile.png",
    counts.map((count) => outlined(pile(count))),
    counts.map(String),
    [Math.floor(PILE.cell[0] / 2), PILE.cell[1] - 1],
    {
      // Top-left corners of the 5 by 5 berry cells in the pile, relative to the frame's own top-left corner; the
      // first n are the ones in frame n.
      slots: PILE.slots,
      note: "Frame n is the pile with n berries left, stacked 3-2-1 on its leaf: nothing else needs drawing. The leaf stands on the anchor.",
    },
  );
  for (const team of PLAYING) {
    const ramp = TEAMS[team];
    for (const [time, size] of Object.entries(HIVE_SIZES)) {
      emit(
        `hive-${time}-${team}`,
        `hives/hive-${time}-${team}.png`,
        [hive(ramp, size)],
        ["hive"],
        [Math.floor(size[0] / 2), size[1] - 1],
        {
          // The wall has no holes in it: the engine places them, per map.
          holes: [],
          hole: `hive-hole-${team}`,
          note: "A flat wall standing on the anchor (bottom centre, on the floor's top row), sized for the map of its name. Draw `hive-hole` `empty` or `filled` centred on each of the map's holes.",
        },
      );
    }
    emit(
      `hive-hole-${team}`,
      `hives/hole-${team}.png`,
      [hiveHole(false), hiveHole(true)],
      ["empty", "filled"],
      [2, 2],
      { note: "A 5 by 5 cell centred on a hole." },
    );
    emit(
      `egg-${team}`,
      `hives/egg-${team}.png`,
      // The whole egg's rim is amber, so it glows against the wall; the others have the usual dark one.
      (["full", "broken", "cracked"] as const).map((state) =>
        outlined(
          centred(egg(ramp, state), 10, 16),
          state === "full" ? GOLD[0] : NAVY.void,
        ),
      ),
      ["full", "broken", "cracked"],
      [5, 15],
      {
        note: "A Queen's spare life, standing on the hive floor on its anchor: `full` glows yellow with a band in the team's colour. Show `cracked` (dimmer) for a few frames when a life is lost, then `broken` (the dull empty shell).",
      },
    );
    const net = outlined(centred(goalNet(ramp), 29, 19));
    emit(
      `goal-${team}`,
      `tiles/goal-${team}.png`,
      [team === "cyan" ? net : flipX(net)],
      ["post"],
      [14, 18],
      {
        note: "A net cage standing on the ground on its anchor, its mouth towards the middle of the arena: Cyan's as drawn for a goal on the left, Pink's for one on the right.",
      },
    );
    emit(
      `respawn-${team}`,
      `effects/respawn-${team}.png`,
      respawn(ramp),
      ["0", "1", "2", "3", "4", "5", "6"],
      [7, 23],
      {
        fps: 14,
        note: "Drawn over a unit as it respawns, anchored at its feet.",
      },
    );
    emit(
      `win-military-${team}`,
      `hud/win-military-${team}.png`,
      [outlined(centred(fallenQueen(ramp), 22, 13))],
      ["icon"],
      [11, 12],
      {
        note: "The military win as a picture: this team's Queen dead with a sword through her. Show the losing team's (for a player, the enemy's).",
      },
    );
  }
  emit(
    "flap-puff",
    "effects/flap-puff.png",
    flapPuff(),
    ["0", "1", "2", "3"],
    [6, 0],
    {
      fps: 16,
    },
  );
  emit("clash", "effects/clash.png", clash(), ["0", "1", "2", "3"], [7, 7], {
    fps: 20,
    note: "Two blades meeting: centred where they cross, drawn once.",
  });
  emit(
    "berry-pop",
    "effects/berry-pop.png",
    berryPop(),
    ["0", "1", "2", "3", "4"],
    [5, 5],
    {
      fps: 16,
    },
  );
  const names = Object.keys(TILES);
  emit(
    "tiles",
    "tiles/platform.png",
    names.map(tile),
    names,
    [0, 0],
    {
      note: "8 by 8 cells. track* is the ground, 5 rows drawn; slab* is a floating platform, 7 rows drawn (6 solid and a fringe). Every end cap is opaque where it is drawn, so a platform of any length from 14 pixels is slabLeft at its left edge, slab repeated, and slabRight drawn last with its right edge on the platform's. ledge* is a thinner platform (5 rows); top*/middle*/bottom* build thick blocks. *Lamp tiles are variants to drop into long runs.",
    },
    6,
  );
};

// ---------------------------------------------------------------------------------------------------------------
// backgrounds, logo, cover

export const buildScenes = () => {
  (["bg-far", "bg-mid", "bg-near"] as const).forEach((id, layer) => {
    const image = read(`${ART}raw/${id}.png`);
    write(`${OUT}backgrounds/${id.slice(3)}.png`, image);
    assets[id] = {
      file: `backgrounds/${id.slice(3)}.png`,
      width: image.w,
      height: image.h,
      frameWidth: image.w,
      frameHeight: image.h,
      frameCount: 1,
      frames: { layer: 0 },
      anchor: [0, 0],
      // Suggested horizontal drift relative to the camera or to time; the far layer is opaque.
      parallax: [0, 0.3, 0.6][layer],
    };
  });
  // The cut maps the logo onto the scenery palette, which has no team colours: its two drop shadows come out
  // frost and dark gold. Put them back as drawn, cyan under KILLER and pink under FUSE, and drop stray violet.
  const cutMark = trim(read(`${ART}raw/logo.png`));
  const mark = img(cutMark.w, cutMark.h);
  for (let y = 0; y < cutMark.h; y++)
    for (let x = 0; x < cutMark.w; x++) {
      if (!alpha(cutMark, x, y)) continue;
      const c = rgbAt(cutMark, x, y);
      const upper = y < cutMark.h / 2;
      put(
        mark,
        x,
        y,
        isShell(c)
          ? NAVY.night
          : upper && same(c, FROST)
            ? TEAMS.cyan[2]
            : !upper && same(c, GOLD[1]) && x < cutMark.w * 0.84
              ? TEAMS.pink[2]
              : c,
      );
    }
  emit(
    "logo",
    "logo.png",
    [outlined(centred(mark, mark.w + 2, mark.h + 2))],
    ["logo"],
    [Math.floor(mark.w / 2) + 1, Math.floor(mark.h / 2) + 1],
    { note: "The title; draw it at 2x on the title screen." },
  );
  const cover = scaleUp(read(`${ART}raw/cover.png`), 2);
  write(`${OUT}cover.png`, cover);
  assets.cover = {
    file: "cover.png",
    width: cover.w,
    height: cover.h,
    frameWidth: cover.w,
    frameHeight: cover.h,
    frameCount: 1,
    frames: { cover: 0 },
    anchor: [0, 0],
    note: "Portal cover, 256 by 256 art pixels shown at 2x.",
  };
};
