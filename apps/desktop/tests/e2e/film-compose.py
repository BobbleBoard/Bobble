"""
Lay a probe's compositor frames out as a constant 60 fps video with a timing bar.

    python3 film-compose.py <frames dir> <events.json> <out.mp4> [from_s to_s]

`from_s`/`to_s` cut a window of the run (seconds from its first frame).

The CDP screencast hands over a frame only when the page repaints, each with its
own swap time (epoch seconds). Holding each frame until the next one's time is
exactly what the screen showed, so the video is the run at its real speed, frame
for frame, at 60 fps. Under the app a bar says, from the page's own clock: when
Enter was pressed, a running count while nothing has arrived, then the measured
first-token time and whether the working circle ever showed.

Written for instant-reply-film.mjs (the user, 2026-11-29: "show me rendered video
of a headed run (60fps) that shows a response appearing instantly").
"""
import json
import subprocess
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

FPS = 60
BAR = 64


def font(size: int) -> ImageFont.FreeTypeFont:
    for f in ("/System/Library/Fonts/SFNS.ttf", "/System/Library/Fonts/Helvetica.ttc"):
        try:
            return ImageFont.truetype(f, size)
        except OSError:
            continue
    return ImageFont.load_default()


def main() -> None:
    frames_dir, events_path, out = Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3]
    frames = [json.loads(l) for l in (frames_dir / "frames.jsonl").read_text().splitlines() if l]
    frames.sort(key=lambda r: r["t"])
    ev = json.loads(events_path.read_text())
    turns = [t for t in ev.get("turns", []) if t.get("enter")]
    model = ev.get("model", "")
    rings = ev.get("probe", {}).get("ring", [])
    if not frames:
        raise SystemExit("no frames")

    first = Image.open(frames_dir / frames[0]["f"])
    w, h = first.size
    w -= w % 2
    hh = h + BAR
    hh -= hh % 2
    origin = frames[0]["t"]
    t0 = origin + (float(sys.argv[4]) * 1000 if len(sys.argv) > 5 else 0)
    t1 = (
        origin + float(sys.argv[5]) * 1000
        if len(sys.argv) > 5
        else max(frames[-1]["t"] + 600, ev.get("filmEnd", 0))
    )
    total = int((t1 - t0) / 1000 * FPS)

    big, small = font(24), font(19)
    ff = subprocess.Popen(
        [
            "ffmpeg", "-y", "-loglevel", "error",
            "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{w}x{hh}", "-r", str(FPS), "-i", "-",
            "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", "-preset", "medium",
            "-movflags", "+faststart", out,
        ],
        stdin=subprocess.PIPE,
    )
    assert ff.stdin is not None
    fi = 0
    cur_name, cur_img = None, None
    for k in range(total):
        t = t0 + k * 1000 / FPS
        while fi + 1 < len(frames) and frames[fi + 1]["t"] <= t:
            fi += 1
        name = frames[fi]["f"]
        if name != cur_name:
            cur_img = Image.open(frames_dir / name).convert("RGB")
            cur_name = name
        canvas = Image.new("RGB", (w, hh), (17, 17, 19))
        canvas.paste(cur_img.crop((0, 0, w, h)), (0, 0))
        d = ImageDraw.Draw(canvas)
        y = h + 10
        d.text((18, y), f"Bobble · {model} · real app, headed · {FPS} fps", font=small, fill=(150, 150, 158))
        d.text((18, y + 26), f"t = {(t - origin) / 1000:5.2f} s", font=small, fill=(110, 110, 118))
        # The turn in view: the latest Enter at or before this frame.
        turn = None
        for tr in turns:
            if tr["enter"] <= t:
                turn = tr
        if turn is not None:
            label = turn.get("label", "")
            since = t - turn["enter"]
            first_at = turn.get("firstAt")
            if first_at is None or t < first_at:
                text = f"{label}  ·  Enter pressed  +{since:4.0f} ms  ·  waiting for the first token"
                color = (226, 170, 60)
            else:
                # The SEND's own wait: Enter → its first token, and a second after.
                stop = first_at + 1000
                ring = sum(1 for r in rings if turn["enter"] <= r <= stop)
                circle = "working circle: never shown" if ring == 0 else f"working circle: {ring} frames"
                text = f"{label}  ·  Enter → first token {turn['ttftMs']} ms  ·  {circle}"
                color = (90, 200, 120)
            tw = d.textlength(text, font=big)
            d.text((w - tw - 18, y + 8), text, font=big, fill=color)
        ff.stdin.write(canvas.tobytes())
    ff.stdin.close()
    ff.wait()
    if ff.returncode != 0:
        raise SystemExit(f"ffmpeg failed ({ff.returncode})")
    print(f"{total} frames at {FPS} fps from {len(frames)} screencast frames → {out}")


if __name__ == "__main__":
    main()
