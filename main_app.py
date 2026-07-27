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

class CustomHTTPRequestHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=BASE_DIR, **kwargs)

    def log_message(self, format, *args):
        pass # Suppress HTTP log clutter

    def do_GET(self):
        if self.path == '/native-capture':
            try:
                img = ImageGrab.grab()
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
    time.sleep(1.2)
    url = f"http://localhost:{port}/index.html"
    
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

    # 3. Launch Browser App Mode
    browser_thread = threading.Thread(target=launch_browser_app, args=(port,), daemon=True)
    browser_thread.start()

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
