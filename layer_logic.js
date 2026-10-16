// External Layer Management Logic
(function() {
    window.layers = window.layers || {};
    window.layerCount = window.layerCount || 0;
    const layers = window.layers;
    const map = window.map;
    const colors = window.colors || ['#e6194b', '#3cb44b', '#ffe119', '#4363d8', '#f58231', '#911eb4', '#46f0f0'];

        document.getElementById('fileInput').addEventListener('change', function(e) {
            const files = e.target.files;
            if (!files || files.length === 0) return;
            
            Array.from(files).forEach(file => {
                const isTif = file.name.toLowerCase().endsWith('.tif') || file.name.toLowerCase().endsWith('.tiff');
                const fileName = file.name;
                
                const id = "layer_" + window.layerCount++;
                map.createPane(id);
                
                const item = document.createElement('div');
                item.className = 'legend-item'; item.id = id;
                item.innerHTML = `<div class="item-row"><span style="font-size:13px; color:#666;">⏳ ${fileName} 로딩중...</span></div>`;
                document.getElementById('legendList').appendChild(item);
                if (typeof window.setLegendOpen === 'function') window.setLegendOpen(true);
                window.updateAllLayersZIndex(); // 초기 순서 즉시 부여
                
                const reader = new FileReader();
                reader.onload = function(event) {
                    const arrayBuffer = event.target.result;
                    if (isTif) {
                        try {
                            if (typeof parseGeoraster === 'undefined') throw new Error("GeoRaster 라이브러리가 로드되지 않았습니다. 인터넷 연결을 확인해주세요.");
                            if (typeof GeoRasterLayer === 'undefined') throw new Error("GeoRasterLayer 라이브러리가 로드되지 않았습니다.");

                            const bufferForDB = arrayBuffer.slice(0);
                            parseGeoraster(arrayBuffer.slice(0)).then(georaster => {
                                const newLayer = new GeoRasterLayer({
                                    georaster: georaster,
                                    opacity: 1.0,
                                    resolution: 128,
                                    pane: id
                                }).addTo(map);
                                
                                layers[id] = { layer: newLayer, type: 'tif', name: fileName, arrayBuffer: bufferForDB };
                                if(typeof saveExternalLayersToDB === 'function') window.saveExternalLayersToDB();
                                
                                item.innerHTML = `
                                    <div class="item-row">
                                        <span style="font-size:13px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:140px; flex-grow:1;">${fileName}</span>
                                        <div style="display: flex; gap: 4px; align-items: center;">
                                            <button class="zoom-btn" onclick="window.zoomToLayer('${id}')" title="위치 찾기">🔍</button>
                                            <button class="toggle-btn" onclick="window.toggleLayerVisibility('${id}', this)">숨기기</button>
                                            <button class="del-btn" onclick="window.removeLayer('${id}')">삭제</button>
                                        </div>
                                    </div>
                                    <div style="margin-top: 5px; display: grid; grid-template-columns: max-content 65px max-content 1fr; align-items: center; gap: 6px;">
                                        <span style="font-size: 12px;">화질</span>
                                        <input type="range" class="resolution-slider" min="64" max="128" step="16" value="128" onchange="window.updateResolution('${id}', this.value)" style="width: 100%;">
                                        <span style="font-size: 12px; margin-left: 12px;">투명도</span>
                                        <input type="range" class="opacity-slider" min="0" max="1" step="0.05" value="1" oninput="window.updateOpacity('${id}', this.value)" style="width: 100%;">
                                    </div>
                                `;
                                
                                try {
                                    if (newLayer.getBounds) map.fitBounds(newLayer.getBounds());
                                } catch (e) { console.warn("Bounds 설정 실패", e); }
                                
                                window.updateAllLayersZIndex();
                                
                            }).catch(err => {
                                console.error("GeoTIFF 프로미스 에러:", err);
                                item.innerHTML = `<div class="item-row"><span style="font-size:13px; color:red;">❌ ${fileName} 로드 실패 (${err.message || err})</span><button class="del-btn" onclick="window.removeLayer('${id}')">삭제</button></div>`;
                            });
                        } catch (syncErr) {
                            console.error("GeoTIFF 동기 에러:", syncErr);
                            item.innerHTML = `<div class="item-row"><span style="font-size:13px; color:red;">❌ ${fileName} 초기화 실패</span><button class="del-btn" onclick="window.removeLayer('${id}')">삭제</button></div>`;
                        }
                    } else {
                        shp(arrayBuffer).then(geojson => {
                            const numId = parseInt(id.replace('layer_', ''));
                            const color = colors[numId % colors.length];
                            let isPolygon = false;
                            if (geojson.type === 'FeatureCollection' && geojson.features.length > 0) {
                                const type = geojson.features[0].geometry.type;
                                if (type === 'Polygon' || type === 'MultiPolygon') isPolygon = true;
                            } else if (geojson.type === 'Feature' && geojson.geometry) {
                                const type = geojson.geometry.type;
                                if (type === 'Polygon' || type === 'MultiPolygon') isPolygon = true;
                            }

                            let defaultOpacity = isPolygon ? 0 : 0.3;

                            const newLayer = L.geoJSON(geojson, { 
                                style: { color: color, weight: 2, fillOpacity: defaultOpacity },
                                pane: id
                            }).addTo(map);
                            
                            layers[id] = { layer: newLayer, color: color, name: fileName, type: 'shp', arrayBuffer: arrayBuffer.slice(0) };
                            if(typeof saveExternalLayersToDB === 'function') window.saveExternalLayersToDB();

                            let opacitySliderHtml = isPolygon ? `<span style="font-size: 12px; margin-left: 12px;">투명도</span><input type="range" class="opacity-slider" min="0" max="1" step="0.1" value="0" oninput="window.updateOpacity('${id}', this.value)" style="width: 100%;">` : '<span></span><span></span>';

                            item.innerHTML = `
                                <div class="item-row">
                                    <span style="font-size:13px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:140px; flex-grow:1;">${fileName.replace('.zip', '')}</span>
                                    <div style="display: flex; gap: 4px; align-items: center;">
                                        <button class="zoom-btn" onclick="window.zoomToLayer('${id}')" title="위치 찾기">🔍</button>
                                        <button class="toggle-btn" onclick="window.toggleLayerVisibility('${id}', this)">숨기기</button>
                                        <button class="del-btn" onclick="window.removeLayer('${id}')">삭제</button>
                                    </div>
                                </div>
                                <div style="margin-top: 5px; display: grid; grid-template-columns: max-content 65px max-content 1fr; align-items: center; gap: 6px;">
                                    <span style="font-size: 12px;">색상</span>
                                    <input type="color" class="color-input" value="${color}" oninput="window.updateColor('${id}', this.value)" style="justify-self: start; width: 20px; height: 20px; padding: 0; border: 1px solid #ccc; border-radius: 4px; cursor: pointer;">
                                    ${opacitySliderHtml}
                                </div>
                            `;
                            window.updateAllLayersZIndex();
                        }).catch(err => {
                            item.innerHTML = `<div class="item-row"><span style="font-size:13px; color:red;">❌ ${fileName} 파싱 실패</span><button class="del-btn" onclick="window.removeLayer('${id}')">삭제</button></div>`;
                        });
                    }
                };
                reader.readAsArrayBuffer(file);
            });
            
            this.value = '';
        });

        window.updateColor = function(id, color) {
            if (layers[id] && layers[id].type === 'shp') {
                layers[id].layer.setStyle({ color: color });
                layers[id].color = color;
                if (typeof window.saveExternalLayersToDB === 'function') window.saveExternalLayersToDB();
            }
        };
        window.opacityTimeouts = window.opacityTimeouts || {};
        window.updateOpacity = function(id, val) { 
            clearTimeout(window.opacityTimeouts[id]);
            window.opacityTimeouts[id] = setTimeout(() => {
                if (layers[id]) { 
                    if (layers[id].type === 'tif' && layers[id].layer.setOpacity) {
                        try { layers[id].layer.setOpacity(parseFloat(val)); } catch(e) {}
                    } else if (layers[id].type === 'shp' || layers[id].layer.setStyle) {
                        try { layers[id].layer.setStyle({ fillOpacity: parseFloat(val) }); } catch(e) {}
                    }
                    if (typeof window.saveExternalLayersToDB === 'function') window.saveExternalLayersToDB();
                } 
            }, 50); // 50ms 디바운싱: 연속된 입력 무시하고 마지막 값만 적용
        }
        window.updateResolution = function(id, val) {
            if (layers[id] && layers[id].type === 'tif') {
                const res = parseInt(val);
                const isVisible = map.hasLayer(layers[id].layer);
                if (isVisible) map.removeLayer(layers[id].layer);
                
                parseGeoraster(layers[id].arrayBuffer.slice(0)).then(georaster => {
                    const newLayer = new GeoRasterLayer({
                        georaster: georaster,
                        opacity: document.getElementById(id).querySelector('.opacity-slider').value,
                        resolution: res,
                        pane: id
                    });
                    layers[id].layer = newLayer;
                    if (isVisible) newLayer.addTo(map);
                    window.updateAllLayersZIndex();
                });
            }
        }

        
        window.toggleLayerVisibility = function(id, btn) {
            if (layers[id]) {
                if (map.hasLayer(layers[id].layer)) {
                    if(layers[id] && layers[id].layer) map.removeLayer(layers[id].layer);
                    btn.innerText = "보이기";
                    btn.style.background = "#7f8c8d"; // 숨김 상태일 때 회색으로 변경
                } else {
                    layers[id].layer.addTo(map);
                    btn.innerText = "숨기기";
                    btn.style.background = "#f39c12"; // 활성 상태일 때 원래 주황색으로 복구
                }
                if (typeof window.saveExternalLayersToDB === 'function') window.saveExternalLayersToDB();
            }
        }

        window.zoomToLayer = function(id) {
            if (layers[id] && layers[id].layer) {
                if (layers[id].bounds) {
                    map.fitBounds(layers[id].bounds);
                } else if (layers[id].layer.getBounds) {
                    map.fitBounds(layers[id].layer.getBounds());
                }
            }
        }

        window.removeLayer = function(id) { 
            if(layers[id] && layers[id].layer) map.removeLayer(layers[id].layer); 
            const el = document.getElementById(id); if(el) el.remove(); 
            delete layers[id]; 
            if (typeof saveExternalLayersToDB === 'function') window.saveExternalLayersToDB(); 
            const pane = map.getPane(id);
            if (pane) pane.remove();
        }

        window.updateAllLayersZIndex = function() {
            const items = Array.from(document.getElementById('legendList').children);
            items.forEach((item, index) => { 
                if (layers[item.id]) {
                    const zIndex = 500 - index;
                    const pane = map.getPane(item.id);
                    if (pane) pane.style.zIndex = zIndex;
                } 
            });
            if (typeof saveExternalLayersToDB === 'function') window.saveExternalLayersToDB();
        }

        new Sortable(document.getElementById('legendList'), { animation: 150, filter: 'input, button', preventOnFilter: false, onEnd: function() {
            window.updateAllLayersZIndex();
        }});

    window.lastClearedSitData = null;

    window.undoClearSitData = function() {
        if (!window.lastClearedSitData || window.lastClearedSitData.length === 0) return;
        window.renderImportedSitData(window.lastClearedSitData);
        window.saveSitDataSync();
        window.lastClearedSitData = null;
        const undoBtn = document.getElementById('sitUndoClearBtn');
        if (undoBtn) undoBtn.style.display = 'none';
    };

    window.clearSitData = function() {
        // 만약 현재 선/도형을 그리는 도중(미완성 상태)이라면, 전체 삭제 대신 현재 그리기 취소 여부나 명확한 안내 제공
        if (typeof sitTempShape !== 'undefined' && sitTempShape) {
            if (confirm("현재 작성 중인 미완성 선/도형만 취소하시겠습니까?\n\n[확인] 현재 그리던 선/도형만 취소\n[취소] 전체 초기화 메뉴로 이동")) {
                if (sitTempShape.sitDecorator) map.removeLayer(sitTempShape.sitDecorator);
                map.removeLayer(sitTempShape);
                sitTempShape = null;
                sitPoints = [];
                const panelFinishBtn = document.getElementById('sitPanelFinishBtn');
                if (panelFinishBtn) panelFinishBtn.style.display = 'none';
                return;
            }
        }

        if (!confirm("⚠️ [전체 초기화 경고]\n\n지도 위에 작성된 모든 상황도 객체(선, 도형, 아이콘, 텍스트)가 일괄 삭제됩니다.\n(개별 객체만 지우려면 지도에서 해당 객체를 클릭한 뒤 '객체 삭제' 또는 Delete 키를 누르세요.)\n\n정말 모든 상황도를 초기화하시겠습니까?")) return;
        
        // 실수 복구를 위해 직전 데이터 백업
        window.saveSitDataSync();
        try {
            const saved = JSON.parse(localStorage.getItem('gps_sit_data') || '[]');
            if (saved.length > 0) {
                window.lastClearedSitData = saved;
                const undoBtn = document.getElementById('sitUndoClearBtn');
                if (undoBtn) undoBtn.style.display = 'block';
            }
        } catch(e) {}

        window.clearSitDataSilently();
        window.autoSaveSitData();
    };
    
    window.clearSitDataSilently = function() {
        if (typeof sitTempShape !== 'undefined' && sitTempShape) {
            if (sitTempShape.sitDecorator) map.removeLayer(sitTempShape.sitDecorator);
            map.removeLayer(sitTempShape);
            sitTempShape = null;
        }
        if (typeof sitPoints !== 'undefined') sitPoints = [];
        const panelFinishBtn = document.getElementById('sitPanelFinishBtn');
        if (panelFinishBtn) panelFinishBtn.style.display = 'none';

        map.eachLayer(layer => {
            if (layer.sitData) {
                if (layer.sitDecorator) map.removeLayer(layer.sitDecorator);
                map.removeLayer(layer);
            }
        });
        if(typeof finishSitEdit === 'function') finishSitEdit();
    };

    window.renderImportedSitData = function(dataArray) {
        window.clearSitDataSilently();
        dataArray.forEach(data => {
            let shape;
            if (data.type === 'icon') {
                shape = L.marker(data.latlngs, { icon: createIconMarker(data.props), draggable: true, pane: 'sitIconPane' }).addTo(map);
            } else if (data.type === 'text') {
                shape = L.marker(data.latlngs, { icon: createTextIcon(data.props), draggable: true, pane: 'sitTextPane' }).addTo(map);
            } else if (data.type === 'polygon') {
                let styleObj = { color: data.props.color, weight: data.props.weight, fillOpacity: data.props.opacity, pane: 'sitPolygonPane', renderer: window.sitPolygonRenderer, dashArray: data.props.lineStyle === 'dashed' ? '10, 10' : '' };
                shape = L.polygon(data.latlngs, styleObj).addTo(map);
            } else if (data.type === 'line' || data.type === 'solidLine' || data.type === 'dashedLine') {
                // 구버전 파일 완벽 호환(마이그레이션)
                if (data.type === 'solidLine') { data.type = 'line'; data.props.lineType = '화선'; }
                if (data.type === 'dashedLine') { data.type = 'line'; data.props.lineType = '대피로'; }
                if (!data.props.lineType && data.props.lineStyle) {
                    // 구버전 스타일을 적절한 lineType으로 매핑
                    data.props.lineType = data.props.lineStyle === 'dashed' ? '대피로' : '화선';
                }

                let styleObj = getLineStyleObj(data.props.lineType, data.props.color, data.props.weight, data.props.lineStyle);
                shape = L.polyline(data.latlngs, styleObj).addTo(map);
            }
            if(shape) {
                shape.sitData = { type: data.type, props: data.props };
                bindSitEditEvent(shape);
                if (data.type === 'line') renderLineDecorator(shape, data.props.lineType);
                if(data.type === 'icon' || data.type === 'text') {
                    shape.on('dragend', window.autoSaveSitData);
                }
            }
        });
    };

    window.exportSituationFile = function() {
        window.saveSitDataSync();
        if (typeof window.saveDashboardData === 'function') window.saveDashboardData();
        const savedMapStr = localStorage.getItem('gps_sit_data') || '[]';
        const savedDashStr = localStorage.getItem('dash_auto_save_data') || '{}';
        const mapObjects = JSON.parse(savedMapStr);
        const dashData = JSON.parse(savedDashStr);

        if (mapObjects.length === 0 && Object.keys(dashData).length === 0) {
            alert("저장할 상황도가 없습니다.");
            return;
        }

        const exportPayload = {
            version: 2,
            mapObjects: mapObjects,
            dashboardData: dashData
        };

        const blob = new Blob([JSON.stringify(exportPayload, null, 2)], {type: "application/json"});
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        const now = new Date();
        const yyyy = now.getFullYear();
        const mm = String(now.getMonth() + 1).padStart(2, '0');
        const dd = String(now.getDate()).padStart(2, '0');
        const hh = String(now.getHours()).padStart(2, '0');
        const min = String(now.getMinutes()).padStart(2, '0');
        const ss = String(now.getSeconds()).padStart(2, '0');
        const dateStr = `${yyyy}${mm}${dd}_${hh}${min}${ss}`;
        a.download = `상황도 저장_${dateStr}.json`;
        a.click();
        URL.revokeObjectURL(url);
    };

    window.importSituationFile = function(event) {
        const file = event.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = function(e) {
            try {
                const parsed = JSON.parse(e.target.result);
                if (Array.isArray(parsed)) {
                    // 구버전(배열) 호환
                    window.renderImportedSitData(parsed);
                    window.saveSitDataSync();
                } else if (parsed && typeof parsed === 'object') {
                    if (Array.isArray(parsed.mapObjects)) {
                        window.renderImportedSitData(parsed.mapObjects);
                        window.saveSitDataSync();
                    }
                    if (parsed.dashboardData && typeof parsed.dashboardData === 'object') {
                        localStorage.setItem('dash_auto_save_data', JSON.stringify(parsed.dashboardData));
                        if (typeof window.loadDashboardData === 'function') window.loadDashboardData();
                    }
                }
                document.getElementById('welcomeOverlay').style.display = 'none';
                alert("작업 파일 불러오기 성공!");
            } catch (err) {
                alert("잘못된 파일입니다.");
            }
        };
        reader.readAsText(file);
        event.target.value = ''; // Reset
    };


    // --- 💾 상황도 데이터 영구 보존 및 입출력 엔진 ---
    let autoSaveSitTimer = null;
    window.saveSitDataSync = function() {
        if (autoSaveSitTimer) {
            clearTimeout(autoSaveSitTimer);
            autoSaveSitTimer = null;
        }
        const dataToSave = [];
        map.eachLayer(layer => {
            if (layer.sitData) {
                let latlngs;
                if (layer.sitData.type === 'icon' || layer.sitData.type === 'text') {
                    latlngs = layer.getLatLng();
                } else if (layer.sitData.type === 'polygon') {
                    latlngs = layer.getLatLngs()[0];
                } else if (layer.sitData.type === 'line' || layer.sitData.type === 'solidLine' || layer.sitData.type === 'dashedLine') {
                    latlngs = layer.getLatLngs();
                }
                
                if (latlngs) {
                    dataToSave.push({
                        type: layer.sitData.type,
                        props: layer.sitData.props,
                        latlngs: latlngs
                    });
                }
            }
        });
        localStorage.setItem('gps_sit_data', JSON.stringify(dataToSave));
    };

    window.autoSaveSitData = function() {
        if (autoSaveSitTimer) clearTimeout(autoSaveSitTimer);
        autoSaveSitTimer = setTimeout(() => {
            window.saveSitDataSync();
        }, 500); // 0.5초 디바운스 적용
    };


// --- External Layers LocalForage DB ---
window.saveExternalLayersToDB = async function() {
    if (typeof localforage === 'undefined') return;
    const items = Array.from(document.getElementById('legendList').children);
    const dataToSave = [];
    
    for (let i = 0; i < items.length; i++) {
        const id = items[i].id;
        if (layers[id]) {
            const isVisible = map.hasLayer(layers[id].layer);
            const opacityInput = document.getElementById(id).querySelector('.opacity-slider');
            const opacityVal = opacityInput ? opacityInput.value : (layers[id].type === 'shp' ? 0.3 : 1.0);
            const resInput = document.getElementById(id).querySelector('.resolution-slider');
            const resVal = resInput ? resInput.value : 128;
            
            dataToSave.push({
                id: id,
                name: layers[id].name,
                type: layers[id].type,
                color: layers[id].color,
                opacity: opacityVal,
                resolution: resVal,
                visible: isVisible,
                arrayBuffer: layers[id].arrayBuffer
            });
        }
    }
    
    try {
        await localforage.setItem('disaster_external_layers', dataToSave);
    } catch(e) {
        console.warn('Failed to save layers to IndexedDB:', e);
    }
};

window.loadExternalLayersFromDB = async function() {
    if (typeof localforage === 'undefined') return;
    try {
        const savedLayers = await localforage.getItem('disaster_external_layers');
        if (!savedLayers || !Array.isArray(savedLayers)) return;
        
        // Disable auto save while loading
        const originalSave = window.saveExternalLayersToDB;
        window.saveExternalLayersToDB = function() {};
        
        for (const saved of savedLayers) {
            await new Promise(async (resolve) => {
                const isTif = saved.type === 'tif';
                const id = saved.id;
                
                // Adjust layerCount to avoid id collision
                const num = parseInt(id.replace('layer_', ''));
                if (num >= window.layerCount) window.layerCount = num + 1;
                
                map.createPane(id);
                
                const item = document.createElement('div');
                item.className = 'legend-item'; item.id = id;
                item.innerHTML = `<div class="item-row"><span style="font-size:13px; color:#666;">⏳ ${saved.name} 로딩중...</span></div>`;
                document.getElementById('legendList').appendChild(item);
                
                let arrayBuffer = saved.arrayBuffer;
                if (!arrayBuffer) {
                    resolve();
                    return;
                }
                
                if (arrayBuffer instanceof Blob) {
                    arrayBuffer = await arrayBuffer.arrayBuffer();
                } else if (arrayBuffer instanceof Uint8Array) {
                    arrayBuffer = arrayBuffer.buffer.slice(arrayBuffer.byteOffset, arrayBuffer.byteOffset + arrayBuffer.byteLength);
                } else if (arrayBuffer.buffer instanceof ArrayBuffer) {
                    arrayBuffer = arrayBuffer.buffer;
                }
                
                if (isTif) {
                    try {
                        parseGeoraster(arrayBuffer.slice(0)).then(georaster => {
                            const res = saved.resolution ? parseInt(saved.resolution) : 128;
                            const newLayer = new GeoRasterLayer({
                                georaster: georaster,
                                opacity: parseFloat(saved.opacity),
                                resolution: res,
                                pane: id
                            });
                            
                            if (saved.visible) {
                                newLayer.addTo(map);
                            }
                            
                            layers[id] = { layer: newLayer, type: 'tif', name: saved.name, arrayBuffer: arrayBuffer.slice(0) };
                            
                            item.innerHTML = `
                                <div class="item-row">
                                    <span style="font-size:13px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:140px; flex-grow:1;">${saved.name}</span>
                                    <div style="display: flex; gap: 4px; align-items: center;">
                                        <button class="zoom-btn" onclick="window.zoomToLayer('${id}')" title="위치 찾기">🔍</button>
                                        <button class="toggle-btn" onclick="window.toggleLayerVisibility('${id}', this)" style="background: ${saved.visible ? '#f39c12' : '#7f8c8d'}">${saved.visible ? '숨기기' : '보이기'}</button>
                                        <button class="del-btn" onclick="window.removeLayer('${id}')">삭제</button>
                                    </div>
                                </div>
                                <div style="margin-top: 5px; display: grid; grid-template-columns: max-content 65px max-content 1fr; align-items: center; gap: 6px;">
                                    <span style="font-size: 12px;">화질</span>
                                    <input type="range" class="resolution-slider" min="64" max="128" step="16" value="${res}" onchange="window.updateResolution('${id}', this.value)" style="width: 100%;">
                                    <span style="font-size: 12px; margin-left: 12px;">투명도</span>
                                    <input type="range" class="opacity-slider" min="0" max="1" step="0.05" value="${saved.opacity}" oninput="window.updateOpacity('${id}', this.value)" style="width: 100%;">
                                </div>
                            `;
                            resolve();
                        }).catch(e => resolve());
                    } catch(e) { resolve(); }
                } else {
                    shp(arrayBuffer).then(geojson => {
                        let isPolygon = false;
                        if (geojson.type === 'FeatureCollection' && geojson.features.length > 0) {
                            if (geojson.features[0].geometry.type.includes('Polygon')) isPolygon = true;
                        } else if (geojson.type === 'Feature' && geojson.geometry) {
                            if (geojson.geometry.type.includes('Polygon')) isPolygon = true;
                        }
                        
                        const newLayer = L.geoJSON(geojson, { 
                            style: { color: saved.color, weight: 2, fillOpacity: parseFloat(saved.opacity) },
                            pane: id
                        });
                        if (saved.visible) newLayer.addTo(map);
                        
                        layers[id] = { layer: newLayer, color: saved.color, name: saved.name, type: 'shp', arrayBuffer: arrayBuffer.slice(0) };

                        let opacitySliderHtml = isPolygon ? `<span style="font-size: 12px; margin-left: 12px;">투명도</span><input type="range" class="opacity-slider" min="0" max="1" step="0.1" value="${saved.opacity}" oninput="window.updateOpacity('${id}', this.value)" style="width: 100%;">` : '<span></span><span></span>';

                        item.innerHTML = `
                            <div class="item-row">
                                <span style="font-size:13px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:140px; flex-grow:1;">${saved.name.replace('.zip', '')}</span>
                                <div style="display: flex; gap: 4px; align-items: center;">
                                    <button class="zoom-btn" onclick="window.zoomToLayer('${id}')" title="위치 찾기">🔍</button>
                                    <button class="toggle-btn" onclick="window.toggleLayerVisibility('${id}', this)" style="background: ${saved.visible ? '#f39c12' : '#7f8c8d'}">${saved.visible ? '숨기기' : '보이기'}</button>
                                    <button class="del-btn" onclick="window.removeLayer('${id}')">삭제</button>
                                </div>
                            </div>
                            <div style="margin-top: 5px; display: grid; grid-template-columns: max-content 65px max-content 1fr; align-items: center; gap: 6px;">
                                <span style="font-size: 12px;">색상</span>
                                <input type="color" class="color-input" value="${saved.color}" oninput="window.updateColor('${id}', this.value)" style="justify-self: start; width: 20px; height: 20px; padding: 0; border: 1px solid #ccc; border-radius: 4px; cursor: pointer;">
                                ${opacitySliderHtml}
                            </div>
                        `;
                        resolve();
                    }).catch(e => resolve());
                }
            });
        }
        
        // Restore save function
        window.saveExternalLayersToDB = originalSave;
        
        // Trigger zIndex update to ensure correct order
        window.updateAllLayersZIndex();
        
    } catch(e) {
        console.error('Failed to load layers from DB', e);
    }
};

window.addEventListener('DOMContentLoaded', () => {
    // delay load slightly to ensure localforage is ready
    
});

})();
