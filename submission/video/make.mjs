// Builds the demo video from real screens of the app: each screen sits in a window on a dark
// canvas, the view moves between the parts being talked about, and captions sit below it.
// usage: node make.mjs   (run from this folder; needs ffmpeg on PATH, and Chrome for the cards)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const FPS = 30;
const [W, H] = [1920, 1080];
const WIN = { x: 80, y: 36, w: 1760, h: 903 }; // same shape as the 1528x784 screens
const SRC = { w: 1528, h: 784 };
const UP = 3; // screens are enlarged before the view moves, so slow moves do not shimmer
const FADE = 0.35;
const OUT = 'build';
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
fs.mkdirSync(OUT, { recursive: true });

// A local copy keeps the font path free of a drive colon, which ffmpeg's filter syntax treats as a separator.
if (!fs.existsSync(`${OUT}/caption.ttf`)) fs.copyFileSync('C:/Windows/Fonts/seguisb.ttf', `${OUT}/caption.ttf`);

const ffmpeg = (args) => execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', ...args], { stdio: 'inherit' });

function renderCard(name) {
  const out = path.resolve(OUT, `card-${name}.png`);
  execFileSync(CHROME, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
    `--user-data-dir=${path.resolve(OUT, 'chrome-profile')}`,
    `--window-size=${W},${H}`, '--force-device-scale-factor=1',
    `--screenshot=${out}`, `file:///${path.resolve('cards', `${name}.html`).replace(/\\/g, '/')}`,
  ], { stdio: 'ignore' });
  return out;
}

/** An ffmpeg expression that eases one value through keyframes [[seconds, value], ...]. */
function eased(points) {
  const T = `(on/${FPS})`;
  let expr = String(points[points.length - 1][1]);
  for (let i = points.length - 2; i >= 0; i -= 1) {
    const [ta, va] = points[i];
    const [tb, vb] = points[i + 1];
    const e = `((${T}-${ta})/${tb - ta})`;
    const between = va === vb ? String(va) : `(${va}+(${vb - va})*${e}*${e}*(3-2*${e}))`;
    expr = `if(lt(${T},${tb}),${between},${expr})`;
  }
  return `if(lt(${T},${points[0][0]}),${points[0][1]},${expr})`;
}

