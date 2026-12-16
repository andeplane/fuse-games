import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  decodePng,
  encodePng,
  type Img,
} from "../../../games/killer-fuse/art/pixel.ts";

export const ART = fileURLToPath(
  new URL("../../../games/killer-fuse/art/", import.meta.url),
);
export const OUT = fileURLToPath(
  new URL(
    "../../../games/killer-fuse/public/killer-fuse/art/",
    import.meta.url,
  ),
);

export const read = (path: string) => decodePng(readFileSync(path));
export const write = (path: string, image: Img) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, encodePng(image));
};
