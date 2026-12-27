# green-screen-tool

Turns green-screen videos of a character into transparent WebM videos (VP9 with
alpha), entirely on the own computer. All actions of one character get the same
size and the same place for the feet.

It also joins folders of PNG files into one video, with or without a green screen.

Use it in one of three ways:

- With [desk-pet](https://github.com/Blex01000001/desk-pet), which runs it in the
  background for **新增角色…** and **新增動作…**, also with a folder of PNG files. See [interface.md](interface.md).
- On its own, by dropping videos on `remove-green.bat`. See [說明.txt](說明.txt).
- On its own, with `combine-video.bat`, which opens a page in the browser. It joins the chosen
  pictures of several folders into an MP4, or into a transparent WebM when removing the green
  screen is switched on.

## Files

| File | What it does |
| --- | --- |
| `app/keyer.py` | Cuts the character out of one frame |
| `app/main.py` | Reads and writes videos, measures characters, talks to a person or a program |
| `app/page.py` | Serves the page for joining folders, to this computer only, and makes its videos |
| `app/page/` | The page itself |
| `interface.json` | Tells desk-pet how to start the tool |

What was measured is kept in `characters.json`, which is made at the first new
character and is not part of this repository.

## Putting the Windows folder together

This repository holds the code only. The folder that people download also has:

| Path | Content |
| --- | --- |
| `app/python/` | Python 3.13.17 (the `tools` folder of the NuGet package `python`), with NumPy 2.5.5, SciPy 1.18.1 and Pillow 13.0.0 in `Lib/site-packages` |
| `app/ffmpeg.exe` | FFmpeg 9.0.2 from the PyPI package `imageio-ffmpeg` 0.8.2 (GPL v3 or later) |

To run the code with another Python, install the three packages and set
`KEYER_FFMPEG` to the path of an FFmpeg with libvpx and libx264.
