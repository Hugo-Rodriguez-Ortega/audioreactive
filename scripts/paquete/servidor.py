#!/usr/bin/env python3
"""Servidor estático de Audio Reactive para el paquete distribuible.

Sirve la carpeta `app/` en 127.0.0.1 con las dos cabeceras de aislamiento
(COOP + COEP) que necesita WebAssembly para usar hilos. Sin dependencias.
Uso: python3 servidor.py <carpeta-app> [puerto]
"""
import http.server
import socket
import sys
import os

RAIZ = os.path.abspath(sys.argv[1])
PUERTO = int(sys.argv[2]) if len(sys.argv) > 2 else 5173


class Manejador(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        '.js': 'text/javascript',
        '.mjs': 'text/javascript',
        '.wasm': 'application/wasm',
        '.onnx': 'application/octet-stream',
        '.json': 'application/json',
        '.svg': 'image/svg+xml',
        '.woff2': 'font/woff2',
    }

    def __init__(self, *a, **k):
        super().__init__(*a, directory=RAIZ, **k)

    def end_headers(self):
        self.send_header('Cross-Origin-Opener-Policy', 'same-origin')
        self.send_header('Cross-Origin-Embedder-Policy', 'require-corp')
        self.send_header('Cross-Origin-Resource-Policy', 'same-origin')
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()

    def log_message(self, *a):
        pass


def ocupado(p):
    """Someone answers on either address Chrome may use for `localhost`."""
    for familia, direccion in ((socket.AF_INET, '127.0.0.1'), (socket.AF_INET6, '::1')):
        with socket.socket(familia) as s:
            s.settimeout(1)
            if s.connect_ex((direccion, p)) == 0:
                return True
    return False


# Never another port: Chrome keeps the projects per address, port included, so
# the app would open empty.
try:
    if ocupado(PUERTO):
        raise OSError
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', PUERTO), Manejador)
except OSError:
    sys.exit(f"""Audio Reactive needs port {PUERTO}, and another program is using it.
Your projects are safe: they are stored under that address.
- If Audio Reactive is already open in another Terminal window, use that one.
- If not, close the program using the port (or restart the Mac) and start again.""")
print(f'http://localhost:{PUERTO}', flush=True)
try:
    srv.serve_forever()
except KeyboardInterrupt:
    pass
