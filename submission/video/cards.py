"""Renders the title cards, one picture per step, so the edit can bring lines in one at a time."""
import pathlib, subprocess, sys
HERE = pathlib.Path(__file__).parent
CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
for card in sys.argv[1:] or ['problem:2', 'agents:2', 'cover:2', 'coder:4', 'end:3']:
    name, steps = card.split(':')
    for step in range(int(steps)):
        out = HERE / 'build' / f'{name}-{step}.png'
        subprocess.run([CHROME, '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', f"--user-data-dir={HERE / 'build' / 'chrome-profile'}",
                        '--window-size=1920,1080', '--force-device-scale-factor=1', f'--screenshot={out}', f"{(HERE / 'cards' / f'{name}.html').as_uri()}?step={step}"],
                       check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=60)
