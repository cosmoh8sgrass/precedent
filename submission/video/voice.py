"""Records the narration in cut.py with ElevenLabs, one file per scene, into voice/.

usage: py -3 voice.py <file holding the API key> --voices      the voices the account can use
       py -3 voice.py <file holding the API key> <voice id>    only lines that changed since the last run
"""
import hashlib, json, pathlib, sys, urllib.error, urllib.request
from cut import SCENES
HERE = pathlib.Path(__file__).parent
API, MODEL = 'https://api.elevenlabs.io/v1', 'eleven_multilingual_v2'


def ask(path, key, body=None):
    req = urllib.request.Request(API + path, data=json.dumps(body).encode() if body else None, headers={'xi-api-key': key, 'Content-Type': 'application/json'})
    try:
        return urllib.request.urlopen(req, timeout=90).read()
    except urllib.error.HTTPError as e:
        sys.exit(f'{e.code} from ElevenLabs: {e.read().decode()[:400]}')


def main():
    key, what = pathlib.Path(sys.argv[1]).read_text(encoding='utf-8').strip(), sys.argv[2]
    if what == '--voices':
        for v in json.loads(ask('/voices', key))['voices']:
            print(v['voice_id'], v['name'], '|', v.get('category'), '|', ', '.join(f'{k}: {x}' for k, x in (v.get('labels') or {}).items()))
        return
    out = HERE / 'voice'
    out.mkdir(exist_ok=True)
    done = out / 'lines.json'
    made = json.loads(done.read_text()) if done.exists() else {}
    lines = [(s.get('clip') or s['card'], s['say']) for s in SCENES if s.get('say')]
    spent = 0
    for i, (name, text) in enumerate(lines):
        mark = hashlib.sha256(f'{what}|{MODEL}|{text}'.encode()).hexdigest()
        if made.get(name) == mark and (out / f'{name}.mp3').exists():
            continue
        body = {'text': text, 'model_id': MODEL, 'voice_settings': {'stability': .5, 'similarity_boost': .75, 'style': .15, 'speed': 1.0}}
        # The lines around it keep the tone even from one scene to the next.
        if i:
            body['previous_text'] = lines[i - 1][1]
        if i + 1 < len(lines):
            body['next_text'] = lines[i + 1][1]
        (out / f'{name}.mp3').write_bytes(ask(f'/text-to-speech/{what}?output_format=mp3_44100_128', key, body))
        made[name] = mark
        done.write_text(json.dumps(made, indent=1))
        spent += len(text)
        print(f'{name}: {len(text)} characters', flush=True)
    print(f'{spent} characters in total')


main()
