import re

with open(r'c:\project\disaster-monitoring-map\app_logic.js', 'r', encoding='utf-8') as f:
    content = f.read()

new_start_op = """window.startNewOperation = function() {
    const dashDataKey = 'dash_auto_save_data';
    const savedMap = localStorage.getItem('gps_sit_data');
    const savedDash = localStorage.getItem(dashDataKey);
    const hasData = (savedMap && savedMap !== '[]') || (savedDash && savedDash.length > 5 && savedDash !== '{}');
    
    if (hasData) {
        const confirmText = prompt("기존 작업이 완전히 삭제됩니다.\\n진행하시려면 '초기화'를 입력해주세요.");
        if (confirmText !== '초기화') {
            alert("초기화가 취소되었습니다.");
            return;
        }
    }
    
    localStorage.removeItem(dashDataKey);
    localStorage.removeItem('loraMapState');
    localStorage.removeItem('gps_sit_data');
    
    if (typeof window.clearSitDataSilently === 'function') window.clearSitDataSilently();
    
    document.querySelectorAll('[data-save]').forEach(el => {
        if (el.tagName.toLowerCase() === 'input' || el.tagName.toLowerCase() === 'textarea') {
            el.value = el.defaultValue !== undefined ? el.defaultValue : '';
        } else if (el.tagName.toLowerCase() === 'select') {
            const defaultOption = Array.from(el.options).find(opt => opt.defaultSelected);
            if (defaultOption) el.value = defaultOption.value; else el.selectedIndex = 0;
        } else { el.innerHTML = ''; }
    });
    
    if(typeof window.updateProgressRate === 'function') window.updateProgressRate();
    if(typeof window.updateLeftPanelTotals === 'function') window.updateLeftPanelTotals();
    
    let overlay = document.getElementById('welcomeOverlay');
    if(overlay) overlay.style.display = 'none';
};"""

# Replace the block
content = re.sub(r'const originalStartNew = window\.startNewOperation;.*?alert\("초기화가 취소되었습니다\."\);\s*};', new_start_op, content, flags=re.DOTALL)

