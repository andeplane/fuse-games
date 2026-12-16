import { hasBuff, powerupDraw } from "./powerups.js";
import { neighbors, homeCellOrder } from "./map.ts";
import { autoExpandCell } from "./auto-expand.js";
import {
  brainIndex,
  cellIndex,
  findRoutes,
  type CellIndex,
  type Route,
} from "./routes.js";
import {
  CONSTRUCTIONS,
  canAttack,
  constructionDispatchAvailability,
  constructionDuration,
  isSprout,
  sproutSlots,
} from "./catalog.js";
import { RULES, type Construction, type Player, type World } from "./types.ts";
import { hp, connectedAt, emit } from "./network.js";

export function constructionPlan(
  kind: Construction["kind"],
  cell: number,
  upgradeFrom?: number,
): Construction {
  return {
    ...(upgradeFrom !== undefined && { upgradeFrom }),
    cell,
    kind,
    paid: false,
    progress: 0,
    duration: 0,
    hp: hp(kind),
  };
}

function recoverWorker(w: World, worker: Player["worker"]) {
  worker.mode = "recovering";
  worker.recoverAt = w.tick + RULES.recoveryTicks;
}

function prepareWorker(
  w: World,
  p: Player,
  home: number,
  index: CellIndex,
): boolean {
  const worker = p.worker;
  if (worker.mode === "recovering") {
    if (w.tick < worker.recoverAt) return false;
    worker.cell = home;
    worker.to = home;
    worker.from = home;
    worker.arrivesAt = w.tick;
    worker.mode = p.queue.some((j) => j.paid && !isSprout(j))
      ? "outbound"
      : "idle";
  }
  // Check both endpoints before waiting or arriving: an alternate route to the
  // destination does not repair the edge on which this builder was travelling.
  if (worker.to !== worker.cell) {
    if (
      !connectedAt(index, worker.from, p.id) ||
      !connectedAt(index, worker.to, p.id)
    ) {
      recoverWorker(w, worker);
      return false;
    }
  }
  if (worker.arrivesAt > w.tick) return false;
  if (worker.to !== worker.cell) {
    worker.cell = worker.to;
    worker.from = worker.cell;
  }
  if (!findRoutes(w.map, p, index, worker.cell, [home]).has(home)) {
    recoverWorker(w, worker);
    return false;
  }
  return true;
}
/**
 * A seat's place in this tick's construction precedence; the lowest wins a
 * contested claim. Each tick shuffles every seat by hashing the match, tick
 * and slot, so any two seats are equally likely to come first, whatever the
 * number of players and however regular their timing (the AI acts every 20
 * ticks), and matches do not all resolve their first contest the same way. A
 * rotation is not enough: with four players, neighbours in the rotation win
 * three ties in four against each other.
 */
export function claimPrecedence(
  matchId: string,
  tick: number,
  slot: number,
): number {
  return powerupDraw(matchId, tick, 1000 + slot);
}
/**
 * A waiting plan whose hex now holds a building it does not upgrade (an
 * opponent grew there, or this network built it another way) can never start.
 * Drop it with an outcome rather than leave a numbered ghost in the queue.
 */
