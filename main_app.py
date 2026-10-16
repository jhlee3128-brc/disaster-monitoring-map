#!/usr/bin/env python3
# -*- coding: utf-8 -*-

"""
PyInstaller Main Entry point for Disaster Monitoring Map System.
Starts HTTP static web server, WebSocket Meshtastic Bridge, and App-mode Browser Window.
"""

import sys
import os
import time
import socket
import asyncio
import threading
import subprocess
import webbrowser
import http.server
import socketserver

import io
import urllib.parse
try:
    import ctypes
    ctypes.windll.shcore.SetProcessDpiAwareness(2)
except Exception:
    try:
        ctypes.windll.user32.SetProcessDPIAware()
    except Exception:
        pass

# Disable Windows Console QuickEdit Mode so clicking inside CMD window does not freeze the server
try:
    kernel32 = ctypes.windll.kernel32
    hStdin = kernel32.GetStdHandle(-10)  # STD_INPUT_HANDLE
    mode = ctypes.c_ulong()
    if kernel32.GetConsoleMode(hStdin, ctypes.byref(mode)):
        # Disable ENABLE_QUICK_EDIT_MODE (0x0040), enable ENABLE_EXTENDED_FLAGS (0x0080)
        new_mode = (mode.value & ~0x0040) | 0x0080
        kernel32.SetConsoleMode(hStdin, new_mode)
except Exception:
    pass

try:
    from PIL import ImageGrab
except ImportError:
    pass

# Fix sys._MEIPASS path for PyInstaller
if getattr(sys, 'frozen', False):
    BASE_DIR = getattr(sys, '_MEIPASS', os.path.dirname(os.path.abspath(__file__)))
else:
    BASE_DIR = os.path.dirname(os.path.abspath(__file__))

os.chdir(BASE_DIR)

last_heartbeat = time.time()
client_ever_connected = False

class CustomHTTPRequestHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=BASE_DIR, **kwargs)

    def log_message(self, format, *args):
        pass  # Suppress HTTP log clutter

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0')
        self.send_header('Pragma', 'no-cache')
        self.send_header('Expires', '0')
        super().end_headers()

    def do_POST(self):
        global last_heartbeat, client_ever_connected
        last_heartbeat = time.time()
        client_ever_connected = True
        parsed_path = urllib.parse.urlparse(self.path)
        if parsed_path.path == '/shutdown':
            self.send_response(200)
            self.end_headers()
            print("[INFO] 브라우저 창 종료 감지. 프로그램을 종료합니다.")
            threading.Timer(0.1, lambda: os._exit(0)).start()
            return
        if parsed_path.path == '/ping':
            self.send_response(200)
            self.end_headers()
            return
        self.send_response(404)
        self.end_headers()

    def do_GET(self):
        global last_heartbeat, client_ever_connected
        last_heartbeat = time.time()
        client_ever_connected = True
        parsed_path = urllib.parse.urlparse(self.path)
        if parsed_path.path == '/ping':
            self.send_response(200)
            self.end_headers()
            self.wfile.write(b'ok')
            return
        if parsed_path.path == '/shutdown':
            self.send_response(200)
            self.end_headers()
            print("[INFO] 브라우저 창 종료 감지. 프로그램을 종료합니다.")
            threading.Timer(0.1, lambda: os._exit(0)).start()
            return
        if parsed_path.path == '/native-capture':
            try:
                qs = urllib.parse.parse_qs(parsed_path.query)
                bbox = None
                if all(k in qs for k in ('x', 'y', 'w', 'h')):
                    x = int(float(qs['x'][0]))
                    y = int(float(qs['y'][0]))
                    w = int(float(qs['w'][0]))
                    h = int(float(qs['h'][0]))
                    if w > 0 and h > 0:
                        bbox = (x, y, x + w, y + h)

                img = ImageGrab.grab(bbox=bbox, all_screens=True)
                img_byte_arr = io.BytesIO()
                img.save(img_byte_arr, format='PNG')
                img_byte_arr = img_byte_arr.getvalue()
                
                self.send_response(200)
                self.send_header('Content-type', 'image/png')
                self.end_headers()
                self.wfile.write(img_byte_arr)
            except Exception as e:
                self.send_response(500)
                self.end_headers()
                self.wfile.write(str(e).encode())
            return
            
        super().do_GET()

def browser_watchdog():
    """Monitors browser heartbeat. If browser connected and heartbeat stops for >3.5s, exits."""
    global last_heartbeat, client_ever_connected
    while True:
        time.sleep(0.5)
        if client_ever_connected and (time.time() - last_heartbeat > 3.5):
            print("[INFO] 브라우저 연결이 종료되어 프로그램을 닫습니다.")
            os._exit(0)

def find_available_port(start_port=8000):
    for port in range(start_port, start_port + 20):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            if s.connect_ex(('127.0.0.1', port)) != 0:
                return port
    return start_port

def run_http_server(port):
    handler = CustomHTTPRequestHandler
    socketserver.ThreadingTCPServer.allow_reuse_address = True
    try:
        with socketserver.ThreadingTCPServer(("", port), handler) as httpd:
            print(f"[INFO] HTTP Web Server running at http://localhost:{port} (Multithreaded)")
            httpd.serve_forever()
    except Exception as e:
        print(f"[ERROR] HTTP Server error: {e}")

def launch_browser_app(port):
    time.sleep(0.8)
    # Append timestamp query parameter to bypass any existing browser cache of index.html
    url = f"http://localhost:{port}/index.html?t={int(time.time() * 1000)}"
    
    # Try launching Edge App Mode in Maximized Window state
    edge_paths = [
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe"
    ]
    for path in edge_paths:
        if os.path.exists(path):
            subprocess.Popen([path, f"--app={url}", "--start-maximized"])
            return

    # Try launching Chrome App Mode in Maximized Window state
    chrome_paths = [
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe"
    ]
    for path in chrome_paths:
        if os.path.exists(path):
            subprocess.Popen([path, f"--app={url}", "--start-maximized"])
            return

    # Fallback to default browser
    webbrowser.open(url)

if __name__ == '__main__':
    print("============================================================")
    print("  산불통합상황도 & LoRa GPS 실시간 관제 시스템")
    print("============================================================")

    # 1. Find available port for HTTP server
    port = find_available_port(8000)

    # 2. Start HTTP Server Thread
    http_thread = threading.Thread(target=run_http_server, args=(port,), daemon=True)
    http_thread.start()

    # 3. Launch Browser App Mode & Watchdog
    browser_thread = threading.Thread(target=launch_browser_app, args=(port,), daemon=True)
    browser_thread.start()

    watchdog_thread = threading.Thread(target=browser_watchdog, daemon=True)
    watchdog_thread.start()

    # 4. Import and run Meshtastic Bridge with asyncio.run()
    try:
        import meshtastic_bridge
        if hasattr(meshtastic_bridge, 'main'):
            asyncio.run(meshtastic_bridge.main())
        else:
            while True:
                time.sleep(1)
    except Exception as e:
        print(f"[WARN] Meshtastic Bridge error: {e}")
        while True:
            time.sleep(1)
