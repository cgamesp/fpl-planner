#!/usr/bin/env python3
"""Planeador da FPL no teu computador. Uso: python3 server.py [ID da equipa]"""
import json, os, sys, threading, time, webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import fpl_data

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'data', 'bundle.json')
PORT = int(os.environ.get('PORT', 8026))


def refresh(entry, key=None):
    d = fpl_data.bundle(int(entry), key or os.environ.get('ODDS_API_KEY') or None)
    tmp = OUT + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(d, f, ensure_ascii=False, separators=(',', ':'))
    os.replace(tmp, OUT)
    return d


class H(SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=HERE, **k)

    def do_GET(self):
        if self.path != '/api/ping':
            return super().do_GET()
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.end_headers()
        self.wfile.write(b'{"fpl": 1}')

    def do_POST(self):
        # só aceita pedidos vindos da própria página
        if self.path != '/api/refresh' or self.headers.get('Host') not in (f'localhost:{PORT}', f'127.0.0.1:{PORT}') \
                or self.headers.get('Origin') not in (f'http://localhost:{PORT}', f'http://127.0.0.1:{PORT}'):
            return self.send_error(403)
        try:
            q = json.loads(self.rfile.read(min(int(self.headers.get('Content-Length', 0)), 10000)) or '{}')
            code, body = 200, refresh(q.get('entry') or 83048, q.get('key'))
        except Exception as ex:
            code, body = 502, {'error': f'{type(ex).__name__}: {str(ex)[:120]}'}
        b = json.dumps(body, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def log_message(self, *a):
        pass


if __name__ == '__main__':
    eid = sys.argv[1] if len(sys.argv) > 1 else 83048
    print('A recolher dados da FPL e as odds…')
    try:
        print('Odds:', refresh(eid)['oddslog'])
    except Exception as ex:
        print('Não consegui atualizar, uso os últimos dados guardados.', ex)
    url = f'http://localhost:{PORT}/'
    print('Aberto em', url, '(Ctrl+C para sair)')
    if not os.environ.get('NO_BROWSER'):
        threading.Timer(.6, webbrowser.open, [url]).start()
    ThreadingHTTPServer(('127.0.0.1', PORT), H).serve_forever()
