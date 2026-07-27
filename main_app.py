#!/usr/bin/env python3
# -*- coding: utf-8 -*-

"""
PyInstaller Main Entry point for Disaster Monitoring Map System.
Starts HTTP static web server, WebSocket Meshtastic Bridge, and App-mode Browser Window.
"""

import sys
import os
import time
import threading
import subprocess
import webbrowser
import http.server
import socketserver
from pathlib import Path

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
        pass # Suppress HTTP log clutter in console

def run_http_server(port=8000):
    handler = CustomHTTPRequestHandler
    with socketserver.TCPServer(("", port), handler) as httpd:
        print(f"[INFO] HTTP Web Server running at http://localhost:{port}")
        httpd.serve_forever()

def launch_browser_app(port=8000):
    time.sleep(1.5)
    url = f"http://localhost:{port}/index.html"
    
    # Try launching Edge App Mode
    edge_paths = [
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe"
    ]
    for path in edge_paths:
        if os.path.exists(path):
            subprocess.Popen([path, f"--app={url}", "--name=산불통합상황도"])
            return

    # Try launching Chrome App Mode
    chrome_paths = [
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe"
    ]
    for path in chrome_paths:
        if os.path.exists(path):
            subprocess.Popen([path, f"--app={url}"])
            return

    # Fallback to default browser
    webbrowser.open(url)

if __name__ == '__main__':
    print("============================================================")
    print("  산불통합상황도 & LoRa GPS 실시간 관제 시스템")
    print("============================================================")

    # 1. Start HTTP Server Thread
    http_thread = threading.Thread(target=run_http_server, args=(8000,), daemon=True)
    http_thread.start()

    # 2. Launch Browser App Mode
    browser_thread = threading.Thread(target=launch_browser_app, args=(8000,), daemon=True)
    browser_thread.start()

    # 3. Import and run Meshtastic Bridge
    try:
        import meshtastic_bridge
        if hasattr(meshtastic_bridge, 'main'):
            meshtastic_bridge.main()
    except Exception as e:
        print(f"[WARN] Meshtastic Bridge error: {e}")
        while True:
            time.sleep(1)
