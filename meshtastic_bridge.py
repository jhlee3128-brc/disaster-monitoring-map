#!/usr/bin/env python3
# -*- coding: utf-8 -*-

"""
Meshtastic to WebSocket Bridge
Hosts a local WebSocket server on ws://localhost:8765.
Listens to a local Meshtastic device connected via USB serial.
Maintains an in-memory dictionary of node statuses including history and telemetry.
Broadcasts the entire list of nodes as JSON to all active clients upon updates.
"""

import asyncio
import logging
import json
import datetime
import argparse
import sys
import os
import serial.tools.list_ports
import websockets
import subprocess
from pubsub import pub

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    handlers=[
        logging.StreamHandler(sys.stdout)
    ]
)
logger = logging.getLogger("MeshtasticBridge")

# Global state
nodes_db = {}
connected_clients = set()
loop = None
current_port = None

def write_debug_file():
    global current_port
    if not current_port:
        return
    try:
        safe_port = str(current_port).replace('/', '_').replace('\\', '_')
        base_dir = os.path.dirname(os.path.abspath(__file__))
        path = os.path.join(base_dir, "scratch", f"raw_nodes_{safe_port}.json")
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, 'w', encoding='utf-8') as f:
            json.dump(nodes_db, f, indent=2)
    except Exception as e:
        logger.error(f"Error writing debug file: {e}")

def normalize_node_id(key):
    """
    Normalizes different node representation formats to standard hex '!xxxxxxxx'.
    """
    if isinstance(key, int):
        return f"!{key:08x}"
    elif isinstance(key, str):
        if not key.startswith('!'):
            try:
                # Try parsing as integer string
                val = int(key)
                return f"!{val:08x}"
            except ValueError:
                try:
                    # Try parsing as hex string
                    val = int(key, 16)
                    return f"!{val:08x}"
                except ValueError:
                    return f"!{key}"
        return key
    return str(key)

def serialize_node(node):
    """
    Serializes node state matching requirements and web client expectations.
    """
    curr = node.get("current_coordinate")
    node_id = node["nodeId"]
    return {
        "nodeId": node_id,
        "id": node_id,                                 # Client compatibility
        "name": node.get("name"),                      # Pass Meshtastic longName
        "current_coordinate": curr,
        "battery_level": node["battery_level"],
        "battery": node["battery_level"],              # Client compatibility
        "snr": node["snr"],
        "last_received": node["last_received"],
        "time": node["last_received"],                  # Client compatibility
        "lat": curr["lat"] if curr else None,          # Client compatibility
        "lng": curr["lng"] if curr else None           # Client compatibility
    }

def broadcast_nodes_state():
    """
    Broadcasts current serialized node state to all connected websocket clients.
    Must be called from within the asyncio event loop thread.
    """
    write_debug_file()
    
    if not connected_clients:
        return
    
    payload = json.dumps([serialize_node(node) for node in nodes_db.values()])
    
    async def send_to_all():
        logger.debug(f"Broadcasting update to {len(connected_clients)} client(s)...")
        # Gather all sends to execute concurrently, handling errors gracefully
        await asyncio.gather(
            *[client.send(payload) for client in connected_clients],
            return_exceptions=True
        )

    # Schedule the coroutine in the active event loop
    if loop:
        loop.create_task(send_to_all())

def broadcast_hardware_status(is_connected):
    """
    Broadcasts hardware connection status to all connected websocket clients.
    """
    if not connected_clients:
        return
    
    payload = json.dumps({"type": "status", "hardware_connected": is_connected})
    
    async def send_to_all():
        await asyncio.gather(
            *[client.send(payload) for client in connected_clients],
            return_exceptions=True
        )

    if loop:
        loop.create_task(send_to_all())

