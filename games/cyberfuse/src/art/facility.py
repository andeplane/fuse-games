"""Tile-scale architecture, including caps for every reference wall junction."""

import random

from ink import (
    DARK,
    GOLD,
    ICE,
    INK,
    LIT,
    MINT,
    ORANGE,
    PINK,
    RUST,
    SCALE,
    SLATE,
    STEEL,
    TEAL,
    mix,
)
from layers import Oval, Panel, Polygon, Rectangle, Stroke, Tint, paint

FLOORS = [
    ("#192e37", "#25404b", "#447079"),
    ("#2a2939", "#353648", "#685977"),
    ("#2c3032", "#393e3d", "#5d6157"),
    ("#1c283a", "#27374b", "#4c6178"),
    ("#322d32", "#443a3c", "#795f55"),
    ("#2c333a", "#37424a", "#626f72"),
    ("#252f36", "#344047", "#556169"),
    ("#342d34", "#43383c", "#6c5451"),
    ("#394348", "#48565a", "#71837f"),
    ("#1e2634", "#293647", "#3d5360"),
]
WALLS = [
    ("#34485a", "#576e7c", TEAL),
    ("#57515a", "#827779", "#daa887"),
    ("#604251", "#955967", PINK),
    ("#445163", "#75808a", GOLD),
    ("#505667", "#788190", "#c4c6ac"),
    ("#394456", "#61647a", "#c2a1ec"),
    ("#355454", "#5d7d73", "#b2ee8c"),
]


# Use each stored wall variant ID to look up its connection mask.
WALL_CONNECTIONS = (0, 2, 8, 4, 1, 6, 12, 3, 9, 7, 13, 14, 11, 5, 10, 15)
NORTH, EAST, SOUTH, WEST = 1, 2, 4, 8


TILE_BOUNDS = (0, 0, 100, 100)
SLAB = ((1, 4), (88, 4), (98, 16), (98, 96), (13, 96), (1, 85))
REFLECTION = ((3, 6), (69, 6), (27, 90), (16, 91), (3, 81))
SLAB_LIGHT = ((1, 83), (1, 5), (87, 5), (97, 17))
SLAB_SHADOW = ((15, 97), (98, 97), (98, 21))
CONTACT_SHADOW = (
    Rectangle((0, 0, 100, 13), Tint(INK, 0.55)),
    Rectangle((0, 14, 100, 21), Tint(INK, 0.27)),
)
CRACK = ((15, 24), (38, 33), (47, 31))
SLOTS = tuple(Rectangle((x, 54, x + 3, 61), Tint()) for x in (65, 72, 79))
BRUSH_AREA = (8, 14, 86, 86)
BRUSH_LENGTHS = (2, 3, 4, 8)
BRUSH_INTENSITY = (0.065, 0.19)
BRUSH_COUNT = 11
ROUGH_AREA = (3, 7, 95, 93)
ROUGH_COUNT = 18


def wear(p, slab, seam, style, variant):
    # Keep fine scratches quieter than the actors above them. Each finish
    # has its own random stream so changing one never moves the other.
    rng = random.Random(511 + 31 * style + variant)
    left, top, right, bottom = BRUSH_AREA
    for _ in range(BRUSH_COUNT):
        x, y = rng.randrange(left, right), rng.randrange(top, bottom)
        length = rng.choice(BRUSH_LENGTHS)
        color = mix(slab, seam, rng.uniform(*BRUSH_INTENSITY))
        p.line([(x, y), (x + length, y - 1)], color, 1)


def rough_finish(p, slab, seam, style, variant):
    rng = random.Random(style * 11 + variant)
    left, top, right, bottom = ROUGH_AREA
    color = mix(slab, seam, 0.28)
    for _ in range(ROUGH_COUNT):
        x, y = rng.randrange(left, right), rng.randrange(top, bottom)
        p.line([(x, y), (x + 3, y - 2)], color, 2)


