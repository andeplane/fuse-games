# Fuse Party

Friends join one Cup by code, take a seat once and compete across games. The host
chooses a playlist or asks everyone to nominate a home game. Use completed rounds
by default, including draws. Optional timed games finish their current round.
Killer Fuse fills unused roles with AI. Only humans earn points. Count two per
opponent beaten and one per tie within a round, then use the same ranking once
per game so every title has equal weight.

## Rooms and recovery

Each game keeps its normal deterministic room, controls and presentation. A
separate party owns membership, settings, the active assignment and a record of
confirmed results. The party page keeps the same invite and loads one game at a
time. A fresh private room for each round adds a WebRTC handshake but isolates
each attempt's logs and checkpoints. The coordinator never simulates gameplay.

- The party code is public. Each browser keeps its own random member credential,
  separate for the TV. Only an assigned game frame sees its per-round credential.
  The game room uses a v3 record with an explicit peer allowlist. Older
  gateways reject these rooms. Standalone rooms remain v2. Deploy compatible
  gateways before offering the new entry point.
- The service keeps the roster, active attempt and results for 30 minutes of
  inactivity. A member absent for 36 seconds loses host priority. Once play
  starts, keep the roster fixed. Rejoin from the same browser, or return to the
  lobby to start a fresh Cup with the remaining players.
- A strict majority of the original human players must agree on places and
  simulated duration. Two players must both agree. If reports conflict the
  game waits for a majority or the host can replay that round. A retry creates
  a new attempt, retains completed rounds and ignores delayed reports.
- Saved Cups contain the playlist and rules only. Guests claim distinct home
  games in arrival order. A sole winner can take a home badge. It awards no
  points. With last-place selection on, the server draws the opener. The
  trailing player gets ten seconds to choose, then the host can continue.
  Tied Cup leaders share the title.

## Playtest

Run `pnpm dev`, open `/party/?host=1&mute`, then join the displayed link in
a second browser profile. Set Freight and Surge to one round each and remove
the other games. Ready the guest, start, check both scores, advance, then
rematch with the same invite. Try again with Shared TV on a third screen.

Use `ONLINE_URL=http://localhost:8787/ pnpm exec tsx scripts/fuse-party-smoke.ts`
with the actual dev port for a two-client check. It plays one Freight round
and two Surge rounds, checks that each game counts once, then rematches,
reloads a guest and leaves. Append `--tv --players 4` for a display and four
controllers, or `--launch killer-fuse` to check an individual game start.
