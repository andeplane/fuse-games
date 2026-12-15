import assert from "node:assert/strict";
import type { PartyConfig, PartySnapshot } from "fuse-network-protocol";
import type { Page } from "playwright";

export async function hostParty(host: Page, base: URL, name: string) {
  const [created] = await Promise.all([
    host.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/party" &&
        response.request().method() === "POST" &&
        response.ok(),
    ),
    enterParty(host, base, name),
  ]);
  const endpoint = created.url();
  const code = new URL(host.url()).searchParams.get("room");
  assert.ok(code && /^[A-Z0-9]{6}$/.test(code));
  return { endpoint, code };
}

export async function enterParty(
  page: Page,
  base: URL,
  name: string,
  code?: string,
) {
  await page.goto(
    new URL(code ? `?room=${code}&mute` : "?host=1&mute", base).href,
  );
  if (code)
    assert.equal(await page.locator("[data-party-code]").inputValue(), code);
  await page.locator("[data-party-name]").fill(name);
  await page.locator("[data-party-submit]").click();
  await page.locator(".party-lobby").waitFor();
}

export async function configureParty(
  host: Page,
  endpoint: string,
  code: string,
  config: PartyConfig,
) {
  // Keep member credentials in the page. A fresh sync avoids sending a stale
  // edit after the guest or TV has joined.
  await host.evaluate(
    async ({ endpoint, code, config }) => {
      const token = localStorage.getItem(`fuse.party.player.${code}`);
      if (!token) throw new Error("Host did not retain its party membership");
      const headers = { "Content-Type": "application/json" };
      const sync = await fetch(endpoint, {
        method: "POST",
        headers,
        body: JSON.stringify({
          token,
          code,
          command: { type: "sync", revision: -1 },
        }),
      });
      if (!sync.ok) throw new Error(`Party sync failed (${sync.status})`);
      const { revision } = (await sync.json()) as PartySnapshot;
      const response = await fetch(endpoint, {
        method: "POST",
        headers,
        body: JSON.stringify({
          token,
          code,
          command: { type: "config", config, revision },
        }),
      });
      if (!response.ok)
        throw new Error(`Party setup failed (${response.status})`);
    },
    { endpoint, code, config },
  );
}
