(function() {
    let leafletMap = null; // Renamed to avoid shadowing the global 'map' instance variable

    const nodes = {}; // id -> { marker, lastSeen, lat, lng, isLocal }
    const nodeCards = {}; // id -> { spanTime, spanCoords, inputLat, inputLng, coordEditRow }
    const nodeSettings = JSON.parse(localStorage.getItem('loraNodeSettings') || '{}');
    
    const maxLogLines = 15;
    const monitorLogs = [];

    let serialPort = null;
    let serialReader = null;
    let serialValidationTimer = null;
    let isSerialValidationFailed = false;

    // DOM Elements
    let container, contentContainer;
    let tabNodes, tabMonitor, tabConn;
    let nodesListDiv;
    let monitorLogDiv;
    let webSerialBtn;
    let pythonBridgeBtn;
    let pythonSocket = null;
    let isPanelOpen = false;

    // ==========================================
    // 🎨 UI/UX: 동적 CSS 스타일시트 주입 (말풍선 배경 투명화, 흰색 버퍼 테두리, 검정 폰트)
    // ==========================================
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
                -1.5px -1.5px 0 #ffffff, 
                 1.5px -1.5px 0 #ffffff, 
                -1.5px  1.5px 0 #ffffff, 
                 1.5px  1.5px 0 #ffffff,
                -1.5px  0px   0 #ffffff,
                 1.5px  0px   0 #ffffff,
                 0px   -1.5px 0 #ffffff,
                 0px    1.5px 0 #ffffff !important;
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

    // ==========================================
    // 🎨 UI/UX: 7대 분류 기관 옵션 및 전용 이모지 매핑 개편
    // ==========================================
    const iconTypes = {
        'hq': { 
            label: '\u26fa \uc9c0\ud718\ubcf8\ubd80', // ⛺ 지휘본부
            emoji: '\u26fa' 
        },
        'forest': { 
            label: '\ud83c\udf32 \uc0b0\ub9bc\uccad', // 🌲 산림청
            emoji: '\ud83c\udf32' 
        },
        'fire': { 
            label: '\ud83d\ude92 \uc18c\ubc29\uccad', // 🚒 소방청
            emoji: '\ud83d\ude92' 
        },
        'police': { 
            label: '\ud83d\ude93 \uacbd\ucc30', // 🚓 경찰
            emoji: '\ud83d\ude93' 
        },
        'military': { 
            label: '\ud83e\ude96 \uad6d\uad70', // 🪖 국군
            emoji: '\ud83e\ude96' 
        },
        'gov': { 
            label: '\ud83c\udfe2 \uc9c0\uc790\uccb4', // 🏢 지자체
            emoji: '\ud83c\udfe2' 
        },
        'park': { 
            label: '\u26f0\ufe0f \uad6d\ub9bd\uacf5\uc6d0', // ⛰️ 국립공원
            emoji: '\u26f0\ufe0f' 
        },
        'other': { 
            label: '\ud83d\udd34 \uae30\ud0c0', // 🔴 기타
            emoji: '\ud83d\udd34' 
        }
    };

    function init() {
        if (typeof map !== 'undefined' && map && typeof map.addLayer === 'function') {
            leafletMap = map;
            buildUI();
            addLog("[System] Leaflet Map instance captured successfully. (Ready for USB connection)");
        } else {
            setTimeout(init, 200);
        }
    }

    function getPcNodes() {
        try {
            return JSON.parse(localStorage.getItem('loraPcNodes')) || {};
        } catch(e) {
            return {};
        }
    }

    function setPcNode(id, state) {
        const pcNodes = getPcNodes();
        if (state) pcNodes[id] = true;
        else delete pcNodes[id];
        localStorage.setItem('loraPcNodes', JSON.stringify(pcNodes));
    }

    function saveSettings() {
        localStorage.setItem('loraNodeSettings', JSON.stringify(nodeSettings));
    }

    function getDragAfterElement(container, y) {
        const draggableElements = [...container.querySelectorAll('.modern-node-card:not(.dragging)')];
        return draggableElements.reduce((closest, child) => {
            const box = child.getBoundingClientRect();
            const offset = y - box.top - box.height / 2;
            if (offset < 0 && offset > closest.offset) {
                return { offset: offset, element: child };
            } else {
                return closest;
            }
        }, { offset: Number.NEGATIVE_INFINITY }).element;
    }
    
    function sortNodeCards() {
        try {
            const orderStr = localStorage.getItem('loraNodeOrder');
            if (!orderStr) return;
            const order = JSON.parse(orderStr);
            const cards = [...nodesListDiv.querySelectorAll('.modern-node-card')];
            cards.sort((a, b) => {
                const idxA = order.indexOf(a.dataset.nodeId);
                const idxB = order.indexOf(b.dataset.nodeId);
                if (idxA === -1 && idxB === -1) return 0;
                if (idxA === -1) return 1;
                if (idxB === -1) return -1;
                return idxA - idxB;
            });
            cards.forEach(c => nodesListDiv.appendChild(c));
        } catch(e) {}
    }

    function buildUI() {
        // 1. 컨테이너 (버튼과 패널을 모두 감싸는 래퍼 역할)
        container = document.createElement('div');
        container.style.position = 'absolute';
        container.style.top = '10px';
        container.style.right = '20px'; // 레이어 관리 버튼과 동일한 우측 정렬 유지
        container.style.zIndex = '1000';
        container.style.display = 'flex';
        container.style.flexDirection = 'column';
        container.style.alignItems = 'flex-end'; // 버튼을 우측 정렬

        // 2. 단독 플로팅 토글 버튼 (위성 지도 버튼 등과 동일한 스타일)
        const toggleBtn = document.createElement('div');
        toggleBtn.className = 'panel-toggle';
        toggleBtn.innerHTML = '&#x1F4E1; LoRa Monitor';
        toggleBtn.style.backgroundColor = '#475e78';
        toggleBtn.style.color = '#fff';
        toggleBtn.style.minWidth = '90px';
        toggleBtn.style.boxSizing = 'border-box';

        // 3. 패널 박스 (기존의 하얀 바탕 내용물 창)
        const panelBox = document.createElement('div');
        panelBox.className = 'panel-box lora-panel';
        panelBox.style.backgroundColor = '#fff';
        panelBox.style.padding = '10px';
        panelBox.style.borderRadius = '8px';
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
            toggleBtn.style.backgroundColor = isPanelOpen ? '#f59e0b' : '#475e78';
        };

        // 초기 색상 설정
        toggleBtn.style.backgroundColor = isPanelOpen ? '#f59e0b' : '#475e78';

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

        nodesListDiv = document.createElement('div');
        nodesListDiv.innerHTML = '<div style="color: #95a5a6; font-weight: bold; text-align: center; padding: 20px;">🔌 연결된 장치 없음</div>';
        tabNodes.appendChild(nodesListDiv);

        nodesListDiv.addEventListener('dragover', e => {
            e.preventDefault();
            const afterElement = getDragAfterElement(nodesListDiv, e.clientY);
            const draggable = document.querySelector('.modern-node-card.dragging');
            if (draggable) {
                if (afterElement == null) {
                    nodesListDiv.appendChild(draggable);
                } else {
                    nodesListDiv.insertBefore(draggable, afterElement);
                }
            }
        });

        monitorLogDiv = document.createElement('div');
        monitorLogDiv.style.backgroundColor = '#1e1e1e';
        monitorLogDiv.style.padding = '10px';
        monitorLogDiv.style.borderRadius = '5px';
        monitorLogDiv.style.overflowY = 'auto';
        monitorLogDiv.style.minHeight = '200px';
        monitorLogDiv.style.maxHeight = '300px';
        monitorLogDiv.style.display = 'flex';
        monitorLogDiv.style.flexDirection = 'column';
        tabMonitor.appendChild(monitorLogDiv);

        const connWrapper = document.createElement('div');
        connWrapper.style.display = 'flex';
        connWrapper.style.flexDirection = 'column';
        connWrapper.style.gap = '10px';

        const card = document.createElement('div');
        card.className = 'setup-card';
        
        const title = document.createElement('h4');
        title.innerText = 'LoRa 장치 연결';
        
        const desc = document.createElement('p');
        desc.innerText = '컴퓨터에 연결된 LoRa USB 장치(COM 포트)를 선택하여 통신을 시작합니다.';
        
        webSerialBtn = document.createElement('button');
        webSerialBtn.innerText = 'USB 장치 연결';
        webSerialBtn.className = 'setup-btn btn-primary';
        webSerialBtn.onclick = startWebSerial;

        pythonBridgeBtn = document.createElement('button');
        pythonBridgeBtn.innerText = '파이썬 브릿지 연결 (고급)';
        pythonBridgeBtn.className = 'setup-btn btn-primary';
        pythonBridgeBtn.style.marginTop = '10px';
        pythonBridgeBtn.style.backgroundColor = '#9b59b6';
        pythonBridgeBtn.onclick = startPythonBridge;

        card.appendChild(title);
        card.appendChild(desc);
        card.appendChild(webSerialBtn);
        card.appendChild(pythonBridgeBtn);

        connWrapper.appendChild(card);

        tabConn.appendChild(connWrapper);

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

        const mapWrapper = document.getElementById('map-wrapper');
        if (mapWrapper) {
            mapWrapper.appendChild(container);
        } else {
            document.body.appendChild(container);
        }
    }


    // --- Monitor Log Logic ---
    function addLog(msg) {
        let type = 'info';
        let icon = '💬';
        let parsedMsg = msg;

        if (msg.includes('[WS]') || msg.includes('[Serial]') || msg.includes('[System]')) {
            type = 'system';
            icon = '🔗';
        } else if (msg.includes('{"type": "status"')) {
            type = 'system';
            icon = '🔌';
            if (msg.includes('"hardware_connected": false')) {
                parsedMsg = '하드웨어 미연결 상태 감지';
            } else {
                parsedMsg = '하드웨어 연결 상태 감지됨';
            }
        } else if (msg === '[]' || msg.includes('"nodes": []')) {
            // 빈 데이터는 너무 자주 와서 로그 창을 더럽히므로 무시
            return;
        } else if (msg.startsWith('{') || msg.startsWith('[')) {
            type = 'data';
            icon = '📍';
            parsedMsg = '데이터 수신: ' + msg.substring(0, 50) + (msg.length > 50 ? '...' : '');
        }

        const timeStr = new Date().toLocaleTimeString();
        
        const logItem = document.createElement('div');
        logItem.style.padding = '3px 5px';
        logItem.style.marginBottom = '2px';
        logItem.style.borderRadius = '4px';
        logItem.style.border = '1px solid #333';
        logItem.style.fontSize = '12px';
        logItem.style.wordBreak = 'break-all';
        logItem.style.fontFamily = 'monospace';

        if (type === 'system') {
            logItem.style.color = '#8ab4f8';
            logItem.style.backgroundColor = 'rgba(138, 180, 248, 0.1)';
        } else if (type === 'data') {
            logItem.style.color = '#81c995';
            logItem.style.backgroundColor = 'rgba(129, 201, 149, 0.1)';
        } else {
            logItem.style.color = '#e8eaed';
            logItem.style.backgroundColor = 'rgba(255, 255, 255, 0.05)';
        }

        logItem.innerHTML = `<span style="color:#9aa0a6; font-size:10px;">[${timeStr}]</span> <span style="font-size:10px; margin:0 2px;">${icon}</span>${parsedMsg}`;

        if (monitorLogDiv) {
            monitorLogDiv.appendChild(logItem);
            while (monitorLogDiv.children.length > maxLogLines) {
                monitorLogDiv.removeChild(monitorLogDiv.firstChild);
            }
            monitorLogDiv.scrollTop = monitorLogDiv.scrollHeight;
        }
    }

    function parseNmeaCoordinate(rawStr, isNegative) {
        if (!rawStr) return null;
        const dotIdx = rawStr.indexOf('.');
        if (dotIdx === -1) return null;
        
        const minutesStart = Math.max(0, dotIdx - 2);
        const degStr = rawStr.substring(0, minutesStart);
        const minStr = rawStr.substring(minutesStart);
        
        const degrees = parseFloat(degStr || 0);
        const minutes = parseFloat(minStr || 0);
        
        let val = degrees + (minutes / 60);
        if (isNegative) val = -val;
        return val;
    }


    async function startPythonBridge() {
        if (pythonSocket) {
            try { pythonSocket.send(JSON.stringify({action: 'stop_monitor'})); } catch(e) {}
            pythonSocket.close();
            return;
        }
        // Web Serial 사용 중이면 먼저 해제
        if (serialPort) {
            if (serialReader) {
                try { await serialReader.cancel(); } catch(e) {}
            }
            // 포트 해제는 finally 블록에서 처리됨
        }
        
        try {
            pythonSocket = new WebSocket('ws://localhost:8765');
            
            pythonSocket.onopen = function() {
                addLog('[Python Bridge] Connected to background service');
                // 서버에 기기 모니터링 시작 명령 전송
                pythonSocket.send(JSON.stringify({action: 'start_monitor'}));
                if (pythonBridgeBtn) {
                    pythonBridgeBtn.innerText = '파이썬 브릿지 연결 해제';
                    pythonBridgeBtn.className = 'setup-btn btn-danger';
                }
                if (nodesListDiv) {
                    nodesListDiv.innerHTML = '<div style="color: #9b59b6; font-weight: bold; text-align: center; padding: 20px;">🐍 파이썬 브릿지로 수신 대기 중...</div>';
                }
            };
            
            pythonSocket.onmessage = function(event) {
                try {
                    const parsed = JSON.parse(event.data);
                    // status 메시지 처리 (하드웨어 연결 상태)
                    if (parsed.type === 'status') {
                        addLog('[Python Bridge] Hardware: ' + (parsed.hardware_connected ? '연결됨' : '대기 중'));
                        return;
                    }
                    // 배열인 경우: 서버가 전체 노드 목록을 한 번에 전송
                    const nodeList = Array.isArray(parsed) ? parsed : [parsed];
                    nodeList.forEach(function(data) {
                        if (!data || !data.nodeId) return;
                        // current_coordinate를 lat/lng로 펼침
                        if (data.current_coordinate) {
                            data.lat = data.current_coordinate.lat;
                            data.lng = data.current_coordinate.lng;
                        }
                        data.id = data.nodeId;
                        handleNodeData(data);
                    });
                } catch(e) {
                    console.error('Bridge parse error:', e);
                }
            };
            
            pythonSocket.onclose = function() {
                addLog('[Python Bridge] Disconnected');
                pythonSocket = null;
                if (pythonBridgeBtn) {
                    pythonBridgeBtn.innerText = '파이썬 브릿지 연결 (고급)';
                    pythonBridgeBtn.className = 'setup-btn btn-primary';
                }
                if (nodesListDiv) {
                    nodesListDiv.innerHTML = '<div style="color: #95a5a6; font-weight: bold; text-align: center; padding: 20px;">🔌 연결된 장치 없음</div>';
                }
                // 맵 마커 및 노드 데이터 정리
                for (const id in nodes) {
                    if (nodes[id].marker) leafletMap.removeLayer(nodes[id].marker);
                    if (nodes[id].polyline) leafletMap.removeLayer(nodes[id].polyline);
                    delete nodes[id];
                }
                for (let key in nodeCards) {
                    delete nodeCards[key];
                }
            };
            
            pythonSocket.onerror = function(err) {
                addLog('[Python Bridge] Connection error. Is the bridge running?');
                alert("파이썬 브릿지 프로세스가 실행되지 않았거나 연결에 실패했습니다.\nrun.bat 또는 python meshtastic_bridge.py 를 실행해주세요.");
                if (pythonSocket) pythonSocket.close();
            };
            
        } catch (e) {
            addLog('[Python Bridge] Failed to initialize');
        }
    }

    async function startWebSerial() {
        // 파이썬 브릿지 사용 중이면 먼저 해제
        if (pythonSocket) {
            try { pythonSocket.send(JSON.stringify({action: 'stop_monitor'})); } catch(e) {}
            pythonSocket.close();
            pythonSocket = null;
        }
        if (!navigator.serial) {
            alert("이 브라우저(또는 HTTP 환경)에서는 Web Serial API를 지원하지 않습니다.\nHTTPS 환경이나 크롬/엣지 브라우저를 사용해 주세요.");
            return;
        }
        try {
            if (serialPort) {
                if (serialValidationTimer) clearTimeout(serialValidationTimer);
                if (serialReader) {
                    await serialReader.cancel();
                }
                return;
            }

            serialPort = await navigator.serial.requestPort();
            await serialPort.open({ baudRate: 115200 });
            webSerialBtn.innerText = '장치 연결 해제';
            webSerialBtn.className = 'setup-btn btn-danger';
            addLog('[Serial] Port opened at 115200');
            nodesListDiv.innerHTML = '<div style="color: #f39c12; font-weight: bold; text-align: center; padding: 20px;">⏳ 장치 확인 중...</div>';

            let validDataReceived = false;
            isSerialValidationFailed = false;
            if (serialValidationTimer) clearTimeout(serialValidationTimer);
            serialValidationTimer = setTimeout(async () => {
                if (!validDataReceived && serialPort) {
                    addLog('[Serial] Validation failed: No valid LoRa data received in 5 minutes.');
                    isSerialValidationFailed = true;
                    if (serialReader) {
                        await serialReader.cancel();
                    }
                }
            }, 300000);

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
                    buffer = lines.pop();
                    for (let line of lines) {
                        line = line.trim();
                        if (line) {
                            addLog(`[Serial] ${line}`);
                            
                            try {
                                const data = JSON.parse(line);
                                if (!validDataReceived) {
                                    validDataReceived = true;
                                    clearTimeout(serialValidationTimer);
                                    nodesListDiv.innerHTML = '';
                                }
                                handleNodeData(data);
                                continue;
                            } catch (e) {
                                // Ignore json parse fail for console logs
                            }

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
                                    if (!validDataReceived) {
                                        validDataReceived = true;
                                        clearTimeout(serialValidationTimer);
                                        nodesListDiv.innerHTML = '';
                                    }
                                    handleNodeData(parsedNodeData);
                                }
                                continue;
                            }

                            if (line.startsWith("$") && line.includes("GGA")) {
                                const parts = line.split(',');
                                if (parts.length >= 10) {
                                    const rawLatStr = parts[2];
                                    const ns = parts[3];
                                    const rawLonStr = parts[4];
                                    const ew = parts[5];
                                    const fixQuality = parseInt(parts[6]);
                                    const satsStr = parts[7];
                                    const altStr = parts[9];

                                    // fixQuality=0은 GPS Fix 없음 → 좌표 무효, 무시
                                    if (isNaN(fixQuality) || fixQuality === 0) {
                                        continue;
                                    }

                                    const latVal = parseNmeaCoordinate(rawLatStr, ns === 'S');
                                    const lonVal = parseNmeaCoordinate(rawLonStr, ew === 'W');
                                    const altitude = parseFloat(altStr);
                                    const satellites = parseInt(satsStr);

                                    if (latVal !== null && lonVal !== null) {
                                        const parsedNodeData = {
                                            id: "Local_GPS",
                                            name: "로컬 GPS (NMEA)",
                                            lat: latVal,
                                            lon: lonVal,
                                            altitude: isNaN(altitude) ? undefined : altitude,
                                            satellites: isNaN(satellites) ? undefined : satellites,
                                            isLocal: true
                                        };
                                        if (!validDataReceived) {
                                            validDataReceived = true;
                                            clearTimeout(serialValidationTimer);
                                            nodesListDiv.innerHTML = '';
                                        }
                                        handleNodeData(parsedNodeData);
                                    }
                                }
                                continue;
                            }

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
                                        if (!validDataReceived) {
                                            validDataReceived = true;
                                            clearTimeout(serialValidationTimer);
                                            nodesListDiv.innerHTML = '';
                                        }
                                        handleNodeData(parsedNodeData);
                                    }
                                }
                                continue;
                            }
                        }
                    }
                }
            }
        } catch (error) {
            addLog(`[Serial] Error or Disconnected`);
        } finally {
            if (serialReader) {
                try { serialReader.releaseLock(); } catch(e) {}
            }
            if (serialPort) {
                try { await serialPort.close(); } catch(e) {}
                serialPort = null;
            }
            if (webSerialBtn) {
                webSerialBtn.innerText = 'USB 장치 연결';
                webSerialBtn.className = 'setup-btn btn-primary';
            }
            if (nodesListDiv) {
                if (isSerialValidationFailed) {
                    nodesListDiv.innerHTML = '<div style="color: #e74c3c; font-weight: bold; text-align: center; padding: 20px;">⚠️ LoRa 장비 응답 없음</div>';
                } else {
                    nodesListDiv.innerHTML = '<div style="color: #95a5a6; font-weight: bold; text-align: center; padding: 20px;">🔌 연결된 장치 없음</div>';
                }
            }
            // Clear hardware data when disconnecting
            for (const id in nodes) {
                if (nodes[id].marker) leafletMap.removeLayer(nodes[id].marker);
                if (nodes[id].polyline) leafletMap.removeLayer(nodes[id].polyline);
                delete nodes[id];
            }
            for (let key in nodeCards) {
                delete nodeCards[key];
            }
            addLog('[Serial] Closed');
        }
    }

    // ==========================================
    // 🎨 UI/UX: 노드 마커 그리기 (점 흔적을 완전 소거하고 깔끔한 이모지만 표출)
    // ==========================================
    function updateMarkerIcon(id) {
        if (!nodes[id] || !nodes[id].marker) return;
        const settings = nodeSettings[id];
        const type = settings.iconType || 'other';
        const color = settings.color || '#ff0000';
        const emoji = iconTypes[type] ? iconTypes[type].emoji : '\ud83d\udd34';
        
        let htmlContent = '';
        if (emoji === '\ud83d\udd34') { // 🔴 기타 옵션은 기존의 동적 컬러 도트 출력
            htmlContent = `
            <div style="position: relative; width: 32px; height: 32px; display: flex; align-items: center; justify-content: center;">
                <div class="lora-pulse-ring" style="background-color: ${color}; width: 14px; height: 14px;"></div>
                <div style="background-color: ${color}; width: 14px; height: 14px; border: 2.5px solid #ffffff; border-radius: 50%; box-shadow: 0 0 6px rgba(0, 0, 0, 0.45); position: relative; z-index: 2;"></div>
            </div>`;
        } else {
            // 다른 6대 공공기관 분류는 앵커 점 없이 오직 깨끗한 본연의 이모지만 표출
            htmlContent = `
            <div style="position: relative; width: 32px; height: 32px; display: flex; align-items: center; justify-content: center;">
                <div class="lora-pulse-ring" style="background-color: ${color}; width: 20px; height: 20px;"></div>
                <div style="font-size: 24px; filter: drop-shadow(0px 0px 3px rgba(0,0,0,0.5)); position: relative; z-index: 2;">${emoji}</div>
            </div>`;
        }
        
        const customIcon = L.divIcon({
            className: 'custom-lora-icon',
            html: htmlContent,
            iconSize: [32, 32],
            iconAnchor: [16, 16]
        });
        
        nodes[id].marker.setIcon(customIcon);
    }

    function handleNodeData(data) {
        try {
            const id = data.id || data.nodeId;
            if (!id) return;

            let lat = parseFloat(data.lat !== undefined ? data.lat : data.latitude);
            let lng = parseFloat(data.lng !== undefined ? data.lng : (data.lon !== undefined ? data.lon : data.longitude));

            if (isNaN(lat) || isNaN(lng)) {
                const coord = data.current_coordinate || data.position || {};
                lat = parseFloat(coord.lat !== undefined ? coord.lat : coord.latitude);
                lng = parseFloat(coord.lng !== undefined ? coord.lng : (coord.lon !== undefined ? coord.lon : coord.longitude));
            }

            if (!isNaN(lat) && !isNaN(lng)) {
                if (Math.abs(lat) > 90 || Math.abs(lng) > 180) {
                    if (Math.abs(lat) > 1000 || Math.abs(lng) > 1000) {
                        lat = lat / 10000000.0;
                        lng = lng / 10000000.0;
                    }
                }
            }

            // 👨💻 Core Logic: 로컬(PC) 및 게이트웨이 기기 탐지 (다중 지정 지원)
            const pcNodes = getPcNodes();
            const isLocal = !!pcNodes[id];

            if (!nodeSettings[id]) {
                nodeSettings[id] = { displayName: data.name || `Node ${id}`, color: '#ff0000', iconType: 'other' };
                saveSettings();
            }
            const settings = nodeSettings[id];

            // 👨💻 Core Logic: 수동 설정 위경도 오버라이드 (PC 로컬 노드 한정)
            // ⚠️ 핵심 보호: 일반 LoRa 노드는 절대 수동 좌표로 덮어쓰지 않음
            if (isLocal && settings.manualLat !== undefined && settings.manualLng !== undefined && settings.manualLat !== null && settings.manualLng !== null) {
                lat = parseFloat(settings.manualLat);
                lng = parseFloat(settings.manualLng);
            }

            // (0,0) 좌표는 GPS Fix 실패 시 펌웨어가 뱉는 기본값 → 무효 처리
            const hasValidCoords = !isNaN(lat) && !isNaN(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180 && !(lat === 0 && lng === 0);
            const shouldDrawOnMap = hasValidCoords;

            if (!nodes[id]) {
                nodes[id] = {
                    marker: null,
                    isLocal: isLocal  // ⚠️ 카드 생성 전에 isLocal 먼저 설정
                };
                createNodeCard(id);
            }
            nodes[id].isLocal = isLocal; // 매번 갱신 (기존 노드도 업데이트)

            if (shouldDrawOnMap && leafletMap) {
                const latlng = [lat, lng];
                if (!nodes[id].marker) {
                    // 👨💻 Core Logic: 로컬 PC 노드인 경우 드래그 가능 옵션 부여
                    nodes[id].marker = L.marker(latlng, isLocal ? { draggable: true } : {}).addTo(leafletMap);
                    
                    // 🎨 UI/UX: 말풍선 제거 및 글자 아웃라인, 정중앙 하단 배치 적용
                    nodes[id].marker.bindTooltip(settings.displayName, { 
                        permanent: true, 
                        direction: 'bottom', 
                        className: 'custom-node-label',
                        offset: [0, 8] 
                    });
                    updateMarkerIcon(id);

                    if (isLocal) {
                        nodes[id].marker.dragging.enable();
                        // 👨💻 Core Logic: 드래그 종료 시 좌표 업데이트 및 localStorage 영구 캐싱
                        if (!nodes[id].dragBound) {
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

                                // 대원 카드 폼 입력값 동기화
                                if (nodeCards[id]) {
                                    if (nodeCards[id].inputLat) nodeCards[id].inputLat.value = dragLat.toFixed(6);
                                    if (nodeCards[id].inputLng) nodeCards[id].inputLng.value = dragLng.toFixed(6);
                                }

                                updateNodeCard(id, true, true);
                                addLog(`[Drag] Node ${settings.displayName || id} moved to lat: ${dragLat.toFixed(6)}, lng: ${dragLng.toFixed(6)}`);
                            });
                            nodes[id].dragBound = true;
                        }
                    } else {
                        nodes[id].marker.dragging.disable();
                    }
                } else {
                    nodes[id].marker.setLatLng(latlng);
                    
                    // 동적 isLocal 승격 시 드래그 기능 활성화
                    if (isLocal) {
                        if (nodes[id].marker.dragging) nodes[id].marker.dragging.enable();
                        if (!nodes[id].dragBound) {
                            nodes[id].marker.on('dragend', function(event) {
                                const position = event.target.getLatLng();
                                nodes[id].lat = position.lat;
                                nodes[id].lng = position.lng;
                                nodeSettings[id].manualLat = position.lat;
                                nodeSettings[id].manualLng = position.lng;
                                saveSettings();
                                if (nodeCards[id]) {
                                    if (nodeCards[id].inputLat) nodeCards[id].inputLat.value = position.lat.toFixed(6);
                                    if (nodeCards[id].inputLng) nodeCards[id].inputLng.value = position.lng.toFixed(6);
                                }
                                updateNodeCard(id, true, true);
                                addLog(`[Drag] Node ${settings.displayName || id} -> lat: ${position.lat.toFixed(6)}, lng: ${position.lng.toFixed(6)}`);
                            });
                            nodes[id].dragBound = true;
                        }
                    } else {
                        if (nodes[id].marker.dragging) nodes[id].marker.dragging.disable();
                    }
                }
            }

            // last_received: ISO 문자열이면 직접 파싱, Unix timestamp면 *1000 변환
            if (data.last_received) {
                const ts = typeof data.last_received === 'string' ? new Date(data.last_received) : new Date(data.last_received * 1000);
                nodes[id].lastSeen = isNaN(ts.getTime()) ? new Date() : ts;
            } else {
                nodes[id].lastSeen = new Date();
            }

            nodes[id].lat = hasValidCoords ? lat : null;
            nodes[id].lng = hasValidCoords ? lng : null;
            nodes[id].isLocal = isLocal;

            updateNodeCard(id, hasValidCoords, shouldDrawOnMap);
        } catch (err) {
            addLog(`[Render Error] ${err.message}`);
            console.error("Map rendering failed:", err);
        }
    }

    function createNodeCard(id) {
        const card = document.createElement('div');
        card.className = 'modern-node-card';
        card.dataset.nodeId = id;
        card.draggable = true;
        
        card.addEventListener('dragstart', (e) => {
            card.classList.add('dragging');
        });
        card.addEventListener('dragend', () => {
            card.classList.remove('dragging');
            const order = [...nodesListDiv.querySelectorAll('.modern-node-card')].map(c => c.dataset.nodeId);
            localStorage.setItem('loraNodeOrder', JSON.stringify(order));
        });

        // 카드 클릭 시 해당 노드 위치로 지도 이동 (입력 요소 클릭 시 제외)
        card.addEventListener('click', (e) => {
            if (['INPUT', 'SELECT', 'BUTTON', 'LABEL'].includes(e.target.tagName)) return;
            const n = nodes[id];
            if (n && n.lat !== undefined && n.lng !== undefined && leafletMap) {
                leafletMap.setView([n.lat, n.lng], 17);
            }
        });

        const header = document.createElement('div');
        header.style.display = 'flex';
        header.style.alignItems = 'center';
        header.style.justifyContent = 'space-between';
        header.style.marginBottom = '8px';

        const headerLeft = document.createElement('div');
        headerLeft.style.display = 'flex';
        headerLeft.style.alignItems = 'center';
        headerLeft.style.gap = '6px';

        const dragHandle = document.createElement('span');
        dragHandle.className = 'drag-handle';
        dragHandle.innerHTML = '&#9776;'; // ☰ icon

        const colorPicker = document.createElement('input');
        colorPicker.type = 'color';
        colorPicker.value = nodeSettings[id].color;
        colorPicker.style.width = '24px';
        colorPicker.style.height = '24px';
        colorPicker.style.padding = '0';
        colorPicker.style.border = 'none';
        colorPicker.style.cursor = 'pointer';
        colorPicker.style.backgroundColor = 'transparent';
        colorPicker.oninput = (e) => {
            const newColor = e.target.value;
            nodeSettings[id].color = newColor;
            saveSettings();
            updateMarkerIcon(id);
        };

        const iconSelect = document.createElement('select');
        iconSelect.style.fontSize = '12px';
        iconSelect.style.padding = '2px 4px';
        iconSelect.style.border = '1px solid #e0e0e0';
        iconSelect.style.borderRadius = '4px';
        iconSelect.style.outline = 'none';
        iconSelect.style.cursor = 'pointer';
        iconSelect.style.backgroundColor = '#f9f9f9';
        
        for (let key in iconTypes) {
            const opt = document.createElement('option');
            opt.value = key;
            opt.innerText = iconTypes[key].label;
            if (key === (nodeSettings[id].iconType || 'other')) {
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
        nameInput.style.minWidth = '50px';
        nameInput.style.width = '100%';
        nameInput.style.fontSize = '12px';
        nameInput.style.padding = '3px 6px';
        nameInput.style.border = '1px solid #e0e0e0';
        nameInput.style.borderRadius = '4px';
        nameInput.style.outline = 'none';
        nameInput.onfocus = () => { nameInput.style.borderColor = '#9b59b6'; };
        nameInput.onblur = () => { nameInput.style.borderColor = '#e0e0e0'; };
        nameInput.onchange = (e) => {
            const newName = e.target.value;
            nodeSettings[id].displayName = newName;
            saveSettings();
            if (nodes[id].marker) {
                nodes[id].marker.setTooltipContent(newName);
            }
        };

        headerLeft.appendChild(dragHandle);
        headerLeft.appendChild(colorPicker);
        headerLeft.appendChild(iconSelect);
        headerLeft.appendChild(nameInput);

        const delBtn = document.createElement('button');
        delBtn.innerHTML = '&times;'; // Subtle UI X
        delBtn.style.background = 'none';
        delBtn.style.border = 'none';
        delBtn.style.cursor = 'pointer';
        delBtn.style.fontSize = '20px';
        delBtn.style.fontWeight = 'bold';
        delBtn.style.color = '#aaa';
        delBtn.style.padding = '0 0 0 5px';
        delBtn.style.lineHeight = '1';
        delBtn.title = '노드 숨기기/삭제';
        delBtn.onmouseenter = () => { delBtn.style.color = '#e74c3c'; };
        delBtn.onmouseleave = () => { delBtn.style.color = '#aaa'; };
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

        const pcAssignWrapper = document.createElement('div');
        pcAssignWrapper.className = 'pc-toggle-wrapper';

        const pcAssignLabelText = document.createElement('span');
        pcAssignLabelText.className = 'pc-toggle-label';
        pcAssignLabelText.innerText = '\uc218\ub3d9 \uc704\uce58 \uc870\uc815';

        const switchLabel = document.createElement('label');
        switchLabel.className = 'switch';

        const pcAssignChk = document.createElement('input');
        pcAssignChk.type = 'checkbox';
        pcAssignChk.className = 'pc-checkbox';
        pcAssignChk.id = `pc-chk-${id}`;
        
        const pcNodesInit = getPcNodes();
        if (pcNodesInit[id]) {
            pcAssignChk.checked = true;
        }

        pcAssignChk.onchange = (e) => {
            if (e.target.checked) {
                setPcNode(id, true);
                nodes[id].isLocal = true;

                if (nodes[id].marker) {
                    if (nodes[id].marker.dragging) nodes[id].marker.dragging.enable();
                    if (!nodes[id].dragBound) {
                        nodes[id].marker.on('dragend', function(event) {
                            const position = event.target.getLatLng();
                            nodes[id].lat = position.lat;
                            nodes[id].lng = position.lng;
                            nodeSettings[id].manualLat = position.lat;
                            nodeSettings[id].manualLng = position.lng;
                            saveSettings();
                            if (nodeCards[id]) {
                                if (nodeCards[id].inputLat) nodeCards[id].inputLat.value = position.lat.toFixed(6);
                                if (nodeCards[id].inputLng) nodeCards[id].inputLng.value = position.lng.toFixed(6);
                            }
                            updateNodeCard(id, true, true);
                            addLog(`[Drag] Node ${nodeSettings[id].displayName || id} -> lat: ${position.lat.toFixed(6)}, lng: ${position.lng.toFixed(6)}`);
                        });
                        nodes[id].dragBound = true;
                    }
                }
                if (nodeCards[id] && nodeCards[id].coordEditRow) {
                    nodeCards[id].coordEditRow.style.display = 'flex';
                }
                updateNodeCard(id, true, true);
            } else {
                setPcNode(id, false);
                nodes[id].isLocal = false;

                if (nodes[id].marker && nodes[id].marker.dragging) {
                    nodes[id].marker.dragging.disable();
                }
                if (nodeCards[id] && nodeCards[id].coordEditRow) {
                    nodeCards[id].coordEditRow.style.display = 'none';
                }
                
                delete nodeSettings[id].manualLat;
                delete nodeSettings[id].manualLng;
                saveSettings();
                
                updateNodeCard(id, true, true);
            }
        };

        const slider = document.createElement('span');
        slider.className = 'slider';

        switchLabel.appendChild(pcAssignChk);
        switchLabel.appendChild(slider);
        
        pcAssignWrapper.appendChild(pcAssignLabelText);
        pcAssignWrapper.appendChild(switchLabel);

        header.appendChild(headerLeft);
        header.appendChild(delBtn);
        // header.appendChild(pcAssignWrapper); removed to avoid horizontal overflow

        const bodyContainer = document.createElement('div');
        bodyContainer.style.display = 'flex';
        bodyContainer.style.justifyContent = 'space-between';
        bodyContainer.style.alignItems = 'flex-end';
        bodyContainer.style.marginTop = '4px';

        const stats = document.createElement('div');
        stats.style.fontSize = '12px';
        stats.style.color = '#555';
        
        
        const spanTime = document.createElement('span');
        const spanCoords = document.createElement('div');
        spanCoords.style.fontSize = '10.5px';
        spanCoords.style.color = '#7f8c8d';
        spanCoords.style.marginTop = '4px';

        
        stats.appendChild(spanTime);
        stats.appendChild(spanCoords);

        bodyContainer.appendChild(stats);
        bodyContainer.appendChild(pcAssignWrapper);

        // ==========================================
        // 👨💻 Core Logic: 수동 좌표 수정 인풋창 (PC 로컬 노드 전용 동적 렌더링)
        // ==========================================
        let inputLat = document.createElement('input');
        let inputLng = document.createElement('input');
        const coordEditRow = document.createElement('div');
        coordEditRow.style.display = 'none'; // 기본: 숨김 (updateNodeCard에서 동적 표시)
        coordEditRow.style.gap = '4px';
        coordEditRow.style.marginTop = '6px';
        coordEditRow.style.alignItems = 'center';

        inputLat.type = 'number';
        inputLat.id = `lat-input-${id}`;
        inputLat.step = '0.000001';
        inputLat.placeholder = '\uc704\ub3c4'; // 위도
        inputLat.style.width = '75px';
        inputLat.style.fontSize = '11px';
        inputLat.style.padding = '2px';
        inputLat.style.border = '1px solid #ccc';
        inputLat.style.borderRadius = '3px';

            inputLng = document.createElement('input');
            inputLng.type = 'number';
            inputLng.id = `lng-input-${id}`;
            inputLng.step = '0.000001';
            inputLng.placeholder = '\uacbd\ub3c4'; // 경도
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
            applyBtn.innerText = '\uc801\uc6a9'; // '적용'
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
                    nodeSettings[id].manualLat = valLat;
                    nodeSettings[id].manualLng = valLng;
                    saveSettings();

                    nodes[id].lat = valLat;
                    nodes[id].lng = valLng;

                    const latlng = [valLat, valLng];
                    if (leafletMap) {
                        if (nodes[id].marker) {
                            nodes[id].marker.setLatLng(latlng);
                        }
                    }

                    addLog(`[Manual] ${nodeSettings[id].displayName || id} -> lat: ${valLat.toFixed(6)}, lng: ${valLng.toFixed(6)}`);
                    updateNodeCard(id, true, true);
                } else {
                    alert('\uc720\ud6a8\ud55c \uc704\ub3c4(-90~90) \ubc0f \uacbd\ub3c4(-180~180)\uc758 \uc62c\ubc14\ub978 \uc218\uce58\ud615\uc744 \uc785\ub825\ud558\uc2ed\uc2dc\uc624.');
                }
            };

            coordEditRow.appendChild(inputLat);
            coordEditRow.appendChild(inputLng);
            coordEditRow.appendChild(applyBtn);

        card.appendChild(header);
        card.appendChild(bodyContainer);
        card.appendChild(coordEditRow);

        nodesListDiv.appendChild(card);
        sortNodeCards();

        nodeCards[id] = { cardDiv: card, spanTime, spanCoords, inputLat, inputLng, coordEditRow };
    }

    function updateNodeCard(id, hasValidCoords, shouldDrawOnMap) {
        if (!nodeCards[id]) return;
        const card = nodeCards[id];
        const node = nodes[id];
        
        
        let gpsStatusText = '';
        if (node.isLocal) {
            const hasManual = nodeSettings[id] && nodeSettings[id].manualLat != null && nodeSettings[id].manualLng != null;
            if (hasManual) {
                gpsStatusText = '<span style="color:#9b59b6;font-weight:bold;">\uc218\ub3d9 \uc704\uce58</span>'; // 수동 위치
            } else {
                gpsStatusText = shouldDrawOnMap ? '<span style="color:#2ecc71;font-weight:bold;">GPS \uc218\uc2e0</span>' : '<span style="color:#e67e22;font-weight:bold;">\uc218\ub3d9 \uc124\uc815 \ub300\uae30</span>'; // GPS 수신 / 수동 설정 대기
            }
            if (card.coordEditRow) card.coordEditRow.style.display = 'flex';
        } else {
            gpsStatusText = shouldDrawOnMap ? '<span style="color:#2ecc71;font-weight:bold;">GPS \uc218\uc2e0</span>' : '<span style="color:#e74c3c;font-weight:bold;">GPS \ub300\uae30</span>';
            if (card.coordEditRow) card.coordEditRow.style.display = 'none';
        }
        
        card.spanTime.innerHTML = `\uc2dc\uac04: ${node.lastSeen.toLocaleTimeString()} | ${gpsStatusText}`; // '시간:'
        card.cardDiv.style.opacity = '1'; // Reset opacity if it was offline

        
        if (hasValidCoords) {
            card.spanCoords.innerText = `\uc704\uce58: [${node.lat.toFixed(5)}, ${node.lng.toFixed(5)}]`; // '위치:'
            if (card.inputLat && document.activeElement !== card.inputLat) {
                card.inputLat.value = node.lat.toFixed(6);
            }
            if (card.inputLng && document.activeElement !== card.inputLng) {
                card.inputLng.value = node.lng.toFixed(6);
            }
        } else {
            card.spanCoords.innerText = `\uc704\uce58: \ub370\uc774\ud130 \uc5c6\uc74c`; // '위치: 데이터 없음'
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



    window.addEventListener('load', () => {
        try {
            window.moveTo(0, 0);
            window.resizeTo(screen.availWidth, screen.availHeight);
        } catch(e) {}

        let savedMap = localStorage.getItem('gps_sit_data');
        let savedDash = localStorage.getItem('dash_auto_save_data');
        let hasMap = savedMap && savedMap !== '[]';
        let hasDash = savedDash && savedDash.length > 5 && savedDash !== '{}';
        
        // 팝업은 항상 띄우되, 저장된 데이터가 전혀 없으면 불러오기 버튼만 비활성화
        if (!hasMap && !hasDash) {
            const btn = document.getElementById('btnLoadPrevious');
            if(btn) {
                btn.disabled = true;
                btn.innerText = "🟠 이전 작업 이어서 하기 (저장된 데이터 없음)";
                btn.style.background = "#bdc3c7";
                btn.style.cursor = "not-allowed";
            }
        } else if (!hasMap && hasDash) {
            // 지도에 그린 객체(상황도)는 없고, 패널(대시보드) 텍스트 데이터만 있는 경우
            // 이어서 하기를 허용해야 대시보드 데이터를 살릴 수 있으므로 활성화 상태 유지!
            const btn = document.getElementById('btnLoadPrevious');
            if(btn) {
                // 버튼 텍스트만 살짝 변경해서 사용자에게 알려줌
                btn.innerText = "🟠 대시보드 이어서 하기 (상황도 객체 없음)";
            }
        }
    });

    if (document.readyState === 'complete') {
        init();
    } else {
        window.addEventListener('load', init);
    }

})();
