"""Original articulated exosuits and faces. Facing zero looks toward the back wall."""

from dataclasses import dataclass

from ink import (
    DARK,
    GOLD,
    ICE,
    INK,
    LIT,
    ORANGE,
    PINK,
    RUST,
    SLATE,
    STEEL,
    TEAL,
    VIOLET,
    mix,
)
from layers import Oval, Panel, Polygon, Rectangle, Stroke, Tint, paint

# Shell, trim and construction of each operative's helmet.
HELMETS = [
    ("#365175", TEAL, "crest"),
    ("#9daac2", "#78c9ff", "ear"),
    ("#416d57", "#c6ee79", "horn"),
    ("#804d46", ORANGE, "band"),
    ("#866046", GOLD, "crest"),
    ("#635580", "#f29bb7", "lens"),
    ("#756382", GOLD, "ear"),
    ("#3b645c", ORANGE, "horn"),
    ("#535f76", PINK, "band"),
    ("#686681", "#a4e8e3", "lens"),
    ("#665456", ORANGE, "ear"),
    ("#504d65", PINK, "band"),
    ("#5c685b", GOLD, "crest"),
    ("#4a6274", PINK, "lens"),
    ("#647786", "#ff826e", "cyborg"),
    ("#446575", "#a2f7ed", "robot"),
    ("#684e72", "#f7b8b0", "ear"),
]
FACING = [
    (0, -1),
    (0.72, -0.72),
    (1, 0),
    (0.72, 0.72),
    (0, 1),
    (-0.72, 0.72),
    (-1, 0),
    (-0.72, -0.72),
]


@dataclass(frozen=True)
class Face:
    skin: str
    hair: str | None = None
    feature: str = "bare"
    ponytail: bool = False
    band: str | None = None


# The exposed heads keep their palette and distinguishing features together.
FACES = {
    1: Face("#885d52", "#523646", "pilot"),
    2: Face("#829966", feature="alien"),
    3: Face("#b68065", "#433c3c", "pilot"),
    4: Face("#ba7866"),
    6: Face("#c08973", "#c39c62", "pilot", ponytail=True),
    7: Face("#678871", feature="alien"),
    9: Face("#b1967d", "#b4b5aa", "goggles"),
    10: Face("#a17158", "#543d42", band=RUST),
    11: Face("#a68168", "#96785d", band=TEAL),
    12: Face("#886254", "#48374a", band=VIOLET, ponytail=True),
    16: Face("#a16852", "#523941", "pilot", ponytail=True),
}
REAR_FACING_Y = -0.3


def exposed_face(p, face, dx, dy):
    profile = FACES.get(face)
    if profile is None:
        return
    hair = profile.hair or profile.skin
    if dy < REAR_FACING_Y:
        rear_face(p, profile, hair)
    else:
        front_face(p, profile, hair, dx)


REAR_HAIR = (
    Polygon(
        (
            (22, 36),
            (32, 19),
            (58, 11),
            (76, 24),
            (82, 53),
            (69, 72),
            (45, 79),
            (27, 62),
        ),
        Tint(),
        INK,
    ),
    Stroke(((28, 36), (37, 24), (53, 20)), Tint(ICE, 0.32), 4),
)
PONYTAIL = (Polygon(((36, 52), (48, 53), (44, 74), (29, 92), (24, 80)), Tint(), INK),)
HEADBAND = (Stroke(((23, 52), (49, 57), (78, 48)), RUST, 8),)


def rear_face(p, profile, hair):
    paint(p, REAR_HAIR, hair)
    if profile.ponytail:
        paint(p, PONYTAIL, hair)
    if profile.band is not None:
        paint(p, HEADBAND)


