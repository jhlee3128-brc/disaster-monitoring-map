import http.server
import socketserver
import sys

port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000

class ThreadingSimpleServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True

handler = http.server.SimpleHTTPRequestHandler

try:
    with ThreadingSimpleServer(("", port), handler) as httpd:
        print(f"Serving robustly on port {port}")
        httpd.serve_forever()
except Exception as e:
    print(f"Server error: {e}")
