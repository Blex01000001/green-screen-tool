"""Cuts a character out of a green-screen frame. Works on numpy arrays only."""

from typing import NamedTuple

import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt as edt
from scipy.ndimage import gaussian_filter, label, maximum_filter

# Where generators such as Kling print their watermark, as shares of the frame: x0, y0, x1, y1.
WATERMARKS = ((0.0, 0.0, 0.09, 0.13), (0.78, 0.89, 1.0, 1.0))


class Look(NamedTuple):
    """What a person can adjust. Lengths are in pixels."""

    # how far the outline moves inwards
    shrink: float = 0
    # how far the outline is blurred
    feather: float = 0
    # in percent: pixels that are character by less than this become clear
    clear: float = 10
    # in percent: pixels that are background by less than this become solid
    solid: float = 5
    # how deep below the outline the colours are freed from green
    despill: float = 4.5
    # whether what stands in the watermark corners is removed
    watermarks: bool = True


# The smallest and the largest value of each number.
LIMITS = {"shrink": (0, 10), "feather": (0, 5), "clear": (0, 45), "solid": (0, 30), "despill": (0, 8)}
DEFAULT_LOOK = Look()


class Patch(NamedTuple):
    """An area that is covered with a colour before the background is removed."""

    # whether it is the ellipse that fits into the box, and not the box itself
    is_ellipse: bool
    # the box, as shares of the whole frame: x, y, width, height
    box: tuple
    # None for the colour of the background, which removes the area
    color: tuple | None = None
    # the first and the last frame of each part of the video, counted from 1, or None for all of it
    spans: tuple | None = None

    def is_on(self, number):
        return self.spans is None or any(first <= number <= last for first, last in self.spans)