def extract_and_update_node_data(node_info, clean_id):
    """
    Updates the global nodes_db from a dictionary of node details.
    Returns True if state changed, False otherwise.
    """
    if clean_id not in nodes_db:
        nodes_db[clean_id] = {
            "nodeId": clean_id,
            "name": None,
            "current_coordinate": None,
            "battery_level": None,
            "snr": None,
            "last_received": None
        }

    node = nodes_db[clean_id]
    changed = False

    # Extract display name (longName or shortName) from user details
    user_info = node_info.get('user', {}) or {}
    long_name = user_info.get('longName') or user_info.get('long_name')
    short_name = user_info.get('shortName') or user_info.get('short_name')
    display_name = long_name or short_name
    if display_name:
        if node.get("name") != display_name:
            node["name"] = display_name
            changed = True

    # 1. Update last received timestamp
    last_heard = node_info.get('lastHeard') or node_info.get('last_heard')
    if last_heard:
        try:
            iso_time = datetime.datetime.fromtimestamp(
                last_heard, datetime.timezone.utc
            ).isoformat()
            if node["last_received"] != iso_time:
                node["last_received"] = iso_time
                changed = True
        except Exception:
            pass
    
    if not node["last_received"]:
        node["last_received"] = datetime.datetime.now(datetime.timezone.utc).isoformat()
        changed = True

    # 2. Extract position
    position = node_info.get('position', {}) or {}
    lat = position.get('latitude') or position.get('lat')
    lng = position.get('longitude') or position.get('lng')

    if lat is not None and lng is not None:
        # Fallback scaling check
        if abs(lat) > 90 or abs(lng) > 180:
            if abs(lat) > 1000 or abs(lng) > 1000:
                lat = lat / 1e7
                lng = lng / 1e7
        lat = round(float(lat), 6)
        lng = round(float(lng), 6)

        new_coord = {"lat": lat, "lng": lng}
        prev_coord = node.get("current_coordinate")

        if prev_coord != new_coord:
            node["current_coordinate"] = new_coord
            changed = True

    # 3. Extract Battery / Telemetry
    device_metrics = node_info.get('deviceMetrics', {}) or node_info.get('device_metrics', {})
    battery = device_metrics.get('batteryLevel') or device_metrics.get('battery_level')
    if battery is None:
        # Check nested telemetry
        telemetry = node_info.get('telemetry', {}) or {}
        device_metrics_nested = telemetry.get('deviceMetrics', {}) or telemetry.get('device_metrics', {})
        battery = device_metrics_nested.get('batteryLevel') or device_metrics_nested.get('battery_level')
        
    if battery is not None:
        battery = int(battery)
        if node["battery_level"] != battery:
            node["battery_level"] = battery
            changed = True

    # 4. Extract SNR
    snr = node_info.get('snr') or node_info.get('rxSnr') or node_info.get('rx_snr')
    if snr is not None:
        snr = float(snr)
        if node["snr"] != snr:
            node["snr"] = snr
            changed = True

    return changed

def process_packet_in_loop(packet):
    """
    Processes incoming serial packet thread-safely in the main asyncio event loop.
    """
    try:
        from_id_raw = packet.get('fromId') or packet.get('from')
        if not from_id_raw:
            return
        
        clean_id = normalize_node_id(from_id_raw)
        
        if clean_id not in nodes_db:
            nodes_db[clean_id] = {
                "nodeId": clean_id,
                "name": None,
                "current_coordinate": None,
                "battery_level": None,
                "snr": None,
                "last_received": None
            }
            
        node = nodes_db[clean_id]
        
        # Always update last received time to packet arrival time
        node["last_received"] = datetime.datetime.now(datetime.timezone.utc).isoformat()
        
        # Extract packet-level metadata (SNR)
        snr = packet.get('rxSnr') or packet.get('rx_snr')
        if snr is not None:
            node["snr"] = float(snr)
            
        # Parse payload details
        decoded = packet.get('decoded', {}) or {}
        
        # 1. Position details
        position = decoded.get('position', {}) or {}
        lat = position.get('latitude') or packet.get('latitude')
        lng = position.get('longitude') or packet.get('longitude')
        
        if lat is not None and lng is not None:
            if abs(lat) > 90 or abs(lng) > 180:
                if abs(lat) > 1000 or abs(lng) > 1000:
                    lat = lat / 1e7
                    lng = lng / 1e7
            lat = round(float(lat), 6)
            lng = round(float(lng), 6)
            
            new_coord = {"lat": lat, "lng": lng}
            prev_coord = node.get("current_coordinate")
            if prev_coord != new_coord:
                node["current_coordinate"] = new_coord

        # 2. Telemetry details
        telemetry = decoded.get('telemetry', {}) or {}
        device_metrics = telemetry.get('deviceMetrics', {}) or telemetry.get('device_metrics', {})
        battery = device_metrics.get('batteryLevel') or device_metrics.get('battery_level') or device_metrics.get('battery')
        if battery is not None:
            node["battery_level"] = int(battery)
            
        # Broadcast updated state to all WebSocket clients
        broadcast_nodes_state()
        
    except Exception as e:
        logger.error(f"Error processing packet in loop: {e}", exc_info=True)


