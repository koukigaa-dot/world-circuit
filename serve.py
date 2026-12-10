"""Run the local game without external Python packages."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import os
import threading
import webbrowser


class GameHandler(SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/api/status":
            data = b'{"online":false,"mode":"solo"}'
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return
        if self.path == "/sounds/engine.wav" and not Path(self.translate_path(self.path)).is_file():
            self.send_response(204)
            self.end_headers()
            return
        super().do_GET()


def main():
    root = Path(__file__).resolve().parent
    handler = partial(GameHandler, directory=str(root))
    SimpleHTTPRequestHandler.extensions_map.update({
        ".js": "text/javascript",
        ".glb": "model/gltf-binary",
    })
    port = int(os.environ.get("WORLD_CIRCUIT_PORT", "8080"))
    with ThreadingHTTPServer(("127.0.0.1", port), handler) as server:
        url = f"http://127.0.0.1:{server.server_port}/"
        print(f"WORLD CIRCUIT: {url}\nStop: Ctrl+C", flush=True)
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    try:
        main()
    except OSError as error:
        raise SystemExit(f"Cannot start the local server: {error}")