# Add missing global functions if not present
if "window.autoSaveSitData" not in content:
    content += """
// ----------------------------------------------------
// (5) 상황도 데이터 영구 보존 및 호출(마이그레이션) (Save/Load)
// ----------------------------------------------------
let autoSaveSitTimer = null;
window.autoSaveSitData = function() {
    if (autoSaveSitTimer) clearTimeout(autoSaveSitTimer);
    autoSaveSitTimer = setTimeout(() => {
        const dataToSave = [];
        if (window.map) {
            window.map.eachLayer(layer => {
                if (layer.sitData) {
                    let latlngs;
                    if (layer.sitData.type === 'icon' || layer.sitData.type === 'text') {
                        latlngs = layer.getLatLng();
                    } else if (layer.sitData.type === 'polygon') {
                        latlngs = layer.getLatLngs()[0];
                    } else if (layer.sitData.type === 'line' || layer.sitData.type === 'solidLine' || layer.sitData.type === 'dashedLine') {
                        latlngs = layer.getLatLngs();
                    }
                    
                    if(latlngs) {
                        dataToSave.push({
                            type: layer.sitData.type,
                            props: layer.sitData.props,
                            latlngs: latlngs
                        });
                    }
                }
            });
        }
        localStorage.setItem('gps_sit_data', JSON.stringify(dataToSave));
        if (typeof window.updateDynamicLegend === 'function') window.updateDynamicLegend();
    }, 500);
};

window.loadPreviousOperation = function() {
    let overlay = document.getElementById('welcomeOverlay');
    if(overlay) overlay.style.display = 'none';
    const savedData = localStorage.getItem('gps_sit_data');
    if (savedData) {
        try {
            const dataArray = JSON.parse(savedData);
            window.renderImportedSitData(dataArray);
        } catch (e) { console.error("상황도 복구 실패", e); }
    }
};

window.clearSitData = function() {
    if(!confirm("지도에 그려진 모든 상황도를 지웁니까? 계속할까요?")) return;
    window.clearSitDataSilently();
    window.autoSaveSitData();
};

window.clearSitDataSilently = function() {
    if(window.map) {
        window.map.eachLayer(layer => {
            if (layer.sitData) {
                if (layer.sitDecorator) window.map.removeLayer(layer.sitDecorator);
                window.map.removeLayer(layer);
            }
        });
    }
    if(typeof window.finishSitEdit === 'function') window.finishSitEdit();
};

window.renderImportedSitData = function(dataArray) {
    window.clearSitDataSilently();
    if(!window.map) return;
    
    dataArray.forEach(data => {
        let shape;
        if (data.type === 'icon') {
            shape = L.marker(data.latlngs, { icon: window.createIconMarker(data.props), draggable: true, pane: 'situationPane' }).addTo(window.map);
        } else if (data.type === 'text') {
            shape = L.marker(data.latlngs, { icon: window.createTextIcon(data.props), draggable: true, pane: 'situationPane' }).addTo(window.map);
        } else if (data.type === 'polygon') {
            if (!data.props.shapeType) data.props.shapeType = 'freeform';
            let styleObj = { color: data.props.color, weight: data.props.weight, fillOpacity: data.props.opacity, pane: 'situationPane', dashArray: data.props.lineStyle === 'dashed' ? '10, 10' : '' };
            shape = L.polygon(data.latlngs, styleObj).addTo(window.map);
        } else if (data.type === 'line' || data.type === 'solidLine' || data.type === 'dashedLine') {
            if (data.type === 'solidLine') { data.type = 'line'; data.props.lineType = '화선'; }
            if (data.type === 'dashedLine') { data.type = 'line'; data.props.lineType = '대피로'; }
            if (!data.props.lineType && data.props.lineStyle) {
                data.props.lineType = data.props.lineStyle === 'dashed' ? '대피로' : '화선';
            }
            let styleObj = window.getLineStyleObj(data.props.lineType, data.props.color, data.props.weight, data.props.lineStyle);
            shape = L.polyline(data.latlngs, styleObj).addTo(window.map);
        }
        if(shape) {
            shape.sitData = { type: data.type, props: data.props };
            if(typeof window.bindSitEditEvent === 'function') window.bindSitEditEvent(shape);
            if (data.type === 'line' && typeof window.renderLineDecorator === 'function') window.renderLineDecorator(shape, data.props.lineType);
            if(data.type === 'icon' || data.type === 'text') {
                shape.on('dragend', window.autoSaveSitData);
            }
        }
    });
};

window.exportSituationFile = function() {
    window.autoSaveSitData();
    const savedData = localStorage.getItem('gps_sit_data');
    if (!savedData || savedData === '[]') { alert("저장할 상황도가 없습니다."); return; }
    const blob = new Blob([savedData], {type: "application/json"});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const now = new Date();
    const dateStr = `${now.getFullYear()}${String(now.getMonth()+1).padStart(2,'0')}${String(now.getDate()).padStart(2,'0')}_${String(now.getHours()).padStart(2,'0')}${String(now.getMinutes()).padStart(2,'0')}${String(now.getSeconds()).padStart(2,'0')}`;
    a.download = `상황도백업_${dateStr}.json`;
    a.click();
    URL.revokeObjectURL(url);
};

window.importSituationFile = function(event) {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function(e) {
        try {
            const dataArray = JSON.parse(e.target.result);
            window.renderImportedSitData(dataArray);
            window.autoSaveSitData();
            let overlay = document.getElementById('welcomeOverlay');
            if(overlay) overlay.style.display = 'none';
            alert("상황도 파일을 성공적으로 불러왔습니다!");
        } catch (err) { alert("잘못된 파일입니다. 상황도 전용 json 파일을 확인해주세요."); }
    };
    reader.readAsText(file);
    event.target.value = '';
};
"""

with open(r'c:\project\disaster-monitoring-map\app_logic.js', 'w', encoding='utf-8') as f:
    f.write(content)
