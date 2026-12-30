"""Local speech adapter. Only preinstalled server assets are used."""
import json
from pathlib import Path
import sys
import wave
import numpy as np
import onnxruntime as ort
from piper import PiperConfig, PiperVoice, SynthesisConfig
from piper.phonemize_espeak import EspeakPhonemizer


def kokoro(audio, root, text, options):
    session = ort.InferenceSession(str(root / "model_quantized.onnx"), options,
                                   providers=["CPUExecutionProvider"])
    styles = np.fromfile(root / "af_heart.bin", dtype="<f4").reshape(510, 256)
    with (root / "tokenizer.json").open(encoding="utf-8") as f:
        vocab = json.load(f)["model"]["vocab"]
    audio.setparams((1, 2, 24000, 0, "NONE", "not compressed"))
    for sentence in EspeakPhonemizer().phonemize("en-us", text):
        phones = "".join(ch for ch in sentence if ch in vocab).strip()
        while phones:
            # Split long clauses at words, leaving room for the two boundary tokens.
            end = len(phones)
            if end > 340:
                space = phones.rfind(" ", 100, 341)
                end = space if space > 0 else 340
            ids = [vocab[ch] for ch in phones[:end]]
            phones = phones[end:].lstrip()
            samples = session.run(None, {
                "input_ids": np.array([[0, *ids, 0]], dtype=np.int64),
                "style": styles[len(ids)-1:len(ids)],
                "speed": np.array([1.0], dtype=np.float32),
            })[0].reshape(-1)
            if not np.isfinite(samples).all() or not samples.size:
                raise ValueError("Invalid voice output")
            if audio.getnframes() + samples.size > 5_000_000:
                raise ValueError("Speech exceeds the download limit")
            audio.writeframes((np.clip(samples, -1, 1) * 32767).astype("<i2").tobytes())
    if not audio.getnframes():
        raise ValueError("No pronounceable speech")


request = json.loads(sys.stdin.read())
# The Windows job has a 25% CPU cap. Avoid a thread per physical core
# contending inside that cap, especially during short spoken replies.
options = ort.SessionOptions()
options.intra_op_num_threads = 4
with wave.open(request['output'], 'wb') as audio:
    if request.get('kokoro'):
        kokoro(audio, Path(request['kokoro']), request['text'], options)
    else:
        with open(request['model'] + '.json', encoding='utf-8') as config:
            voice = PiperVoice(
                config=PiperConfig.from_dict(json.load(config)),
                session=ort.InferenceSession(request['model'], sess_options=options,
                                             providers=['CPUExecutionProvider']),
            )
        voice.synthesize_wav(request['text'], audio, syn_config=SynthesisConfig())
    print(json.dumps({'ok': True, 'sampleRate': audio.getframerate()}))