FACE = (
    Polygon(
        (
            (-25, 32),
            (21, 29),
            (28, 44),
            (21, 74),
            (7, 88),
            (-11, 87),
            (-25, 69),
            (-29, 49),
        ),
        Tint(),
        INK,
    ),
    Polygon(
        ((-23, 49), (-12, 44), (18, 41), (18, 48), (2, 51), (-5, 71), (-14, 71)),
        Tint(GOLD, 0.22),
    ),
    Polygon(
        ((-19, 75), (-5, 80), (10, 78), (18, 68), (8, 85), (-8, 87)), Tint(INK, 0.38)
    ),
)
PROFILE = (Polygon(((14, 47), (30, 59), (29, 65), (13, 66)), Tint(), INK),)
ALIEN_FEATURES = (
    Polygon(((24, 38), (40, 21), (33, 42), (22, 49)), GOLD, INK),
    Polygon(((16, 78), (16, 67), (9, 77)), ICE),
)
ALIEN_BROWS = (
    Stroke(((-22, 44), (-6, 52)), DARK, 6),
    Stroke(((7, 51), (23, 42)), DARK, 6),
)
PILOT_HAIR = (
    Polygon(
        (
            (-29, 52),
            (-31, 32),
            (-18, 15),
            (7, 10),
            (25, 22),
            (24, 34),
            (6, 29),
            (-7, 39),
            (-17, 35),
            (-20, 52),
        ),
        Tint(),
        INK,
    ),
    Stroke(((-23, 30), (-12, 20), (3, 17)), Tint(GOLD, 0.55), 5),
)
PILOT_TAIL = (Stroke(((0, 43), (-2, 65), (-8, 78)), Tint(), 7),)
BANDANA = (
    Polygon(
        ((-29, 46), (-29, 29), (-17, 15), (4, 11), (26, 25), (29, 36)), Tint(), INK
    ),
    Stroke(((-28, 47), (22, 38)), Tint(ICE, 0.45), 5),
    Stroke(((-26, 44), (16, 60)), DARK, 4),
    Panel((-1, 47, 16, 61), DARK, 2),
)
BROW = (Stroke(((-21, 36), (-10, 27), (3, 24)), Tint(ICE, 0.55), 5),)
MOUTH = (Stroke(((-4, 71), (9, 69)), Tint(INK, 0.55), 3),)
GOGGLE_STRAP = (Stroke(((-24, 49), (24, 47)), DARK, 5),)
GOGGLE_LENS = (
    Oval((-9, 43, 8, 61), INK),
    Oval((-6, 45, 5, 55), "#93c8cb"),
)
EYE = (
    Stroke(((-3, 52), (4, 51)), DARK, 4),
    Stroke(((0, 54), (2, 54)), Tint(), 2),
)


def front_face(p, profile, hair, dx):
    x = 50 + dx * 10
    skin = profile.skin
    paint(p, FACE, skin, x=x)
    if abs(dx) > 0.9:
        paint(p, PROFILE, skin, x=x, side=dx)
    if profile.feature == "alien":
        for side in (-1, 1):
            paint(p, ALIEN_FEATURES, x=x, side=side)
        paint(p, ALIEN_BROWS, x=x)
    elif profile.feature == "pilot":
        paint(p, PILOT_HAIR, hair, x=x)
        if profile.ponytail:
            near = x - 24 if dx >= 0 else x + 25
            paint(p, PILOT_TAIL, hair, x=near)
    elif profile.band is not None:
        accent = profile.band
        paint(p, BANDANA, accent, x=x)
    else:
        paint(p, BROW, skin, x=x)
    face_eyes(p, profile, dx, x)
    paint(p, MOUTH, skin, x=x)


def face_eyes(p, profile, dx, x):
    if profile.feature == "goggles":
        paint(p, GOGGLE_STRAP, x=x)
        for side in (-1, 1):
            ex = x + side * 13
            paint(p, GOGGLE_LENS, x=ex)
    else:
        for side in (-1, 1):
            if (abs(dx) > 0.9 and side * dx < 0) or (
                profile.band is not None and side > 0
            ):
                continue
            ex = x + side * 12 + dx * 4
            paint(p, EYE, GOLD if profile.feature == "alien" else ICE, x=ex)


HELMET = (
    Polygon(
        (
            (20, 20),
            (30, 7),
            (59, 3),
            (76, 10),
            (88, 27),
            (91, 64),
            (76, 77),
            (68, 92),
            (43, 99),
            (25, 87),
            (16, 66),
            (10, 45),
        ),
        INK,
    ),
    Polygon(
        (
            (18, 35),
            (30, 13),
            (58, 7),
            (75, 14),
            (85, 31),
            (85, 59),
            (72, 79),
            (51, 87),
            (25, 72),
        ),
        Tint(),
    ),
    Polygon(
        ((24, 34), (36, 16), (60, 12), (71, 18), (55, 22), (47, 35)), Tint(ICE, 0.46)
    ),
    Stroke(((24, 42), (37, 30), (48, 28)), Tint(ICE, 0.55), 3),
)
EARPIECE = (
    Panel((-8, 43, 8, 71), STEEL, 4),
    Stroke(((-4, 51), (3, 50)), Tint(), 3),
)
CREST = (
    Polygon(((39, 20), (41, 5), (53, 0), (59, 4), (57, 19), (49, 30)), Tint(), INK),
)
ANTENNA = (
    Stroke(((0, 43), (-5, 16), (-2, 6)), INK, 5),
    Stroke(((-2, 13), (-2, 6)), Tint(), 4),
)
HELMET_BAND = (Stroke(((22, 29), (46, 21), (77, 24)), Tint(), 7),)
LENS = (
    Oval((-9, 38, 9, 62), DARK, INK),
    Oval((-5, 41, 4, 53), Tint()),
    Oval((-4, 41, -1, 45), ICE),
)
CYBORG = (
    Panel((1, 24, 15, 52), LIT, 3),
    Oval((4, 32, 11, 42), PINK),
)
ROBOT = (Stroke(((33, 19), (65, 16)), Tint(), 5),)


