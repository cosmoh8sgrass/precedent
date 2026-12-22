"""Cuts the demo video from screen recordings of the app running in Jira.

Each clip is a recording plus a log of what was pressed, where and when. This draws the pointer
from that log, moves the view towards what is being talked about, and sets a caption under it.

The cut itself is in cut.py. Narration is optional: voice/<clip or card>.mp3.

usage: py -3 edit.py            every scene, then join them
       py -3 edit.py 3 5        only those scenes, then join them with the ones already made
       py -3 edit.py --still 3 2.5   one frame, 2.5 s into scene 3
"""
import bisect, json, math, pathlib, subprocess, sys
from concurrent.futures import ProcessPoolExecutor
from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = pathlib.Path(__file__).parent
RAW, OUT, VOICE = HERE / 'raw', HERE / 'build', HERE / 'voice'
FILM = HERE / 'precedent-demo.mp4'
FPS, W, H = 30, 1920, 1080
WX, WY, WW, WH = 128, 30, 1664, 936          # where the recording sits on the canvas
FONT = 'C:/Windows/Fonts/seguisb.ttf'
FADE = 0.3
LEAD, TAIL = 0.45, 0.6                       # silence before and after a spoken line; a scene can set its own 'lead'


def ease(k):
    k = min(1, max(0, k))
    return 4 * k ** 3 if k < .5 else 1 - (-2 * k + 2) ** 3 / 2


