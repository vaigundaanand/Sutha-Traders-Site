"""Serve the Sutha Traders Painter Rewards portal on this computer and open it in Chrome.

Used by "Start Portal.bat" on Windows. Records live in the browser for the exact
address http://127.0.0.1:8765/, so always use this launcher and the same Chrome profile.
"""
import os
import subprocess
import sys
import webbrowser
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

HOST = '127.0.0.1'
PORT = 8765
HERE = os.path.dirname(os.path.abspath(__file__))


class PortalHandler(SimpleHTTPRequestHandler):
    # Windows can map .js/.mjs to the wrong type in the registry, and Chrome then
    # refuses to run the portal's scripts. These types are always set here.
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        '.html': 'text/html',
        '.css': 'text/css',
        '.js': 'text/javascript',
        '.mjs': 'text/javascript',
        '.json': 'application/json',
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.webp': 'image/webp',
        '.svg': 'image/svg+xml',
    }

    def log_message(self, format, *args):
        pass  # Keep the window quiet; it only needs to stay open.


def find_chrome():
    if os.name != 'nt':
        return None
    folders = [os.environ.get(name) for name in ('PROGRAMFILES', 'PROGRAMFILES(X86)', 'LOCALAPPDATA')]
    candidates = [os.path.join(folder, 'Google', 'Chrome', 'Application', 'chrome.exe') for folder in folders if folder]
    return next((path for path in candidates if os.path.isfile(path)), None)


def open_portal(url):
    chrome = find_chrome()
    if chrome:
        subprocess.Popen([chrome, url])
    else:
        print('Google Chrome was not found, so the default browser is opening instead.')
        print('For the shop records, always use the same browser and profile.')
        webbrowser.open(url)


def main(port=PORT, open_browser=True):
    if sys.version_info < (3, 7):
        sys.exit('Python 3.7 or newer is needed. Install the latest Python from https://www.python.org/downloads/')
    url = f'http://{HOST}:{port}/'
    try:
        server = ThreadingHTTPServer((HOST, port), partial(PortalHandler, directory=HERE))
    except OSError as error:
        sys.exit(f'Could not start the portal at {url} ({error}).\n'
                 'It may already be running in another window. Check the taskbar, or restart the computer.')
    with server:
        print(f'Sutha Traders Painter Rewards is running at {url}', flush=True)
        print('Keep this window open while using the portal. Close it, or press Ctrl+C, to stop.', flush=True)
        if open_browser:
            open_portal(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == '__main__':
    main()