SERVICE_LIGHT = ((4, 72), (21, 72), (30, 81), (60, 81))
SERVICE_RECESS = ((38, 13), (68, 13), (78, 25), (94, 25))
SERVICE_NOTCHES = tuple(Stroke(((x, 82), (x + 3, 76)), Tint(), 2) for x in (71, 77, 83))
CONDUIT_PADS = ((8, 16), (84, 70))
CONDUIT_RECESS = ((5, 66), (27, 66), (34, 58), (34, 7))
CONDUIT_LIGHT = ((38, 75), (66, 75), (75, 63), (98, 63))
CONDUIT_SOCKET = (46, 82, 59, 85)
CONDUIT_PINS = tuple(Rectangle((x, 82, x + 1, 83), Tint()) for x in (48, 52, 56))


def service_traces(p, base, slab, seam):
    p.line(SERVICE_LIGHT, mix(slab, seam, 0.45), 2)
    p.line(SERVICE_RECESS, base, 2)
    paint(p, SERVICE_NOTCHES, seam)


def conduit_traces(p, base, slab, seam):
    for x, y in CONDUIT_PADS:
        p.rect(x, y, x + 6, y + 5, base)
        p.line([(x + 1, y), (x + 4, y)], seam, 2)
    p.line(CONDUIT_RECESS, base, 2)
    p.line(CONDUIT_LIGHT, mix(slab, seam, 0.26), 2)
    p.rect(*CONDUIT_SOCKET, base)
    paint(p, CONDUIT_PINS, seam)


DIAGONAL_STRIPES = tuple(
    (((x, 82), (x + 10, 68)), ((x + 1, 84), (x + 11, 70))) for x in (12, 22, 32)
)
STRIPE_LABEL = (62, 18, 84, 22)
VERTICAL_SEAMS = tuple(
    (((x, 7), (x, 91)), ((x + 2, 8), (x + 2, 89))) for x in (21, 50, 79)
)


def diagonal_stripes(p, base, slab, seam):
    for groove, highlight in DIAGONAL_STRIPES:
        p.line(groove, base, 3)
        p.line(highlight, mix(slab, seam, 0.5), 2)
    p.rect(*STRIPE_LABEL, base)


def vertical_seams(p, base, slab, seam):
    for groove, highlight in VERTICAL_SEAMS:
        p.line(groove, base, 2)
        p.line(highlight, mix(slab, seam, 0.45), 2)


FLOOR_MARKINGS = (
    service_traces,
    conduit_traces,
    None,
    diagonal_stripes,
    vertical_seams,
)


def floor(p, style, variant, room=False):
    base, slab, seam = FLOORS[style % len(FLOORS)]
    if room:
        base, slab = mix(base, "#263b46", 0.3), mix(slab, "#5b6670", 0.16)
    p.rect(*TILE_BOUNDS, base)
    p.poly(SLAB, slab)
    p.poly(REFLECTION, mix(slab, seam, 0.045))
    wear(p, slab, seam, style, variant)
    p.line(SLAB_LIGHT, mix(slab, seam, 0.58), 2)
    p.line(SLAB_SHADOW, mix(base, INK, 0.65), 2)
    marking = FLOOR_MARKINGS[style % len(FLOOR_MARKINGS)]
    if marking is None:
        rough_finish(p, slab, seam, style, variant)
    else:
        marking(p, base, slab, seam)
    if variant == 0:
        paint(p, CONTACT_SHADOW, base)
    elif variant == 2:
        p.line(CRACK, mix(slab, seam, 0.5), 2)
    elif variant == 3:
        paint(p, SLOTS, base)


# A double-height wall reserves the lower half for a vertical front.
FLOOR_TEXTURE_HEIGHT = 12 * SCALE
TALL_CAP, FLAT_CAP = 50, 100
MASONRY = (
    Stroke(((0, 68), (99, 68)), DARK, 2),
    Stroke(((24, 68), (24, 79)), DARK, 2),
    Stroke(((72, 68), (72, 79)), DARK, 2),
    Stroke(((0, 82), (99, 82)), DARK, 2),
    Stroke(((46, 82), (46, 93)), DARK, 2),
    Stroke(((88, 82), (88, 93)), DARK, 2),
)
FRACTURE = ((4, 92), (20, 70), (40, 75), (56, 69), (82, 74), (99, 63))
FRACTURE_LIGHT = ((21, 70), (38, 75), (55, 69))
VENT_SUPPORTS = tuple(((x, 62, x + 9, 92), ((x + 2, 62), (x + 2, 91))) for x in (4, 85))
VENT_FRAME = (Panel((21, 68, 77, 88), Tint(INK, 0.65), 3),)
VENT_SLATS = tuple(Stroke(((x, 82), (x + 4, 73)), Tint(), 3) for x in range(28, 70, 9))
VENT_LIGHT = (25, 90, 48, 91)


