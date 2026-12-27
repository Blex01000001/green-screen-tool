# Running the tool from another program

`interface.json` in the tool's folder gives the version of this interface and
the command, relative to that folder. Add these arguments:

    --events (--character=NAME | --new-character=NAME) --output=FILE.webm [options] VIDEO

- `--character` uses the size and place remembered for NAME.
- `--new-character` measures them first and remembers them once the video is finished.
  - `--measure=FILE` measures this video instead of VIDEO.
  - `--replace` allows a NAME that is known already.

In place of a video, a `.json` file (UTF-8) can name PNG files with a green
background, in the order they are shown:

    {"rate": 24, "pictures": ["C:\\wave\\0001.png", "C:\\wave\\0002.png"]}

`rate` is a whole number of pictures per second. `"pictures": true` in
`interface.json` tells that this version of the tool can do that.

The program writes one JSON object per line to stdout, in ASCII:

| event | fields |
| --- | --- |
| `progress` | `stage` (`measure` or `convert`), `frame`, `total` (a guess, or null) |
| `done` | `output`, `frames` |
| `warning` | `text`, for the person |
| `finished` | everything worked, exit code 0 |
| `problem` | `text`, for the person |
| `unknown-character` | `known`, the names that can be used |
| `known-character` | NAME exists and `--replace` was not given |

The last three end the run with exit code 1. To cancel, end the process.
