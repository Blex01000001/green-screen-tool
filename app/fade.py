"""Keeps the colours of a thing that fades in over the green screen.

While it is half see-through, its colours are mixed with green, and one picture alone cannot tell
half of a red from all of an olive. Once it is solid, its colours can be seen, so they are taken
from there, and each fading picture only has to tell how much of it is there. The thing has to
stay at its place meanwhile. Works on numpy arrays only.
"""

from typing import NamedTuple

import numpy as np
from scipy.ndimage import distance_transform_edt as edt
from scipy.ndimage import binary_closing, binary_opening, binary_dilation, binary_erosion, binary_propagation
from scipy.ndimage import gaussian_filter, maximum_filter, uniform_filter

import keyer

# At most this many pictures are compared to find the thing. More take longer and hardly help.
MAX_SOLID = 6
MAX_FADING = 12
MAX_FREED = 5
# This many fading pictures have to agree on a colour.
ENOUGH = 1.6
# How far a channel may be from what is expected, at least and at most. Generated and compressed
# pictures are never quite even, so it is measured in between.
MIN_NOISE, MAX_NOISE = 10, 30
# What differs from the background by less than this is background.
EMPTY = 24


class Thing(NamedTuple):
    """What fades in."""

    # the picture with the thing, but without the character in front of it, as whole numbers,
    # because it is sent to other processes with every picture
    solid: np.ndarray
    # where it can be told how much of it is there: nothing was in front of it before
    clear: np.ndarray
    noise: float
    background: np.ndarray


def share_of(frame, solid, background):
    """How far each pixel is on the way from the background to the solid thing, and how far off."""
    way = solid - background
    share = ((frame - background) * way).sum(-1) / np.maximum((way * way).sum(-1), 1)
    share = np.clip(share, 0, 1)
    return share, np.abs(frame - background - share[..., None] * way).max(-1)


def opacity(frame, solid, clear, background):
    """How much of the thing is there, for each pixel, because it may not appear evenly."""
    if not clear.any():
        return np.zeros(clear.shape, np.float32)
    share, off = share_of(frame, solid, background)
    good = clear & (off < MAX_NOISE)
    if good.sum() < 0.2 * clear.sum():
        good = clear
    usual = np.float32(np.median(share[good]))
    # A character that moved in front of it does not count.
    good &= np.abs(share - usual) < 0.45
    # Every fourth pixel is enough for something this smooth.
    small, weight = share[::4, ::4], good[::4, ::4].astype(np.float32)
    total, known = usual * 1e-3, np.float32(1e-3)
    for sigma, trust in ((2, 1.0), (10, 0.05), (40, 0.002)):
        total = total + trust * gaussian_filter(small * weight, sigma)
        known = known + trust * gaussian_filter(weight, sigma)
    h, w = clear.shape
    return np.clip(enlarged(total / known, h, w), 0, 1)


def enlarged(small, h, w):
    """Four times as large, without steps."""
    rows, columns = (np.minimum(np.arange(n, dtype=np.float32) / 4, m - 1) for n, m in zip((h, w), small.shape))
    top, left = rows.astype(int), columns.astype(int)
    bottom, right = np.minimum(top + 1, small.shape[0] - 1), np.minimum(left + 1, small.shape[1] - 1)
    down, across = (rows - top)[:, None], columns - left
    upper = small[top][:, left] * (1 - across) + small[top][:, right] * across
    lower = small[bottom][:, left] * (1 - across) + small[bottom][:, right] * across
    return (upper * (1 - down) + lower * down).astype(np.float32)


def some(items, most):
    """At most this many of them, evenly spread, with the first and the last one."""
    if len(items) <= most:
        return list(items)
    return [items[round(n * (len(items) - 1) / (most - 1))] for n in range(most)]