function wrap(text, width = 78) {
  const lines = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    if (line && `${line} ${word}`.length > width) {
      lines.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function captionFilters(captions, index, seconds) {
  const size = 36;
  const gap = 50;
  const filters = [];
  captions.forEach((caption, n) => {
    const lines = wrap(caption.text);
    const top = WIN.y + WIN.h + (H - WIN.y - WIN.h - lines.length * gap) / 2 + 4;
    lines.forEach((line, row) => {
      const file = `${OUT}/caption-${index}-${n}-${row}.txt`;
      fs.writeFileSync(file, line);
      const window = `enable='between(t,${caption.from ?? 0},${caption.to ?? seconds})'`;
      filters.push(`drawtext=fontfile=${OUT}/caption.ttf:textfile=${file}:expansion=none:fontsize=${size}:fontcolor=0xF4F5F7:x=(w-text_w)/2:y=${Math.round(top + row * gap)}:${window}`);
    });
  });
  return filters;
}

function buildShot(shot, index) {
  const out = `${OUT}/part-${String(index).padStart(2, '0')}.mp4`;
  const d = shot.seconds;
  const captions = captionFilters(shot.captions || [], index, d);
  let graph;
  let input;
  if (shot.card) {
    input = renderCard(shot.card);
    graph = [`[0:v]scale=${W}:${H},setsar=1`, ...captions, 'format=yuv420p[v]'].join(',');
  } else {
    input = `raw/${shot.screen}.jpg`;
    const keys = shot.view;
    const zoom = eased(keys.map(([t, z]) => [t, z]));
    const cx = eased(keys.map(([t, , x]) => [t, x]));
    const cy = eased(keys.map(([t, , , y]) => [t, y]));
    const boxes = (shot.boxes || []).map(({ rect: [x, y, w, h], from = 0, to = d, cover }) =>
      `drawbox=x=${x * UP}:y=${y * UP}:w=${w * UP}:h=${h * UP}:color=${cover ? 'white' : '0x8270DB@0.95'}:t=${cover ? 'fill' : 4 * UP}:enable='between(t,${from},${to})'`
    );
    const window = [
      // rgb first: a box drawn straight onto the JPEG's colours comes out grey where the page is white
      `[0:v]scale=${SRC.w * UP}:${SRC.h * UP}:flags=lanczos,format=rgb24`,
      ...boxes,
      `zoompan=z='${zoom}':x='max(0,min((${cx})*iw-iw/zoom/2,iw-iw/zoom))':y='max(0,min((${cy})*ih-ih/zoom/2,ih-ih/zoom))':d=1:s=${WIN.w}x${WIN.h}:fps=${FPS}`,
      'setsar=1[win]',
    ].join(',');
    const canvas = `color=c=0x0F1B2D:s=${W}x${H}:r=${FPS}:d=${d}[bg]`;
    const frame = [`[bg][win]overlay=${WIN.x}:${WIN.y}:shortest=1`, `drawbox=x=${WIN.x - 1}:y=${WIN.y - 1}:w=${WIN.w + 2}:h=${WIN.h + 2}:color=white@0.12:t=1`, ...captions, 'format=yuv420p[v]'].join(',');
    graph = `${window};${canvas};${frame}`;
  }
  ffmpeg(['-loop', '1', '-framerate', String(FPS), '-t', String(d), '-i', input, '-filter_complex', graph, '-map', '[v]', '-an', '-c:v', 'libx264', '-preset', 'medium', '-crf', '16', '-r', String(FPS), '-t', String(d), out]);
  console.log('built', out);
  return out;
}

// The small row of app icons under the Rovo chat box is not ours to show.
const CHAT_ICONS = { rect: [1198, 716, 80, 28], cover: true };

const shots = [
  { card: 'cover', seconds: 4.5 },
  { card: 'problem', seconds: 9 },
  {
    screen: 'setup-created', seconds: 7,
    view: [[0, 1, 0.5, 0.5], [1.4, 1, 0.5, 0.5], [2.8, 1.5, 0.5, 0.64]],
    captions: [{ text: 'Install, pick a space, and one click loads a sample: eight decisions, an epic and six work items.' }],
  },
  {
    screen: 'item-plain', seconds: 6,
    view: [[0, 1.25, 0.33, 0.3], [6, 1.4, 0.33, 0.3]],
    captions: [{ text: 'Someone opens a new work item: move checkout session state into a NoSQL document store.' }],
  },
  {
    screen: 'item-comment', seconds: 10.5,
    view: [[0, 1, 0.5, 0.5], [1, 1, 0.5, 0.5], [2.4, 1.65, 0.33, 0.78], [5.2, 1.65, 0.33, 0.78], [6.6, 1.75, 0.81, 0.7]],
    boxes: [{ rect: [82, 572, 846, 128], from: 2.4, to: 5.2 }],
    captions: [
      { text: 'Seconds later Precedent has left one comment: this may go against a recorded decision.', to: 5.4 },
      { text: 'The panel shows the decision, why it was made, and the words that tripped it. A plain rule raised this flag, not a model.', from: 5.4 },
    ],
  },
  {
    screen: 'agent-thinking', seconds: 3.5,
    view: [[0, 1.75, 0.74, 0.42]],
    boxes: [CHAT_ICONS],
    captions: [{ text: 'A watch term is a hint, not proof. Check with Precedent hands both texts to the Rovo agent.' }],
  },
  {
    screen: 'agent-confirm', seconds: 7,
    view: [[0, 1.75, 0.74, 0.42]],
    boxes: [CHAT_ICONS, { rect: [1204, 262, 150, 26], from: 2.3 }],
    captions: [
      { text: 'A watch term is a hint, not proof. Check with Precedent hands both texts to the Rovo agent.', to: 2.3 },
      { text: 'It reads the work item and the decision, and proposes a verdict to log: conflicts.', from: 2.3 },
    ],
  },
  {
    screen: 'item-conflict', seconds: 9.5,
    view: [[0, 1.6, 0.7, 0.66], [5.6, 1.6, 0.7, 0.66], [7.2, 1, 0.5, 0.5]],
    boxes: [CHAT_ICONS, { rect: [746, 452, 342, 312], from: 0.8, to: 5.6 }],
    captions: [
      { text: "Confirmed. The conflict is logged on the work item, with the agent's reasoning.", to: 5 },
      { text: 'Two ways out are offered: change the work, or change the decision.', from: 5 },
    ],
  },
  {
    screen: 'cache-flagged', seconds: 6.5,
    view: [[0, 1.2, 0.35, 0.3], [1.5, 1.2, 0.35, 0.3], [3, 1.75, 0.81, 0.7]],
    captions: [{ text: 'Next: cache delivery estimates in a key-value store. Same watch term, so the same flag.' }],
  },
  {
    screen: 'cache-cleared', seconds: 8,
    view: [[0, 1.6, 0.7, 0.5]],
    boxes: [CHAT_ICONS],
    captions: [{ text: 'But this is only a cache, and the decision allows caches. The agent says it complies, and the flag clears.' }],
  },
  {
    screen: 'inherited', seconds: 11,
    view: [[0, 1, 0.5, 0.5], [1, 1, 0.5, 0.5], [2.3, 1.6, 0.32, 0.48], [5, 1.6, 0.32, 0.48], [6.4, 1.8, 0.81, 0.72]],
    boxes: [{ rect: [32, 424, 905, 62], from: 2.3, to: 5 }, { rect: [1002, 452, 478, 168], from: 6.4 }],
    captions: [
      { text: 'This work item has no decision of its own. It sits under the checkout epic and is blocked by the session store item.', to: 5.2 },
      { text: 'So it inherits: two decisions from its parent, one from its blocker. The relationships are read from the Teamwork Graph.', from: 5.2 },
    ],
  },
  {
    screen: 'inbox', seconds: 5.5,
    view: [[0, 1.3, 0.5, 0.42]],
    captions: [{ text: 'Decisions made in comment threads are caught, and wait in an inbox for a person to confirm.' }],
  },
  {
    screen: 'editor', seconds: 5,
    view: [[0, 1.3, 0.5, 0.6]],
    captions: [{ text: 'The record starts from the comment. A person sets the scope and the watch terms.' }],
  },
  {
    screen: 'recorded', seconds: 4.5,
    view: [[0, 1.3, 0.5, 0.5]],
    captions: [{ text: 'Now it is a decision, attached to the work it came from.' }],
  },
  {
    screen: 'plan', seconds: 6,
    view: [[0, 1.3, 0.5, 0.58]],
    captions: [{ text: 'Check a plan before there is a ticket: send customer emails to a US-hosted analytics tool.' }],
  },
  {
    screen: 'plan-agent', seconds: 8,
    view: [[0, 1.3, 0.5, 0.55], [1, 1.3, 0.5, 0.55], [2.4, 1.7, 0.74, 0.47]],
    boxes: [CHAT_ICONS],
    captions: [{ text: 'The agent names the decision that blocks it, why it was made, and what would comply.' }],
  },
  {
    card: 'mcp', seconds: 11,
    captions: [{ text: 'Coding agents ask the same question over MCP, and are told to stop before they build.' }],
  },
  {
    // Held on the top of the answer: the rest of the page is general help text, not ours.
    screen: 'search-overview', seconds: 10,
    view: [[0, 2, 0.39, 0.4], [10, 2.1, 0.39, 0.39]],
    captions: [{ text: 'Every decision is also written into the Teamwork Graph. Ask Rovo where customer data may be stored, and it answers from two Precedent decisions.' }],
  },
  {
    screen: 'reach', seconds: 6.5,
    view: [[0, 1.35, 0.42, 0.62]],
    captions: [{ text: 'Each decision shows the work it governs and every check against it.' }],
  },
  {
    screen: 'lineage', seconds: 5,
    view: [[0, 1.5, 0.6, 0.6]],
    captions: [{ text: 'When a decision changes, the old one stays as history.' }],
  },
  {
    screen: 'insights', seconds: 7.5,
    view: [[0, 1.25, 0.5, 0.55]],
    captions: [{ text: 'Insights shows which decisions new work keeps colliding with. Those are unknown to the team, or no longer right.' }],
  },
  { card: 'end', seconds: 7 },
];

const parts = shots.map(buildShot);

// Cross-fade every part into the next, then add a silent track: some players treat a video with no audio as broken.
let chain = '';
let offset = 0;
let last = '[0:v]';
for (let i = 1; i < parts.length; i += 1) {
  offset += shots[i - 1].seconds - FADE;
  const label = i === parts.length - 1 ? '[v]' : `[x${i}]`;
  chain += `${last}[${i}:v]xfade=transition=fade:duration=${FADE}:offset=${offset.toFixed(3)}${label};`;
  last = label;
}
const output = 'precedent-demo.mp4';
ffmpeg([
  ...parts.flatMap((p) => ['-i', p]),
  '-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000',
  '-filter_complex', chain.replace(/;$/, ''),
  '-map', '[v]', '-map', `${parts.length}:a`,
  '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-r', String(FPS),
  '-c:a', 'aac', '-shortest', '-movflags', '+faststart', output,
]);
console.log('done', output, `${(offset + shots[shots.length - 1].seconds).toFixed(1)}s`);
