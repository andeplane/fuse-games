# FuseOS game icons

Fuserod uses its own orange hot rod from `games/fuserod/src/art/front.ts`, rendered on a transparent canvas at both desktop icon sizes.

Dockside uses an original geometric walker in the west team's teal, drawn as polygons for its desktop and taskbar icons.

Cyberfuse uses the three-quarter helmet and shoulders of its cyan operative,
painted for the game's sprite sheet in `games/cyberfuse/src/art/`. The taskbar icon
crops to the helmet so its luminous visor and crest survive at 16 px. Both
sizes have a transparent background and a one-pixel dark outline.

Fusero (2026-11-15): original code-drawn neon worm and rope from
`games/fusero/art/icon.svg`, rasterized to 64×64 and 32×32 transparent RGBA PNGs.

Fuseparticles (2026-11-19): two opposing particles and a collision spark drawn
as pixel-aligned ImageMagick polygons in the arena palette. The 64×64 icon
uses nearest-neighbor scaling from the 32×32 transparent RGBA original.

One Windows-98-style desktop icon per portal game: `<id>.png` is 64×64 (drawn at 32 px on the desktop and at the top
of the Start menu), `<id>-16.png` is 32×32 (title bars, taskbar buttons, submenus). Both are transparent RGBA PNGs
with a uniform 1 px dark outline added around the art; `tests/fuseos-game-icons.test.ts` checks that every
`games/<id>/portal.json` has both files.

## From the games' own art (cropped, scaled and outlined, 2026-11-14)

| Icon          | Source                                                   |
| ------------- | -------------------------------------------------------- |
| elasto-fuse   | `public/games/elasto-fuse/art/v1/head.png` (the helmet)  |
| fuse-drivers  | `public/fuse-drivers/assets/truck-orange.png`            |
| fuse-lane     | `public/fuse-lane/avatars/fox-portrait.png`              |
| fuse-volley   | `public/games/fuse-volley/art/v1/ball.png`               |
| hook-havok    | `games/hook-havok/art-source/props/brass-hook-source.png` |

## Drawn in code (Canvas 2D paths at each size, 2026-11-15)

The Incredible Fuse uses an original brass gear, a mint axle and a steel marble. Its two transparent icons were drawn from geometric primitives.

| Icon       | Subject                                                                                   |
| ---------- | ----------------------------------------------------------------------------------------- |
| fuse-surge | the cyan rider (helmet, dark visor, the fuse on top) hopping a red surge, as the game draws them |

Drawn as filled paths on a 64 px and a 32 px canvas, then every pixel made fully opaque or fully clear and the same
1 px dark outline added, so no image model or outside art is involved.

## Generated with GPT Image (`gpt-image-2`, 1024×1024, medium quality, 2026-11-14)

The other games draw their sprites in code, so their icons were generated with each game's gallery capture or sprite
sheet as the reference image, then keyed from the painted checkerboard and scaled like the ones above. Shared prompt
suffix: "Windows 98 style desktop application icon, matching the attached game art. One single clear object,
centered, slight three-quarter perspective, crisp 1px dark outline, simple flat cel shading with a few bold colours,
chunky pixel-art feel, no text, no letters, no frame, no background scene, fully transparent background, readable
when shrunk to 32 pixels."

| Icon            | Reference                                       | Subject                                        |
| --------------- | ----------------------------------------------- | ---------------------------------------------- |
| ball-bros       | `public/gallery/ball-bros.jpg`                  | cyan core sphere with an orbital paddle        |
| fuse-axe        | `games/fuse-axe/docs/images/hero-riders.png`    | the hero's double-bladed battle axe            |
| fuse-birds      | `public/gallery/fuse-birds.jpg`                 | a round cyan bird in a slingshot               |
| fuse-bombers    | `games/fuse-bombers/docs/images/gunships.png`   | an orange gunship firing a rocket              |
| fuse-choppers   | `public/gallery/fuse-choppers.jpg`              | a lime helicopter gunship                      |
| fuse-craft      | `games/fuse-craft/src/assets/brain-v3.png`      | a glowing blue brain in a bone-white cradle    |
| fuse-freight    | `public/gallery/fuse-freight.jpg`               | a yellow locomotive pulling one wagon          |
| fuse-front      | `games/fuse-front/docs/images/robots-heroes.png`| a yellow battle robot holding a flag           |
| fuse-riders     | `public/gallery/fuse-riders.jpg`                | a cyan light-cycle rider with a magenta trail  |
| fuseball        | `public/gallery/fuseball.jpg`                   | a neon yellow ball with a rocket flame         |
| graveyard-shift | `public/gallery/graveyard-shift.jpg`            | a mint ghost pulled into a vacuum nozzle       |
| fusemania       | `public/gallery/fusemania.jpg`                  | a magenta rhythm arrow with a cyan music note  |
| killer-fuse     | `games/killer-fuse/public/killer-fuse/art/cover.png` | the crowned cyan queen bee with her spear |

Fuse Frogs (2026-11-30): an original amber frog seen from above with its dot marking, drawn with Pillow polygons at
8× and downsampled to a 32×32 transparent RGBA original with a 1 px dark outline; the 64×64 icon uses nearest-neighbor
scaling.