class MeshtasticBridge:
    def __init__(self, port=None):
        self.port = port
        self.interface = None
        self.running = False
        self.connect_task = None

    def start(self):
        """
        Subscribes to Meshtastic events and starts the background reconnection loop.
        """
        if self.running:
            return
        self.running = True
        
        # Subscribe to PyPubSub topics (events fired from Meshtastic threads)
        pub.subscribe(self.on_receive, "meshtastic.receive")
        pub.subscribe(self.on_connection_lost, "meshtastic.connection.lost")
        pub.subscribe(self.on_connection_established, "meshtastic.connection.established")
        
        # Start connection manager loop in the asyncio event loop
        self.connect_task = asyncio.create_task(self.reconnect_loop())

    def stop(self):
        """
        Unsubscribes from events, stops the reconnection loop, and closes the interface.
        """
        if not self.running:
            return
        self.running = False
        
        try:
            pub.unsubscribe(self.on_receive, "meshtastic.receive")
            pub.unsubscribe(self.on_connection_lost, "meshtastic.connection.lost")
            pub.unsubscribe(self.on_connection_established, "meshtastic.connection.established")
        except Exception:
            pass
            
        if self.connect_task:
            self.connect_task.cancel()
            self.connect_task = None
            
        if self.interface:
            try:
                self.interface.close()
            except Exception as e:
                logger.error(f"Error while closing interface: {e}")
            self.interface = None
            
        broadcast_hardware_status(False)

    def on_receive(self, packet, interface=None):
        """
        Thread-safe callback for incoming packets from the Meshtastic background thread.
        """
        if loop:
            loop.call_soon_threadsafe(process_packet_in_loop, packet)

    def on_connection_established(self, interface, topic=pub.AUTO_TOPIC):
        """
        Thread-safe callback when a connection to the radio is successfully established.
        """
        if loop:
            loop.call_soon_threadsafe(self.handle_established, interface)

    def on_connection_lost(self, interface, topic=pub.AUTO_TOPIC):
        """
        Thread-safe callback when connection to the radio is lost.
        """
        if loop:
            loop.call_soon_threadsafe(self.handle_lost)

    def handle_established(self, interface):
        """
        Runs in the asyncio loop. Synchronizes all cached nodes from the radio.
        """
        logger.info("Connection established, synchronizing cached nodes...")
        self.interface = interface
        
        global current_port
        if getattr(interface, 'devPath', None):
            current_port = interface.devPath
        
        # Populate nodes from device's in-memory database
        if interface.nodes:
            logger.info(f"Syncing {len(interface.nodes)} cached node(s)...")
            for raw_id, node_info in interface.nodes.items():
                clean_id = normalize_node_id(raw_id)
                extract_and_update_node_data(node_info, clean_id)
                
        broadcast_nodes_state()
        broadcast_hardware_status(True)

    def handle_lost(self):
        """
        Runs in the asyncio loop. Cleans up lost interface references.
        """
        logger.warning("Connection lost callback triggered.")
        if self.interface:
            try:
                self.interface.close()
            except Exception as e:
                logger.error(f"Error while closing interface: {e}")
            self.interface = None
        broadcast_nodes_state()
        broadcast_hardware_status(False)

    async def reconnect_loop(self):
        """
        Asynchronous loop managing connection checks and reconnect logic without blocking.
        """
        while self.running:
            if self.interface is None:
                logger.info("Connecting to Meshtastic device...")
                try:
                    # Run connection in thread executor since SerialInterface construction blocks
                    interface = await loop.run_in_executor(None, self.connect_device)
                    self.handle_established(interface)
                except Exception as e:
                    logger.error(f"Connection failed: {e}. Retrying in 10 seconds...")
                    await asyncio.sleep(10)
            else:
                # Connection is active, sleep and check status periodically
                await asyncio.sleep(5)

    def connect_device(self):
        """
        Synchronous connection function executed in a background thread.
        """
        # If port is None, SerialInterface automatically searches for connected USB devices
        import meshtastic.serial_interface
        return meshtastic.serial_interface.SerialInterface(devPath=self.port)


