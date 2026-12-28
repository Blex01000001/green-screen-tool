# Running the tool from another program

`interface.json` in the tool's folder gives the version of this interface and
the command, relative to that folder. Add these arguments:

    --events (--character=NAME | --new-character=NAME) --output=FILE.webm [options] VIDEO

- `--character` uses the size and place remembered for NAME.
- `--new-character` measures them first and remembers them once the video is finished.
  - `--measure=FILE` measures this video instead of VIDEO.
  - `--replace` allows a NAME that is known already.
- `--adjust` waits for settings before converting. See below.
- `--language` is the language of every `text` for the person: `zh-Hant`, which is the usual
  one, or `en`. `"languages"` in `interface.json` lists them, and a version without that list
  does not take this option.

In place of a video, a `.json` file (UTF-8) can name PNG files with a green
background, in the order they are shown:

    {"rate": 24, "pictures": ["C:\\wave\\0001.png", "C:\\wave\\0002.png"]}

`rate` is a whole number of pictures per second. `"pictures": true` in
`interface.json` tells that this version of the tool can do that.

## Updating

`"update"` in `interface.json` is the command that updates the tool from GitHub. It writes one
line, such as `{"event": "updated"}`, and ends after some seconds at most, also without a
connection. The other events are `none`, `offline`, `in-use`, `trial`, `needs-all`, `git` and
`failed`, and the tool can be used after each of them. Do not start the tool before the command
has ended, and read `interface.json` again afterwards.

## What the program tells

The program writes one JSON object per line to stdout, in ASCII:

| event | fields |
| --- | --- |
| `progress` | `stage` (`measure` or `convert`), `frame`, `total` (a guess, or null) |
| `adjust` | `total`, the number of frames, and `crop` and `background` (see [Covering areas](#covering-areas)): the tool now waits for requests |
| `preview` | `frame`: the picture that was asked for is written |
| `followed` | `points`, `target`, `large` (see [Clearing spots](#clearing-spots)) |
| `done` | `output`, `frames` |
| `warning` | `text`, for the person |
| `finished` | everything worked, exit code 0 |
| `problem` | `text`, for the person |
| `unknown-character` | `known`, the names that can be used |
| `known-character` | NAME exists and `--replace` was not given |

The last three of these end the run with exit code 1. To cancel, end the process.

## Adjusting the result

With `--adjust`, which `"adjust": true` in `interface.json` announces, the tool sends
`adjust` before it converts. It then reads one JSON object per line (UTF-8) from stdin:

    {"preview": 12, "settings": {"shrink": 1}, "output": "C:\\work\\preview.png"}
    {"convert": {"shrink": 1}}

The first one writes frame 12, counted from 1, as it would be in the finished video,
to a PNG file with transparency. It can be sent any number of times. The second one
starts the conversion. Closing stdin before that ends the run.

Single frames can have settings of their own, which `"frames": true` in
`interface.json` announces. They replace those in `convert` completely:

    {"convert": {"shrink": 1}, "frames": [{"frame": 12, "settings": {"shrink": 2}}]}

| setting | meaning | from | to | usual |
| --- | --- | --- | --- | --- |
| `shrink` | pixels that the outline moves inwards | 0 | 10 | 0 |
| `feather` | pixels that the outline is blurred | 0 | 5 | 0 |
| `clear` | percent: what is character by less than this becomes clear | 0 | 45 | 10 |
| `solid` | percent: what is background by less than this becomes solid | 0 | 30 | 5 |
| `despill` | pixels below the outline whose colours are freed from green | 0 | 8 | 4.5 |
| `watermarks` | whether the watermark corners are cleared | | | true |

Pixels are those of the finished video, except for `despill`, which counts those of
the original. A missing setting has its usual value.

## Covering areas

Areas at a fixed place can be covered with a colour before the background is removed,
which `"patches": true` in `interface.json` announces. Both requests take them, and later
ones cover earlier ones:

    {"preview": 12, "settings": {}, "patches": [...], "output": "C:\\work\\preview.png"}
    {"convert": {}, "patches": [
      {"shape": "rectangle", "x": 0.1, "y": 0.4, "width": 0.2, "height": 0.1},
      {"shape": "ellipse", "x": 0.5, "y": 0.5, "width": 0.05, "height": 0.05,
       "color": [240, 180, 190], "frames": [[1, 12], [30, 40]]}]}

- The box is given in shares of the whole frame, from its top left corner.
- Without `color`, or with null, the area gets the colour of the background, so it
  becomes clear.
- `frames` lists the first and last frames of the parts that it is used for. Without it,
  or with null, it is used for all frames.

To let a person choose an area, `"original": true` in a `preview` request writes the
frame with its background, at the same size and place as the finished one. `adjust` tells
in `crop` which part of the whole frame that is, as shares `[x, y, width, height]`, and in
`background` the colour `[red, green, blue]`.

With `--new-character`, unless `--measure` names another file, a character is measured
again without what was covered. The finished video can then be cropped more closely than
the previews.

## Clearing spots

A small area of one colour that moves, such as a white speck between an arm and the body,
can be cleared with a patch of its own kind, which `"spots": true` in `interface.json` and
in `adjust` announces. A click on it is enough, because the tool can look for it in the
frames before and after:

    {"follow": 96, "x": 0.43, "y": 0.52, "tolerance": 70}

`x` and `y` are shares of the whole frame, and `tolerance` tells how far each channel of a
pixel may be from the colour at that place, or from `target` when that is given. With
`"single": true`, no other frame is searched. The tool answers with `followed`:

- `points` has a place inside the spot, `[frame, x, y]`, for each frame where it was found.
  The search ends where the spot disappears or joins a larger area.
- `target` is the colour that was looked for.
- `large` tells that the area is more than 1% of the frame, so nothing was looked for.

The answer goes into the patch as it is, and points can be left out or added:

    {"shape": "spot", "target": [247, 252, 242], "tolerance": 70, "color": null,
     "points": [[95, 0.4302, 0.5181], [96, 0.4302, 0.5181]]}

In each of these frames, the connected area of that colour around the point is covered,
and one pixel around it.

## Painting by hand

What cannot be told apart by its colour can be painted over, frame by frame. This is a
patch as well, and `"brush": true` in `interface.json` and in `adjust` announces it:

    {"shape": "brush", "color": null, "strokes": [
      {"frame": 96, "size": 0.012, "erase": false, "points": [[0.43, 0.51], [0.44, 0.53]]}]}

Each stroke is a line with round ends through its points, or a dot when there is only one,
and is used for its own frame only. `size` is the width of the line as a share of the
width of the frame. With `"erase": true`, a stroke takes away what the strokes before it
in the same patch cover, so the picture shows again.

## Reading what was measured

`characters.json` in the tool's folder holds the known characters (UTF-8, perhaps with a
byte order mark). Until the tool measures one, it is missing, and
`app/first-characters.json` is used if that is there.

    [{"name": "Puppy", "source": [1024, 1024], "crop": [40, 30, 950, 980]}]

- `source` is the width and height of the video that was measured.
- `crop` is the part `[x, y, width, height]` of it that finished videos show, in pixels.

`combine-video.bat` never crops. With this, a program can show its transparent videos at
the same size and place as those that were cropped. Only read these files: the tool
writes them.
