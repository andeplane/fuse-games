import assert from "node:assert/strict";
import type { Page } from "playwright";

/** A second match fixture puts a funded hero at its fort without waiting for passive income. */
export async function tradeAtFort(page: Page) {
  const demo = await page.evaluateHandle(async (root) => {
    const engine: typeof import("../src/engine/index.js") = await import(
      root + "engine/index.ts"
    );
    const { mapOf, DEFAULT_SETTINGS }: typeof import("../src/online/game.js") =
      await import(root + "online/game.ts");
    const { ShopPanel }: typeof import("../src/app/shop-panel.js") =
      await import(root + "app/shop-panel.ts");
    const { shopOf }: typeof import("../src/app/shop-state.js") = await import(
      root + "app/shop-state.ts"
    );

    const map = mapOf({ play: DEFAULT_SETTINGS });
    const world = engine.createWorld(map, [0, 1], 1);
    const hero = world.heroes[0]!;
    const fort = engine.fortSite(map, hero.seat);
    hero.x = engine.centreOf(fort.x);
    hero.y = engine.centreOf(fort.y);
    const blade = engine.ITEMS.find((item) => item.name === "Servo Blade")!;
    hero.gold = blade.cost;

    const shop: InstanceType<typeof ShopPanel> = new ShopPanel({
      buy(id) {
        engine.buy(map, hero, id);
        shop.update(shopOf(engine.viewOf(map, world), hero.seat));
      },
      sell(slot) {
        engine.sell(map, hero, slot);
        shop.update(shopOf(engine.viewOf(map, world), hero.seat));
      },
    });
    document.querySelector("#app")!.replaceChildren(shop.element);
    shop.toggle();
    shop.update(shopOf(engine.viewOf(map, world), hero.seat));
    return { hero, cost: blade.cost, percent: engine.SELL_PERCENT };
  }, new URL("src/", page.url()).href);
  try {
    const card = page.locator(".ff-ware", { hasText: "Servo Blade" });
    const buy = card.locator(".ff-buy");
    await buy.click();
    assert.equal(await demo.evaluate(({ hero }) => hero.gold), 0);
    assert.ok(await buy.isDisabled());
    const owned = page.locator(".ff-sell", { hasText: "Servo Blade" });
    await owned.click();
    const { refund, cost, percent } = await demo.evaluate(
      ({ hero, cost, percent }) => ({ refund: hero.gold, cost, percent }),
    );
    assert.equal(refund, Math.floor((cost * percent) / 100));
    assert.ok(
      await buy.isDisabled(),
      "the refund cannot buy the same item again",
    );
    assert.equal(await page.locator(".ff-sell:disabled").count(), 6);
  } finally {
    await demo.dispose();
  }
}
