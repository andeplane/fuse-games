"""Reusable layers for Cyberfuse's normalized sprite coordinates.

Keep the order in which details overlap explicit. Dynamic shapes can still be
painted directly with Ink between groups of layers.
"""

from dataclasses import dataclass

from ink import mix

Path = tuple[tuple[float, float], ...]
Box = tuple[float, float, float, float]


@dataclass(frozen=True)
class Tint:
    """Use the material supplied at draw time, optionally mixed with a fixed hue."""

    hue: str | None = None
    amount: float = 0


@dataclass(frozen=True)
class Placement:
    material: str | None
    x: float
    y: float
    side: int

    def color(self, fill):
        if not isinstance(fill, Tint):
            return fill
        if self.material is None:
            raise ValueError("Missing material for tinted layer")
        if fill.hue is None:
            return self.material
        return mix(self.material, fill.hue, fill.amount)

    def path(self, points):
        return [(self.x + self.side * x, self.y + y) for x, y in points]

    def box(self, bounds):
        left, top, right, bottom = bounds
        if self.side < 0:
            left, right = -right, -left
        return self.x + left, self.y + top, self.x + right, self.y + bottom


@dataclass(frozen=True)
class Polygon:
    points: Path
    fill: str | Tint
    outline: str | None = None

    def draw(self, p, at):
        p.poly(at.path(self.points), at.color(self.fill), self.outline)


@dataclass(frozen=True)
class Stroke:
    points: Path
    fill: str | Tint
    width: float

    def draw(self, p, at):
        p.line(at.path(self.points), at.color(self.fill), self.width)


@dataclass(frozen=True)
class Panel:
    bounds: Box
    fill: str | Tint
    cut: float

    def draw(self, p, at):
        p.plate(*at.box(self.bounds), at.color(self.fill), self.cut)


@dataclass(frozen=True)
class Oval:
    bounds: Box
    fill: str | Tint
    outline: str | None = None

    def draw(self, p, at):
        p.oval(*at.box(self.bounds), at.color(self.fill), self.outline)


@dataclass(frozen=True)
class Rectangle:
    bounds: Box
    fill: str | Tint

    def draw(self, p, at):
        p.rect(*at.box(self.bounds), at.color(self.fill))


def paint(p, layers, material=None, *, x=0, y=0, side=1):
    placement = Placement(material, x, y, side)
    for layer in layers:
        layer.draw(p, placement)