def canvas():
    im = Image.new('RGB', (W, H), '#171030')
    glow = Image.new('L', (W // 8, H // 8), 0)
    ImageDraw.Draw(glow).ellipse((90, -60, 290, 70), fill=110)
    im.paste(Image.new('RGB', (W, H), '#5E4DB2'), mask=glow.filter(ImageFilter.GaussianBlur(28)).resize((W, H), Image.BICUBIC))
    shade = Image.new('L', (W, H), 0)
    ImageDraw.Draw(shade).rounded_rectangle((WX, WY + 14, WX + WW, WY + WH + 14), 18, fill=150)
    im.paste(Image.new('RGB', (W, H), '#07040F'), mask=shade.filter(ImageFilter.GaussianBlur(22)))
    return im


def window_mask():
    m = Image.new('L', (WW * 2, WH * 2), 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, WW * 2 - 1, WH * 2 - 1), 28, fill=255)
    return m.resize((WW, WH), Image.LANCZOS)


def pointer(size=34):
    s = size * 8 / 24
    im = Image.new('RGBA', (size * 8, size * 8), (0, 0, 0, 0))
    pts = [(4.5, 2.5), (4.5, 19), (8.8, 15.2), (11.6, 21.5), (14.4, 20.2), (11.7, 14.1), (17.4, 13.8)]
    pts = [(x * s, y * s) for x, y in pts]
    d = ImageDraw.Draw(im)
    d.line(pts + pts[:2], fill='white', width=int(2.6 * s), joint='curve')
    d.polygon(pts, fill='#111827')
    return im.resize((size, size), Image.LANCZOS), (4.5 * size / 24, 2.5 * size / 24)


def caption_layer(text):
    im = Image.new('RGBA', (W, H - WY - WH), (0, 0, 0, 0))
    if not text:
        return im
    d, size = ImageDraw.Draw(im), 36
    f = ImageFont.truetype(FONT, size)
    while d.textlength(text, font=f) > WW and size > 26:
        size -= 1
        f = ImageFont.truetype(FONT, size)
    d.text((W / 2, im.height / 2 + 6), text, font=f, fill='#F4F1FF', anchor='mm')
    return im


class Clip:
    """A recording, its log, and the mapping from log time to pixels."""

    def __init__(self, name):
        self.name = name
        self.log = json.loads((RAW / f'{name}.json').read_text(encoding='utf-8-sig'))
        x, y, w, h = [int(round(v)) for v in self.log['crop'][:4]]
        self.crop = [x, y + 4, w, h - 4]              # the window's own border shows in the first rows
        self.moves = [(e['t'], e['x'], e['y']) for e in self.log['events'] if e['kind'] == 'move' and e['x'] is not None]
        self.clicks = [(e['t'], e['x'], e['y']) for e in self.log['events'] if e['kind'] == 'click' and e['x'] is not None]
        self.marks = {e['extra']: e['t'] for e in self.log['events'] if e['kind'] == 'mark'}

    def at(self, t):
        """A time given as seconds, a mark, or 'mark+1.5'."""
        if isinstance(t, (int, float)):
            return float(t)
        name, sign, off = t, 1, '0'
        for s in '+-':
            head, found, tail = t.rpartition(s)
            if found and head in self.marks:
                name, sign, off = head, 1 if s == '+' else -1, tail
        return self.marks[name] + sign * float(off)

    def pointer_at(self, t):
        x, y = self.crop[2] * .62, self.crop[3] * .72
        for i, (t0, mx, my) in enumerate(self.moves):
            if t < t0:
                break
            until = self.moves[i + 1][0] if i + 1 < len(self.moves) else 1e9
            travel = min(.75, max(.2, until - t0))
            k = ease((t - t0) / travel)
            x, y = x + (mx - x) * k, y + (my - y) * k
        return x, y

    def frames(self, a, b, speed):
        x, y, w, h = self.crop
        # The recorder writes a frame only when the page changes, so the last one is held.
        n = max(1, round((b - a) / speed * FPS))
        vf = (f"tpad=stop_mode=clone:stop_duration=600,fps=60:start_time=0,trim=start={a}:end={b + 1},"
              f"setpts=(PTS-STARTPTS)/{speed},fps={FPS},crop={w}:{h}:{x}:{y},scale=in_color_matrix=bt601:in_range=tv,format=rgb24")
        p = subprocess.Popen(['ffmpeg', '-v', 'error', '-i', str(RAW / f'{self.name}.mkv'), '-vf', vf, '-frames:v', str(n), '-f', 'rawvideo', '-'], stdout=subprocess.PIPE)
        size = w * h * 3
        for i in range(n):
            buf = p.stdout.read(size)
            if len(buf) < size:
                break
            yield a + i / FPS * speed, Image.frombuffer('RGB', (w, h), buf, 'raw', 'RGB', 0, 1)
        p.kill()


def view_at(views, t, cw, ch):
    """views: [(time, centre x, centre y, zoom)], positions as fractions of the page."""
    cur = views[0]
    for v in views[1:]:
        if t < v[0]:
            break
        k = ease((t - v[0]) / 1.1)
        cur = (v[0], *[cur[i] + (v[i] - cur[i]) * k for i in (1, 2, 3)])
    _, cx, cy, z = cur
    w, h = cw / z, cw / z * WH / WW
    if h > ch:
        h, w = ch, ch * WW / WH
    x = min(max(cx * cw - w / 2, 0), cw - w)
    y = min(max(cy * ch - h / 2, 0), ch - h)
    return x, y, w, h


def paint(base, mask, arrow, clip, t, frame, views):
    x, y, w, h = view_at(views, t, *frame.size)
    shot = frame.resize((WW, WH), Image.BICUBIC if w < WW * 1.05 else Image.LANCZOS, box=(x, y, x + w, y + h))
    s = WW / w
    over = ImageDraw.Draw(shot, 'RGBA')
    for ct, cx, cy in clip.clicks:
        k = (t - ct) / .5
        if 0 <= k < 1:
            r = (12 + 30 * k) * s
            px, py = (cx - x) * s, (cy - y) * s
            over.ellipse((px - r, py - r, px + r, py + r), outline=(130, 112, 219, int(255 * (1 - k))), fill=(130, 112, 219, int(70 * (1 - k))), width=4)
    px, py = clip.pointer_at(t)
    img, (hx, hy) = arrow
    shot.paste(img, (round((px - x) * s - hx), round((py - y) * s - hy)), img)
    im = base.copy()
    im.paste(shot, (WX, WY), mask)
    return im


def name(scene):
    return scene.get('clip') or scene['card']


def seconds(path):
    return float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', str(path)], capture_output=True, text=True, check=True).stdout)


def spoken(scene):
    line = VOICE / f'{name(scene)}.mp3'
    return scene.get('lead', LEAD) + seconds(line) + TAIL if line.exists() else 0


def with_caption(im, caps, t, speed):
    i = bisect.bisect_right([c[0] for c in caps], t) - 1
    if i >= 0:
        cap, k = caps[i][1], min(1, (t - caps[i][0]) / speed / .35)
        if k < 1:
            cap = Image.blend(Image.new('RGBA', cap.size, (0, 0, 0, 0)), cap, max(0, k))
        im.paste(cap, (0, WY + WH), cap)
    return im


def scene_frames(scene):
    base, mask, arrow = canvas(), window_mask(), pointer()
    n = 0
    if 'card' in scene:
        layers = [Image.open(OUT / f"{scene['card']}-{i}.png").convert('RGB') for i in range(scene['steps'])]
        caps = [(at, caption_layer(text)) for at, text in scene.get('captions', [])]
        for i in range(round(max(scene['hold'], spoken(scene)) * FPS)):
            at = i / FPS / scene['pace']
            k = min(int(at), len(layers) - 1)
            im = layers[k].copy()
            if k:
                im = Image.blend(layers[k - 1], im, ease((at - k) * scene['pace'] / .5))
            yield with_caption(im, caps, i / FPS, 1)
        return
    clip = Clip(scene['clip'])
    views = [(clip.at(v[0]), *v[1:]) for v in scene['views']]
    caps = [(clip.at(c[0]), caption_layer(c[1])) for c in scene['captions']]
    last = None
    for a, b, speed in scene['cut']:
        for t, frame in clip.frames(clip.at(a), clip.at(b), speed):
            im = paint(base, mask, arrow, clip, t, frame, views)
            with_caption(im, caps, t, speed)
            last = im
            n += 1
            yield im
    for _ in range(max(round(scene.get('hold', 0) * FPS), round(spoken(scene) * FPS) - n)):
        yield last


def render(job):
    i, scene = job
    out = OUT / f'scene-{i:02}.mp4'
    p = subprocess.Popen(['ffmpeg', '-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-',
                          '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
                          '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '15', '-threads', '4', str(out)], stdin=subprocess.PIPE)
    n = 0
    for im in scene_frames(scene):
        p.stdin.write(im.tobytes())
        n += 1
    p.stdin.close()
    p.wait()
    return i, n / FPS


def stamp(t):
    return f'{int(t // 3600):02}:{int(t // 60 % 60):02}:{int(t % 60):02},{int(t % 1 * 1000):03}'


def join(scenes):
    parts = [OUT / f'scene-{i:02}.mp4' for i in range(len(scenes))]
    lengths = [seconds(p) for p in parts]
    starts, at = [], 0
    for n in lengths:
        starts.append(at)
        at += n - FADE
    total = at + FADE
    chain, last = [], '0:v'
    for i in range(1, len(parts)):
        chain.append(f'[{last}][{i}:v]xfade=transition=fade:duration={FADE}:offset={starts[i]:.3f}[v{i}]')
        last = f'v{i}'
    chain.append(f'[{last}]fade=t=in:d=0.4,fade=t=out:st={total - .6:.3f}:d=0.6,format=yuv420p[video]')
    lines = [(i, VOICE / f'{name(s)}.mp3') for i, s in enumerate(scenes) if (VOICE / f'{name(s)}.mp3').exists()]
    args = [a for p in parts + [f for _, f in lines] for a in ('-i', str(p))]
    if lines:
        for k, (i, _) in enumerate(lines):
            chain.append(f'[{len(parts) + k}:a]aresample=48000,adelay={round((starts[i] + scenes[i].get('lead', LEAD)) * 1000)}:all=1[a{k}]')
        chain.append(''.join(f'[a{k}]' for k in range(len(lines))) + f'amix=inputs={len(lines)}:normalize=0,loudnorm=I=-15:TP=-1.5,apad=whole_dur={total:.3f}[audio]')
    else:
        chain.append(f'anullsrc=r=48000:cl=stereo,atrim=duration={total:.3f}[audio]')
    subprocess.run(['ffmpeg', '-y', '-v', 'error', *args, '-filter_complex', ';'.join(chain), '-map', '[video]', '-map', '[audio]', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18',
                    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-t', f'{total:.3f}', '-movflags', '+faststart', str(FILM)], check=True)
    said = [(starts[i] + s.get('lead', LEAD), starts[i] + lengths[i] - FADE, s['say']) for i, s in enumerate(scenes) if s.get('say')]
    FILM.with_suffix('.srt').write_text('\n'.join(f'{n}\n{stamp(a)} --> {stamp(b)}\n{text}\n' for n, (a, b, text) in enumerate(said, 1)), encoding='utf-8')
    print(f'{FILM.name}: {int(total // 60)}:{total % 60:04.1f}' + ('' if lines else ', no narration yet'))


def main():
    from cut import SCENES
    OUT.mkdir(exist_ok=True)
    args = sys.argv[1:]
    if args[:1] == ['--still']:
        scene, at = SCENES[int(args[1])], float(args[2])
        for k, im in enumerate(scene_frames(scene)):
            if k >= at * FPS:
                break
        im.save(OUT / 'still.png')
        return
    want = [int(a) for a in args if a.isdigit()] or range(len(SCENES))
    with ProcessPoolExecutor(3) as pool:
        for i, secs in pool.map(render, [(i, SCENES[i]) for i in want]):
            print(f"scene {i}: {secs:.1f}s  {name(SCENES[i])}", flush=True)
    join(SCENES)


if __name__ == '__main__':
    main()
