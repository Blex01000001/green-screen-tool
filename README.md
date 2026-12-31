# png-green-screen-tool

Turns green-screen videos of a character into transparent WebM videos (VP9 with
alpha), entirely on your own computer. All actions of one character get the same
size and the same place for the feet.

It also joins folders of PNG files into one video, with or without a green screen.

There are three ways to use it:

| | Takes | Makes | Settings |
| --- | --- | --- | --- |
| [desk-pet](#with-desk-pet) | A green-screen MP4 or folders of green-screen PNG files | A character or one of its actions | All, also for single frames, with a preview |
| [`remove-green.bat`](#remove-greenbat) | Green-screen videos | A transparent WebM for each | **Shrink edge** only |
| [`combine-video.bat`](#combine-videobat) | Folders of PNG files | One MP4 or transparent WebM | All, the same for every picture, with a preview |

## Download

**[Download the complete ZIP for Windows](https://github.com/Blex01000001/png-green-screen-tool/releases/latest)**,
extract it and double-click a BAT file. There is nothing to install. When it is opened for the
first time, and every time after that, the tool [updates itself](#updates) to the newest version,
so it does not matter when the ZIP is older than the code here. The folder comes with a guide in
English, [Guide.txt](Guide.txt), and in Chinese, [說明.txt](說明.txt).

**Code > Download ZIP** on GitHub does not run by itself: this repository holds the code only,
without Python and FFmpeg. See
[Putting the Windows folder together](#putting-the-windows-folder-together) for what is missing.

## Language

The tool speaks English and Traditional Chinese. It starts with the language of Windows:
Chinese on a Chinese one, English on all others. The list at the top right of the
[PNG Video Editor](#combine-videobat) changes it. What is being edited stays, and the choice
is remembered, also for `remove-green.bat`. Started by desk-pet, the tool uses the language
of desk-pet.

## Updates

Both BAT files first look for a new version on GitHub and replace the code of the tool with
that of the `main` branch. Git is not needed. Without a connection, the version that is there
opens after a few seconds.

- Characters, projects and the chosen language are never touched, and neither are Python and
  FFmpeg. When a new version needs others, the tool stays as it is, keeps working and asks for
  the complete ZIP.
- While the tool is in use, also by desk-pet, it is not updated.
- When something goes wrong halfway, the previous version is brought back.
- Changes that you made to the code yourself are replaced. A folder with a `.git` folder
  does not update itself.

## With desk-pet

[desk-pet](https://github.com/Blex01000001/desk-pet) runs the tool in the background
for **New character…** and **Add action…**, and asks for the folder of the tool the first time.
Its README describes the steps. Other programs can run the tool the same way: see
[interface.md](interface.md).

## remove-green.bat

1. Drop one or more videos of the same character on `remove-green.bat`.
2. Type the number of the character, or 0 for a new one.
3. Type how many pixels the outline should move inwards, or press Enter for none.

Each result is saved beside its video, so `walk.mp4` becomes `walk-transparent.webm`.
The original is not changed, and neither is an earlier result.

The first video of a new character should show it standing still: its size and the
place of its feet are measured there and used for all later videos.

## combine-video.bat

This opens the **PNG Video Editor**, a page in the browser. Keep the black window open
while using it. The pictures are sent only to this program, on the same computer.

The page is laid out like a video editor: tabs at the top, the settings of the open tab
on the right, the preview beside them and a timeline below. Only the first and the last
tab are always needed.

1. **Combine**: drop one or more folders on the page, or press **Add folders…**. Folders
   inside them are added as well. The pictures are sorted by the numbers in their names.
   For each folder, choose the first and the last picture and whether to use every
   picture or only one of every few. The slider of a folder goes through all its own
   pictures, and **Start here** and **End here** take the one in view as the first or the
   last (or press I and O).
2. **Patches**: cover unwanted things at a fixed place with a rectangle or an ellipse, in all
   pictures or in some.
3. **Background**: remove the green screen. **Clear spot** clears a small spot that it left, such as a
   white speck between an arm and the body: click it once, and it is found in the pictures
   around it, also when it moves. **Brush** paints over what a click does not catch, in the
   picture in view only, and **Restore brush** brings back what was painted by mistake. While the
   green screen is kept, these places get the color of the background instead.
   **+ Fading item** keeps the colors of something that [fades in or out](#items-that-fade-in).
4. **Export**: set the pictures per second, 24 unless you change it, and a file name. Press
   **Export video**. The browser saves the video in its download folder.

The timeline shows the folders and the covered areas. Click it to go to a picture, and
drag a folder to change the order. The mouse wheel moves the sliders and the timeline by
one picture. The preview starts to play when folders are added, and Space plays and stops.
Over the preview, the wheel makes the picture larger and dragging moves it. While a brush
is in use, the middle mouse button does.

Everything is saved while you work, in the folder `records` of the tool. **Projects…**
opens an earlier video again. The pictures are not copied, so keep their folders. Chrome
and Edge ask whether the page may read them again. When they cannot be found, or in
another browser, drop the folders on the page once more.

The finished video holds its project as well: drop it on the page to go on editing. The
project has the settings and the names of the folders and pictures, but no pictures.
Switch **Save the project in the video** off when others should not see the names.

**Remove green screen** is off at first, and the pictures are joined as they are into an MP4. Switch
it on to get a transparent WebM instead. The page says when it finds a green screen,
but never turns the switch itself. While it is on, every folder needs a green
background, and the preview shows the result whenever it is not playing, on a color of
your choice.

All pictures have to be the same size, which the video keeps. When the width or height
is odd, the last column or row of pixels is left out.

### Items that fade in

While an item slowly appears over the green screen, it is mixed with the green, so a red chair
looks olive. Once it is solid, its true colors can be seen. **+ Fading item** on the
**Background** tab takes them from there and only measures how much of the item is there in
each picture:

1. Go to the last picture before the item appears and press **+ Fading item**.
2. Go to the first picture where it is completely solid and press **Use this one** beside
   **First solid frame**.

Choose **Fades out** for an item that disappears. The item has to stay at its place while it
fades, must not be green, and needs some pictures where it is solid. Something that is always
see-through, such as a glass, has none, so this does not help there.

## Settings for removing the background

| Setting | What it does | Range | Usual |
| --- | --- | --- | --- |
| **Shrink edge** | Moves the outline inwards, which removes a rim of leftover pixels. Too much eats thin hair | 0 to 10 pixels | 0 |
| **Soften edge** | Blurs the outline, which hides jagged edges | 0 to 5 pixels | 0 |
| **Clear leftovers** | Clears faint spots and haze of the background | 0 to 45% | 10% |
| **Fill character** | Fills parts of the character that turned see-through | 0 to 30% | 5% |
| **Green edge depth** | How deep below the outline green is taken out of the colors | 0 to 8 pixels | 4.5 |
| Watermarks | Clears the top left and bottom right corners, where video generators put their mark, but keeps the character | on or off | on; off on the page |

Only desk-pet can give single frames settings of their own.

## What the videos need

- A plain green background. The tool stops when it finds another one.
- No bright green on the character, because it would turn see-through.
- For `remove-green.bat` and desk-pet, the same aspect ratio for all videos of one
  character. The empty space around it is cut off, and the longer side of the result is
  at most 1024 pixels. Smaller videos are not enlarged.

Look at the result before using it. The tool warns when the character has greenish
parts. Except on the page, it also warns when the character moves out of the area that
was measured, where it is cut off. It does not notice flaws in the video itself.

## Files

| File | What it does |
| --- | --- |
| `app/keyer.py` | Cuts the character out of one frame |
| `app/fade.py` | Keeps the colors of things that fade in or out |
| `app/main.py` | Reads and writes videos, measures characters, talks to a person or a program |
| `app/page.py` | Serves the page for joining folders, to this computer only, and makes its videos |
| `app/page/` | The page itself |
| `app/update.py` | Updates the tool from GitHub before it starts |
| `app/lock.py` | Tells an update whether the tool is in use |
| `app/texts.py`, `app/page/texts.js` | Everything that the tool and the page say, in both languages |
| `interface.json` | Tells desk-pet how to start the tool and what this version can do |
| `interface.md` | Describes how other programs run the tool |
| `remove-green.bat`, `combine-video.bat` | Start `app/main.py` and `app/page.py` |

What was measured is kept in `characters.json`, which is made at the first new
character, the projects of the page in `records/`, and the chosen language in
`settings.json`. None of them is part of this repository.

## Putting the Windows folder together

This repository holds the code only. The folder that people download also has:

| Path | Content |
| --- | --- |
| `app/python/` | Python 3.13.17 (the `tools` folder of the NuGet package `python`), with NumPy 2.5.5, SciPy 1.18.1 and Pillow 13.0.0 in `Lib/site-packages` |
| `app/ffmpeg.exe` | FFmpeg 9.0.2 from the PyPI package `imageio-ffmpeg` 0.8.2 (GPL v3 or later) |

Whoever changes one of these for a new version of the code raises `runtime` in
`interface.json` by one and writes the same number into `app/python/runtime.txt`, which is
missing for number 1. Folders with a lower number then ask for the complete folder instead of
updating.

A folder for trying out a pull request has its number in `app/trial.json`, such as
`{"pull": 12}`. It updates itself once that pull request is merged or closed.

`python -m unittest discover test` tests the updates and the items that fade in.

To run the code with another Python, install the three packages and set
`KEYER_FFMPEG` to the path of an FFmpeg with libvpx and libx264.
