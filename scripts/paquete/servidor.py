#!/usr/bin/env python3
"""Servidor estático de Audio Reactive para el paquete distribuible.

Sirve la carpeta `app/` en 127.0.0.1 con las dos cabeceras de aislamiento
(COOP + COEP) que necesita WebAssembly para usar hilos. Sin dependencias.
Uso: python3 servidor.py <carpeta-app> [puerto-inicial]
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


def libre(p):
    with socket.socket() as s:
        try:
            s.bind(('127.0.0.1', p))
            return True
        except OSError:
            return False


p = PUERTO
while not libre(p):
    p += 1
srv = http.server.ThreadingHTTPServer(('127.0.0.1', p), Manejador)
print(f'http://localhost:{p}', flush=True)
try:
    srv.serve_forever()
except KeyboardInterrupt:
    pass