def surface_bands(p, bands):
    """Paint full-width horizontal layers in the supplied order."""
    for top, bottom, color in bands:
        p.rect(0, top, 100, bottom, color)


def wall_front(p, colors, style):
    base, lit, accent = colors
    surface_bands(
        p,
        (
            (TALL_CAP, 100, mix(base, INK, 0.36)),
            (51, 57, INK),
            (57, 61, base),
            (62, 64, mix(lit, base, 0.5)),
            (94, 99, INK),
        ),
    )
    if style in (1, 4):
        paint(p, MASONRY)
    elif style == 6:
        p.line(FRACTURE, base, 6)
        p.line(FRACTURE_LIGHT, accent, 2)
    else:
        for support, edge in VENT_SUPPORTS:
            p.rect(*support, base)
            p.line(edge, lit, 3)
        paint(p, VENT_FRAME, base)
        paint(p, VENT_SLATS, lit)
        p.rect(*VENT_LIGHT, accent)


CAP_SEAMS = tuple(
    ((x, 0.24), (x + 8, 0.32), (x + 8, 0.62), (x + 15, 0.72)) for x in (14, 69)
)
CAP_RECESS = ((29, 0.39), (62, 0.39), (68, 0.52))
CAP_LIGHT = ((30, 0.39), (52, 0.39))
CAP_NOTCHES = tuple(((x, 0.51), (x + 3, 0.39)) for x in (75, 81, 87))
CAP_BOLTS = ((24, 0.47), (76, 0.47))


def wall_edges(p, base, lit, cap, connections):
    # Exposed edges are layered in north, east, west, south order.
    if not connections & NORTH:
        p.rect(0, 0, 100, cap * 0.09, mix(lit, ICE, 0.34))
    if not connections & EAST:
        p.rect(94, 0, 100, cap - 1, mix(base, INK, 0.55))
    if not connections & WEST:
        p.rect(0, 0, 4, cap - 2, mix(lit, ICE, 0.25))
    if not connections & SOUTH:
        p.rect(0, cap * 0.79, 100, cap * 0.90, mix(lit, ICE, 0.31))
        p.rect(0, cap * 0.92, 100, cap - 1, DARK)


def wall_cap(p, colors, style, cap, connections):
    def path(points):
        return [(x, cap * y) for x, y in points]

    base, lit, accent = colors
    surface_bands(p, ((0, cap - 2, lit), (cap * 0.18, cap * 0.77, base)))
    for seam in CAP_SEAMS:
        p.line(path(seam), mix(base, lit, 0.52), 2)
    wall_edges(p, base, lit, cap, connections)
    if style in (0, 2, 5):
        shadow = mix(base, INK, 0.5)
        p.line(path(CAP_RECESS), shadow, 5)
        p.line(path(CAP_LIGHT), mix(accent, lit, 0.35), 2)
        for notch in CAP_NOTCHES:
            p.line(path(notch), shadow, 3)
        p.rect(7, cap * 0.25, 12, cap * 0.3, mix(lit, ICE, 0.25))
    else:
        for point in path(CAP_BOLTS):
            p.bolt(*point)


def wall(p, style, variant):
    colors = WALLS[style]
    tall = p.h > FLOOR_TEXTURE_HEIGHT
    cap = TALL_CAP if tall else FLAT_CAP
    p.rect(*TILE_BOUNDS, colors[0])
    if tall:
        wall_front(p, colors, style)
    wall_cap(p, colors, style, cap, WALL_CONNECTIONS[variant])


