/**
 * Killer Fuse's art pipeline. Three steps, each a subcommand:
 *
 *   OPENAI_API_KEY=... pnpm exec tsx scripts/killer-fuse-art.ts generate [id...]   image model -> art/raw-full/ (untracked)
 *   pnpm exec tsx scripts/killer-fuse-art.ts cut [id...]                           raw-full -> art/raw/ (small, tracked)
 *   pnpm exec tsx scripts/killer-fuse-art.ts build                                 art/raw + procedural -> public/killer-fuse/art
 *
 * `generate` asks the image model for sprite sheets on a flat chroma key with the team colour painted green.
 * `cut` finds each drawing, measures the grid its soft "pixels" sit on and samples it into real pixels on the
 * shared palette (backgrounds and the cover are area-averaged to their final size instead). `build` reduces
 * those to the game's resolution, aligns the frames, recolours them per team, adds the hand-pixelled art and
 * writes the sheets, `manifest.json`, a contact sheet and a mock scene.
 * `games/killer-fuse/art/README.md` has the details.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { format, resolveConfig } from "prettier";
import {
  GENERATIONS,
  TEAMS,
  type Generation,
} from "../games/killer-fuse/art/assets.ts";
import { toHex } from "../games/killer-fuse/art/pixel.ts";
import { ART, OUT } from "./lib/killer-fuse/io.js";
import { PLAYING } from "./lib/killer-fuse/colors.js";
import { cutAssets } from "./lib/killer-fuse/cut.js";
import { assets } from "./lib/killer-fuse/sheets.js";
import { buildSnail } from "./lib/killer-fuse/snail.js";
import { buildUnits } from "./lib/killer-fuse/units.js";
import { contactSheet, mockScene } from "./lib/killer-fuse/preview.js";
import {
  buildGates,
  buildProcedural,
  buildScenes,
} from "./lib/killer-fuse/stage.js";

// ---------------------------------------------------------------------------------------------------------------
// generate

const MODELS = ["gpt-image-2", "gpt-image-1.5"];

const generate = async (spec: Generation, key: string) => {
  for (const model of MODELS) {
    let response: Response;
    if (spec.editOf) {
      const form = new FormData();
      form.set("model", model);
      form.set("prompt", spec.prompt);
      form.set("size", spec.size);
      form.set("quality", "high");
      form.set(
        "image",
        new Blob([readFileSync(`${ART}raw-full/${spec.editOf}.png`)], {
          type: "image/png",
        }),
        `${spec.editOf}.png`,
      );
      response = await fetch("https://api.openai.com/v1/images/edits", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}` },
        body: form,
      });
    } else
      response = await fetch("https://api.openai.com/v1/images/generations", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          prompt: spec.prompt,
          size: spec.size,
          quality: "high",
          output_format: "png",
        }),
      });
    const body = (await response.json()) as {
      data?: { b64_json?: string }[];
      error?: { message?: string };
    };
    const b64 = body.data?.[0]?.b64_json;
    if (b64) {
      mkdirSync(`${ART}raw-full`, { recursive: true });
      writeFileSync(
        `${ART}raw-full/${spec.id}.png`,
        Buffer.from(b64, "base64"),
      );
      console.log(`${spec.id}: generated with ${model}`);
      return;
    }
    console.error(
      `${spec.id}: ${model} failed: ${body.error?.message ?? response.status}`,
    );
  }
  throw new Error(`${spec.id}: no model produced an image`);
};

async function buildAssets() {
  buildUnits();
  buildSnail();
  buildGates();
  buildProcedural();
  buildScenes();
  // Written as Prettier would write it, so `pnpm format:check` passes on a fresh build.
  const manifest = JSON.stringify({
    note: "Written by scripts/killer-fuse-art.ts. Sizes are art pixels; draw at an integer scale with smoothing off. Units face right; mirror them to face left.",
    invulnerable:
      "Every unit sheet names a `flash` sheet: the same frames, same layout and anchor, as a flat white shape with a pale rim. While a unit is invulnerable (after respawning), draw the flash frame instead of the team frame on alternate 4-tick beats (about 8 flashes a second); draw it for 2 ticks when a unit is hit. For a steadier shield, draw the flash frame under the team frame at +-1 pixel offsets as a white outline.",
    canvas: [480, 270],
    teams: Object.fromEntries(
      PLAYING.map((team) => [team, TEAMS[team].map(toHex)]),
    ),
    assets,
  });
  writeFileSync(
    `${OUT}manifest.json`,
    await format(manifest, {
      ...(await resolveConfig(`${OUT}manifest.json`)),
      parser: "json",
    }),
  );
  contactSheet();
  mockScene();
  console.log(`${Object.keys(assets).length} sheets`);
}
const main = async () => {
  const [command, ...ids] = process.argv.slice(2);
  const wanted = (id: string) => ids.length === 0 || ids.includes(id);
  if (command === "generate") {
    const key = process.env.OPENAI_API_KEY;
    if (!key) throw new Error("set OPENAI_API_KEY");
    await Promise.all(
      GENERATIONS.filter(
        (spec) =>
          wanted(spec.id) &&
          (ids.length > 0 || !existsSync(`${ART}raw-full/${spec.id}.png`)),
      ).map((spec) => generate(spec, key)),
    );
  } else if (command === "cut") {
    cutAssets(wanted);
  } else if (command === "build") {
    await buildAssets();
  } else {
    console.error("usage: killer-fuse-art.ts generate|cut|build [id...]");
    process.exit(1);
  }
};

await main();
