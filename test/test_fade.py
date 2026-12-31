"""Tests that a thing keeps its colours while it fades in over the green screen."""

import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "app"))
import fade
import keyer

GREEN = np.array([0, 240, 0], np.float32)
RED = np.array([180, 30, 40], np.float32)
WHITE = np.array([240, 235, 230], np.float32)
SIZE = 160


def picture(share, left):
    """A red box that is there by this share, and a white figure in front of it."""
    frame = np.broadcast_to(GREEN, (SIZE, SIZE, 3)).copy()
    frame[40:140, 30:130] += share * (RED - GREEN)
    frame[20:120, left : left + 30] = WHITE
    return frame.round().astype(np.uint8)


def cut_out(frame):
    return keyer.cut_out(frame, GREEN, (0, 0, SIZE, SIZE), (SIZE, SIZE))[0]


class FadeTest(unittest.TestCase):
    def setUp(self):
        fading = [picture(n / 12, 50 + n) for n in range(1, 12)]
        solid = [picture(1, 62 + n) for n in range(6)]
        self.thing = fade.find(picture(0, 50), fading, solid, GREEN)

    def finished(self, share, left):
        frame, shares = fade.without(picture(share, left), self.thing)
        return fade.put_behind(cut_out(frame), cut_out(self.thing.solid), shares).astype(int)

    def test_colours_and_opacity(self):
        for n in (3, 6, 9):
            with self.subTest(n=n):
                result = self.finished(n / 12, 50 + n)
                for row, column in ((130, 40), (60, 120), (100, 36)):
                    np.testing.assert_allclose(result[row, column, :3], RED, atol=12)
                    self.assertAlmostEqual(result[row, column, 3] / 255, n / 12, delta=0.05)

    def test_character_stays_solid(self):
        result = self.finished(0.5, 56)
        np.testing.assert_allclose(result[80, 71], [*WHITE, 255], atol=8)
        np.testing.assert_allclose(result[28, 71], [*WHITE, 255], atol=8)

    def test_no_green_is_left(self):
        for n in (3, 6, 9):
            result = self.finished(n / 12, 50 + n)
            green = result[..., 1] - result[..., :3][..., ::2].max(-1)
            self.assertLess((green * result[..., 3] / 255).max(), 12)

    def test_background_stays_clear(self):
        result = self.finished(0.5, 56)
        self.assertEqual(result[:15, :, 3].max(), 0)
        self.assertEqual(result[:, :25, 3].max(), 0)

    def test_nothing_appears(self):
        frames = [picture(0, 50) for _ in range(5)]
        self.assertIsNone(fade.find(frames[0], frames[1:3], frames[3:], GREEN))


if __name__ == "__main__":
    unittest.main()