EXIT_FRAME = (
    Panel((5, 6, 95, 94), DARK, 10),
    Stroke(((12, 35), (12, 16), (29, 16)), TEAL, 5),
    Stroke(((70, 82), (88, 82), (88, 61)), TEAL, 5),
)
EXIT_CHEVRON = (Stroke(((32, 10), (50, -5), (68, 10)), Tint(), 7),)
DOOR_FRAME = (Panel((1, 1, 98, 99), DARK, 6),)
OPEN_DOOR = (
    Panel((4, 5, 21, 93), STEEL, 3),
    Panel((80, 5, 96, 93), STEEL, 3),
    Stroke(((25, 20), (25, 87)), Tint(), 3),
)
CLOSED_DOOR = (
    Panel((8, 5, 91, 95), STEEL, 5),
    Polygon(((12, 14), (43, 14), (43, 47), (53, 55), (53, 84), (12, 84)), SLATE, INK),
    Stroke(((17, 20), (38, 20)), LIT, 3),
    Stroke(((55, 25), (79, 25)), Tint(), 5),
    *(Stroke(((x, 91), (x + 8, 81)), GOLD, 4) for x in (20, 33, 46, 59, 72)),
)


def exit_tile(p, variant):
    floor(p, 8, 1)
    paint(p, EXIT_FRAME)
    for y in (36, 59):
        paint(p, EXIT_CHEVRON, MINT if variant % 2 == 0 else GOLD, y=y)


def door(p, kind):
    colors = {"red": PINK, "yellow": GOLD, "green": MINT, "blue": "#83c9ff"}
    accent = next((color for name, color in colors.items() if name in kind), TEAL)
    paint(p, DOOR_FRAME)
    paint(p, OPEN_DOOR if "open" in kind else CLOSED_DOOR, accent)


BARREL_BASE = (
    Oval((7, 76, 94, 97), DARK),
    Rectangle((8, 25, 92, 79), STEEL),
    Oval((8, 61, 92, 89), STEEL, INK),
    *(Stroke(((x, 27), (x, 76)), SLATE, 3) for x in (18, 71, 83)),
)
BARREL_HOOP = (
    Polygon(
        ((6, 0), (28, 6), (72, 6), (94, 0), (94, 8), (72, 13), (28, 13), (6, 8)), DARK
    ),
    Stroke(((8, 0), (31, 5), (68, 5)), LIT, 2),
)
BARREL_LID = (
    Oval((6, 10, 94, 35), LIT, INK),
    Oval((12, 14, 88, 29), STEEL, INK),
    Oval((26, 17, 39, 22), Tint()),
    Panel((33, 49, 63, 62), Tint(), 2),
    Stroke(((40, 56), (46, 51), (53, 57)), INK, 3),
)
CASE = (
    Panel((4, 17, 95, 94), STEEL, 9),
    Polygon(((6, 24), (18, 10), (76, 7), (94, 18), (84, 31), (20, 35)), SLATE, INK),
    Stroke(((18, 13), (70, 10), (83, 15)), LIT, 3),
    Panel((12, 39, 85, 82), mix(STEEL, INK, 0.3), 4),
    Stroke(((15, 72), (36, 46), (62, 44)), SLATE, 5),
)
CASE_STRAP = (Stroke(((0, 29), (4, 38), (4, 83)), Tint(), 5),)
CASE_LABEL = (
    Rectangle((36, 59, 55, 69), ICE),
    *(Rectangle((x, 61, x + 1, 67), DARK) for x in (39, 44, 48, 50)),
)
CASE_RIVETS = ((13, 86), (82, 85))


def cargo(p, kind):
    accent = GOLD if "wood" in kind else TEAL
    if "red" in kind:
        accent = PINK
    if "green" in kind:
        accent = MINT
    # Riveted transport cases and a separate rounded pressure-vessel silhouette.
    if "barrel" in kind:
        paint(p, BARREL_BASE)
        for y in (35, 67):
            paint(p, BARREL_HOOP, y=y)
        paint(p, BARREL_LID, accent)
    else:
        paint(p, CASE)
        for x in (17, 73):
            paint(p, CASE_STRAP, accent, x=x)
        paint(p, CASE_LABEL)
        for x, y in CASE_RIVETS:
            p.bolt(x, y)


TREE_TRUNK = (
    Oval((13, 80, 89, 98), "#121d31a0"),
    Stroke(((48, 89), (50, 58), (38, 37)), INK, 11),
    Stroke(((47, 86), (50, 61), (72, 39)), "#786653", 7),
)
CANOPY = (
    (35, 56, 22),
    (65, 55, 24),
    (23, 44, 18),
    (72, 34, 17),
    (47, 26, 23),
    (46, 44, 24),
)
PLANTER = (
    Panel((30, 68, 71, 94), STEEL, 6),
    Stroke(((33, 74), (66, 74)), TEAL, 3),
)