def background_of(frame):
    """The colour along the edges of the frame, and how evenly green it is (0 to 1)."""
    b = max(4, min(frame.shape[:2]) // 50)
    rim = np.concatenate(
        [frame[:b].reshape(-1, 3), frame[:, :b].reshape(-1, 3), frame[:, -b:].reshape(-1, 3)]
    ).astype(np.float32)
    color = np.median(rim, 0)
    share = float((np.abs(rim - color).max(-1) < 30).mean())
    return color, share


def covered(frame, patches, number, background):
    """The frame with the patches that are used at this number, the last one on top."""
    result = frame
    for patch in patches:
        if not patch.is_on(number):
            continue
        h, w = frame.shape[:2]
        x0, y0 = patch.box[0] * w, patch.box[1] * h
        x1, y1 = x0 + patch.box[2] * w, y0 + patch.box[3] * h
        left, top = max(0, int(x0)), max(0, int(y0))
        right, bottom = min(w, int(np.ceil(x1))), min(h, int(np.ceil(y1)))
        if left >= right or top >= bottom:
            continue
        across = np.arange(left, right, dtype=np.float32)
        down = np.arange(top, bottom, dtype=np.float32)[:, None]
        if patch.is_ellipse:
            # about how far each pixel is inside the outline
            rx, ry = max((x1 - x0) / 2, 0.5), max((y1 - y0) / 2, 0.5)
            dx, dy = across + 0.5 - (x0 + x1) / 2, down + 0.5 - (y0 + y1) / 2
            near = np.hypot(dx / rx, dy / ry)
            slope = np.maximum(np.hypot(dx / rx**2, dy / ry**2), 1e-6)
            share = np.clip(0.5 - near * (near - 1) / slope, 0, 1)
        else:
            # how much of each pixel is inside
            share = np.clip(np.minimum(across + 1, x1) - np.maximum(across, x0), 0, 1) * np.clip(
                np.minimum(down + 1, y1) - np.maximum(down, y0), 0, 1
            )
        if result is frame:
            result = frame.copy()
        area = result[top:bottom, left:right]
        color = np.asarray(background if patch.color is None else patch.color, np.float32)
        area[:] = (area + (color - area) * share[..., None]).round().astype(np.uint8)
    return result


def greenness(color):
    return float(color[1] - max(color[0], color[2]))


def coverage(pixels, background, smooth=False, look=DEFAULT_LOOK):
    """How much of each pixel is character: the raw value, and the one to use.

    The video's colour is half resolution, which leaves small steps in the outline. Shrinking
    the picture hides them. When it is not shrunk, smooth takes them out instead.
    """
    d = pixels[..., 1] - np.maximum(pixels[..., 0], pixels[..., 2])
    raw = 1 - np.clip(d / greenness(background), 0, 1)
    low, high = look.clear / 100, 1 - look.solid / 100
    if smooth:
        low, high = low + 0.10, high - 0.10
        return raw, np.clip((gaussian_filter(raw, 0.8) - low) / (high - low), 0, 1)
    return raw, np.clip((raw - low) / (high - low), 0, 1)


def without_watermarks(alpha):
    """Clears what stands in the watermark corners, unless it is part of the character."""
    h, w = alpha.shape
    zones = [
        np.s_[int(y0 * h) : int(np.ceil(y1 * h)), int(x0 * w) : int(np.ceil(x1 * w))]
        for x0, y0, x1, y1 in WATERMARKS
    ]
    if not any((alpha[z] > 0).any() for z in zones):
        return alpha
    pieces, _ = label(alpha > 0.1)
    sizes = np.bincount(pieces.ravel())
    sizes[0] = 0
    if len(sizes) < 2:
        return alpha
    character = pieces == sizes.argmax()
    alpha = alpha.copy()
    for z in zones:
        # next to the character itself, its soft edge has to stay
        if not character[z].any():
            alpha[z] = 0
        else:
            alpha[z][(pieces[z] > 0) & ~character[z]] = 0
    return alpha


def bounds(frame, background):
    """The box around the character in the whole frame, or None when nothing is there."""
    _, alpha = coverage(frame.astype(np.float32), background)
    alpha = without_watermarks(alpha)
    pieces, count = label(alpha > 0.5)
    if count == 0:
        return None
    sizes = np.bincount(pieces.ravel())
    sizes[0] = 0
    if sizes.max() < alpha.size * 0.002:
        return None
    # specks of compression noise do not count
    ys, xs = np.where(np.isin(pieces, np.where(sizes >= max(40, sizes.max() * 0.002))[0]))
    return int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1


def shrunk(alpha, distance):
    """Moves the outline inwards by this many pixels, just as far on slopes as on straight lines.

    The smallest value of a square around each pixel would take 1.4 times as much from slopes.
    """
    while distance > 0:
        step = min(distance, 1)
        distance -= step
        slope = step * 0.5**0.5
        # nothing is taken away where the picture itself cuts the character off
        wide = np.pad(alpha, 1, mode="edge")
        alpha = alpha.copy()
        for dy, dx in ((0, step), (step, 0), (slope, slope), (slope, -slope)):
            for sign in (1, -1):
                np.minimum(alpha, moved(wide, dy * sign, dx * sign), out=alpha)
    return alpha


def moved(wide, dy, dx):
    """The picture without its border of one pixel, read this far beside each pixel (up to 1)."""
    h, w = wide.shape[0] - 2, wide.shape[1] - 2
    y, x = (1 if dy >= 0 else -1), (1 if dx >= 0 else -1)
    dy, dx = np.float32(abs(dy)), np.float32(abs(dx))
    part = lambda row, column: wide[1 + row : 1 + row + h, 1 + column : 1 + column + w]
    here = part(0, 0) if dx == 0 else part(0, 0) * (1 - dx) + part(0, x) * dx
    if dy == 0:
        return here
    there = part(y, 0) if dx == 0 else part(y, 0) * (1 - dx) + part(y, x) * dx
    return here * (1 - dy) + there * dy


def cut_out(frame, background, crop, size, look=DEFAULT_LOOK):
    """Returns the RGBA picture, the crop sides it touches, and the share of see-through inside."""
    x, y, w, h = crop
    raw, a = coverage(frame.astype(np.float32), background, smooth=size[0] > 0.8 * w, look=look)
    if look.watermarks:
        a = without_watermarks(a)
    raw, a = (v[y : y + h, x : x + w] for v in (raw, a))
    pixels = frame[y : y + h, x : x + w].astype(np.float32)

    # take the green out of half-covered pixels
    f = (pixels - (1 - raw[..., None]) * background) / np.maximum(raw[..., None], 0.1)
    f = np.clip(f, 0, 255)
    f[..., 1] = np.minimum(f[..., 1], np.maximum(f[..., 0], f[..., 2]))

    # The video's colour is half resolution, so green bleeds about 3 px inwards:
    # that deep, keep the brightness and take the hue from just inside the outline.
    dist = edt(a > 0.5)
    core = dist >= look.despill
    far = edt(~core) if core.any() else np.full(a.shape, np.inf)
    # Thin parts, such as strands of hair, have no such inside. Away from the thick parts
    # their hue comes from their own middle line, or they would turn the colour of a neighbour.
    middle = (dist >= 2.8) & (raw > 0.9) & (dist == maximum_filter(dist, 5)) & (far > 8)
    source = core | middle
    if source.any():
        near, i = edt(~source, return_indices=True)
        # single pixels of a middle line may still hold some green, so it is averaged along the line
        weight = gaussian_filter(middle.astype(np.float32), 5)
        line = np.stack(
            [gaussian_filter(f[..., n] * middle, 5) / np.maximum(weight, 1e-6) for n in range(3)], -1
        )
        c = np.where(core[..., None], f, line)[i[0], i[1]]
        weights = np.array([0.35, 0.3, 0.35], np.float32)
        # at most twice as bright, or a nearly black outline would turn into a vivid colour
        ratio = np.minimum((f @ weights) / np.maximum(c @ weights, 1), 2)
        hue = np.clip(c * ratio[..., None], 0, 255)
        mix = np.clip((look.despill - dist) / 1.5, 0, 1) * np.clip((60 - near) / 10, 0, 1)
        f = f + (hue - f) * mix[..., None]

    touches = sides(a, crop, frame.shape)
    # see-through pixels well inside the outline: the character itself is greenish there
    inside = edt(a > 0.05) >= 8
    faint = float((inside & (a < 0.85)).sum() / max(1, inside.sum()))

    if not (a >= 0.35).any():
        return np.zeros((size[1], size[0], 4), np.uint8), touches, 0.0
    # nearly clear pixels take the colour of the nearest solid one
    i = edt(a < 0.35, return_distances=False, return_indices=True)
    f = f[i[0], i[1]]
    shrink = lambda v: np.asarray(Image.fromarray(v.astype(np.float32)).resize(size, Image.LANCZOS))
    premultiplied = np.stack([shrink(f[..., n] * a) for n in range(3)], -1)
    al = np.clip(shrink(a), 0, 1).copy()
    al[al < 0.02] = 0
    rgb = np.clip(premultiplied / np.maximum(al[..., None], 0.02), 0, 255)
    if look.shrink:
        al = shrunk(al, look.shrink)
    # Clear pixels take a colour that stays visible. Any other one, such as that of an outline
    # that was just taken away, would come back through the half resolution colour of the video.
    if (al >= 0.1).any():
        i = edt(al < 0.1, return_distances=False, return_indices=True)
        rgb = rgb[i[0], i[1]]
    if look.feather:
        al = gaussian_filter(al, look.feather, mode="nearest")
        al[al < 0.02] = 0
    return np.dstack([rgb, al * 255]).round().astype(np.uint8), touches, faint


def sides(a, crop, shape):
    """Which edges of the crop the character reaches, so that something may be cut off."""
    solid = a > 0.5
    return tuple(
        name
        for name, line in (
            ("左", solid[:, 0]),
            ("右", solid[:, -1]),
            ("上", solid[0]),
            ("下", solid[-1]),
        )
        if line.sum() >= 3
    )
