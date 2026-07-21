#!/usr/bin/env python3
"""
mock_meshtastic.py
Simulates 3 virtual Meshtastic nodes moving around the Pyeongchang/mountainous area.
Hosts a WebSocket server on ws://localhost:8765 to broadcast the node states.
"""

import asyncio
import json
import random
import sys
from datetime import datetime
import websockets
import subprocess

# Center coordinates from gps.html [37.01571, 128.27911]
CENTER_LAT = 37.01571
CENTER_LNG = 128.27911

class MeshtasticNode:
    def __init__(self, node_id, name, start_lat, start_lng):
        self.node_id = node_id
        self.name = name
        self.latitude = start_lat
        self.longitude = start_lng
        self.battery = 100.0  # Start battery at 100%
        self.snr = 10.0       # Initial SNR (dB)

    def update(self):
        # Move nodes slightly in random directions simulating hikers or ground crews.
        # Approx 5-10 meters per step (0.00005 to 0.0001 degrees)
        d_lat = random.uniform(-0.00008, 0.00008)
        d_lng = random.uniform(-0.00008, 0.00008)

        self.latitude += d_lat
        self.longitude += d_lng

        # Keep nodes within a realistic bounded area (~3km bounding box around the center)
        if abs(self.latitude - CENTER_LAT) > 0.03:
            self.latitude -= d_lat * 2.0
        if abs(self.longitude - CENTER_LNG) > 0.03:
            self.longitude -= d_lng * 2.0

        # Slowly decrement battery (between 0.01% and 0.05% per second)
        # It would take roughly 2000-10000 seconds to fully deplete
        self.battery = max(0.0, self.battery - random.uniform(0.01, 0.05))
        if self.battery <= 0.0:
            self.battery = 100.0  # Auto-recharge for simulation longevity

        # SNR (dB) fluctuating within a realistic range: -10dB to +15dB
        self.snr = round(random.uniform(-10.0, 15.0), 2)

    def to_dict(self):
        # Return a dictionary representation of the node state
        return {
            "nodeId": self.node_id,
            "id": self.node_id,
            "name": self.name,
            "latitude": round(self.latitude, 6),
            "longitude": round(self.longitude, 6),
            "lat": round(self.latitude, 6),
            "lng": round(self.longitude, 6),
            "battery": round(self.battery, 1),
            "snr": self.snr,
            "timestamp": datetime.now().astimezone().isoformat()
        }

# Initialize the 3 nodes slightly offset from each other
nodes = {
    "!1234abcd": MeshtasticNode("!1234abcd", "Local_HQ", CENTER_LAT, CENTER_LNG),
    "!5678efgh": MeshtasticNode("!5678efgh", "Node_B", CENTER_LAT + 0.005, CENTER_LNG - 0.005),
    "!9012ijkl": MeshtasticNode("!9012ijkl", "Node_C", CENTER_LAT - 0.005, CENTER_LNG + 0.005),
}

# Keep track of active WebSocket connections
connected_clients = set()
shutdown_event = asyncio.Event()
shutdown_timer_task = None

async def auto_shutdown_timer():
    try:
        print(f"[{datetime.now().strftime('%H:%M:%S')}] No clients connected. Initiating 30 seconds shutdown countdown...")
        await asyncio.sleep(30)
        print(f"[{datetime.now().strftime('%H:%M:%S')}] Shutdown countdown expired. Terminating mock services...")
        shutdown_event.set()
    except asyncio.CancelledError:
        print(f"[{datetime.now().strftime('%H:%M:%S')}] Shutdown countdown cancelled. Client reconnected.")

def reset_shutdown_timer():
    global shutdown_timer_task
    if shutdown_timer_task:
        shutdown_timer_task.cancel()
        shutdown_timer_task = None