POWER_COUPLER = (
    Panel((26, 43, 76, 80), Tint(DARK, 0.4), 6),
    Rectangle((35, 53, 68, 57), INK),
)
COUPLER_LIGHT = (
    Stroke(((38, 53), (49, 53)), Tint(), 3),
    *(Stroke(((x, 63), (x - 3, 73)), DARK, 4) for x in (38, 46, 54, 62)),
)
HORNS = (
    Polygon(((17, 33), (9, 14), (9, 1), (17, 10), (29, 27)), GOLD, INK),
    Polygon(((70, 33), (88, 14), (88, 1), (80, 10), (82, 27)), GOLD, INK),
)
HELMET_TRIM = {"crest": CREST, "horn": HORNS, "band": HELMET_BAND}
TEMPLE_MODULES = {"ear": ANTENNA, "cyborg": CYBORG}


def visor(p, shell, accent, dx, c):
    left = 16 + max(0, dx) * 23
    right = 84 + min(0, dx) * 23
    p.poly(
        [
            (left, 42),
            (c, 37),
            (right, 40),
            (right - 4, 60),
            (c, 71),
            (left + 4, 58),
        ],
        INK,
    )
    p.poly(
        [
            (left + 3, 46),
            (c, 42),
            (right - 4, 44),
            (right - 8, 52),
            (c, 60),
            (left + 7, 54),
        ],
        mix(accent, STEEL, 0.3),
    )
    p.line([(left + 7, 47), (c, 44), (right - 7, 45)], mix(accent, ICE, 0.6), 4)
    p.line([(c, 55), (c + dx * 12, 51)], ICE, 4)
    p.poly(
        [
            (left + 7, 62),
            (c, 70),
            (right - 7, 59),
            (right - 12, 77),
            (c, 90),
            (left + 14, 78),
        ],
        mix(shell, INK, 0.18),
        INK,
    )
    for y in (72, 77):
        p.line([(c - 7, y), (c + 7, y - 2)], INK, 3)


def head(p, face, direction, fire):
    shell, accent, feature = HELMETS[face]
    dx, dy = FACING[direction]
    c = 50 + dx * 6
    paint(p, HELMET, shell)
    # A raised brow in profile; the back has a vertical power coupler.
    if dy < REAR_FACING_Y:
        paint(p, POWER_COUPLER, shell)
        paint(p, COUPLER_LIGHT, accent)
    else:
        visor(p, shell, accent, dx, c)
    # Ear modules, fins and other kit distinguish roles at gameplay zoom.
    near = 19 if dx >= 0 else 80
    paint(p, EARPIECE, accent, x=near)
    if feature in TEMPLE_MODULES:
        paint(p, TEMPLE_MODULES[feature], accent, x=near)
    elif feature == "lens":
        for x in (c - 12, c + 12):
            paint(p, LENS, accent, x=x)
    else:
        paint(p, HELMET_TRIM.get(feature, ROBOT), accent)
    exposed_face(p, face, dx, dy)
    if fire and dy >= 0:
        p.line([(c + dx * 4, 83), (c + dx * 9, 80)], ORANGE, 4)


SUIT_BASE = (
    Oval((12, 84, 90, 99), "#0e182faa"),
    Panel((39, 0, 61, 23), DARK, 3),
    Stroke(((41, 6), (57, 5)), SLATE, 4),
)
TORSO = (
    Polygon(
        ((23, 17), (37, 8), (65, 8), (79, 21), (72, 55), (63, 68), (37, 68), (27, 52)),
        STEEL,
        INK,
    ),
    Polygon(
        ((27, 20), (38, 12), (62, 12), (73, 22), (67, 37), (52, 45), (33, 37)),
        SLATE,
        INK,
    ),
    Polygon(((34, 20), (43, 16), (61, 16), (68, 23), (50, 29)), LIT),
)
CHEST = (
    Stroke(((33, 34), (50, 42), (70, 33)), TEAL, 5),
    Rectangle((49, 44, 56, 50), GOLD),
)
SHOULDER = (
    Panel((-11, 18, 11, 36), SLATE, 5),
    Stroke(((-7, 25), (6, 22)), TEAL, 4),
)
BELT = (
    Rectangle((34, 53, 66, 59), INK),
    Rectangle((46, 53, 55, 59), LIT),
)


BACKPACK = (
    Panel((35, 21, 66, 52), DARK, 5),
    *(Stroke(((x, 29), (x, 42)), SLATE, 4) for x in (39, 48, 57)),
    Stroke(((42, 22), (58, 22)), TEAL, 3),
)
KNEE = (Panel((-7, 65, 6, 79), SLATE, 3),)
GLOVE = (Panel((-3, 45, 7, 55), DARK, 3),)
STRIDE = (0, 0, 0, -1, 0, 1, 0, 0, 0)