async def main():
    global loop
    global current_port
    loop = asyncio.get_running_loop()
    
    # Scan and log active COM ports
    ports = serial.tools.list_ports.comports()
    if ports:
        logger.info("Active COM Ports:")
        for p in ports:
            logger.info(f" - {p.device}: {p.description}")
    else:
        logger.info("No active COM Ports found.")
    
    # Parse CLI Arguments
    parser = argparse.ArgumentParser(description="Meshtastic WebSocket Bridge Daemon")
    parser.add_argument(
        "--port",
        type=str,
        default=None,
        help="Serial port of the local Meshtastic device (e.g. COM3 or /dev/ttyUSB0). Default: Auto-detect"
    )
    args = parser.parse_args()
    
    if args.port:
        current_port = args.port
        
    # Initialize Meshtastic connection manager (do NOT start automatically)
    bridge = MeshtasticBridge(port=args.port)
    
    # 🌐 HTTP Web Server 백그라운드 구동 (자식 프로세스로 관리)
    http_process = None
    try:
        # pythonw를 통해 CMD 창이 뜨지 않고 완벽한 백그라운드로 실행됨
        http_process = subprocess.Popen(
            ["pythonw", "robust_server.py", "8000"],
            cwd=os.path.dirname(os.path.abspath(__file__)),
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL
        )
        logger.info("Started HTTP Web Server (port 8000) as background child process.")
    except Exception as e:
        logger.error(f"Failed to start HTTP Web Server: {e}")

    # 자가 소멸용 상태 제어 변수들
    shutdown_event = asyncio.Event()
    shutdown_timer_task = None

    async def auto_shutdown_timer():
        try:
            logger.info("No clients connected. Initiating 30 seconds shutdown countdown...")
            await asyncio.sleep(30)
            logger.info("Shutdown countdown expired. Terminating services...")
            shutdown_event.set()
        except asyncio.CancelledError:
            logger.info("Shutdown countdown cancelled. Client reconnected.")

    def reset_shutdown_timer():
        nonlocal shutdown_timer_task
        if shutdown_timer_task:
            shutdown_timer_task.cancel()
            shutdown_timer_task = None

    # WebSocket client handler
    async def ws_handler(websocket):
        logger.info(f"WebSocket client connected from {websocket.remote_address}")
        reset_shutdown_timer()  # 클라이언트가 왔으므로 타이머 취소
        connected_clients.add(websocket)
        try:
            # Send hardware status first
            status_msg = {"type": "status", "hardware_connected": bridge.interface is not None}
            await websocket.send(json.dumps(status_msg))
            
            # Send current database immediately to the newly connected client
            current_state = [serialize_node(n) for n in nodes_db.values()]
            await websocket.send(json.dumps(current_state))
            
            # Keep connection open and handle incoming messages
            async for message in websocket:
                try:
                    data = json.loads(message)
                    action = data.get("action")
                    if action == "start_monitor":
                        logger.info("Client requested to start monitor.")
                        bridge.start()
                    elif action == "stop_monitor":
                        logger.info("Client requested to stop monitor.")
                        bridge.stop()
                except Exception as e:
                    logger.error(f"Error parsing client message: {e}")
        except websockets.exceptions.ConnectionClosed as e:
            logger.info(f"WebSocket client disconnected: {websocket.remote_address} (code: {e.code})")
        except Exception as e:
            logger.error(f"Error in websocket handler: {e}")
        finally:
            connected_clients.remove(websocket)
            logger.info(f"WebSocket client removed. Active clients: {len(connected_clients)}")
            # 남은 클라이언트가 없으면 30초 카운트다운 시작
            if not connected_clients:
                nonlocal shutdown_timer_task
                shutdown_timer_task = asyncio.create_task(auto_shutdown_timer())

    # Start WebSocket Server
    logger.info("Starting WebSocket server on ws://localhost:8765...")
    
    # 초기 실행 시 클라이언트가 없는 상태이므로 30초 대기 타이머를 즉시 시작
    shutdown_timer_task = asyncio.create_task(auto_shutdown_timer())

    async with websockets.serve(ws_handler, "localhost", 8765) as server:
        try:
            # shutdown_event가 set될 때까지 비동기 대기
            await shutdown_event.wait()
        except asyncio.CancelledError:
            logger.info("Main loop cancelled, shutting down...")
        finally:
            # Graceful cleanup
            logger.info("Cleaning up resources...")
            bridge.running = False
            if bridge.connect_task:
                bridge.connect_task.cancel()
            if bridge.interface:
                try:
                    bridge.interface.close()
                    logger.info("Meshtastic serial interface closed successfully.")
                except Exception as e:
                    logger.error(f"Error closing Meshtastic interface: {e}")
            
            # 🌐 HTTP Web Server 자식 프로세스 강제 파괴
            if http_process:
                try:
                    http_process.terminate()
                    http_process.wait(timeout=2)
                    logger.info("HTTP Web Server child process terminated successfully.")
                except Exception as e:
                    logger.error(f"Error terminating HTTP Web Server: {e}")
                    try:
                        http_process.kill()
                    except:
                        pass
            
            logger.info("WebSocket server shutdown complete.")

if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        logger.info("Bridge stopped by user.")
