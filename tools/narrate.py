#!/usr/bin/env python3
"""Record the tour narration with the open Kokoro voice model (run by .github/workflows/narrate.yml).

  python3 tools/narrate.py MODEL.onnx VOICES.bin    writes src/static/narration/*.mp3 and index.json
"""
import json, pathlib, re, subprocess, sys, tempfile
import soundfile as sf
from kokoro_onnx import Kokoro

VOICE, SPEED = 'af_heart', 0.9
root = pathlib.Path(__file__).resolve().parent.parent
out = root / 'src' / 'static' / 'narration'
out.mkdir(parents=True, exist_ok=True)
kokoro = Kokoro(sys.argv[1], sys.argv[2])
index = {}
for name, text in json.loads((root / 'tools' / 'narration.json').read_text()).items():
    audio, rate = kokoro.create(text, voice=VOICE, speed=SPEED, lang='en-us')
    file = re.sub(r'[^a-z0-9]+', '-', name.lower()).strip('-') + '.mp3'
    with tempfile.NamedTemporaryFile(suffix='.wav') as wav:
        sf.write(wav.name, audio, rate)
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', wav.name, '-af', 'loudnorm=I=-18:TP=-2', '-ar', '44100', '-b:a', '96k', str(out / file)], check=True)
    index[name] = {'file': file, 'text': text}
    print(f'{len(audio) / rate:5.1f} s  {name}')
(out / 'index.json').write_text(json.dumps(index, indent=1) + '\n')
