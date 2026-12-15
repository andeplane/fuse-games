import { homeRedirect } from "./routes.js";

// Roll back the front door independently of existing Party invitations.
const homeEnabled = true;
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
