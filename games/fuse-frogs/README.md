# Fuse Frogs

Tap frogs until they all glow the same colour. Each swarm buys you more time.

Every board is a swarm of glowing frogs, each amber (a dot on its back) or cyan (a stripe). A tap flips one frog. Make the whole swarm one colour, either colour, and the next swarm appears at once with time added to your clock: 1.5 s for the first swarms, less later. The clock starts at 20 s and never holds more than 25 s. The run ends when it reaches zero; your score is the swarms you cleared. Numbers live in `src/game/tuning.ts`.

- **Solo**: PLAY starts a run at once. Escape, the menu, hiding the tab or leaving the page pauses it; only **RESUME** goes on, with exactly the time that was left. The results show the swarms, this browser's best (`localStorage` key `fuse-frogs:best`) and **PLAY AGAIN**.
- **Rooms** (1 to 5 players, AI included): everyone races the same seeded sequence of swarms on their own device after a 3-2-1. Other players show as chips (name, swarms, a small time bar). Rooms never pause. The results rank players by swarms, then the earlier last clear.
- **Shared TV**: the TV (`?room=CODE&display=1`) shows every player's clock and board; each phone is its player's board.

## Run it

```sh
pnpm install
pnpm dev             # serves every game; open the printed URL plus /fusefrogs/?mute
```

`npx tsx service/dev.ts` serves a built `dist/` and walks to the next free port if its own is taken.

## Layout

| Path                 | What it is                                                                                                       |
| -------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `src/game/`          | The rules: board sequence (`board.ts`), the fold, bots, checkpoint, results; pure and deterministic             |
| `src/render/`        | The board on a canvas (layout, frogs, hit test) and the HUD                                                      |
| `src/app/runtime.ts` | The room runtime plus `tap(board, frog)` and the predicted own run                                               |
| `src/app/main.ts`    | The page: shared fuse-ui top bar, menus, room, results; the stage, pause, sounds and phone play                  |
| `src/app/presenter.ts` | View plus predicted run to screen model, pure                                                                  |
| `src/app/pause.ts`   | The solo pause clock (the room clock alone)                                                                      |
| `src/app/best.ts`    | The solo personal best                                                                                           |
| `src/app/sound.ts`   | Original synth sounds on the shared effects bus                                                                  |

Checks: `npx tsx --test games/fuse-frogs/tests/*.test.ts`.

A debug hook, `window.__fuseFrogs`, answers the phase, the predicted own run, the time left and where each frog is on screen (`frogs()`), for browser smokes.
