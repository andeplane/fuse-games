import { readIconSheets, type IconSheets } from "./art.js";
import { ART_URL } from "./page-services.js";

/** The art sheets, fetched once for the page's pictures; none when the manifest cannot be had. */
let manifest: Promise<IconSheets> | undefined;
export let sheets: IconSheets = {};
export const loadManifest = () =>
  (manifest ??= fetch(`${ART_URL}manifest.json`)
    .then(async (response) => (sheets = readIconSheets(await response.json())))
    .catch(() => ({})));
