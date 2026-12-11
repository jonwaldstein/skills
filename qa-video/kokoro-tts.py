"""
Speak text into WAV files with Kokoro, an open-source voice model that runs on this machine.

    python kokoro-tts.py <voice> <out.wav> <text>    one clip
    python kokoro-tts.py --serve                     one JSON request per stdin line:
                                                     {"voice": "af_heart", "out": "a.wav", "text": "..."}
                                                     answers each with a line "ok" or "error <message>"

The server loads the model once, so each clip after the first takes about half a second.
Voices: af_heart, af_bella, am_michael, bf_emma and others listed in the Kokoro model card.
"""
import json
import sys
import warnings

warnings.filterwarnings("ignore")

import numpy as np
import soundfile as sf
from kokoro import KPipeline

pipelines = {}


def speak(voice, out, text):
    lang = voice[0]
    if lang not in pipelines:
        pipelines[lang] = KPipeline(lang_code=lang, repo_id="hexgrad/Kokoro-82M")
    chunks = [audio for _, _, audio in pipelines[lang](text, voice=voice)]
    sf.write(out, np.concatenate(chunks), 24000)


if sys.argv[1:2] == ["--serve"]:
    for line in sys.stdin:
        try:
            request = json.loads(line)
            speak(request["voice"], request["out"], request["text"])
            print("ok", flush=True)
        except Exception as error:
            print(f"error {error}".replace("\n", " "), flush=True)
else:
    speak(sys.argv[1], sys.argv[2], sys.argv[3])
