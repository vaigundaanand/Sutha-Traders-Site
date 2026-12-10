#!/bin/zsh
cd -- "${0:A:h}" || exit 1

exec python3 - <<'PY'
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from subprocess import run

address = ('127.0.0.1', 8765)
url = 'http://127.0.0.1:8765/'

try:
    server = ThreadingHTTPServer(address, SimpleHTTPRequestHandler)
except OSError as error:
    raise SystemExit(f'Could not start the portal at {url} ({error}). Check whether it is already running.') from error

with server:
    print(f'Sutha Traders Painter Rewards is running at {url}', flush=True)
    print('Keep this window open while using the portal. Press Control-C to stop.', flush=True)
    run(['open', '-a', 'Google Chrome', url], check=False)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
PY
chmod +x 'Start Portal.command'
zsh -n 'Start Portal.command'