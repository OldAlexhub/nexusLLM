"""Trusted local Piper adapter. Models are preinstalled; no download or code generation."""
import json
import sys
import wave
from piper import PiperVoice, SynthesisConfig
request = json.loads(sys.stdin.read())
voice = PiperVoice.load(request['model'], use_cuda=False)
with wave.open(request['output'], 'wb') as audio:
    voice.synthesize_wav(request['text'], audio, syn_config=SynthesisConfig())
print(json.dumps({'ok': True, 'sampleRate': voice.config.sample_rate}))
