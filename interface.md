# Running the tool from another program

`interface.json` in the tool's folder gives the version of this interface and
the command, relative to that folder. Add these arguments:

    --events (--character=NAME | --new-character=NAME) --output=FILE.webm [options] VIDEO

- `--character` uses the size and place remembered for NAME.
- `--new-character` measures them first and remembers them once the video is finished.
  - `--measure=FILE` measures this video instead of VIDEO.
  - `--replace` allows a NAME that is known already.
- `--adjust` waits for settings before converting. See below.

In place of a video, a `.json` file (UTF-8) can name PNG files with a green
background, in the order they are shown:

    {"rate": 24, "pictures": ["C:\\wave\\0001.png", "C:\\wave\\0002.png"]}

`rate` is a whole number of pictures per second. `"pictures": true` in
`interface.json` tells that this version of the tool can do that.

The program writes one JSON object per line to stdout, in ASCII:

| event | fields |
| --- | --- |
| `progress` | `stage` (`measure` or `convert`), `frame`, `total` (a guess, or null) |
| `adjust` | `total`, the number of frames: the tool now waits for requests |
| `preview` | `frame`: the picture that was asked for is written |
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
