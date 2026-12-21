// Assembles the demo video from screen recordings and still cards, with captions burned in.
// usage: node build.mjs [shots.json]   (run from this folder; needs ffmpeg on PATH)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const plan = JSON.parse(fs.readFileSync(process.argv[2] || 'shots.json', 'utf8'));
const [W, H] = plan.size || [1920, 1080];
const FPS = plan.fps || 30;
const OUT = 'build';
fs.mkdirSync(OUT, { recursive: true });

// A local copy keeps the font path free of a drive colon, which ffmpeg's filter syntax treats as a separator.
if (!fs.existsSync(path.join(OUT, 'caption.ttf'))) fs.copyFileSync('C:/Windows/Fonts/seguisb.ttf', path.join(OUT, 'caption.ttf'));

function wrap(text, width = 58) {
  const lines = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    if (line && (line + ' ' + word).length > width) {
      lines.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) lines.push(line);
  return lines.join('\n');
}

function captionFilters(captions, index) {
  return captions.map((caption, n) => {
    const file = `${OUT}/caption-${index}-${n}.txt`;
    fs.writeFileSync(file, wrap(caption.text));
    const window = caption.to != null ? `:enable='between(t,${caption.at || 0},${caption.to})'` : '';
    return `drawtext=fontfile=${OUT}/caption.ttf:textfile=${file}:fontsize=${Math.round(H / 25)}:fontcolor=white:line_spacing=10:box=1:boxcolor=0x1C2B41@0.92:boxborderw=26:x=(w-text_w)/2:y=h-text_h-${Math.round(H / 11)}${window}`;
  });
}

const parts = [];
plan.items.forEach((item, index) => {
  const out = `${OUT}/part-${String(index).padStart(2, '0')}.mp4`;
  const fit = `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=0xF7F8F9,setsar=1`;
  const captions = item.captions || (item.caption ? [{ text: item.caption }] : []);
  let input;
  const filters = [];
  if (item.card) {
    input = ['-loop', '1', '-t', String(item.seconds || 4), '-i', item.card];
    filters.push(fit, `fps=${FPS}`);
    if (item.fade !== false) filters.push('fade=t=in:st=0:d=0.4');
  } else {
    input = [];
    if (item.from != null) input.push('-ss', String(item.from));
    if (item.to != null) input.push('-to', String(item.to));
    input.push('-i', item.clip);
    if (item.speed && item.speed !== 1) filters.push(`setpts=PTS/${item.speed}`);
    filters.push(`fps=${FPS}`, fit);
  }
  filters.push(...captionFilters(captions, index), 'format=yuv420p');
  execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', ...input, '-an', '-vf', filters.join(','), '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-r', String(FPS), out], { stdio: 'inherit' });
  parts.push(out);
  console.log('built', out);
});

fs.writeFileSync(`${OUT}/list.txt`, parts.map((p) => `file '${path.basename(p)}'`).join('\n'));
// A silent audio track: some players treat a video with no audio stream as broken.
execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', `${OUT}/list.txt`, '-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000', '-c:v', 'copy', '-c:a', 'aac', '-shortest', '-movflags', '+faststart', plan.output || 'precedent-demo.mp4'], { stdio: 'inherit' });
console.log('done', plan.output || 'precedent-demo.mp4');