def foliage(p, kind):
    green = "#917558" if "autumn" in kind else "#3c7770"
    paint(p, TREE_TRUNK)
    if "remains" in kind:
        return
    for i, (x, y, r) in enumerate(CANOPY):
        p.poly(
            [
                (x - r, y + 2),
                (x - r * 0.8, y - r * 0.6),
                (x - 2, y - r),
                (x + r * 0.6, y - r * 0.7),
                (x + r, y),
                (x + r * 0.6, y + r * 0.5),
                (x - r * 0.5, y + r * 0.55),
            ],
            mix(green, INK, 0.34 - i * 0.04),
            INK,
        )
        p.line(
            [
                (x - r * 0.65, y - r * 0.38),
                (x - 3, y - r * 0.72),
                (x + r * 0.28, y - r * 0.65),
            ],
            mix(green, GOLD, 0.32),
            3,
        )
    if kind == "plant":
        paint(p, PLANTER)


CHAIR = (
    Panel((24, 9, 78, 62), STEEL, 8),
    Panel((14, 54, 80, 74), SLATE, 6),
    *(Stroke(((x, 71), (x - 3, 95)), DARK, 8) for x in (26, 67)),
    Stroke(((33, 23), (65, 23)), TEAL, 5),
)
TABLETOP = (
    *(Rectangle((x, 49, x + 6, 92), STEEL) for x in (14, 80)),
    Polygon(((1, 25), (21, 10), (92, 13), (98, 44), (77, 57), (2, 52)), SLATE, INK),
    Stroke(((3, 27), (22, 14), (87, 17)), LIT, 3),
)
VIAL = (
    Panel((43, 1, 58, 32), TEAL, 4),
    Oval((46, 1, 56, 8), GOLD),
)
CONSOLE = (
    Panel((12, 12, 83, 49), DARK, 5),
    Polygon(((18, 18), (73, 17), (70, 41), (19, 42)), "#20666c", INK),
    Stroke(((23, 33), (34, 33), (40, 25), (46, 37), (52, 29), (66, 29)), MINT, 3),
    Polygon(((13, 54), (82, 51), (94, 66), (73, 73), (10, 68)), SLATE, INK),
)
CONSOLE_KEYS = tuple(Stroke(((x, 59), (x + 4, 59)), ICE, 3) for x in range(26, 67, 8))
CONSOLE_SLOT = (
    Panel((20, 76, 80, 89), DARK, 3),
    Rectangle((25, 80, 34, 82), ORANGE),
)
CABINET = (Panel((6, 6, 93, 94), STEEL, 8),)
BOOK_COVERS = (TEAL, RUST, SLATE, GOLD)
BOOK = (Rectangle((0, 0, 8, 16), Tint()),)
SHELF = (Rectangle((12, 19, 86, 21), INK),)
SHELF_ROWS = (15, 40, 65)
BOOK_COLUMNS = range(14, 86, 12)
DRAWER_ROWS = (16, 43, 70)
DRAWER = (
    Panel((13, 0, 84, 17), DARK, 3),
    Stroke(((45, 4), (63, 4)), LIT, 3),
)
SAFE_DIAL = (
    Oval((39, 36, 64, 61), SLATE, INK),
    Stroke(((47, 49), (59, 46)), GOLD, 4),
)


def station(p, kind):
    if kind in ("chair", "ogrestatue"):
        paint(p, CHAIR)
        return
    if "table" in kind:
        paint(p, TABLETOP)
        if "lab" in kind or "candle" in kind:
            paint(p, VIAL)
        return
    paint(p, CABINET)
    if kind == "terminal":
        paint(p, CONSOLE)
        paint(p, CONSOLE_KEYS)
        paint(p, CONSOLE_SLOT)
    elif kind == "bookshelf":
        for row, y in enumerate(SHELF_ROWS):
            for column, x in enumerate(BOOK_COLUMNS):
                color = BOOK_COVERS[(column + row) % len(BOOK_COVERS)]
                paint(p, BOOK, color, x=x, y=y)
            paint(p, SHELF, y=y)
    else:
        for y in DRAWER_ROWS:
            paint(p, DRAWER, y=y)
        if kind == "safe":
            paint(p, SAFE_DIAL)