def leg(p, side, dx, step):
    x = 50 + side * (16 if abs(dx) < 0.8 else 11) + step * 7
    y = 88 + step * 6
    hip = (50 + side * 13, 57)
    p.line([hip, (x - 1, 73), (x + dx * 5, y)], INK, 19)
    p.line([hip, (x - 2, 73), (x + dx * 4, y - 1)], STEEL, 13)
    paint(p, KNEE, x=x, y=step * 4)
    p.plate(x - 10 + dx * 3, y - 5, x + 10 + dx * 4, y + 6, DARK, 4)
    p.line([(x - 6 + dx * 3, y + 1), (x + 3 + dx * 4, y + 1)], LIT, 3)


def arm(p, side, dx, step, armed):
    x = 50 + side * 28
    shift = step * 5
    shoulder = (x, 27)
    hand = (x + side * (4 if armed else 8) + dx * 3, 52 + shift)
    wrist = (x + side * 4 + dx * 3, 50 + shift)
    p.line([shoulder, (x + side * 7, 40), hand], INK, 16)
    p.line([shoulder, (x + side * 6, 40), wrist], STEEL, 10)
    paint(p, SHOULDER, x=x)
    paint(p, GLOVE, x=x + side * 4, y=shift)


def body(p, direction, state, armed):
    dx, dy = FACING[direction]
    stride = STRIDE[state]
    paint(p, SUIT_BASE)
    for side in (-1, 1):
        leg(p, side, dx, side * stride)
    paint(p, TORSO)
    paint(p, BACKPACK if dy < REAR_FACING_Y else CHEST)
    for side in (-1, 1):
        arm(p, side, dx, side * stride, armed)
    paint(p, BELT)


# These contours use the equipment's local longitudinal and transverse axes.
BLADE = ((-19, -10), (9, -12), (43, -2), (16, 10), (-18, 11))
BLADE_EDGE = ((-15, 5), (34, -1))
BLADE_BANDS = ((-39, -18, 7, RUST), (-20, -15, 14, GOLD))
BLASTER = ((-27, -13), (-12, -23), (14, -17), (24, -9), (22, 10), (-24, 14))
BLASTER_EDGE = ((-19, -13), (-6, -17), (13, -13))
BLASTER_LIGHT = ((-15, 0), (8, 0))
BLASTER_BASE = (-43, -21, 8, DARK)
BLASTER_BANDS = ((20, 39, 6, SLATE), (34, 42, 10, DARK))
FLASH = ((40, -4), (42, 4))


def weapon(p, direction, state, blade):
    dx, dy = FACING[direction]
    if state == 0 and not blade and abs(dx) > 0.4:
        dy -= 0.6
    length = (dx * dx + dy * dy) ** 0.5
    dx, dy = dx / length, dy / length

    def path(points):
        return [(50 + dx * t - dy * v, 50 + dy * t + dx * v) for t, v in points]

    def strip(a, b, r, color):
        p.poly(path(((a, -r), (b, -r), (b, r), (a, r))), color, INK)

    if blade:
        p.poly(path(BLADE), ICE, INK)
        p.line(path(BLADE_EDGE), TEAL, 6)
        for band in BLADE_BANDS:
            strip(*band)
    else:
        strip(*BLASTER_BASE)
        p.poly(path(BLASTER), STEEL, INK)
        p.line(path(BLASTER_EDGE), LIT, 5)
        p.line(path(BLASTER_LIGHT), TEAL, 6)
        for band in BLASTER_BANDS:
            strip(*band)
        if state == 1:
            p.line(path(FLASH), GOLD, 5)


FALLEN_SUIT = (
    Panel((30, -13, 70, 8), STEEL, 7),
    Stroke(((35, -6), (62, -9)), TEAL, 4),
)
FALLEN_HELMET = (
    Oval((38, -27, 61, -5), SLATE, INK),
    Stroke(((43, -16), (56, -17)), TEAL, 4),
)
IMPACT = tuple(
    Stroke(((16 + i * 26, -23 - i * 3), (18 + i * 26, -26 - i * 3)), GOLD, 3)
    for i in range(3)
)


def death(p, frame):
    angle = frame / 8
    y = 30 + angle * 47
    for x, s in [(38, -1), (62, 1)]:
        arm_path = [(x, y), (x + s * (8 + angle * 9), y + 18 - angle * 9)]
        p.line(arm_path, INK, 14)
        p.line(arm_path, SLATE, 8)
    paint(p, FALLEN_SUIT, y=y)
    paint(p, FALLEN_HELMET, x=angle * 20, y=y)
    paint(p, IMPACT, y=y)
