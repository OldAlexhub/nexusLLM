"""Pinned SearXNG under Waitress, loopback only, lifecycle owned by Nexus LLM."""
import json
import os
import sys
import threading
from pathlib import Path
root = Path(__file__).resolve().parent
def parent_watch():
    sys.stdin.buffer.read(1)
    os._exit(0)
threading.Thread(target=parent_watch, daemon=True).start()
os.environ['SEARXNG_SETTINGS_PATH'] = str(root / 'settings.yml')
from searx.webapp import app
from waitress.server import create_server
server = create_server(app, host='127.0.0.1', port=0, threads=4, connection_limit=32,
                       channel_timeout=30, max_request_body_size=16384)
print(json.dumps({'ready': True, 'port': int(server.effective_port)}), flush=True)
server.run()