function dropTakenPlans(w: World, p: Player, index: CellIndex) {
  p.queue = p.queue.filter((job) => {
    const structure = index.get(job.cell);
    if (job.paid || !structure || structure.id === job.upgradeFrom) return true;
    emit(w, p, "dropped", { cell: job.cell, reason: "hex taken" });
    return false;
  });
}
function dispatchConstruction(
  w: World,
  active: readonly Player[],
  ready: ReadonlyMap<Player, number>,
) {
  // Collect claims against one shared pre-dispatch board. Contested claims go
  // by claimPrecedence, a per-tick shuffle of seats, so renaming players
  // cannot buy construction priority.
  const rank = (p: Player) => claimPrecedence(w.matchId, w.tick, p.slot);
  // The builder takes one tower or upgrade at a time; neurons sprout from the
  // network into every free sprout slot.
  const claims = active
    .flatMap((p) => {
      const out: { p: Player; job: Construction }[] = [];
      if (
        ready.has(p) &&
        p.worker.mode === "idle" &&
        !p.queue.some((j) => j.paid && !isSprout(j))
      ) {
        const job = p.queue.find(
          (j) =>
            !j.paid &&
            !isSprout(j) &&
            constructionDispatchAvailability(w, p, j).allowed,
        );
        if (job) out.push({ p, job });
      }
      let free =
        sproutSlots(p) - p.queue.filter((j) => j.paid && isSprout(j)).length;
      for (const job of p.queue) {
        if (free <= 0) break;
        if (
          !job.paid &&
          isSprout(job) &&
          constructionDispatchAvailability(w, p, job).allowed
        ) {
          out.push({ p, job });
          free--;
        }
      }
      return out;
    })
    .sort((a, b) => rank(a.p) - rank(b.p));
  const claimed = new Set<number>();
  for (const { p, job } of claims) {
    const cost = CONSTRUCTIONS[job.kind].cost;
    if (claimed.has(job.cell) || p.biomass < cost) continue;
    claimed.add(job.cell);
    p.biomass -= cost;
    job.paid = true;
    job.duration = constructionDuration(w, p, job.kind);
    if (!isSprout(job)) p.worker.mode = "outbound";
    emit(w, p, "dispatched", {
      cell: job.cell,
      amount: cost,
      resource: "biomass",
    });
  }
}
function worker(w: World, p: Player, home: number) {
  const worker = p.worker;
  const job = p.queue.find((j) => j.paid && !isSprout(j));
  const move = (route: Route | undefined) => {
    if (!route) {
      recoverWorker(w, worker);
      return;
    }
    if (route.distance > 0) {
      worker.from = worker.cell;
      worker.to = route.next;
      worker.departedAt = w.tick;
      worker.arrivesAt = w.tick + (p.research.includes("conduction") ? 3 : 4);
    }
  };
  if (worker.mode === "returning" || !job) {
    worker.mode = "returning";
    if (worker.cell === home) {
      worker.mode = "idle";
      worker.to = home;
    } else
      move(findRoutes(w.map, p, cellIndex(w), worker.cell, [home]).get(home));
    return;
  }
  const anchors = neighbors(w.map, job.cell);
  const routes = findRoutes(w.map, p, cellIndex(w), worker.cell, anchors);
  const closest = [...routes].sort(
    ([a, left], [b, right]) =>
      left.distance - right.distance || homeCellOrder(w.map, p.slot, a, b),
  )[0];
  if (!closest) return;
  const [target, route] = closest;
  if (worker.cell !== target) {
    move(route);
    return;
  }
  worker.mode = "building";
  if (advanceConstruction(w, p, job)) worker.mode = "returning";
}
function advanceConstruction(w: World, p: Player, job: Construction): boolean {
  job.progress += hasBuff(p, "surge", w.tick) ? 2 : 1;
  if (job.progress < job.duration) return false;
  const source =
    job.upgradeFrom === undefined
      ? undefined
      : w.structures.find((s) => s.id === job.upgradeFrom);
  if (source) {
    const fraction = source.hp / hp(source.kind);
    source.kind = job.kind;
    source.hp = Math.max(1, Math.floor(hp(job.kind) * fraction));
    delete source.firingCursor;
    if (!canAttack(source.kind)) delete p.priorities[String(source.cell)];
  } else
    w.structures.push({
      id: w.nextEntityId++,
      cell: job.cell,
      ownerId: p.id,
      kind: job.kind,
      hp: job.hp,
      connected: true,
    });
  p.queue.splice(p.queue.indexOf(job), 1);
  p.statistics.built++;
  emit(w, p, "constructed", { cell: job.cell });
  return true;
}

/**
 * Paid neurons grow while they touch this player's connected network. One
 * that loses every connected neighbour goes back to a waiting plan with its
 * biomass returned, so it cannot hold a sprout slot, and with it all later
 * growth, until its anchor returns; it is claimed again once something
 * connected touches it.
 */
function sprouts(w: World, p: Player) {
  for (const job of p.queue.filter((j) => j.paid && isSprout(j))) {
    const anchored = neighbors(w.map, job.cell).some((cell) =>
      w.structures.some(
        (s) => s.cell === cell && s.ownerId === p.id && s.connected,
      ),
    );
    if (!anchored) {
      const refund = Math.min(
        CONSTRUCTIONS[job.kind].cost,
        RULES.bankCap - p.biomass,
      );
      p.biomass += refund;
      job.paid = false;
      job.progress = 0;
      job.duration = 0;
      // A waiting plan is undamaged by definition (checkpoints require it),
      // so damage to the cut-off site goes with the refund.
      job.hp = hp(job.kind);
      emit(w, p, "stalled", {
        cell: job.cell,
        amount: refund,
        resource: "biomass",
        reason: "cut off, refunded",
      });
      continue;
    }
    advanceConstruction(w, p, job);
  }
}
export function constructionPhase(w: World) {
  const active = w.players.filter((p) => p.alive);
  const workerIndex = cellIndex(w);
  const brains = brainIndex(w.structures);
  const ready = new Map<Player, number>();
  for (const p of active) {
    const home = brains.get(p.id)?.cell;
    if (home !== undefined && prepareWorker(w, p, home, workerIndex))
      ready.set(p, home);
  }
  const automatic: { player: Player; cell: number }[] = [];
  for (const p of active) {
    const cell = autoExpandCell(w, p);
    if (cell !== null) {
      p.queue.push(constructionPlan("neuron", cell));
      automatic.push({ player: p, cell });
    }
  }
  for (const p of active) dropTakenPlans(w, p, workerIndex);
  dispatchConstruction(w, active, ready);
  // Losing automatic claims are retried from the next authoritative board;
  // they must not become stale ghost jobs that block this player's expansion.
  for (const { player, cell } of automatic)
    player.queue = player.queue.filter((job) => job.cell !== cell || job.paid);
  for (const [p, home] of ready) worker(w, p, home);
  for (const p of active) sprouts(w, p);
}
