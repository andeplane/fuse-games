import { homeRedirect } from "./routes.js";

// Preview with ?home until the full party handoff has been verified.
const homeEnabled = false;
const base = import.meta.env.BASE_URL;
const redirect = homeRedirect(
  base,
  location.search,
  location.hash,
  homeEnabled,
);
if (redirect) {
  location.replace(redirect);
} else {
  const { mountHome } = await import("./home-page.js");
  mountHome(document.getElementById("app")!, base);
}