def find(before, fading, solid, background):
    """Finds the thing, or gives None when nothing appears.

    `before` is a picture without it, `fading` are pictures while it appears, in any order, and
    `solid` pictures where all of it is there.
    """
    before, background = before.astype(np.float32), background.astype(np.float32)
    solid = [frame.astype(np.float32) for frame in some(solid, MAX_SOLID)]
    fading = [frame.astype(np.float32) for frame in some(fading, MAX_FADING)]
    first = np.median(solid, 0)
    was_empty = np.abs(before - background).max(-1) < EMPTY
    appears = was_empty & (np.abs(first - background).max(-1) > 3 * EMPTY)
    # What moves is the character.
    steady = (np.max(solid, 0) - np.min(solid, 0)).max(-1) < 2 * EMPTY
    clear = binary_erosion(appears & steady, iterations=3)
    if clear.sum() < 1e-4 * clear.size:
        return None
    shares = [opacity(frame, first, clear, background) for frame in fading]
    off = [share_of(frame, first, background)[1][clear] for frame in fading]
    noise = float(np.clip(2 * np.percentile(np.concatenate(off), 80), MIN_NOISE, MAX_NOISE)) if off else MIN_NOISE

    # Beside the thing, nothing has to be found.
    rows, columns = (np.nonzero((np.abs(first - background).max(-1) > EMPTY).any(axis))[0] for axis in (1, 0))
    box = np.s_[rows[0] : rows[-1] + 1, columns[0] : columns[-1] + 1]
    solid, fading, shares = ([v[box] for v in values] for values in (solid, fading, shares))
    # nearly clear or nearly solid, too much fits
    weights = [np.clip(5 * np.minimum(share, 1 - share), 0.02, 1) for share in shares]
    # how well two colours agree, from 0 to 1
    agree = lambda one, other: np.clip(1.5 - np.abs(one - other).max(-1) / noise, 0, 1)

    # The character covers other parts of it in each picture. What fits the most fading pictures
    # is the thing, or the background beside it, because the character does not fade. What a
    # fading picture shows can be freed from green, but fits that picture itself in any case.
    choices = [(np.broadcast_to(background, solid[0].shape), None), *((frame, None) for frame in solid)]
    for n in some([n for n, share in enumerate(shares) if np.median(share[clear[box]]) > 0.35], MAX_FREED):
        freed = background + (fading[n] - background) / np.maximum(shares[n], 0.3)[..., None]
        choices.append((np.clip(freed, 0, 255), n))
    best = np.zeros(shares[0].shape if shares else clear[box].shape, np.float32)
    result = first[box].copy()
    for choice, own in choices:
        votes = sum(0.1 * agree(frame, choice) for frame in solid)
        for n, (frame, share, weight) in enumerate(zip(fading, shares, weights)):
            if n != own:
                votes += weight * agree(frame, background + share[..., None] * (choice - background))
        # single pixels would be chosen at random where several fit
        votes = uniform_filter(votes, 3)
        better = votes > best + 1e-3
        best[better] = votes[better]
        result[better] = choice[better]
    if fading:
        # Where the picture hardly changed instead, the character was in front of it.
        still = np.zeros(best.shape, np.float32)
        for other in some(fading, MAX_FREED):
            votes = sum(weight * agree(frame, other) for frame, weight in zip(fading, weights))
            still = np.maximum(still, uniform_filter(votes, 3))
        empty = np.abs(result - background).max(-1) < 1
        known = empty | ((best >= min(ENOUGH, 0.5 * len(fading))) & (best >= 0.75 * still))
        # The soft edge of the character does not count either. Any colour from beside it will do.
        known = binary_opening(known, iterations=2) & ~binary_dilation(binary_opening(~known), iterations=2)
        if known.any() and not known.all():
            result = filled(result, known)
    whole = np.broadcast_to(background, before.shape).copy()
    whole[box] = result
    return Thing(whole.round().astype(np.uint8), clear, noise, background)


def filled(picture, known):
    """Continues the known parts into the others, softly."""
    i = edt(~known, return_distances=False, return_indices=True)
    nearest = picture[i[0], i[1]]
    soft = np.stack([gaussian_filter(nearest[..., n], 6) for n in range(3)], -1)
    mix = np.clip(edt(~known) / 6, 0, 1)[..., None]
    return np.where(known[..., None], picture, nearest + (soft - nearest) * mix).astype(np.float32)


def without(frame, thing):
    """The picture as if the thing was not there, and how much of it is there for each pixel."""
    pixels, solid, background = frame.astype(np.float32), thing.solid.astype(np.float32), thing.background
    share = opacity(pixels, solid, thing.clear, background)
    behind = background + share[..., None] * (solid - background)
    off = np.abs(pixels - behind).max(-1)

    # Where green shines through, it tells how much is in front, as it does without the thing.
    green = lambda v: v[..., 1] - np.maximum(v[..., 0], v[..., 2])
    shining = green(behind)
    front = 1 - np.clip(green(pixels) / np.maximum(shining, 1), 0, 1)
    trust = np.clip((shining - 40) / 60, 0, 1)

    # Elsewhere, whatever does not look like the thing is in front of it.
    sure = off > 2 * thing.noise
    core = binary_propagation(sure, mask=off > thing.noise)
    core = binary_closing(core, iterations=3) | core
    inner = binary_erosion(core)
    # On the edge, a pixel lies between what is behind and the pixel beside it that differs most.
    near = maximum_filter(off, 5)
    other = np.where(inner, 1, np.clip(off / np.maximum(near, 2 * thing.noise), 0, 1))
    front = front * trust + other * (1 - trust)
    # What looks like the thing is the thing.
    front *= np.clip((off - 0.5 * thing.noise) / (0.5 * thing.noise), 0, 1) * binary_dilation(core, iterations=3)
    # Beside the thing, the picture stays as it is.
    beside = np.abs(behind - background).max(-1) < 3
    front = np.where(beside, 1, front)[..., None]
    result = np.where(beside[..., None], pixels, pixels + (1 - front) * (background - behind))
    return np.clip(result, 0, 255).round().astype(np.uint8), share


def put_behind(picture, thing, share):
    """The finished picture of the character with the finished thing behind it, both as RGBA."""
    front = picture[..., 3:].astype(np.float32) / 255
    back = (1 - front) * (thing[..., 3:].astype(np.float32) / 255) * share[..., None]
    alpha = front + back
    colors = (picture[..., :3] * front + thing[..., :3] * back) / np.maximum(alpha, 1e-3)
    # Clear pixels keep the colour of what they are next to.
    colors = np.where(alpha > 0, colors, picture[..., :3])
    return np.dstack([colors, alpha * 255]).round().clip(0, 255).astype(np.uint8)
