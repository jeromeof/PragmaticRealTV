# Keeps what the TV test sends: log lines, the channel list and the app list.
import http.server, sys, pathlib
out = pathlib.Path(sys.argv[1])
class H(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        body = self.rfile.read(int(self.headers.get('Content-Length', 0)))
        name = {'/channels': 'channels.json', '/apps': 'apps.tsv'}.get(self.path, 'log.txt')
        with open(out / name, 'ab' if name == 'log.txt' else 'wb') as f:
            f.write(body + b'\n')
        self.send_response(200)
        self.send_header('Access-Control-Allow-Origin', '*')
        self.end_headers()
    def log_message(self, *a): pass
http.server.ThreadingHTTPServer(('0.0.0.0', 47913), H).serve_forever()
