(function() {
    let ws;
    let wsUrl = localStorage.getItem('loraWsUrl') || 'ws://localhost:8765';
    let shouldReconnect = true;
    let reconnectTimeout = 1000;
    let maxReconnectTimeout = 30000;
    let wsRetryTimer = null;
    let leafletMap = null; // Renamed to avoid shadowing the global 'map' instance variable

    const nodes = {}; // id -> { marker, polyline, history: [], lastSeen, battery, snr, lat, lng, isLocal }
    const nodeSettings = JSON.parse(localStorage.getItem('loraNodeSettings') || '{}');
    
    const maxLogLines = 15;
    const monitorLogs = [];

    let serialPort = null;
    let serialReader = null;

    // DOM Elements
    let container, contentContainer;
    let tabNodes, tabMonitor, tabConn;
    let nodesListDiv;
    let monitorLogDiv;
    let wsUrlInput, wsConnectBtn, wsDisconnectBtn, webSerialBtn;
    let isPanelOpen = true;

    // Dynamic style injection for tooltips (removes white background, adds bold black text with white text-shadow outline)
    // Ensures clean bottom alignment without triangle arrow shapes, and cleans custom lora icon background
    const style = document.createElement('style');
    style.innerHTML = `
        .custom-node-label {
            background: transparent !important;
            border: none !important;
            box-shadow: none !important;
            color: #000000 !important;
            font-weight: bold !important;
            font-size: 13px !important;
            text-shadow: 
                -2px -2px 0 #ffffff, 
                 2px -2px 0 #ffffff, 
                -2px  2px 0 #ffffff, 
                 2px  2px 0 #ffffff,
                -2px  0px   0 #ffffff,
                 2px  0px   0 #ffffff,
                 0px  -2px  0 #ffffff,
                 0px   2px  0 #ffffff !important;
            white-space: nowrap !important;
        }
        .custom-node-label::before {
            display: none !important;
            border: none !important;
        }
        .custom-lora-icon {
            background: transparent !important;
            border: none !important;
        }
        .custom-lora-icon, .custom-lora-icon * {
            box-shadow: none !important;
        }
        .setup-card {
            background: #ffffff;
            border: 1px solid #e0e0e0;
            border-radius: 8px;
            padding: 15px;
            margin-bottom: 15px;
            box-shadow: 0 2px 4px rgba(0,0,0,0.05);
        }
        .setup-card h4 {
            margin: 0 0 8px 0;
            color: #2c3e50;
            font-size: 15px;
        }
        .setup-card p {
            margin: 0 0 12px 0;
            color: #555;
            font-size: 13px;
            line-height: 1.4;
        }
        .setup-btn {
            border: none;
            border-radius: 6px;
            padding: 10px 15px;
            font-size: 14px;
            font-weight: bold;
            cursor: pointer;
            transition: all 0.2s;
            width: 100%;
            display: flex;
            justify-content: center;
            align-items: center;
        }
        .btn-primary { background: #007bff; color: white; }
        .btn-primary:hover { background: #0069d9; }
        .btn-danger { background: #dc3545; color: white; }
        .btn-danger:hover { background: #c82333; }
        .btn-secondary { background: #6c757d; color: white; }
        .btn-secondary:hover { background: #5a6268; }
        .advanced-settings {
            margin-bottom: 12px;
        }
        .advanced-settings summary {
            font-size: 12px;
            color: #888;
            cursor: pointer;
            user-select: none;
        }
    `;
    document.head.appendChild(style);

    // Overhauled Icon Types (7 agency categories with offline emojis)
    const iconTypes = {
        'forest': { 
            label: '\ud83c\udf32 \uc0b0\ub9bc\uccad', // 🌲 산림청
            getHtml: (color) => `<div style="display: flex; align-items: center; justify-content: center; width: 32px; height: 32px;"><div style="font-size: 24px; line-height: 1;">\ud83c\udf32</div></div>`
        },
        'fire': { 
            label: '\ud83d\ude92 \uc18c\ubc29\uccad', // 🚒 소방청
            getHtml: (color) => `<div style="display: flex; align-items: center; justify-content: center; width: 32px; height: 32px;"><div style="font-size: 24px; line-height: 1;">\ud83d\ude92</div></div>`
        },
        'police': { 
            label: '\ud83d\ude93 \uacbd\ucc32', // 🚓 경찰
            getHtml: (color) => `<div style="display: flex; align-items: center; justify-content: center; width: 32px; height: 32px;"><div style="font-size: 24px; line-height: 1;">\ud83d\ude93</div></div>`
        },
        'military': { 
            label: '\ud83e\ude96 \uad6d\uad70', // 🪖 국군
            getHtml: (color) => `<div style="display: flex; align-items: center; justify-content: center; width: 32px; height: 32px;"><div style="font-size: 24px; line-height: 1;">\ud83e\ude96</div></div>`
        },
        'gov': { 
            label: '\ud83c\udfe2 \uc9c0\uc790\uccb4', // 🏢 지자체
            getHtml: (color) => `<div style="display: flex; align-items: center; justify-content: center; width: 32px; height: 32px;"><div style="font-size: 24px; line-height: 1;">\ud83c\udfe2</div></div>`
        },
        'park': { 
            label: '\u26f0\ufe0f \uad6d\ub9bd\uacf5\uc6d0', // ⛰️ 국립공원
            getHtml: (color) => `<div style="display: flex; align-items: center; justify-content: center; width: 32px; height: 32px;"><div style="font-size: 24px; line-height: 1;">\u26f0\ufe0f</div></div>`
        },
        'dot': { 
            label: '\ud83d\udd34 \uae30\ud0c0', // 🔴 기타
            getHtml: (color) => `<div style="background-color: ${color}; width: 14px; height: 14px; border: 2.5px solid #ffffff; border-radius: 50%;"></div>` 
        }
    };

    // QA & Integration Comment:
    // This init() function resolves the global Leaflet map instance ('map') and binds it locally to 'leafletMap'.
    // The entire lora_tracker.js runs in an IIFE closure, meaning local variables are isolated.
    // By using 'leafletMap' as the reference variable, we avoid shadowing or polluting the global 'map' namespace.
    function init() {
        // Resolve Leaflet Map instance from global 'map' variable.
        if (typeof map !== 'undefined' && map && typeof map.addLayer === 'function') {
            leafletMap = map;
            buildUI();
            addLog("[System] Leaflet Map instance captured successfully.");
        } else {
            setTimeout(init, 200);
        }
    }

    function saveSettings() {
        localStorage.setItem('loraNodeSettings', JSON.stringify(nodeSettings));
    }

    function buildUI() {
        // 1. 컨테이너 (버튼과 패널을 모두 감싸는 래퍼 역할)
        container = document.createElement('div');
        container.style.position = 'absolute';
        container.style.top = '10px';
        container.style.right = '50px'; // 우측 상단 다른 버튼들과 조화로운 위치
        container.style.zIndex = '1000';
        container.style.display = 'flex';
        container.style.flexDirection = 'column';
        container.style.alignItems = 'flex-end'; // 버튼을 우측 정렬

        // 2. 단독 플로팅 토글 버튼 (위성 지도 버튼 등과 동일한 스타일)
        const toggleBtn = document.createElement('div');
        toggleBtn.className = 'panel-toggle';
        toggleBtn.innerHTML = '&#x1F4E1; LoRa Monitor';
        toggleBtn.style.backgroundColor = '#2c3e50'; // 세련된 다크 네이비
        toggleBtn.style.color = '#fff';
        toggleBtn.style.padding = '0 15px';
        toggleBtn.style.height = '32px';
        toggleBtn.style.lineHeight = '32px';
        toggleBtn.style.borderRadius = '5px';
        toggleBtn.style.cursor = 'pointer';
        toggleBtn.style.fontWeight = 'bold';
        toggleBtn.style.fontSize = '13px';
        toggleBtn.style.textAlign = 'center';
        toggleBtn.style.boxSizing = 'border-box';
        toggleBtn.style.transition = 'background 0.3s';

        // 3. 패널 박스 (기존의 하얀 바탕 내용물 창)
        const panelBox = document.createElement('div');
        panelBox.className = 'panel-box lora-panel';
        panelBox.style.backgroundColor = '#fff';
        panelBox.style.padding = '10px';
        panelBox.style.borderRadius = '5px';
        panelBox.style.boxShadow = '0 0 10px rgba(0,0,0,0.2)';
        panelBox.style.width = '320px';
        panelBox.style.maxHeight = '80vh';
        panelBox.style.display = isPanelOpen ? 'flex' : 'none';
        panelBox.style.flexDirection = 'column';
        panelBox.style.fontFamily = 'sans-serif';
        panelBox.style.fontSize = '14px';
        panelBox.style.marginTop = '5px'; // 버튼과 패널 사이 간격

        // 토글 동작 시 패널 켜고 끄기 + 버튼 색상 변경
        toggleBtn.onclick = () => {
            isPanelOpen = !isPanelOpen;
            panelBox.style.display = isPanelOpen ? 'flex' : 'none';
            toggleBtn.style.backgroundColor = isPanelOpen ? 'orange' : '#2c3e50';
        };

        // 초기 색상 설정
        toggleBtn.style.backgroundColor = isPanelOpen ? 'orange' : '#2c3e50';

        container.appendChild(toggleBtn);
        container.appendChild(panelBox);

        contentContainer = document.createElement('div');
        contentContainer.style.display = 'flex';
        contentContainer.style.flexDirection = 'column';
        contentContainer.style.flex = '1';
        contentContainer.style.overflow = 'hidden';
        panelBox.appendChild(contentContainer);

        const tabHeader = document.createElement('div');
        tabHeader.style.display = 'flex';
        tabHeader.style.borderBottom = '1px solid #ccc';
        tabHeader.style.marginBottom = '10px';
        
        const btnNodes = createTabBtn('\ub178\ub4dc \ubaa9\ub85d', true); // '노드 목록'
        const btnMonitor = createTabBtn('\ubaa8\ub2c8\ud130', false); // '모니터'
        const btnConn = createTabBtn('\uc811\uc18d \uc124\uc815', false); // '접속 설정'

        tabHeader.appendChild(btnNodes);
        tabHeader.appendChild(btnMonitor);
        tabHeader.appendChild(btnConn);
        contentContainer.appendChild(tabHeader);

        // Tabs Content
        tabNodes = document.createElement('div');
        tabNodes.style.flex = '1';
        tabNodes.style.overflowY = 'auto';

        tabMonitor = document.createElement('div');
        tabMonitor.style.display = 'none';
        tabMonitor.style.flex = '1';
        tabMonitor.style.flexDirection = 'column';
        tabMonitor.style.overflowY = 'auto';

        tabConn = document.createElement('div');
        tabConn.style.display = 'none';
        tabConn.style.flex = '1';
        tabConn.style.flexDirection = 'column';

        contentContainer.appendChild(tabNodes);
        contentContainer.appendChild(tabMonitor);
        contentContainer.appendChild(tabConn);

        // --- Tab: Nodes ---
        nodesListDiv = document.createElement('div');
        nodesListDiv.innerHTML = '<div style="color: #e74c3c; font-weight: bold; text-align: center; padding: 20px;">🚨 LoRa 미연결</div>';
        tabNodes.appendChild(nodesListDiv);

        // --- Tab: Monitor ---
        monitorLogDiv = document.createElement('pre');
        monitorLogDiv.style.backgroundColor = '#1e1e1e';
        monitorLogDiv.style.color = '#00ff00';
        monitorLogDiv.style.padding = '5px';
        monitorLogDiv.style.borderRadius = '3px';
        monitorLogDiv.style.overflowY = 'auto';
        monitorLogDiv.style.fontSize = '12px';
        monitorLogDiv.style.minHeight = '200px';
        monitorLogDiv.style.whiteSpace = 'pre-wrap';
        monitorLogDiv.style.wordBreak = 'break-all';
        tabMonitor.appendChild(monitorLogDiv);

        // --- Tab: Connection ---
        const connWrapper = document.createElement('div');
        connWrapper.style.display = 'flex';
        connWrapper.style.flexDirection = 'column';
        connWrapper.style.gap = '10px';

        // Card 1: 기본 모니터링 모드
        const card1 = document.createElement('div');
        card1.className = 'setup-card';
        
        const title1 = document.createElement('h4');
        title1.innerText = '기본 모니터링 모드 (권장)';
        
        const desc1 = document.createElement('p');
        desc1.innerText = '백그라운드 통신 프로그램을 통해 안정적으로 로라(LoRa) 단말기 데이터를 수신합니다.';
        
        const details = document.createElement('details');
        details.className = 'advanced-settings';
        const summary = document.createElement('summary');
        summary.innerText = '서버 주소 설정 (고급)';
        const urlInputWrapper = document.createElement('div');
        urlInputWrapper.style.marginTop = '8px';
        
        const wsLabel = document.createElement('label');
        wsLabel.innerText = 'WebSocket URL:';
        wsLabel.style.fontSize = '12px';
        wsUrlInput = document.createElement('input');
        wsUrlInput.type = 'text';
        wsUrlInput.value = wsUrl;
        wsUrlInput.style.width = '100%';
        wsUrlInput.style.boxSizing = 'border-box';
        wsUrlInput.style.marginTop = '4px';
        wsUrlInput.style.padding = '4px';
        
        urlInputWrapper.appendChild(wsLabel);
        urlInputWrapper.appendChild(wsUrlInput);
        details.appendChild(summary);
        details.appendChild(urlInputWrapper);

        wsConnectBtn = document.createElement('button');
        wsConnectBtn.innerText = '🟢 통신 시작';
        wsConnectBtn.className = 'setup-btn btn-primary';
        
        wsDisconnectBtn = document.createElement('button');
        wsDisconnectBtn.innerText = '🔴 통신 중단';
        wsDisconnectBtn.className = 'setup-btn btn-danger';
        wsDisconnectBtn.style.display = 'none';

        wsConnectBtn.onclick = () => {
            wsUrl = wsUrlInput.value;
            localStorage.setItem('loraWsUrl', wsUrl);
            shouldReconnect = true;
            reconnectTimeout = 1000;
            connectWs();
            wsConnectBtn.style.display = 'none';
            wsDisconnectBtn.style.display = 'flex';
        };

        wsDisconnectBtn.onclick = () => {
            if (ws && ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({action: "stop_monitor"}));
                shouldReconnect = false;
                ws.close();
            }
            wsConnectBtn.style.display = 'flex';
            wsDisconnectBtn.style.display = 'none';
            nodesListDiv.innerHTML = '<div style="color: #e74c3c; font-weight: bold; text-align: center; padding: 20px;">🚨 LoRa 미연결</div>';
        };

        card1.appendChild(title1);
        card1.appendChild(desc1);
        card1.appendChild(details);
        card1.appendChild(wsConnectBtn);
        card1.appendChild(wsDisconnectBtn);

        // Card 2: 브라우저 직접 연결 (예비용)
        const card2 = document.createElement('div');
        card2.className = 'setup-card';
        
        const title2 = document.createElement('h4');
        title2.innerText = '브라우저 직접 연결 (예비용)';
        
        const desc2 = document.createElement('p');
        desc2.innerText = '통신 프로그램 장애 시, 웹 브라우저에서 직접 USB 포트를 열어 비상 수신을 진행합니다.';
        
        webSerialBtn = document.createElement('button');
        webSerialBtn.innerText = '🔌 USB 장치 선택';
        webSerialBtn.className = 'setup-btn btn-secondary';
        webSerialBtn.onclick = startWebSerial;

        card2.appendChild(title2);
        card2.appendChild(desc2);
        card2.appendChild(webSerialBtn);

        connWrapper.appendChild(card1);
        connWrapper.appendChild(card2);

        tabConn.appendChild(connWrapper);

        // Tab Switching Logic
        function createTabBtn(text, active) {
            const btn = document.createElement('div');
            btn.innerText = text;
            btn.style.flex = '1';
            btn.style.textAlign = 'center';
            btn.style.padding = '5px 0';
            btn.style.cursor = 'pointer';
            btn.style.borderBottom = active ? '2px solid #007bff' : '2px solid transparent';
            btn.style.color = active ? '#007bff' : '#333';
            
            btn.onclick = () => {
                [btnNodes, btnMonitor, btnConn].forEach(b => {
                    b.style.borderBottom = '2px solid transparent';
                    b.style.color = '#333';
                });
                btn.style.borderBottom = '2px solid #007bff';
                btn.style.color = '#007bff';

                tabNodes.style.display = btn === btnNodes ? 'block' : 'none';
                tabMonitor.style.display = btn === btnMonitor ? 'flex' : 'none';
                tabConn.style.display = btn === btnConn ? 'flex' : 'none';
            };
            return btn;
        }

        document.body.appendChild(container);
    }

    // --- WebSocket Logic ---
    function connectWs() {
        if (wsRetryTimer) clearTimeout(wsRetryTimer);
        try {
            ws = new WebSocket(wsUrl);
            ws.onopen = () => {
                reconnectTimeout = 1000; // reset backoff
                addLog(`[WS] Connected to ${wsUrl}`);
                ws.send(JSON.stringify({action: "start_monitor"}));
            };
            ws.onmessage = (event) => {
                addLog(event.data);
                try {
                    const data = JSON.parse(event.data);
                    if (data && data.type === 'status') {
                        if (data.hardware_connected === false) {
                            // Hardware disconnected: Clear map and UI
                            for (const id in nodes) {
                                if (nodes[id].marker) leafletMap.removeLayer(nodes[id].marker);
                                if (nodes[id].polyline) leafletMap.removeLayer(nodes[id].polyline);
                                delete nodes[id];
                            }
                            if (nodesListDiv) {
                                nodesListDiv.innerHTML = '<div style="color: #e74c3c; font-weight: bold; text-align: center; padding: 20px;">🚨 COM 포트 미연결 (로라 장비 없음)</div>';
                            }
                            // Clean up nodeCards mapping too
                            for (let key in nodeCards) {
                                delete nodeCards[key];
                            }
                        } else {
                            // Hardware connected: clear the alert if there is one
                            if (nodesListDiv && nodesListDiv.innerHTML.includes('COM 포트 미연결')) {
                                nodesListDiv.innerHTML = '';
                            }
                        }
                        return;
                    }

                    // Hardware connected: clear the alert if there is one
                    if (nodesListDiv && nodesListDiv.innerHTML.includes('COM 포트 미연결')) {
                        nodesListDiv.innerHTML = '';
                    }

                    if (Array.isArray(data)) {
                        data.forEach(node => handleNodeData(node));
                    } else if (data && typeof data === 'object') {
                        if (Array.isArray(data.nodes)) {
                            data.nodes.forEach(node => handleNodeData(node));
                        } else {
                            handleNodeData(data);
                        }
                    }
                } catch (e) {
                    console.error("Invalid JSON:", e);
                }
            };
            ws.onclose = () => {
                if (!shouldReconnect) {
                    if (wsConnectBtn) wsConnectBtn.style.display = 'flex';
                    if (wsDisconnectBtn) wsDisconnectBtn.style.display = 'none';
                }
                addLog(`[WS] Disconnected`);
                if (shouldReconnect) {
                    addLog(`[WS] Reconnecting in ${reconnectTimeout/1000}s...`);
                    wsRetryTimer = setTimeout(connectWs, reconnectTimeout);
                    reconnectTimeout = Math.min(reconnectTimeout * 2, maxReconnectTimeout);
                }
            };
            ws.onerror = (err) => {
                addLog(`[WS] Error`);
            };
        } catch (e) {
            addLog(`[WS] Error: ${e.message}`);
        }
    }

    // --- Monitor Log Logic ---
    function addLog(msg) {
        monitorLogs.push(`[${new Date().toLocaleTimeString()}] ${msg}`);
        if (monitorLogs.length > maxLogLines) {
            monitorLogs.shift();
        }
        if (monitorLogDiv) {
            monitorLogDiv.innerText = monitorLogs.join('\n');
            monitorLogDiv.scrollTop = monitorLogDiv.scrollHeight;
        }
    }

    // NMEA Coordinate conversion DDMM.MMMM -> Decimal Degree (DD.DDDD)
    function parseNmeaCoordinate(rawStr, isNegative) {
        if (!rawStr) return null;
        const dotIdx = rawStr.indexOf('.');
        if (dotIdx === -1) return null;
        
        // The last 2 digits before the dot are Minutes, everything before is Degrees
        const minutesStart = Math.max(0, dotIdx - 2);
        const degStr = rawStr.substring(0, minutesStart);
        const minStr = rawStr.substring(minutesStart);
        
        const degrees = parseFloat(degStr || 0);
        const minutes = parseFloat(minStr || 0);
        
        let val = degrees + (minutes / 60);
        if (isNegative) val = -val;
        return val;
    }

    // --- Web Serial Logic (With Advanced Custom Parsing) ---
    async function startWebSerial() {
        if (!('serial' in navigator)) {
            alert('Web Serial API is not supported in this browser.');
            return;
        }
        try {
            if (serialPort) {
                if (serialReader) {
                    await serialReader.cancel();
                }
                await serialPort.close();
                serialPort = null;
                webSerialBtn.innerText = 'USB \uc9c1\uc811 \uc5f0\uacb0 (Web Serial)';
                addLog('[Serial] Closed');
                return;
            }

            serialPort = await navigator.serial.requestPort();
            await serialPort.open({ baudRate: 115200 });
            webSerialBtn.innerText = 'Disconnect USB';
            addLog('[Serial] Port opened at 115200');

            const textDecoder = new TextDecoderStream();
            const readableStreamClosed = serialPort.readable.pipeTo(textDecoder.writable);
            serialReader = textDecoder.readable.getReader();

            let buffer = '';
            while (true) {
                const { value, done } = await serialReader.read();
                if (done) break;
                if (value) {
                    buffer += value;
                    let lines = buffer.split('\n');
                    buffer = lines.pop(); // keep remainder
                    for (let line of lines) {
                        line = line.trim();
                        if (line) {
                            addLog(`[Serial] ${line}`);
                            
                            // 1. Try parsing JSON format
                            try {
                                const data = JSON.parse(line);
                                handleNodeData(data);
                                continue;
                            } catch (e) {
                                // Fall through to custom text parsers
                            }

                            // 2. Parse Meshtastic Console Position Log (Scaled 1e7 Integers)
                            if (line.includes("updatePosition")) {
                                const isRemote = line.includes("REMOTE") || !line.includes("LOCAL");
                                const nodeMatch = line.match(/node=(0x[0-9a-fA-F]+|[0-9a-fA-F]+)/);
                                const latMatch = line.match(/lat=(-?\d+)/);
                                const lonMatch = line.match(/lon=(-?\d+)/);

                                if (nodeMatch && latMatch && lonMatch) {
                                    const rawId = nodeMatch[1];
                                    const nodeId = rawId.startsWith("0x") ? rawId : "0x" + rawId;
                                    const rawLat = parseInt(latMatch[1]);
                                    const rawLon = parseInt(lonMatch[1]);

                                    const latVal = rawLat / 10000000.0;
                                    const lonVal = rawLon / 10000000.0;

                                    const parsedNodeData = {
                                        id: nodeId,
                                        lat: latVal,
                                        lon: lonVal,
                                        isLocal: !isRemote
                                    };
                                    handleNodeData(parsedNodeData);
                                }
                                continue;
                            }

                            // 3. Parse NMEA Waypoint Location ($xxWPL) Sent by remote nodes
                            if (line.startsWith("$") && (line.includes("WPL") || line.includes("wpl"))) {
                                const parts = line.split(',');
                                if (parts.length >= 6) {
                                    const rawLatStr = parts[1];
                                    const ns = parts[2];
                                    const rawLonStr = parts[3];
                                    const ew = parts[4];
                                    let name = parts[5];
                                    if (name.includes('*')) {
                                        name = name.split('*')[0];
                                    }

                                    const latVal = parseNmeaCoordinate(rawLatStr, ns === 'S');
                                    const lonVal = parseNmeaCoordinate(rawLonStr, ew === 'W');

                                    if (latVal !== null && lonVal !== null) {
                                        const parsedNodeData = {
                                            id: name,
                                            name: name,
                                            lat: latVal,
                                            lon: lonVal,
                                            isLocal: false
                                        };
                                        handleNodeData(parsedNodeData);
                                    }
                                }
                                continue;
                            }
                        }
                    }
                }
            }
            serialReader.releaseLock();
        } catch (error) {
            addLog(`[Serial] Error: ${error}`);
            serialPort = null;
            if (webSerialBtn) webSerialBtn.innerText = 'USB \uc9c1\uc811 \uc5f0\uacb0 (Web Serial)';
        }
    }

    function updateMarkerIcon(id) {
        if (!nodes[id] || !nodes[id].marker) return;
        const settings = nodeSettings[id];
        const type = settings.iconType || 'dot';
        const color = settings.color || '#ff0000';
        
        const htmlContent = iconTypes[type] ? iconTypes[type].getHtml(color) : iconTypes['dot'].getHtml(color);
        
        const customIcon = L.divIcon({
            className: 'custom-lora-icon',
            html: htmlContent,
            iconSize: [32, 32],
            iconAnchor: [16, 16]
        });
        
        nodes[id].marker.setIcon(customIcon);
    }

    // --- Data Handling & Rendering (Includes Draggable PC connection local nodes) ---
    function handleNodeData(data) {
        try {
            const id = data.id || data.nodeId;
            if (!id) return;

            // Parse coordinates from any schema
            let lat = parseFloat(data.lat !== undefined ? data.lat : data.latitude);
            let lng = parseFloat(data.lng !== undefined ? data.lng : (data.lon !== undefined ? data.lon : data.longitude));

            // Support coordinates from nested objects if flat lat/lng is missing
            if (isNaN(lat) || isNaN(lng)) {
                const coord = data.current_coordinate || data.position || {};
                lat = parseFloat(coord.lat !== undefined ? coord.lat : coord.latitude);
                lng = parseFloat(coord.lng !== undefined ? coord.lng : (coord.lon !== undefined ? coord.lon : coord.longitude));
            }

            // Coordinate scaling check (for 1e7 scaled integers)
            if (!isNaN(lat) && !isNaN(lng)) {
                if (Math.abs(lat) > 90 || Math.abs(lng) > 180) {
                    if (Math.abs(lat) > 1000 || Math.abs(lng) > 1000) {
                        lat = lat / 10000000.0;
                        lng = lng / 10000000.0;
                    }
                }
            }

            const isLocal = data.isLocal === true || data.local === true || 
                            String(id).toLowerCase().includes('local') || 
                            String(id).toLowerCase().includes('router') || 
                            String(id).toLowerCase().includes('madang');

            if (!nodeSettings[id]) {
                nodeSettings[id] = { displayName: data.name || `Node ${id}`, color: '#ff0000', iconType: 'dot' };
                saveSettings();
            }
            const settings = nodeSettings[id];

            // If manual coordinates exist, they override telemetry coordinates
            if (settings.manualLat !== undefined && settings.manualLng !== undefined && settings.manualLat !== null && settings.manualLng !== null) {
                lat = parseFloat(settings.manualLat);
                lng = parseFloat(settings.manualLng);
            }

            const hasValidCoords = !isNaN(lat) && !isNaN(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
            const shouldDrawOnMap = hasValidCoords;

            if (!nodes[id]) {
                nodes[id] = {
                    history: [],
                    marker: null,
                    polyline: null
                };
                createNodeCard(id);
            }

            if (shouldDrawOnMap && leafletMap) {
                const latlng = [lat, lng];
                if (!nodes[id].marker) {
                    nodes[id].marker = L.marker(latlng, isLocal ? { draggable: true } : {}).addTo(leafletMap);
                    nodes[id].marker.bindTooltip(settings.displayName, { 
                        permanent: true, 
                        direction: 'bottom', 
                        className: 'custom-node-label',
                        offset: [0, 16] 
                    });
                    updateMarkerIcon(id);

                    if (isLocal) {
                        nodes[id].marker.on('dragend', function(event) {
                            const marker = event.target;
                            const position = marker.getLatLng();
                            const dragLat = position.lat;
                            const dragLng = position.lng;

                            nodes[id].lat = dragLat;
                            nodes[id].lng = dragLng;

                            nodeSettings[id].manualLat = dragLat;
                            nodeSettings[id].manualLng = dragLng;
                            saveSettings();

                            if (nodeCards[id]) {
                                if (nodeCards[id].latInput) nodeCards[id].latInput.value = dragLat.toFixed(6);
                                if (nodeCards[id].lngInput) nodeCards[id].lngInput.value = dragLng.toFixed(6);
                            }

                            const lastHistoryPoint = nodes[id].history[nodes[id].history.length - 1];
                            if (!lastHistoryPoint || lastHistoryPoint[0] !== dragLat || lastHistoryPoint[1] !== dragLng) {
                                nodes[id].history.push([dragLat, dragLng]);
                                if (nodes[id].history.length > 100) {
                                    nodes[id].history.shift();
                                }
                            }
                            if (nodes[id].polyline) {
                                nodes[id].polyline.setLatLngs(nodes[id].history);
                            }

                            updateNodeCard(id, true, true);

                            addLog(`[Drag] Node ${settings.displayName || id} moved to lat: ${dragLat.toFixed(6)}, lng: ${dragLng.toFixed(6)}`);
                        });
                    }
                } else {
                    nodes[id].marker.setLatLng(latlng);
                }

                const lastHistoryPoint = nodes[id].history[nodes[id].history.length - 1];
                if (!lastHistoryPoint || lastHistoryPoint[0] !== lat || lastHistoryPoint[1] !== lng) {
                    nodes[id].history.push(latlng);
                    if (nodes[id].history.length > 100) {
                        nodes[id].history.shift();
                    }
                }
                if (!nodes[id].polyline) {
                    nodes[id].polyline = L.polyline(nodes[id].history, { color: settings.color, weight: 2 }).addTo(leafletMap);
                } else {
                    nodes[id].polyline.setLatLngs(nodes[id].history);
                }
            }

            nodes[id].lastSeen = new Date();
            nodes[id].battery = data.battery !== undefined ? data.battery : (data.battery_level !== undefined ? data.battery_level : (nodes[id].battery !== undefined ? nodes[id].battery : 'N/A'));
            nodes[id].snr = data.snr !== undefined ? data.snr : (nodes[id].snr !== undefined ? nodes[id].snr : 'N/A');
            nodes[id].lat = hasValidCoords ? lat : null;
            nodes[id].lng = hasValidCoords ? lng : null;
            nodes[id].isLocal = isLocal;

            updateNodeCard(id, hasValidCoords, shouldDrawOnMap);
        } catch (err) {
            addLog(`[Render Error] ${err.message}`);
            console.error("Map rendering failed:", err);
        }
    }

    // --- Node List UI ---
    const nodeCards = {};
    function createNodeCard(id) {
        const card = document.createElement('div');
        card.className = 'legend-item';
        card.style.border = '1px solid #eee';
        card.style.padding = '8px';
        card.style.marginBottom = '8px';
        card.style.borderRadius = '4px';

        const header = document.createElement('div');
        header.style.display = 'flex';
        header.style.alignItems = 'center';
        header.style.gap = '6px';
        header.style.marginBottom = '5px';

        const colorPicker = document.createElement('input');
        colorPicker.type = 'color';
        colorPicker.value = nodeSettings[id].color;
        colorPicker.style.width = '24px';
        colorPicker.style.height = '24px';
        colorPicker.style.padding = '0';
        colorPicker.style.border = 'none';
        colorPicker.style.cursor = 'pointer';
        colorPicker.oninput = (e) => {
            const newColor = e.target.value;
            nodeSettings[id].color = newColor;
            saveSettings();
            if (nodes[id].polyline) {
                nodes[id].polyline.setStyle({ color: newColor });
            }
            updateMarkerIcon(id);
        };

        const iconSelect = document.createElement('select');
        iconSelect.style.fontSize = '12px';
        iconSelect.style.padding = '2px';
        iconSelect.style.border = '1px solid #ccc';
        iconSelect.style.borderRadius = '3px';
        iconSelect.style.outline = 'none';
        iconSelect.style.cursor = 'pointer';
        
        for (let key in iconTypes) {
            const opt = document.createElement('option');
            opt.value = key;
            opt.innerText = iconTypes[key].label;
            if (key === (nodeSettings[id].iconType || 'dot')) {
                opt.selected = true;
            }
            iconSelect.appendChild(opt);
        }
        iconSelect.onchange = (e) => {
            nodeSettings[id].iconType = e.target.value;
            saveSettings();
            updateMarkerIcon(id);
        };

        const nameInput = document.createElement('input');
        nameInput.type = 'text';
        nameInput.value = nodeSettings[id].displayName;
        nameInput.style.flex = '1';
        nameInput.style.fontSize = '12px';
        nameInput.style.padding = '2px 4px';
        nameInput.style.border = '1px solid #ccc';
        nameInput.style.borderRadius = '3px';
        nameInput.onchange = (e) => {
            const newName = e.target.value;
            nodeSettings[id].displayName = newName;
            saveSettings();
            if (nodes[id].marker) {
                nodes[id].marker.setTooltipContent(newName);
            }
        };

        const delBtn = document.createElement('button');
        delBtn.innerHTML = '&#x274C;'; // X icon
        delBtn.style.background = 'none';
        delBtn.style.border = 'none';
        delBtn.style.cursor = 'pointer';
        delBtn.style.marginLeft = 'auto'; // Push to the right
        delBtn.title = '노드 삭제';
        delBtn.onclick = () => {
            if (nodes[id]) {
                if (nodes[id].marker) leafletMap.removeLayer(nodes[id].marker);
                if (nodes[id].polyline) leafletMap.removeLayer(nodes[id].polyline);
                delete nodes[id];
            }
            if (nodeCards[id]) delete nodeCards[id];
            if (nodeSettings[id]) {
                delete nodeSettings[id];
                saveSettings();
            }
            if (card && card.parentNode) {
                card.parentNode.removeChild(card);
            }
        };

        header.appendChild(colorPicker);
        header.appendChild(iconSelect);
        header.appendChild(nameInput);
        header.appendChild(delBtn);

        const stats = document.createElement('div');
        stats.style.fontSize = '12px';
        stats.style.color = '#555';
        
        const spanBat = document.createElement('span');
        const spanSnr = document.createElement('span');
        const spanTime = document.createElement('span');
        const spanCoords = document.createElement('div');
        spanCoords.style.fontSize = '10.5px';
        spanCoords.style.color = '#7f8c8d';
        spanCoords.style.marginTop = '4px';

        stats.appendChild(spanBat);
        stats.appendChild(document.createTextNode(' | '));
        stats.appendChild(spanSnr);
        stats.appendChild(document.createElement('br'));
        stats.appendChild(spanTime);
        stats.appendChild(spanCoords);


        const coordEditRow = document.createElement('div');
        coordEditRow.style.display = 'flex';
        coordEditRow.style.gap = '4px';
        coordEditRow.style.marginTop = '6px';
        coordEditRow.style.alignItems = 'center';

        const inputLat = document.createElement('input');
        inputLat.type = 'number';
        inputLat.id = `lat-input-${id}`;
        inputLat.step = '0.000001';
        inputLat.placeholder = '위도'; // 위도
        inputLat.style.width = '75px';
        inputLat.style.fontSize = '11px';
        inputLat.style.padding = '2px';
        inputLat.style.border = '1px solid #ccc';
        inputLat.style.borderRadius = '3px';

        const inputLng = document.createElement('input');
        inputLng.type = 'number';
        inputLng.id = `lng-input-${id}`;
        inputLng.step = '0.000001';
        inputLng.placeholder = '경도'; // 경도
        inputLng.style.width = '85px';
        inputLng.style.fontSize = '11px';
        inputLng.style.padding = '2px';
        inputLng.style.border = '1px solid #ccc';
        inputLng.style.borderRadius = '3px';

        if (nodes[id] && nodes[id].lat !== undefined && nodes[id].lat !== null) {
            inputLat.value = parseFloat(nodes[id].lat).toFixed(6);
        }
        if (nodes[id] && nodes[id].lng !== undefined && nodes[id].lng !== null) {
            inputLng.value = parseFloat(nodes[id].lng).toFixed(6);
        }

        const applyBtn = document.createElement('button');
        applyBtn.innerText = '적용'; // 적용
        applyBtn.style.fontSize = '11px';
        applyBtn.style.padding = '2px 6px';
        applyBtn.style.cursor = 'pointer';
        applyBtn.style.border = '1px solid #ccc';
        applyBtn.style.borderRadius = '3px';
        applyBtn.style.backgroundColor = '#f8f9fa';

        applyBtn.onclick = () => {
            const valLat = parseFloat(inputLat.value);
            const valLng = parseFloat(inputLng.value);
            if (!isNaN(valLat) && !isNaN(valLng) && valLat >= -90 && valLat <= 90 && valLng >= -180 && valLng <= 180) {
                // Save manually typed coordinates to settings
                nodeSettings[id].manualLat = valLat;
                nodeSettings[id].manualLng = valLng;
                saveSettings();

                nodes[id].lat = valLat;
                nodes[id].lng = valLng;

                const latlng = [valLat, valLng];
                if (leafletMap) {
                    const isLocalNode = nodes[id].isLocal;
                    if (!nodes[id].marker) {
                        nodes[id].marker = L.marker(latlng, isLocalNode ? { draggable: true } : {}).addTo(leafletMap);
                        nodes[id].marker.bindTooltip(nodeSettings[id].displayName || id, { 
                            permanent: true, 
                            direction: 'bottom', 
                            className: 'custom-node-label',
                            offset: [0, 16] 
                        });
                        updateMarkerIcon(id);

                        if (isLocalNode) {
                            nodes[id].marker.on('dragend', function(event) {
                                const marker = event.target;
                                const position = marker.getLatLng();
                                const dragLat = position.lat;
                                const dragLng = position.lng;

                                nodes[id].lat = dragLat;
                                nodes[id].lng = dragLng;

                                nodeSettings[id].manualLat = dragLat;
                                nodeSettings[id].manualLng = dragLng;
                                saveSettings();

                                if (nodeCards[id]) {
                                    if (nodeCards[id].inputLat) nodeCards[id].inputLat.value = dragLat.toFixed(6);
                                    if (nodeCards[id].inputLng) nodeCards[id].inputLng.value = dragLng.toFixed(6);
                                }

                                const lastHistoryPoint = nodes[id].history[nodes[id].history.length - 1];
                                if (!lastHistoryPoint || lastHistoryPoint[0] !== dragLat || lastHistoryPoint[1] !== dragLng) {
                                    nodes[id].history.push([dragLat, dragLng]);
                                    if (nodes[id].history.length > 100) {
                                        nodes[id].history.shift();
                                    }
                                }
                                if (nodes[id].polyline) {
                                    nodes[id].polyline.setLatLngs(nodes[id].history);
                                }

                                updateNodeCard(id, true, true);

                                addLog(`[Drag] Node ${nodeSettings[id].displayName || id} moved to lat: ${dragLat.toFixed(6)}, lng: ${dragLng.toFixed(6)}`);
                            });
                        }
                    } else {
                        nodes[id].marker.setLatLng(latlng);
                    }

                    const lastHistoryPoint = nodes[id].history[nodes[id].history.length - 1];
                    if (!lastHistoryPoint || lastHistoryPoint[0] !== valLat || lastHistoryPoint[1] !== valLng) {
                        nodes[id].history.push(latlng);
                        if (nodes[id].history.length > 100) {
                            nodes[id].history.shift();
                        }
                    }
                    if (!nodes[id].polyline) {
                        nodes[id].polyline = L.polyline(nodes[id].history, { color: nodeSettings[id].color || '#ff0000', weight: 2 }).addTo(leafletMap);
                    } else {
                        nodes[id].polyline.setLatLngs(nodes[id].history);
                    }
                }

                addLog(`[Manual] Node ${nodeSettings[id].displayName || id} updated to lat: ${valLat.toFixed(6)}, lng: ${valLng.toFixed(6)}`);
                updateNodeCard(id, true, true);
            } else {
                alert('위도(-90~90) 및 경도(-180~180)의 올바른 수치형을 입력하십시오.');
            }
        };

        coordEditRow.appendChild(inputLat);
        coordEditRow.appendChild(inputLng);
        coordEditRow.appendChild(applyBtn);

        card.appendChild(header);
        card.appendChild(stats);
        card.appendChild(coordEditRow);

        nodesListDiv.appendChild(card);

        nodeCards[id] = { cardDiv: card, spanBat, spanSnr, spanTime, spanCoords, inputLat, inputLng };
    }

    function updateNodeCard(id, hasValidCoords, shouldDrawOnMap) {
        if (!nodeCards[id]) return;
        const card = nodeCards[id];
        const node = nodes[id];
        card.spanBat.innerText = `Bat: ${node.battery}${typeof node.battery === 'number' ? '%' : ''}`;
        card.spanSnr.innerText = `SNR: ${node.snr}dB`;
        
        let gpsStatusText = '';
        if (node.isLocal) {
            gpsStatusText = '<span style="color:#9b59b6;font-weight:bold;">\ub85c\uceec(PC)</span>'; // 로컬(PC)
        } else {
            gpsStatusText = shouldDrawOnMap ? '<span style="color:#2ecc71;font-weight:bold;">GPS \uc218\uc2e0</span>' : '<span style="color:#e74c3c;font-weight:bold;">GPS \ub300\uae30</span>';
        }
        
        card.spanTime.innerHTML = `\uc2dc\uac04: ${node.lastSeen.toLocaleTimeString()} | ${gpsStatusText}`; // '시간:'
        card.cardDiv.style.opacity = '1'; // Reset opacity if it was offline

        
        if (hasValidCoords) {
            card.spanCoords.innerText = `\uc704\uce68: [${node.lat.toFixed(5)}, ${node.lng.toFixed(5)}]`; // '위치:'
            // Sync values to coordinate text inputs if they are not active/focused
            if (card.inputLat && document.activeElement !== card.inputLat) {
                card.inputLat.value = node.lat.toFixed(6);
            }
            if (card.inputLng && document.activeElement !== card.inputLng) {
                card.inputLng.value = node.lng.toFixed(6);
            }
        } else {
            card.spanCoords.innerText = `\uc704\uce68: \ub370\uc774\ud130 \uc5c6\uc74c`; // '위치: 데이터 없음'
        }
    }

    // Offline Checker Interval (Check every 30 seconds)
    setInterval(() => {
        const now = new Date();
        for (const id in nodes) {
            const node = nodes[id];
            const card = nodeCards[id];
            if (!node || !card || !node.lastSeen) continue;
            
            const diffMinutes = (now - node.lastSeen) / 60000;
            // Mark as offline if no update for 15 minutes
            if (diffMinutes > 15) {
                card.cardDiv.style.opacity = '0.5';
                if (!card.spanTime.innerHTML.includes('오프라인')) {
                    card.spanTime.innerHTML += ' <span style="color:#e74c3c;font-weight:bold;">(오프라인)</span>';
                }
            }
        }
    }, 30000);

    // Start
    if (document.readyState === 'complete') {
        init();
    } else {
        window.addEventListener('load', init);
    }

})();