async def register(websocket):
    reset_shutdown_timer()
    connected_clients.add(websocket)
    print(f"[{datetime.now().strftime('%H:%M:%S')}] Client connected from {websocket.remote_address}")
    try:
        # Keep client connection open by awaiting incoming messages (none expected, but keeps connection alive)
        async for _ in websocket:
            pass
    except websockets.exceptions.ConnectionClosed:
        pass
    finally:
        connected_clients.remove(websocket)
        print(f"[{datetime.now().strftime('%H:%M:%S')}] Client disconnected: {websocket.remote_address}")
        if not connected_clients:
            global shutdown_timer_task
            shutdown_timer_task = asyncio.create_task(auto_shutdown_timer())

async def broadcast(message):
    if not connected_clients:
        return
    # Use a copy of the set to iterate safely
    websockets_to_remove = set()
    for websocket in connected_clients:
        try:
            await websocket.send(message)
        except Exception:
            websockets_to_remove.add(websocket)
            
    for ws in websockets_to_remove:
        connected_clients.discard(ws)

async def simulation_loop():
    print("Simulation loop started.")
    while True:
        try:
            # Update all node states
            for node in nodes.values():
                node.update()

            # Compile the status as array (frontend expects array)
            payload = [node.to_dict() for node in nodes.values()]
            json_payload = json.dumps(payload, ensure_ascii=False)

            # Broadcast to all connected clients
            await broadcast(json_payload)

            # Debug printing to stdout
            active_count = len(connected_clients)
            print(f"[{datetime.now().strftime('%H:%M:%S')}] Broadcasted state to {active_count} client(s).")
            for nstate in payload:
                print(f"  - {nstate['name']} ({nstate['id']}): [{nstate['latitude']}, {nstate['longitude']}] | Bat: {nstate['battery']}% | SNR: {nstate['snr']}dB")

        except Exception as e:
            print(f"Error in simulation loop: {e}", file=sys.stderr)

        await asyncio.sleep(1)

async def main():
    # Start WebSocket server on port 8765
    server_host = "localhost"
    server_port = 8765
    
    print(f"[{datetime.now().strftime('%H:%M:%S')}] Starting mock Meshtastic WebSocket server on ws://{server_host}:{server_port}")
    
    # 🌐 HTTP Web Server 백그라운드 구동 (자식 프로세스로 관리)
    http_process = None
    try:
        http_process = subprocess.Popen(
            ["pythonw", "-m", "http.server", "8000"],
            cwd=os.path.dirname(os.path.abspath(__file__)),
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL
        )
        print(f"[{datetime.now().strftime('%H:%M:%S')}] Started HTTP Web Server (port 8000) as background child process.")
    except Exception as e:
        print(f"[{datetime.now().strftime('%H:%M:%S')}] Failed to start HTTP Web Server: {e}", file=sys.stderr)

    # 초기 실행 시 클라이언트가 없는 상태이므로 30초 대기 타이머를 즉시 시작
    global shutdown_timer_task
    shutdown_timer_task = asyncio.create_task(auto_shutdown_timer())

    # Run the server and the simulation loop concurrently
    async with websockets.serve(register, server_host, server_port):
        # simulation_loop와 shutdown_event.wait()를 동시에 대기
        sim_task = asyncio.create_task(simulation_loop())
        
        await shutdown_event.wait()
        
        # shutdown_event 트리거 시 리소스 해제
        sim_task.cancel()
        
        if http_process:
            try:
                http_process.terminate()
                http_process.wait(timeout=2)
                print(f"[{datetime.now().strftime('%H:%M:%S')}] HTTP Web Server child process terminated successfully.")
            except Exception as e:
                print(f"[{datetime.now().strftime('%H:%M:%S')}] Error terminating HTTP Web Server: {e}", file=sys.stderr)
                try:
                    http_process.kill()
                except:
                    pass
                    
        print(f"[{datetime.now().strftime('%H:%M:%S')}] Mock server shutdown complete.")

if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        print("\nServer stopped by user.")
