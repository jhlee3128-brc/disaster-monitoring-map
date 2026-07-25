window.addEventListener('load', async () => {
    try {
        window.moveTo(0, 0);
        window.resizeTo(screen.availWidth, screen.availHeight);
    } catch(e) {}

    let hasExternalLayers = false;
    if (typeof localforage !== 'undefined') {
        try {
            const extLayers = await localforage.getItem('disaster_external_layers');
            if (extLayers && extLayers.length > 0) hasExternalLayers = true;
        } catch(e) {}
    }

    const savedSit = localStorage.getItem('gps_sit_data');
    const savedDash = localStorage.getItem('dash_auto_save_data');
    const hasData = (savedSit && savedSit !== '[]') || (savedDash && savedDash.length > 5 && savedDash !== '{}') || hasExternalLayers;

    if (!hasData) {
        const btn = document.getElementById('btnLoadPrevious');
        if(btn) {
            btn.disabled = true;
            btn.innerText = "🟠 이전 작업 이어서 하기 (저장된 데이터 없음)";
            btn.style.background = "#bdc3c7";
            btn.style.cursor = "not-allowed";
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
