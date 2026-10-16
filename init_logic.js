window.addEventListener('load', async () => {
    try {
        window.moveTo(0, 0);
        window.resizeTo(screen.availWidth, screen.availHeight);
    } catch(e) {}

    if (typeof window.setLegendOpen === 'function') window.setLegendOpen(false);

    let hasExternalLayers = false;
    if (typeof localforage !== 'undefined') {
        try {
            const extLayers = await localforage.getItem('disaster_external_layers');
            if (extLayers && extLayers.length > 0) hasExternalLayers = true;
        } catch(e) {}
    }

    const savedSit = localStorage.getItem('gps_sit_data');
    const savedDash = localStorage.getItem('dash_auto_save_data');
    const hasMap = (savedSit && savedSit !== '[]') || hasExternalLayers;
    const hasDash = savedDash && savedDash.length > 5 && savedDash !== '{}';
    const hasData = hasMap || hasDash;

    const btn = document.getElementById('btnLoadPrevious');
    if (btn) {
        if (!hasData) {
            btn.disabled = true;
            btn.innerText = "🟠 이전 작업 이어서 하기 (저장된 데이터 없음)";
            btn.style.background = "#bdc3c7";
            btn.style.cursor = "not-allowed";
        } else if (!hasMap && hasDash) {
            btn.innerText = "🟠 대시보드 이어서 하기 (상황도 객체 없음)";
        }
    }
});

window.startNewOperation = async function() {
    let hasExternalLayers = false;
    if (typeof localforage !== 'undefined') {
        try {
            const extLayers = await localforage.getItem('disaster_external_layers');
            if (extLayers && extLayers.length > 0) hasExternalLayers = true;
        } catch(e) {}
    }

    const savedMap = localStorage.getItem('gps_sit_data');
    const savedDash = localStorage.getItem('dash_auto_save_data');
    const hasData = (savedMap && savedMap !== '[]') || (savedDash && savedDash.length > 5 && savedDash !== '{}') || hasExternalLayers;
    
    if (!hasData) {
        if (typeof localforage !== 'undefined') await localforage.removeItem('disaster_external_layers');
        if (window.layers && typeof window.removeLayer === 'function') {
            Object.keys(window.layers).forEach(id => window.removeLayer(id));
        }
        if (typeof window.setLegendOpen === 'function') window.setLegendOpen(false);
        if (typeof window.resetDashboardInputs === 'function') window.resetDashboardInputs();
        if (typeof window.clearSitDataSilently === 'function') window.clearSitDataSilently();
        const welcomeOverlay = document.getElementById('welcomeOverlay');
        if (welcomeOverlay) welcomeOverlay.style.display = 'none';
        return;
    }

    const confirmText = prompt("기존 작업이 완전히 삭제됩니다.\n진행하시려면 '초기화'를 입력해주세요.");
    if (confirmText === '초기화') {
        localStorage.removeItem('dash_auto_save_data');
        localStorage.removeItem('gps_sit_data');
        if (typeof localforage !== 'undefined') await localforage.removeItem('disaster_external_layers');
        if (window.layers && typeof window.removeLayer === 'function') {
            Object.keys(window.layers).forEach(id => window.removeLayer(id));
        }
        if (typeof window.setLegendOpen === 'function') window.setLegendOpen(false);
        if (typeof window.resetDashboardInputs === 'function') window.resetDashboardInputs();
        if (typeof window.clearSitDataSilently === 'function') window.clearSitDataSilently();
        
        const welcomeOverlay = document.getElementById('welcomeOverlay');
        if (welcomeOverlay) welcomeOverlay.style.display = 'none';
    } else {
        alert('작업 초기화가 취소되었습니다.');
    }
};

window.loadPreviousOperation = function() {
    const welcomeOverlay = document.getElementById('welcomeOverlay');
    if (welcomeOverlay) welcomeOverlay.style.display = 'none';
    
    const saved = localStorage.getItem('gps_sit_data');
    if (saved && saved !== '[]') {
        try {
            const dataArray = JSON.parse(saved);
            if (typeof window.renderImportedSitData === 'function') {
                window.renderImportedSitData(dataArray);
            }
        } catch (e) {
            console.error("Failed to load previous gps_sit_data", e);
        }
    }
    
    if (typeof window.loadExternalLayersFromDB === 'function') {
        window.loadExternalLayersFromDB();
    }
};

// 브라우저 실행 중 하트비트 전송 및 창 닫기 시 백엔드(CMD) 즉시 자동 종료 연동
(function() {
    let isReloading = false;
    window.addEventListener('keydown', (e) => {
        if (e.key === 'F5' || (e.ctrlKey && (e.key === 'r' || e.key === 'R'))) {
            isReloading = true;
        }
    });

    // 1. WebSocket 기반 즉시 연결 감지 (창 닫힘 시 OS 커널이 즉시 소켓을 닫아 백엔드 종료)
    let lifeWs = null;
    function connectLifecycleWs() {
        try {
            lifeWs = new WebSocket('ws://localhost:8765');
            lifeWs.onclose = () => {
                if (!isReloading) {
                    setTimeout(connectLifecycleWs, 1000);
                }
            };
            lifeWs.onerror = () => {};
        } catch (e) {}
    }
    connectLifecycleWs();

    // 2. Web Worker 기반 비쓰로틀링 HTTP 하트비트 (prompt/alert 창이나 최소화 상태에서도 유지됨)
    const sendPing = () => {
        fetch('/ping?t=' + Date.now(), { method: 'GET', cache: 'no-store', keepalive: true }).catch(() => {});
    };
    sendPing();
    try {
        const workerCode = `
            setInterval(() => {
                fetch('${window.location.origin}/ping?t=' + Date.now(), { method: 'GET', cache: 'no-store' }).catch(() => {});
            }, 1000);
        `;
        const blob = new Blob([workerCode], { type: 'application/javascript' });
        new Worker(URL.createObjectURL(blob));
    } catch (e) {
        setInterval(sendPing, 1000);
    }

    // 3. 창 닫기 이벤트 시 즉시 종료 신호 전송
    const notifyShutdown = () => {
        if (isReloading) return;
        try {
            if (lifeWs && lifeWs.readyState === WebSocket.OPEN) {
                lifeWs.send(JSON.stringify({ action: 'shutdown' }));
                lifeWs.close(4000, 'window_closed');
            }
        } catch (e) {}
        try {
            if (navigator.sendBeacon) {
                navigator.sendBeacon('/shutdown');
            }
        } catch (e) {}
        try {
            fetch('/shutdown', { method: 'POST', keepalive: true }).catch(() => {});
        } catch (e) {}
    };

    window.addEventListener('beforeunload', notifyShutdown);
    window.addEventListener('pagehide', notifyShutdown);
})();


