        let savedCenter = [37.01571, 128.27911];
        let savedZoom = 10;
        try {
            const savedStateStr = localStorage.getItem('loraMapState');
            if (savedStateStr) {
                const savedState = JSON.parse(savedStateStr);
                if (savedState.lat && savedState.lng && savedState.zoom) {
                    savedCenter = [savedState.lat, savedState.lng];
                    savedZoom = savedState.zoom;
                }
            }
        } catch(e) {}
        
        window.map = L.map('map', { maxZoom: 22 }).setView(savedCenter, savedZoom);
        const map = window.map;
        
        map.on('moveend', function() {
            const center = map.getCenter();
            localStorage.setItem('loraMapState', JSON.stringify({
                lat: center.lat,
                lng: center.lng,
                zoom: map.getZoom()
            }));
        });
        
        // --- 상황도 전용 최상위 레이어 Pane 생성 (z-index 650으로 가장 위로) ---
        map.createPane('sitPolygonPane'); map.getPane('sitPolygonPane').style.zIndex = 610;
        map.createPane('sitLinePane');    map.getPane('sitLinePane').style.zIndex = 620;
        map.createPane('sitTextPane');    map.getPane('sitTextPane').style.zIndex = 630;
        map.createPane('sitIconPane');    map.getPane('sitIconPane').style.zIndex = 640;
        map.createPane('situationPane');  map.getPane('situationPane').style.zIndex = 650;
        
        // --- 조절 핸들 전용 초-최상위 Pane 생성 (z-index 660) ---
        map.createPane('situationHandlePane');
        map.getPane('situationHandlePane').style.zIndex = 660;
        
        // 왼쪽 아래에 스케일바(축척) 추가
        L.control.scale({ position: 'bottomleft', metric: true, imperial: false }).addTo(map);

        // 스케일바 오른쪽에 좌표계(WGS84) 표시 추가
        const scaleContainer = document.querySelector('.leaflet-control-scale');
        if (scaleContainer) {
            scaleContainer.style.display = 'flex';
            scaleContainer.style.alignItems = 'flex-end';
            
            const crsInfo = document.createElement('div');
            crsInfo.style.marginLeft = '8px';
            crsInfo.style.padding = '0 5px';
            crsInfo.style.background = 'rgba(255, 255, 255, 0.7)';
            crsInfo.style.border = '2px solid #777';
            crsInfo.style.borderTop = 'none'; // 스케일바 디자인과 통일감 유지
            crsInfo.style.borderBottom = '2px solid #777';
            crsInfo.style.borderRadius = '0 0 3px 3px';
            crsInfo.style.fontSize = '10px';
            crsInfo.style.fontWeight = 'bold';
            crsInfo.style.lineHeight = '14px';
            crsInfo.style.color = '#333';
            crsInfo.style.whiteSpace = 'nowrap';
            crsInfo.innerHTML = '좌표계: WGS84';
            
            scaleContainer.appendChild(crsInfo);
        }

        const layers = {}; 
        let layerCount = 0;
        
        // 상황도 작성 모드에서 더블클릭, 우클릭, ESC 로 작성 종료
        map.on('dblclick', function(e) {
            if (sitMode && (sitMode === 'line' || (sitMode === 'polygon' && sitProps.shapeType === 'freeform'))) {
                L.DomEvent.stopPropagation(e);
                finishSitDraw();
            }
        });
        
        map.on('contextmenu', function(e) {
            if (sitMode && (sitMode === 'line' || (sitMode === 'polygon' && sitProps.shapeType === 'freeform'))) {
                finishSitDraw();
            }
        });
        
        document.addEventListener('keydown', function(e) {
            if (e.key === 'Escape') {
                if (sitMode && (sitMode === 'line' || (sitMode === 'polygon' && sitProps.shapeType === 'freeform'))) {
                    finishSitDraw();
                } else if (sitEditingShape) {
                    finishSitEdit();
                }
            }
        });
        
        // 측정 기능 변수
        let currentMeasureMode = null; 
        let measurePoints = { dist: [], area: [] };
        let measureShapes = { dist: null, area: null };

        let currentBasemap = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxNativeZoom: 18, maxZoom: 22 }).addTo(map);

        const basemaps = {
            'topo': { url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', maxNativeZoom: 17 },
            'osm': { url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', maxNativeZoom: 19 },
            'satellite': { url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', maxNativeZoom: 18 }
        };

        function changeBasemap(type) {
            if (currentBasemap) map.removeLayer(currentBasemap);
            currentBasemap = L.tileLayer(basemaps[type].url, { maxNativeZoom: basemaps[type].maxNativeZoom, maxZoom: 22 }).addTo(map);
            currentBasemap.bringToBack();
        }

        const colors = ['#e6194b', '#3cb44b', '#ffe119', '#4363d8', '#f58231', '#911eb4', '#46f0f0'];

        const sitIconCategories = {
            '시설': ['지휘본부.png', '발화지.png', '담수지.png', '대피소.png', '주요시설.png', '사찰.png', '의료시설.png'],
            '헬기': ['헬기-산림청.png', '헬기-산림청대형.png', '헬기-소방.png', '헬기-군부대.png', '헬기-수리온.png', '헬기-임차.png', '헬기-지휘.png'],
            '차량': ['차량-진화.png', '차량-기계화.png', '차량-고성능.png', '차량-소방.png', '차량-구급차.png'],
            '인력': ['인력-특수진화대.png', '인력-예방진화대.png', '인력-공중진화대.png', '인력-공무원.png', '인력-소방.png', '인력-의용소방.png', '인력-경찰.png', '인력-국립공원.png', '인력-군인.png']
        };
        const sitIconDefaultSizes = {
            '시설': 30,
            '헬기': 50,
            '차량': 40,
            '인력': 32
        };
        let currentIconCategory = '시설';
        window.currentEditIconCategory = null; // 수정 패널용 카테고리 상태

        // --- 12종 전술 선 프리셋 데이터 ---
        const sitTacticalLines = {
            '화선': { color: 'red', style: 'solid', arrow: false },
            '잔불': { color: 'orange', style: 'solid', arrow: false },
            '진화완료': { color: 'yellow', style: 'solid', arrow: false },
            '저지선': { color: 'saddlebrown', style: 'dashed', arrow: false },
            '대피로': { color: '#d3d3d3', style: 'dashed', arrow: false },
            '집중진화구역': { color: 'magenta', style: 'solid', arrow: false },
            '1시간단위 예측선': { color: '#ff8080', style: 'solid', arrow: false },
            '30분단위 예측선': { color: '#ffc080', style: 'solid', arrow: false },
            '전진성': { color: 'red', style: 'dotted', arrow: true },
            '횡진성': { color: 'yellow', style: 'dotted', arrow: true },
            '후진성': { color: 'blue', style: 'dotted', arrow: true },
            '풍속향': { color: '#66b2ff', style: 'solid', arrow: true }
        };

        // --- 상황도 작성 전용 상태 변수들 ---
        let sitMode = null;
        let sitProps = { color: '#e74c3c', labelColor: '#000000', opacity: 0.8, weight: 3, text: '', size: 30, icon: '지휘본부.png', lineType: '화선' };
        let sitPoints = [];
        let sitTempShape = null;
        let sitEditingShape = null; // 현재 수정 중인 객체
        let sitEditVertices = L.layerGroup().addTo(map); // 노드(버텍스) 관리 그룹

        function toggleLegend() {
            const box = document.getElementById('legendBox');
            const btn = document.querySelector('.legend-toggle');
            const isOpen = box.style.display === 'block';
            box.style.display = isOpen ? 'none' : 'block';
            if (btn) btn.style.background = isOpen ? '' : '#f59e0b';
        }
        
        // 상황도 패널 열기/닫기
        function toggleSitPanel() { 
            const box = document.getElementById('sitBox');
            const btn = document.getElementById('sitBtn');
            if(box.style.display === 'block') {
                box.style.display = 'none';
                setSitMode(null); // 닫을 때 모드 해제
                if (btn) btn.style.background = '';
            } else {
                box.style.display = 'block';
                if (btn) btn.style.background = '#f59e0b';
            }
        }

        function renderLineSelectorHtml(currentType, isEditMode) {
            let html = `<div style="font-size:12px; margin-bottom:5px; font-weight:bold;">전술 선 선택</div>`;
            html += `<div style="display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 10px; max-height: 200px; overflow-y: auto; border: 1px solid #ccc; padding: 5px; background: #fff; border-radius: 3px; justify-content: flex-start;">`;
            
            Object.keys(sitTacticalLines).forEach(key => {
                const spec = sitTacticalLines[key];
                const isActive = currentType === key;
                
                let borderStyle = spec.style; // solid, dashed, dotted
                let lineCss = `border-top: 3px ${borderStyle} ${spec.color}; width: 30px; margin: 0 auto; position: relative;`;
                let arrowCss = spec.arrow ? `<div style="position: absolute; right: -8px; top: -7.5px; color: ${spec.color}; font-size: 12px; line-height: 1;">▶</div>` : '';
                
                const onClickFn = isEditMode ? `updateSitEdit('lineType', '${key}'); startSitEdit(sitEditingShape);` : `sitProps.lineType='${key}'; setSitMode('line');`;
                const btnClass = isEditMode ? 'line-btn-edit' : 'line-btn';
                html += `<div title="${key}" onclick="${onClickFn}" class="${btnClass}" style="cursor:pointer; display:flex; flex-direction:column; align-items:center; width:calc(33.33% - 3px); box-sizing:border-box; padding:3px 0; border-radius:5px; border:2px solid ${isActive ? '#8e44ad' : 'transparent'}; background:${isActive ? '#f4e8fb' : 'transparent'}">
                            <div style="height: 15px; display: flex; align-items: center; width: 100%;">
                                <div style="${lineCss}">${arrowCss}</div>
                            </div>
                            <div style="font-size:9.5px; text-align:center; margin-top:6px; word-break:keep-all; color:#333; pointer-events:none; line-height:1.1;">${key}</div>
                         </div>`;
            });
            html += `</div>`;
            
            let isGeneric = currentType === '일반';
            const genericOnClick = `switchToGenericLine(${isEditMode})`;
            html += `<button type="button" onclick="${genericOnClick}" style="width:100%; padding:5px; border:2px solid ${isGeneric ? '#8e44ad' : '#ccc'}; background:${isGeneric ? '#f4e8fb' : '#f9f9f9'}; border-radius:3px; cursor:pointer; font-size:12px; text-align:center; margin-bottom:10px;">사용자 지정</button>`;
            return html;
        }

        // 일반 선(사용자 지정) 전환 시 기존 시각적 속성 승계 헬퍼
        function switchToGenericLine(isEditMode) {
            if (isEditMode && typeof sitEditingShape !== 'undefined' && sitEditingShape) {
                const data = sitEditingShape.sitData;
                if (data.props.lineType && data.props.lineType !== '일반') {
                    const spec = sitTacticalLines[data.props.lineType];
                    if (spec) {
                        data.props.color = spec.color;
                        data.props.lineStyle = spec.style === 'solid' ? 'solid' : 'dashed';
                    }
                }
                updateSitEdit('lineType', '일반');
                startSitEdit(sitEditingShape);
            } else {
                if (sitProps.lineType && sitProps.lineType !== '일반') {
                    const spec = sitTacticalLines[sitProps.lineType];
                    if (spec) {
                        sitProps.color = spec.color;
                        sitProps.lineStyle = spec.style === 'solid' ? 'solid' : 'dashed';
                    }
                }
                sitProps.lineType = '일반';
                setSitMode('line');
            }
        }

        // 전술 선 스타일 계산 헬퍼
        function getLineStyleObj(lineType, color, weight, lineStyle) {
            if (lineType === '일반') {
                let styleObj = { color: color || '#e74c3c', weight: weight || 3, pane: 'sitLinePane', dashArray: '' };
                if (lineStyle === 'dashed') styleObj.dashArray = '10, 10';
                return styleObj;
            }
            const spec = sitTacticalLines[lineType || '화선'] || sitTacticalLines['화선'];
            let styleObj = { color: spec.color, weight: weight || 3, pane: 'sitLinePane', dashArray: '' };
            if (spec.style === 'dashed') styleObj.dashArray = '10, 10';
            if (spec.style === 'dotted') styleObj.dashArray = '10, 10';
            return styleObj;
        }

        // 전술 선 화살표(데코레이터) 렌더링 헬퍼
        function renderLineDecorator(shape, lineType) {
            if (shape.sitDecorator) {
                map.removeLayer(shape.sitDecorator);
                shape.sitDecorator = null;
            }
            if (lineType === '일반') return;
            const spec = sitTacticalLines[lineType || '화선'] || sitTacticalLines['화선'];
            if (spec.arrow) {
                const latlngs = shape.getLatLngs();
                if (latlngs.length < 2) return;
                const p1 = map.project(latlngs[latlngs.length - 2]);
                const p2 = map.project(latlngs[latlngs.length - 1]);
                const angle = Math.atan2(p2.y - p1.y, p2.x - p1.x) * 180 / Math.PI;
                const arrowHtml = `<div style="transform: rotate(${angle}deg); color: ${spec.color}; font-size: 24px; line-height: 1;">➤</div>`;
                shape.sitDecorator = L.marker(latlngs[latlngs.length - 1], {
                    icon: L.divIcon({ className: 'custom-arrow', html: arrowHtml, iconSize: [24, 24], iconAnchor: [12, 12] }),
                    interactive: false,
                    pane: 'sitLinePane'
                }).addTo(map);
            }
        }

        // 아이콘 선택 UI 렌더링 헬퍼 (신규 메뉴 및 편집 패널 공용)
        
        window.changeEditCategory = function(cat) {
            if (!sitEditingShape) return;
            try {
                window.currentEditIconCategory = cat;
                startSitEdit(sitEditingShape);
                if (sitEditingShape && typeof sitEditingShape.listens === 'function' && !sitEditingShape.listens('mousedown')) {
                    bindSitEditEvent(sitEditingShape);
                } else if (sitEditingShape && !sitEditingShape._events['mousedown']) {
                    bindSitEditEvent(sitEditingShape);
                }
            } catch (err) {
                console.error("Error in changeEditCategory:", err);
            }
        };
        
        window.changeEditIcon = function(cat, size, filename) {
            if (!sitEditingShape || sitEditingShape.sitData.type !== 'icon') return;
            
            try {
                window.currentEditIconCategory = cat;
                
                // update properties directly
                sitEditingShape.sitData.props.size = size;
                sitEditingShape.sitData.props.icon = filename;
                
                // Create new Leaflet icon and apply
                const newIcon = createIconMarker(sitEditingShape.sitData.props);
                sitEditingShape.setIcon(newIcon);
                
                // Re-render panel
                startSitEdit(sitEditingShape);
                
                // Save data
                if (typeof window.autoSaveSitData === 'function') window.autoSaveSitData();
                
                // Ensure mousedown is still bound
                if (sitEditingShape && typeof sitEditingShape.listens === 'function' && !sitEditingShape.listens('mousedown')) {
                    bindSitEditEvent(sitEditingShape);
                } else if (sitEditingShape && !sitEditingShape._events['mousedown']) {
                    bindSitEditEvent(sitEditingShape);
                }
            } catch (err) {
                console.error("Error in changeEditIcon:", err);
            }
        };

function renderIconSelectorHtml(currentIcon, isEditMode) {
            let html = '';
            let activeCat = '시설';
            if (isEditMode) {
                activeCat = window.currentEditIconCategory;
                if (!activeCat) {
                    for (const cat in sitIconCategories) { if (sitIconCategories[cat].includes(currentIcon)) activeCat = cat; }
                    window.currentEditIconCategory = activeCat || '시설';
                }
            } else {
                activeCat = currentIconCategory;
            }

            html += `<div style="font-size:12px; margin-bottom:5px; font-weight:bold;">카테고리 선택</div>`;
            html += `<div style="display:flex; gap:5px; margin-bottom:10px;">`;
            Object.keys(sitIconCategories).forEach(cat => {
                const isCatActive = activeCat === cat;
                // 탭만 바꿀 때는 크기를 건드리지 않고 UI만 다시 그림
                const onClickFn = isEditMode ? `window.changeEditCategory('${cat}');` : `currentIconCategory='${cat}'; sitProps.size=${sitIconDefaultSizes[cat]}; sitProps.text=''; sitProps.icon=''; setSitMode('icon');`;
                html += `<button type="button" onclick="${onClickFn}" style="flex:1; padding:3px 0; border:1px solid #ccc; background:${isCatActive ? '#8e44ad' : '#f0f0f0'}; color:${isCatActive ? 'white' : 'black'}; cursor:pointer; border-radius:3px; font-size:12px;">${cat}</button>`;
            });
            html += `</div>`;
            
            html += `<div style="font-size:12px; margin-bottom:5px; font-weight:bold;">아이콘 선택</div>`;
            html += `<div style="display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 10px; max-height: 180px; overflow-y: auto; border: 1px solid #ccc; padding: 8px; background: #fff; border-radius: 3px; justify-content: center;">`;
            
            if (sitIconCategories[activeCat]) {
                sitIconCategories[activeCat].forEach(filename => {
                    const isIconActive = currentIcon === filename;
                    const displayName = filename.replace('.png', '').replace(/^(시설|헬기|차량|인력)-/, '');
                    // 실제 아이콘을 클릭할 때 해당 카테고리의 기본 크기를 반영하고 UI를 다시 그림(슬라이더 값 갱신)
                    const onClickFn = isEditMode ? `window.changeEditIcon('${activeCat}', ${sitIconDefaultSizes[activeCat]}, '${filename}');` : `sitProps.size=${sitIconDefaultSizes[activeCat]}; sitProps.icon='${filename}'; setSitMode('icon');`;
                    const btnClass = isEditMode ? 'icon-btn-edit' : 'icon-btn';
                    html += `<div title="${displayName}" onclick="${onClickFn}" class="${btnClass}" style="cursor:pointer; display:flex; flex-direction:column; align-items:center; width:50px; padding:3px; border-radius:5px; border:2px solid ${isIconActive ? '#8e44ad' : 'transparent'}; background:${isIconActive ? '#f4e8fb' : 'transparent'}">
                                <img src="icons/${filename}" style="width:32px; height:32px; object-fit:contain; pointer-events:none;">
                                <div style="font-size:10px; text-align:center; margin-top:2px; word-break:keep-all; color:#333; pointer-events:none;">${displayName}</div>
                             </div>`;
                });
            }
            html += `</div>`;
            return html;
        }

        // 상황도 도구 선택 시 UI 동적 변경
        function setSitMode(mode) {
            if (sitMode !== mode) {
                sitProps.text = ''; // 도구 전환 시 텍스트 리셋
            }
            sitMode = mode;
            sitPoints = [];
            if (sitTempShape) {
                if (sitTempShape.sitDecorator) map.removeLayer(sitTempShape.sitDecorator);
                map.removeLayer(sitTempShape);
            }
            sitTempShape = null;
            document.getElementById('sitFinishBtn').style.display = 'none';
            finishSitEdit(); // 다른 걸 누르면 수정 모드 종료

            // 버튼 하이라이트
            document.querySelectorAll('.sit-tool-btn').forEach(b => b.classList.remove('active'));
            if (mode) {
                document.getElementById('tool-' + mode).classList.add('active');
                document.getElementById('map').classList.add('measuring-mode');
                map.doubleClickZoom.disable();
            } else {
                document.getElementById('map').classList.remove('measuring-mode');
                document.getElementById('sitConfigPanel').style.display = 'none';
                map.doubleClickZoom.enable();
                return;
            }

            // 속성 설정창 렌더링
            const p = document.getElementById('sitConfigPanel');
            p.style.display = 'block';
            let html = '';
            

            if (mode === 'icon') {
                html += renderIconSelectorHtml(sitProps.icon, false);
                html += `<div class="sit-config-row"><span>크기</span> <input type="number" min="10" max="100" value="${sitProps.size}" oninput="sitProps.size=this.value"></div>`;
                html += `<div class="sit-config-row"><span>라벨(선택)</span> <input type="text" placeholder="입력 시 표시" value="${sitProps.text}" oninput="sitProps.text=this.value" style="width: 90px;"></div>`;
                html += `<div class="sit-config-row"><span>라벨색</span> <input type="color" class="color-input" value="${sitProps.labelColor}" oninput="sitProps.labelColor=this.value"></div>`;
            } else if (mode === 'line') {
                html += renderLineSelectorHtml(sitProps.lineType || '화선', false);
                if (sitProps.lineType === '일반') {
                    const isSolid = sitProps.lineStyle !== 'dashed';
                    html += `<div class="sit-config-row"><span>색상</span> <input type="color" class="color-input" value="${sitProps.color}" oninput="sitProps.color=this.value"></div>`;
                    html += `<div style="display:flex; justify-content:center; gap:20px; margin-bottom:10px; font-size:12px;">
                                <label style="cursor:pointer; display:flex; align-items:center; gap:4px;"><input type="radio" name="sitLineStyle" value="solid" ${isSolid ? 'checked' : ''} onchange="sitProps.lineStyle='solid'"> 실선</label>
                                <label style="cursor:pointer; display:flex; align-items:center; gap:4px;"><input type="radio" name="sitLineStyle" value="dashed" ${!isSolid ? 'checked' : ''} onchange="sitProps.lineStyle='dashed'"> 점선</label>
                             </div>`;
                }
                html += `<div class="sit-config-row"><span>두께</span> <input type="range" min="1" max="10" step="1" value="${sitProps.weight}" oninput="sitProps.weight=this.value"></div>`;
            } else if (mode === 'polygon') {
                if (!sitProps.shapeType) sitProps.shapeType = 'freeform';
                const isSolid = sitProps.lineStyle !== 'dashed';
                
                const shapes = [
                    { id: 'freeform', icon: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 12 Q 8 2 12 12 T 21 12" stroke-linecap="round"/></svg>`, label: '자유형' },
                    { id: 'circle', icon: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/></svg>`, label: '원' },
                    { id: 'triangle', icon: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 3 L22 20 L2 20 Z"/></svg>`, label: '삼각형' },
                    { id: 'rectangle', icon: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/></svg>`, label: '사각형' }
                ];
                html += `<div style="display: flex; justify-content: center; gap: 12px; margin-bottom: 12px;">`;
                shapes.forEach(s => {
                    const activeStyle = sitProps.shapeType === s.id ? 'border: 2px solid #8e44ad; background: #f3e5f5; color: #8e44ad;' : 'border: 1px solid #ccc; background: white; color: #2c3e50;';
                    html += `<div style="display: flex; flex-direction: column; align-items: center; cursor: pointer; width: 45px;" onclick="sitProps.shapeType='${s.id}'; setSitMode('polygon');">
                                <div style="width: 32px; height: 32px; border-radius: 5px; display: flex; justify-content: center; align-items: center; ${activeStyle}">
                                    ${s.icon}
                                </div>
                                <span style="font-size: 10px; margin-top: 3px; color: #2c3e50; font-weight: ${sitProps.shapeType === s.id ? 'bold' : 'normal'};">${s.label}</span>
                             </div>`;
                });
                html += `</div>`;
                
                html += `<div class="sit-config-row"><span>색상</span> <input type="color" class="color-input" value="${sitProps.color}" oninput="sitProps.color=this.value"></div>`;
                html += `<div style="display:flex; justify-content:center; gap:20px; margin: 8px 0; font-size:12px;">
                            <label style="cursor:pointer; display:flex; align-items:center; gap:4px;"><input type="radio" name="sitPolygonStyle" value="solid" ${isSolid ? 'checked' : ''} onchange="sitProps.lineStyle='solid'"> 실선</label>
                            <label style="cursor:pointer; display:flex; align-items:center; gap:4px;"><input type="radio" name="sitPolygonStyle" value="dashed" ${!isSolid ? 'checked' : ''} onchange="sitProps.lineStyle='dashed'"> 점선</label>
                         </div>`;
                html += `<div class="sit-config-row"><span>두께</span> <input type="range" min="1" max="10" step="1" value="${sitProps.weight}" oninput="sitProps.weight=this.value"></div>`;
                html += `<div class="sit-config-row"><span>투명도</span> <input type="range" min="0" max="1" step="0.1" value="${sitProps.opacity}" oninput="sitProps.opacity=this.value"></div>`;
                if (sitProps.shapeType !== 'freeform') {
                    html += `<div style="margin-top: 5px; font-size: 11px; color: #8e44ad; text-align: center; font-weight: bold;">지도 클릭 후 마우스를 드래그하여 그립니다.</div>`;
                }
            } else if (mode === 'text') {
                if (!window.sitTextDefaultsSet) {
                    sitProps.color = '#000000';
                    sitProps.size = 20;
                    sitProps.textAlign = 'center';
                    window.sitTextDefaultsSet = true;
                }
                html += `<div class="sit-config-row"><span>크기</span> <input type="number" min="10" max="150" value="${sitProps.size}" oninput="sitProps.size=this.value"></div>`;
                html += `<div class="sit-config-row"><span>색상</span> <input type="color" class="color-input" value="${sitProps.color}" oninput="sitProps.color=this.value"></div>`;
                
                const alignC = (!sitProps.textAlign || sitProps.textAlign === 'center') ? 'checked' : '';
                const alignL = sitProps.textAlign === 'left' ? 'checked' : '';
                const alignR = sitProps.textAlign === 'right' ? 'checked' : '';
                html += `<div style="display:flex; justify-content:center; gap:15px; margin: 8px 0; font-size:12px;">
                            <label style="cursor:pointer;"><input type="radio" name="sitTextAlign" value="left" ${alignL} onchange="sitProps.textAlign='left'"> 좌측</label>
                            <label style="cursor:pointer;"><input type="radio" name="sitTextAlign" value="center" ${alignC} onchange="sitProps.textAlign='center'"> 중앙</label>
                            <label style="cursor:pointer;"><input type="radio" name="sitTextAlign" value="right" ${alignR} onchange="sitProps.textAlign='right'"> 우측</label>
                         </div>`;
                         
                html += `<div style="margin-top: 5px;"><span style="font-size:12px;">내용</span> <textarea rows="3" style="width: 100%; margin-top: 3px; box-sizing: border-box; resize: vertical;" oninput="sitProps.text=this.value" placeholder="내용 입력 (엔터로 줄바꿈)">${sitProps.text || ''}</textarea></div>`;
            }
            p.innerHTML = html;
        }

        // 상황도 '작성 완료' 버튼 이벤트
        function finishSitDraw() {
            if (!sitTempShape) return;
            
            let finalShape = sitTempShape;
            
            if (sitMode === 'line' && sitPoints.length < 2) {
                alert("선을 그리려면 최소 2개의 점이 필요합니다."); return;
            } else if (sitMode === 'polygon' && sitPoints.length < 3) {
                alert("면을 그리려면 최소 3개의 점이 필요합니다."); return;
            }

            if (finalShape) {
                // 작성 완료된 객체에 속성 저장 및 수정 이벤트 바인딩
                finalShape.sitData = { type: sitMode, props: JSON.parse(JSON.stringify(sitProps)) };
                bindSitEditEvent(finalShape);
            }

            // 초기화
            sitPoints = [];
            sitTempShape = null;
            document.getElementById('sitFinishBtn').style.display = 'none';
            if (typeof window.autoSaveSitData === 'function') window.autoSaveSitData();
        }

        // 객체 클릭 시 수정 모드 돌입
        function bindSitEditEvent(shape) {
            shape.on('click', function(e) {
                L.DomEvent.stopPropagation(e); // 지도 클릭 이벤트 방지
                startSitEdit(shape, e);
            });
        }

        function startSitEdit(shape, e) {
            finishSitEdit(); // 기존 수정 모드 안전하게 종료
            sitEditingShape = shape;
            const data = shape.sitData;
            
            // 편집 UI 패널 띄우기
            const p = document.getElementById('sitEditPanel');
            p.style.display = 'block';
                        let html = '';


            if (data.type === 'icon') {
                html += renderIconSelectorHtml(data.props.icon, true);
                html += `<div class="sit-config-row"><span>크기</span> <input type="number" min="10" max="150" value="${data.props.size}" oninput="updateSitEdit('size', this.value)"></div>`;
                html += `<div class="sit-config-row"><span>라벨(선택)</span> <input type="text" placeholder="입력 시 표시" value="${data.props.text}" oninput="updateSitEdit('text', this.value)" style="width: 90px;"></div>`;
                html += `<div class="sit-config-row"><span>라벨색</span> <input type="color" class="color-input" value="${data.props.labelColor || '#000000'}" oninput="updateSitEdit('labelColor', this.value)"></div>`;
            } else if (data.type === 'line') {
                html += renderLineSelectorHtml(data.props.lineType || '화선', true);
                if (data.props.lineType === '일반') {
                    const isSolid = data.props.lineStyle !== 'dashed';
                    html += `<div class="sit-config-row"><span>색상</span> <input type="color" class="color-input" value="${data.props.color}" oninput="updateSitEdit('color', this.value)"></div>`;
                    html += `<div style="display:flex; justify-content:center; gap:20px; margin-bottom:10px; font-size:12px;">
                                <label style="cursor:pointer; display:flex; align-items:center; gap:4px;"><input type="radio" name="sitLineStyleEdit" value="solid" ${isSolid ? 'checked' : ''} onchange="updateSitEdit('lineStyle', 'solid')"> 실선</label>
                                <label style="cursor:pointer; display:flex; align-items:center; gap:4px;"><input type="radio" name="sitLineStyleEdit" value="dashed" ${!isSolid ? 'checked' : ''} onchange="updateSitEdit('lineStyle', 'dashed')"> 점선</label>
                             </div>`;
                }
                html += `<div class="sit-config-row"><span>두께</span> <input type="range" min="1" max="10" step="1" value="${data.props.weight}" oninput="updateSitEdit('weight', this.value)"></div>`;
                renderSitVertices(shape); // 노드 추가/삭제 UI 활성화
            } else if (data.type === 'polygon') {
                const isSolid = data.props.lineStyle !== 'dashed';
                html += `<div style="display:flex; justify-content:center; gap:20px; margin-bottom:10px; font-size:12px;">
                            <label style="cursor:pointer; display:flex; align-items:center; gap:4px;"><input type="radio" name="sitPolygonStyleEdit" value="solid" ${isSolid ? 'checked' : ''} onchange="updateSitEdit('lineStyle', 'solid')"> 실선</label>
                            <label style="cursor:pointer; display:flex; align-items:center; gap:4px;"><input type="radio" name="sitPolygonStyleEdit" value="dashed" ${!isSolid ? 'checked' : ''} onchange="updateSitEdit('lineStyle', 'dashed')"> 점선</label>
                         </div>`;
                html += `<div class="sit-config-row"><span>색상</span> <input type="color" class="color-input" value="${data.props.color}" oninput="updateSitEdit('color', this.value)"></div>`;
                html += `<div class="sit-config-row"><span>두께</span> <input type="range" min="1" max="10" step="1" value="${data.props.weight}" oninput="updateSitEdit('weight', this.value)"></div>`;
                html += `<div class="sit-config-row"><span>투명도</span> <input type="range" min="0" max="1" step="0.1" value="${data.props.opacity}" oninput="updateSitEdit('opacity', this.value)"></div>`;
                
                if (data.props.shapeType && data.props.shapeType !== 'freeform') {
                    html += `<div style="margin-top: 10px; display: flex; justify-content: space-between; align-items: center; background: #f9f9f9; padding: 5px; border-radius: 5px;">
                                <span style="font-size: 13px; font-weight: bold; color: #2c3e50;">🔄 도형 회전</span>
                                <label class="switch" style="margin: 0; position: relative; display: inline-block; width: 34px; height: 20px;">
                                    <input type="checkbox" id="sitShapeRotateToggleBtn" onchange="toggleSitTextRotation(this)">
                                    <span class="slider"></span>
                                </label>
                             </div>`;
                    if (window.enableSitShapeDrag) enableSitShapeDrag(shape);
                    if (window.renderSitShapeHandles) renderSitShapeHandles(shape);
                } else {
                    renderSitVertices(shape); // 노드 추가/삭제 UI 활성화
                }
            } else if (data.type === 'text') {
                html += `<div class="sit-config-row"><span>크기</span> <input type="number" min="10" max="150" value="${data.props.size}" oninput="updateSitEdit('size', this.value)"></div>`;
                html += `<div class="sit-config-row"><span>색상</span> <input type="color" class="color-input" value="${data.props.color}" oninput="updateSitEdit('color', this.value)"></div>`;
                
                const align = data.props.textAlign || 'center';
                const alignC = align === 'center' ? 'checked' : '';
                const alignL = align === 'left' ? 'checked' : '';
                const alignR = align === 'right' ? 'checked' : '';
                html += `<div style="display:flex; justify-content:center; gap:15px; margin: 8px 0; font-size:12px;">
                            <label style="cursor:pointer;"><input type="radio" name="sitTextAlignEdit" value="left" ${alignL} onchange="updateSitEdit('textAlign', 'left')"> 좌측</label>
                            <label style="cursor:pointer;"><input type="radio" name="sitTextAlignEdit" value="center" ${alignC} onchange="updateSitEdit('textAlign', 'center')"> 중앙</label>
                            <label style="cursor:pointer;"><input type="radio" name="sitTextAlignEdit" value="right" ${alignR} onchange="updateSitEdit('textAlign', 'right')"> 우측</label>
                         </div>`;
                         
                html += `<div style="margin-top: 5px;"><span style="font-size:12px;">내용</span> <textarea rows="3" style="width: 100%; margin-top: 3px; box-sizing: border-box; resize: vertical;" oninput="updateSitEdit('text', this.value)" placeholder="내용 입력 (엔터로 줄바꿈)">${data.props.text || ''}</textarea></div>`;
                html += `<div style="margin-top: 10px; display: flex; justify-content: space-between; align-items: center; background: #f9f9f9; padding: 5px; border-radius: 5px;">
                            <span style="font-size: 13px; font-weight: bold; color: #2c3e50;">🔄 텍스트 회전</span>
                            <label class="switch" style="margin: 0; position: relative; display: inline-block; width: 34px; height: 20px;">
                                <input type="checkbox" id="sitTextRotateToggleBtn" onchange="toggleSitTextRotation(this)">
                                <span class="slider"></span>
                            </label>
                         </div>`;
            }
            document.getElementById('sitEditConfigContent').innerHTML = html;
            
            // 패널 내용이 다 채워진 후 정확한 높이를 기반으로 위치 지정
            if (e && e.originalEvent) {
                const panelWidth = 240;
                const panelHeight = p.offsetHeight || 300; // 렌더링된 패널의 실제 높이
                
                const scale = window.currentDashboardScale || 1;
                const containerRect = document.getElementById('dashboard-container').getBoundingClientRect();
                
                // 마우스 클릭 위치를 dashboard-container 내부 논리 좌표(0~1920, 0~1080)로 변환
                const localX = (e.originalEvent.clientX - containerRect.left) / scale;
                const localY = (e.originalEvent.clientY - containerRect.top) / scale;
                
                let x, y;
                
                // 맵 영역 기준 (좌측 320, 우측 1540 (1920-380))
                const mapRightBoundary = 1920 - 380;
                const mapLeftBoundary = 320;
                
                if (data.type === 'line' || data.type === 'polygon') {
                    // 선/다각형일 경우 객체의 Bounding Box 영역 계산
                    const bounds = shape.getBounds();
                    const nw = map.latLngToContainerPoint(bounds.getNorthWest());
                    const se = map.latLngToContainerPoint(bounds.getSouthEast());
                    
                    // 지도 컨테이너 좌표를 대시보드 좌표(left +320, top +100)로 변환
                    const minX = nw.x + 320;
                    const maxX = se.x + 320;
                    const minY = nw.y + 100;
                    const maxY = se.y + 100;
                    
                    // 기본 전략: 객체의 오른쪽 바깥(maxX + 20)에 배치
                    x = maxX + 20;
                    // Y좌표는 객체의 상단(minY)에 맞추되 헤더(110) 침범 방지
                    y = Math.max(minY, 110);
                    
                    // 1. 오른쪽에 패널을 띄울 공간이 부족한가?
                    if (x + panelWidth > mapRightBoundary - 10) {
                        // 왼쪽 바깥으로 플립 시도
                        x = minX - panelWidth - 20;
                    }
                    
                    // 2. 왼쪽에도 공간이 부족한가? (객체가 화면 가로를 꽉 채울 정도로 큰 경우)
                    if (x < mapLeftBoundary + 10) {
                        // 차선책 1: 객체의 하단 빈 공간 중앙 배치
                        x = Math.max(mapLeftBoundary + 10, minX + (maxX - minX) / 2 - panelWidth / 2);
                        y = maxY + 20;
                        
                        // 3. 하단에도 공간이 부족한가? (화면 세로도 꽉 채운 경우)
                        if (y + panelHeight > 1080 - 60) {
                            // 차선책 2: 객체의 상단 빈 공간
                            y = minY - panelHeight - 20;
                            
                            // 4. 상단도 부족하면 (화면 전체를 덮는 초거대 객체)
                            if (y < 110) {
                                // 화면 우측 상단 구석 고정 배치로 최후 방어
                                x = mapRightBoundary - panelWidth - 20;
                                y = 120;
                            }
                        }
                    }
                } else {
                    let el = shape.getElement();
                    let targetEl = (el && el.firstElementChild) ? el.firstElementChild : el;
                    if (targetEl) {
                        const rect = targetEl.getBoundingClientRect();
                        const minX = (rect.left - containerRect.left) / scale;
                        const maxX = (rect.right - containerRect.left) / scale;
                        const minY = (rect.top - containerRect.top) / scale;
                        const maxY = (rect.bottom - containerRect.top) / scale;
                        x = maxX + 20;
                        y = Math.max(minY, 110);
                        if (x + panelWidth > mapRightBoundary - 10) {
                            x = minX - panelWidth - 20;
                        }
                        if (x < mapLeftBoundary + 10) {
                            x = Math.max(mapLeftBoundary + 10, minX + (maxX - minX)/2 - panelWidth/2);
                            y = maxY + 20;
                            if (y + panelHeight > 1080 - 60) {
                                y = minY - panelHeight - 20;
                                if (y < 110) {
                                    x = mapRightBoundary - panelWidth - 20;
                                    y = 120;
                                }
                            }
                        }
                    } else {
                        x = localX + 40;
                        y = localY - 20;
                        if (x + panelWidth > mapRightBoundary - 10) {
                            x = localX - panelWidth - 40;
                        }
                        if (x < mapLeftBoundary + 10) {
                            x = mapLeftBoundary + 10;
                        }
                    }
                }
                // 공통 최종 방어선: 풋터 및 헤더 침범 방지
                if (y + panelHeight > 1080 - 60) {
                    y = 1080 - panelHeight - 60;
                }
                if (y < 110) {
                    y = 110;
                }
                
                // 공통 최종 방어선: 좌/우 패널 침범 방지
                if (x + panelWidth > mapRightBoundary) {
                    x = mapRightBoundary - panelWidth - 10;
                }
                if (x < mapLeftBoundary) {
                    x = mapLeftBoundary + 10;
                }

                p.style.left = x + 'px';
                p.style.top = y + 'px';
                p.style.right = 'auto';
            }
        }

        // 수정 패널에서 값 변경 시 즉각 반영
        function updateSitEdit(key, value) {
            if (!sitEditingShape) return;
            const data = sitEditingShape.sitData;
            data.props[key] = value;
            
            if (data.type === 'icon') {
                sitEditingShape.setIcon(createIconMarker(data.props));
            } else if (data.type === 'text') {
                sitEditingShape.setIcon(createTextIcon(data.props));
            } else {
                let styleObj = { color: data.props.color, weight: data.props.weight };
                if (data.type === 'polygon') {
                    styleObj.fillOpacity = data.props.opacity;
                    styleObj.dashArray = data.props.lineStyle === 'dashed' ? '10, 10' : '';
                    if (data.props.shapeType && data.props.shapeType !== 'freeform' && data.props.shapeDef) {
                        const def = data.props.shapeDef;
                        const pts = generateShapePoints(data.props.shapeType, def.start, def.end, data.props.rotation || 0);
                        sitEditingShape.setLatLngs(pts);
                    }
                } else if (data.type === 'line') {
                    styleObj = getLineStyleObj(data.props.lineType, data.props.color, data.props.weight, data.props.lineStyle);
                }
                sitEditingShape.setStyle(styleObj);
                if (data.type === 'line') renderLineDecorator(sitEditingShape, data.props.lineType);
            }
            if (typeof window.autoSaveSitData === 'function') window.autoSaveSitData();
        }

        window.isSitTextRotating = false;
        window.sitTextRotateActive = false;
        function toggleSitTextRotation(checkbox) {
            if (!sitEditingShape || (sitEditingShape.sitData.type !== 'text' && (sitEditingShape.sitData.type !== 'polygon' || sitEditingShape.sitData.props.shapeType === 'freeform'))) return;
            const toggleInput = document.getElementById('sitTextRotateToggleBtn') || document.getElementById('sitShapeRotateToggleBtn');
            
            if (checkbox === undefined) {
                if (toggleInput) toggleInput.checked = !toggleInput.checked;
                window.isSitTextRotating = !window.isSitTextRotating;
            } else {
                window.isSitTextRotating = checkbox.checked;
            }
            
            if (window.isSitTextRotating) {
                
                map.dragging.disable();
                if (sitEditingShape.dragging) sitEditingShape.dragging.disable();
                
                const el = sitEditingShape.getElement ? sitEditingShape.getElement() : sitEditingShape._path;
                if (el) el.style.cursor = 'crosshair';
                
                window.sitTextRotateMousedown = function(e) {
                    L.DomEvent.stopPropagation(e);
                    window.sitTextRotateActive = true;
                    const centerLL = sitEditingShape.getLatLng ? sitEditingShape.getLatLng() : sitEditingShape.getBounds().getCenter();
                    const centerPt = map.latLngToContainerPoint(centerLL);
                    const mousePt = map.mouseEventToContainerPoint(e.originalEvent);
                    const clickAngle = Math.atan2(mousePt.y - centerPt.y, mousePt.x - centerPt.x) * 180 / Math.PI;
                    const currentRot = sitEditingShape.sitData.props.rotation || 0;
                    window.sitTextRotateOffset = currentRot - clickAngle;
                };
                window.sitTextRotateMousemove = function(e) {
                    if (!window.sitTextRotateActive) return;
                    const centerLL = sitEditingShape.getLatLng ? sitEditingShape.getLatLng() : sitEditingShape.getBounds().getCenter();
                    const centerPt = map.latLngToContainerPoint(centerLL);
                    const mousePt = map.mouseEventToContainerPoint(e.originalEvent);
                    let mouseAngle = Math.atan2(mousePt.y - centerPt.y, mousePt.x - centerPt.x) * 180 / Math.PI;
                    
                    let targetRotation = mouseAngle + window.sitTextRotateOffset;
                    if (e.originalEvent.shiftKey) {
                        targetRotation = Math.round(targetRotation / 45) * 45;
                    }
                    
                    updateSitEdit('rotation', targetRotation);
                };
                window.sitTextRotateMouseup = function(e) {
                    window.sitTextRotateActive = false;
                    if (typeof window.autoSaveSitData === 'function') window.autoSaveSitData();
                };
                
                sitEditingShape.on('mousedown', window.sitTextRotateMousedown);
                map.on('mousemove', window.sitTextRotateMousemove);
                map.on('mouseup', window.sitTextRotateMouseup);
            } else {
                
                map.dragging.enable();
                if (sitEditingShape.dragging) sitEditingShape.dragging.enable();
                
                const el = sitEditingShape.getElement ? sitEditingShape.getElement() : sitEditingShape._path;
                if (el) el.style.cursor = '';
                
                if (window.sitTextRotateMousedown) {
                    sitEditingShape.off('mousedown', window.sitTextRotateMousedown);
                    map.off('mousemove', window.sitTextRotateMousemove);
                    map.off('mouseup', window.sitTextRotateMouseup);
                }
                window.sitTextRotateActive = false;
            }
        }

        // 수정 모드 종료
        function finishSitEdit() {
            if (window.isSitTextRotating) toggleSitTextRotation();
            document.getElementById('sitEditPanel').style.display = 'none';
            sitEditVertices.clearLayers();
            if (window.clearSitShapeHandles) clearSitShapeHandles();
            if (sitEditingShape && sitEditingShape.off) {
                sitEditingShape.off('mousedown');
            }
            sitEditingShape = null;
        }

        // 기하 도형(원, 삼각형, 사각형) 모서리 핸들 및 드래그 로직
        let sitShapeHandles = [];

        function clearSitShapeHandles() {
            sitShapeHandles.forEach(h => map.removeLayer(h));
            sitShapeHandles = [];
        }

        let sitShapeDragging = false;
        let sitShapeDragStart = null;
        let sitShapeDragStartDef = null;

        function enableSitShapeDrag(shape) {
            shape.off('mousedown'); // 중복 방지
            shape.on('mousedown', function(e) {
                if (shape !== sitEditingShape) return;
                if (window.isSitTextRotating) return; 
                L.DomEvent.stopPropagation(e);
                sitShapeDragging = true;
                sitShapeDragStart = e.latlng;
                sitShapeDragStartDef = JSON.parse(JSON.stringify(shape.sitData.props.shapeDef));
                map.dragging.disable();
            });
        }

        map.on('mousemove', function(e) {
            if (sitShapeDragging && sitEditingShape && sitEditingShape.sitData.type === 'polygon' && sitEditingShape.sitData.props.shapeType !== 'freeform') {
                const def = sitShapeDragStartDef;
                const dLat = e.latlng.lat - sitShapeDragStart.lat;
                const dLng = e.latlng.lng - sitShapeDragStart.lng;
                
                const newStart = [def.start[0] + dLat, def.start[1] + dLng];
                const newEnd = [def.end[0] + dLat, def.end[1] + dLng];
                
                sitEditingShape.sitData.props.shapeDef.start = newStart;
                sitEditingShape.sitData.props.shapeDef.end = newEnd;
                
                updateSitEdit('shapeDef', sitEditingShape.sitData.props.shapeDef);
                renderSitShapeHandles(sitEditingShape);
            }
        });

        map.on('mouseup', function(e) {
            if (sitShapeDragging) {
                sitShapeDragging = false;
                map.dragging.enable();
                if (typeof window.autoSaveSitData === 'function') window.autoSaveSitData();
            }
        });

        function renderSitShapeHandles(shape) {
            clearSitShapeHandles();
            if (!shape || shape.sitData.type !== 'polygon' || shape.sitData.props.shapeType === 'freeform') return;
            
            const def = shape.sitData.props.shapeDef;
            const rot = shape.sitData.props.rotation || 0;
            const rad = rot * Math.PI / 180;
            const cos = Math.cos(rad);
            const sin = Math.sin(rad);

            const startPt = map.project(def.start, 18);
            const endPt = map.project(def.end, 18);
            const sx = startPt.x;
            const sy = startPt.y;
            const ex = endPt.x;
            const ey = endPt.y;
            
            let wX = 0.5, wY = 0.5;
            if (shape.sitData.props.shapeType === 'triangle') {
                wY = 2/3; // Centroid for triangle
            }
            
            const rotCx = sx + wX * (ex - sx);
            const rotCy = sy + wY * (ey - sy);

            const corners = [
                { x: sx, y: sy, opp: [ex, ey], isSx: true, isSy: true }, // NW equivalent
                { x: ex, y: sy, opp: [sx, ey], isSx: false, isSy: true }, // NE equivalent
                { x: ex, y: ey, opp: [sx, sy], isSx: false, isSy: false }, // SE equivalent
                { x: sx, y: ey, opp: [ex, sy], isSx: true, isSy: false }  // SW equivalent
            ];

            corners.forEach(c => {
                const nx = rotCx + (c.x - rotCx) * cos - (c.y - rotCy) * sin;
                const ny = rotCy + (c.x - rotCx) * sin + (c.y - rotCy) * cos;
                const ll = map.unproject(L.point(nx, ny), 18);
                
                const handle = L.marker(ll, {
                    icon: L.divIcon({ className: 'sit-vertex-marker', html: '<div style="width:10px;height:10px;background:white;border:2px solid #8e44ad;border-radius:2px;transform:translate(-50%, -50%);"></div>' }),
                    draggable: true,
                    pane: 'situationHandlePane'
                }).addTo(map);

                handle.on('dragstart', function(e) {
                    L.DomEvent.stopPropagation(e);
                    map.dragging.disable();
                    sitShapeDragging = false; 
                });

                handle.on('drag', function(e) {
                    const dragPt = map.project(e.latlng, 18);
                    
                    const oppCx = rotCx + (c.opp[0] - rotCx) * cos - (c.opp[1] - rotCy) * sin;
                    const oppCy = rotCy + (c.opp[0] - rotCx) * sin + (c.opp[1] - rotCy) * cos;
                    
                    const D_rotX = dragPt.x - oppCx;
                    const D_rotY = dragPt.y - oppCy;
                    
                    const Dx = D_rotX * Math.cos(-rad) - D_rotY * Math.sin(-rad);
                    const Dy = D_rotX * Math.sin(-rad) + D_rotY * Math.cos(-rad);
                    
                    const oppIsSx = !c.isSx;
                    const oppIsSy = !c.isSy;
                    
                    const V_oppX = oppIsSx ? -wX * Dx : -(1 - wX) * Dx;
                    const V_oppY = oppIsSy ? -wY * Dy : -(1 - wY) * Dy;
                    
                    const V_opp_rotX = V_oppX * cos - V_oppY * Math.sin(rad);
                    const V_opp_rotY = V_oppX * Math.sin(rad) + V_oppY * cos;
                    
                    const newCx = oppCx - V_opp_rotX;
                    const newCy = oppCy - V_opp_rotY;
                    
                    const opp_unrotX = newCx + V_oppX;
                    const opp_unrotY = newCy + V_oppY;
                    
                    const drag_unrotX = opp_unrotX + Dx;
                    const drag_unrotY = opp_unrotY + Dy;
                    
                    const nsx = c.isSx ? drag_unrotX : opp_unrotX;
                    const nsy = c.isSy ? drag_unrotY : opp_unrotY;
                    const nex = c.isSx ? opp_unrotX : drag_unrotX;
                    const ney = c.isSy ? opp_unrotY : drag_unrotY;
                    
                    const ull = map.unproject(L.point(nsx, nsy), 18);
                    const oll = map.unproject(L.point(nex, ney), 18);
                    
                    shape.sitData.props.shapeDef = { start: [ull.lat, ull.lng], end: [oll.lat, oll.lng] };
                    updateSitEdit('shapeDef', shape.sitData.props.shapeDef);
                });

                handle.on('dragend', function() {
                    map.dragging.enable();
                    renderSitShapeHandles(shape); 
                    if (typeof window.autoSaveSitData === 'function') window.autoSaveSitData();
                });

                sitShapeHandles.push(handle);
            });
        }

        // 수정 중인 객체 완전 삭제
        function deleteSitObject() {
            if (sitEditingShape) {
                if (sitEditingShape.sitDecorator) map.removeLayer(sitEditingShape.sitDecorator);
                map.removeLayer(sitEditingShape);
                finishSitEdit();
                if (typeof window.autoSaveSitData === 'function') window.autoSaveSitData();
            }
        }

        // 선택된 상황도 객체 Delete 키로 삭제
        document.addEventListener('keydown', function(e) {
            if (e.key === 'Delete' && sitEditingShape) {
                // 입력창(input, textarea)에서 타이핑 중일 때는 삭제 방지
                const activeTag = document.activeElement ? document.activeElement.tagName.toLowerCase() : '';
                if (activeTag !== 'input' && activeTag !== 'textarea') {
                    deleteSitObject();
                }
            }
        });

        // 커스텀 마커 아이콘 생성 헬퍼
        function createIconMarker(props) {
            // 라벨은 아이콘 중심점 계산에 영향을 주지 않도록 position: absolute로 뜯어내어 그림 밑에 매달리게 함
            let labelHtml = props.text ? `<div style="position: absolute; top: 100%; left: 50%; transform: translateX(-50%); text-align: center; color: ${props.labelColor || '#000000'}; font-size: 14px; font-weight: bold; margin-top: 2px; text-shadow: -1px -1px 0 #fff, 1px -1px 0 #fff, -1px 1px 0 #fff, 1px 1px 0 #fff; white-space: nowrap; line-height: 1.2; pointer-events: none;">${props.text}</div>` : '';
            let iconContent = '';
            if (props.icon.toLowerCase().endsWith('.png')) {
                // 시인성을 극대화하기 위해 다중 흰색 후광(Glow) 효과 적용 (은은하게 강도 절반으로 감소)
                iconContent = `<img src="icons/${props.icon}" style="width: ${props.size}px; height: ${props.size}px; object-fit: contain; filter: drop-shadow(0px 0px 2px white) drop-shadow(0px 0px 3px rgba(255,255,255,0.7)); display: block;">`;
            } else {
                iconContent = `<div style="font-size: ${props.size}px; filter: drop-shadow(0px 0px 3px rgba(0,0,0,0.5)); line-height: 1; display: flex; align-items: center; justify-content: center; width: ${props.size}px; height: ${props.size}px;">${props.icon}</div>`;
            }

            return L.divIcon({
                className: '',
                html: `<div style="position: relative; width: ${props.size}px; height: ${props.size}px; transform: translate(-50%, -50%);">
                           ${iconContent}
                           ${labelHtml}
                       </div>`,
                iconSize: [0, 0] // Set to 0 so we can manually center it exactly with translate
            });
        }
        function createTextIcon(props) {
            let displayTxt = props.text ? props.text.replace(/</g, "&lt;").replace(/>/g, "&gt;") : "텍스트";
            let align = props.textAlign || 'center';
            let rot = props.rotation || 0;
            return L.divIcon({
                className: 'sit-text-label',
                html: `<div style="color:${props.color || '#000000'}; font-size:${props.size}px; transform: translate(-50%, -50%) rotate(${rot}deg); white-space: pre-wrap; text-align: ${align}; pointer-events: auto; width: max-content; line-height: 1.05;">${displayTxt}</div>`,
                iconSize: [0, 0]
            });
        }

        // 노드(버텍스) 추가/수정/삭제 렌더링 코어
        function renderSitVertices(shape) {
            sitEditVertices.clearLayers();
            const type = shape.sitData.type;
            let latlngs = type === 'polygon' ? shape.getLatLngs()[0] : shape.getLatLngs();
            
            // 기존 노드 표시 (드래그 이동, 클릭 삭제)
            latlngs.forEach((latlng, idx) => {
                let vMarker = L.marker(latlng, {
                    icon: L.divIcon({className: 'sit-vertex-marker', iconSize: [12,12]}),
                    draggable: true, pane: 'situationHandlePane'
                }).addTo(sitEditVertices);
                
                // QA & Integration Comment:
                // Leaflet drag event object (e) may not always guarantee the presence of e.latlng.
                // Using e.target.getLatLng() is the standard and safest way to retrieve the current coordinates of a dragged marker.
                vMarker.on('drag', function(e) {
                    latlngs[idx] = e.target.getLatLng();
                    shape.setLatLngs(type === 'polygon' ? [latlngs] : latlngs);
                });
                
                // QA & Integration Comment:
                // Recalculate and re-render all nodes and midpoints once dragging is finished
                // so that the mid-markers are properly repositioned to the new midpoints.
                vMarker.on('dragend', function() {
                    renderSitVertices(shape);
                    if (typeof window.autoSaveSitData === 'function') window.autoSaveSitData();
                });
                
                vMarker.on('click', function(e) {
                    L.DomEvent.stopPropagation(e);
                    if (latlngs.length <= (type==='polygon'?3:2)) return; // 최소점 유지
                    latlngs.splice(idx, 1);
                    shape.setLatLngs(type === 'polygon' ? [latlngs] : latlngs);
                    renderSitVertices(shape); // 갱신
                    if (typeof window.autoSaveSitData === 'function') window.autoSaveSitData();
                });
            });

            // 중간 점 표시 (새 노드 추가용)
            const len = latlngs.length;
            const loopEnd = type === 'polygon' ? len : len - 1;
            for (let i = 0; i < loopEnd; i++) {
                let p1 = latlngs[i], p2 = latlngs[(i + 1) % len];
                let midMarker = L.marker([(p1.lat + p2.lat)/2, (p1.lng + p2.lng)/2], {
                    icon: L.divIcon({className: 'sit-mid-marker', iconSize: [10,10]}),
                    draggable: true, pane: 'situationHandlePane'
                }).addTo(sitEditVertices);

                // QA & Integration Comment:
                // Using e.target.getLatLng() for midMarker dragging to ensure stability.
                // Mid-markers promote themselves to real vertices during drag.
                midMarker.on('drag', function(e) {
                    const currentLatLng = e.target.getLatLng();
                    if (!this.isRealVertex) {
                        this.isRealVertex = true;
                        latlngs.splice(i + 1, 0, currentLatLng); // 배열에 중간점 삽입하여 실제 노드로 승격
                        this.setOpacity(1);
                        L.DomUtil.removeClass(this.getElement(), 'sit-mid-marker');
                        L.DomUtil.addClass(this.getElement(), 'sit-vertex-marker');
                    } else {
                        latlngs[i + 1] = currentLatLng;
                    }
                    shape.setLatLngs(type === 'polygon' ? [latlngs] : latlngs);
                });

                // QA & Integration Comment:
                // Cleanly redraw all vertices and midpoints once the newly created vertex is placed.
                midMarker.on('dragend', function() {
                    renderSitVertices(shape); // 드래그 끝나면 전체 노드 재계산 및 렌더링
                    if (typeof window.autoSaveSitData === 'function') window.autoSaveSitData();
                });
            }
        }


        function toggleMeasure(type) {
            const mBtn = document.getElementById('measureBtn');
            const aBtn = document.getElementById('areaBtn');

            if (currentMeasureMode === type) {
                // 완전히 종료하고 싶을 때 (자신을 한 번 더 누름): 도형과 점 데이터 삭제
                currentMeasureMode = null;
                if (measureShapes[type]) map.removeLayer(measureShapes[type]);
                measureShapes[type] = null;
                measurePoints[type] = [];

                if (type === 'dist') { mBtn.classList.remove('active'); mBtn.innerText = "거리 측정"; }
                if (type === 'area') { aBtn.classList.remove('active'); aBtn.innerText = "면적 측정"; }
                
                document.getElementById('map').classList.remove('measuring-mode');
            } else {
                // 다른 모드로 스위칭 할 때: 이전 모드의 도형은 '그대로 유지'하고 상태만 변경
                let prevMode = currentMeasureMode;
                currentMeasureMode = type;

                if (prevMode === 'dist') { mBtn.classList.remove('active'); mBtn.innerText = "거리 측정"; }
                if (prevMode === 'area') { aBtn.classList.remove('active'); aBtn.innerText = "면적 측정"; }

                // 새로 그릴 대상만 캔버스 비우기
                if (measureShapes[type]) map.removeLayer(measureShapes[type]);
                measureShapes[type] = null;
                measurePoints[type] = [];

                if (type === 'dist') { mBtn.classList.add('active'); mBtn.innerText = "거리 측정 중"; }
                if (type === 'area') { aBtn.classList.add('active'); aBtn.innerText = "면적 측정 중"; }
                
                document.getElementById('map').classList.add('measuring-mode');
            }
        }

        function generateShapePoints(type, start, end, rotation) {
            const startPt = map.project(start, 18);
            const endPt = map.project(end, 18);
            
            const sx = startPt.x;
            const sy = startPt.y;
            const ex = endPt.x;
            const ey = endPt.y;
            
            let wX = 0.5, wY = 0.5;
            let pts = [];
            
            if (type === 'rectangle') {
                pts = [L.point(sx, sy), L.point(ex, sy), L.point(ex, ey), L.point(sx, ey)];
            } else if (type === 'triangle') {
                pts = [L.point((sx + ex)/2, sy), L.point(ex, ey), L.point(sx, ey)];
                wY = 2/3; // Centroid of triangle is 1/3 from base
            } else if (type === 'circle') {
                const cx = (sx + ex) / 2;
                const cy = (sy + ey) / 2;
                const w = Math.abs(ex - sx);
                const h = Math.abs(ey - sy);
                const segments = 36;
                for (let i = 0; i < segments; i++) {
                    const angle = (i / segments) * 2 * Math.PI;
                    pts.push(L.point(cx + (w/2)*Math.cos(angle), cy + (h/2)*Math.sin(angle)));
                }
            }
            
            const rotCx = sx + wX * (ex - sx);
            const rotCy = sy + wY * (ey - sy);
            
            const rad = (rotation || 0) * Math.PI / 180;
            const cos = Math.cos(rad);
            const sin = Math.sin(rad);
            
            return pts.map(p => {
                const nx = rotCx + (p.x - rotCx) * cos - (p.y - rotCy) * sin;
                const ny = rotCy + (p.x - rotCx) * sin + (p.y - rotCy) * cos;
                return map.unproject(L.point(nx, ny), 18);
            });
        }

        let shapeDrawing = false;
        let shapeStartLL = null;

        map.on('mousedown', function(e) {
            if (sitMode === 'polygon' && sitProps.shapeType !== 'freeform' && !sitEditingShape) {
                // 이전 그리기가 정상 종료되지 않고 남아있는 경우 강제 분리 (지도 밖에서 마우스를 뗐을 때 방어)
                if (shapeDrawing && sitTempShape) {
                    sitTempShape = null;
                }
                
                map.dragging.disable();
                
                // 브라우저 기본 선택/드래그 동작 차단 (파란색 영역 지정 현상 방지)
                L.DomUtil.disableTextSelection();
                L.DomUtil.disableImageDrag();
                if (e.originalEvent) {
                    e.originalEvent.preventDefault();
                }

                shapeDrawing = true;
                shapeStartLL = e.latlng;
            }
        });

        map.on('mousemove', function(e) {
            if (shapeDrawing && shapeStartLL) {
                // 브라우저 기본 드래그 선택이 지속되는 것을 막기 위해 move 중에도 방어
                if (e.originalEvent) {
                    e.originalEvent.preventDefault();
                }
                
                let styleObj = { color: sitProps.color, weight: sitProps.weight, fillOpacity: sitProps.opacity, pane: 'sitPolygonPane' };
                styleObj.dashArray = sitProps.lineStyle === 'dashed' ? '10, 10' : '';
                const pts = generateShapePoints(sitProps.shapeType, shapeStartLL, e.latlng, 0);
                if (sitTempShape) map.removeLayer(sitTempShape);
                sitTempShape = L.polygon(pts, styleObj).addTo(map);
            }
        });

        map.on('mouseup', function(e) {
            if (shapeDrawing && shapeStartLL) {
                shapeDrawing = false;
                map.dragging.enable();
                
                // 텍스트/이미지 드래그 복구
                L.DomUtil.enableTextSelection();
                L.DomUtil.enableImageDrag();
                
                if (shapeStartLL.distanceTo(e.latlng) > 1 && sitTempShape) {
                    const finalShape = sitTempShape;
                    sitTempShape = null; // 바로 null 처리하여 다음 동작과의 연결을 완벽히 끊음
                    
                    finalShape.sitData = { 
                        type: 'polygon', 
                        props: JSON.parse(JSON.stringify(sitProps))
                    };
                    finalShape.sitData.props.shapeDef = { start: [shapeStartLL.lat, shapeStartLL.lng], end: [e.latlng.lat, e.latlng.lng], rotation: 0 };
                    bindSitEditEvent(finalShape);
                    if (typeof window.autoSaveSitData === 'function') window.autoSaveSitData();
                } else {
                    if (sitTempShape) map.removeLayer(sitTempShape);
                    sitTempShape = null;
                }
                shapeStartLL = null;
            }
        });

        // 전체 맵 클릭 이벤트 
        map.on('click', function(e) {
            
            // --- 1. 상황도 작성 모드 우선 처리 (기존 코드 완벽 보호) ---
            if (sitMode) {
                // 텍스트는 클릭 즉시 완료됨
                if (sitMode === 'text') {
                    let txtMarker = L.marker(e.latlng, {
                        icon: createTextIcon(sitProps),
                        draggable: true, // 텍스트 이동 가능
                        pane: 'situationPane'
                    }).addTo(map);
                    txtMarker.sitData = { type: 'text', props: JSON.parse(JSON.stringify(sitProps)) };
                    bindSitEditEvent(txtMarker);
                    txtMarker.on('dragend', window.autoSaveSitData);
                    if (typeof window.autoSaveSitData === 'function') window.autoSaveSitData();
                    return; // 텍스트는 작성완료 버튼 필요 없음
                }

                // 아이콘 처리
                if (sitMode === 'icon') {
                    if (!sitProps.icon) return; // 아이콘이 선택되지 않은 상태면 클릭 무시
                    let iconMarker = L.marker(e.latlng, {
                        icon: createIconMarker(sitProps),
                        draggable: true, // 아이콘 이동 가능
                        pane: 'situationPane'
                    }).addTo(map);
                    iconMarker.sitData = { type: 'icon', props: JSON.parse(JSON.stringify(sitProps)) };
                    bindSitEditEvent(iconMarker);
                    iconMarker.on('dragend', window.autoSaveSitData);
                    if (typeof window.autoSaveSitData === 'function') window.autoSaveSitData();
                    return; // 아이콘도 작성완료 버튼 필요 없음
                } 
                // 선, 면 처리
                else {
                    sitPoints.push(e.latlng);
                    let styleObj = { color: sitProps.color, weight: sitProps.weight, pane: 'sitLinePane' };
                    
                    if (sitMode === 'line') {
                        let styleObj = getLineStyleObj(sitProps.lineType, sitProps.color, sitProps.weight, sitProps.lineStyle);
                        if (sitTempShape) {
                            if (sitTempShape.sitDecorator) map.removeLayer(sitTempShape.sitDecorator);
                            map.removeLayer(sitTempShape);
                        }
                        if (sitPoints.length > 1) {
                            sitTempShape = L.polyline(sitPoints, styleObj).addTo(map);
                            renderLineDecorator(sitTempShape, sitProps.lineType);
                        }
                    } else if (sitMode === 'polygon') {
                        if (sitProps.shapeType !== 'freeform') return; // Handled by mouse events
                        styleObj.fillOpacity = sitProps.opacity;
                        styleObj.dashArray = sitProps.lineStyle === 'dashed' ? '10, 10' : '';
                        styleObj.pane = 'sitPolygonPane';
                        if (sitTempShape) map.removeLayer(sitTempShape);
                        if (sitPoints.length > 2) sitTempShape = L.polygon(sitPoints, styleObj).addTo(map);
                    }
                }



                return; // 기존 측정 및 조회 로직으로 넘어가지 않음
            }

            // 수정 모드 중에 바닥을 클릭하면 수정 모드 종료
            if (sitEditingShape) {
                finishSitEdit();
                return;
            }

            // --- 2. 기존 로직 (절대 수정되지 않음) ---
            
            // 현재 활성화된 모드가 있을 때만 실행 (서로 절대 간섭하지 않음)
            if (currentMeasureMode) {
                const style = { color: 'red', weight: 2 };

                if (currentMeasureMode === 'dist') {
                    measurePoints.dist.push(e.latlng);
                    if (measurePoints.dist.length > 1) {
                        if (measureShapes.dist) map.removeLayer(measureShapes.dist);
                        let totalDist = 0;
                        for (let i = 0; i < measurePoints.dist.length - 1; i++) totalDist += measurePoints.dist[i].distanceTo(measurePoints.dist[i+1]);
                        
                        // 선을 그리고 영구적으로 측정값을 선에 부착
                        measureShapes.dist = L.polyline(measurePoints.dist, style)
                            .addTo(map)
                            .bindTooltip("거리: " + (totalDist / 1000).toFixed(3) + " km", {permanent: true});
                    }
                } else if (currentMeasureMode === 'area') {
                    measurePoints.area.push(e.latlng);
                    if (measurePoints.area.length > 2) {
                        if (measureShapes.area) map.removeLayer(measureShapes.area);
                        let poly = turf.polygon([[...measurePoints.area.map(p => [p.lng, p.lat]), [measurePoints.area[0].lng, measurePoints.area[0].lat]]]);
                        let area = turf.area(poly);
                        
                        // 면을 그리고 중앙에 영구적으로 측정값을 부착
                        measureShapes.area = L.polygon(measurePoints.area, style)
                            .addTo(map)
                            .bindTooltip("면적: " + (area / 10000).toFixed(2) + " ha", {permanent: true, direction: 'center'});
                    }
                }
                
                return;
            }

            // 일반 조회 모드일 때 (점, 선, 면 도형 모두 지원 및 판정 범위 개선)
            let popupContent = `<div style="margin-bottom: 10px; border-bottom: 1px dashed #999; padding-bottom: 5px;"><strong>📍 좌표</strong><br>위도: ${e.latlng.lat.toFixed(5)}<br>경도: ${e.latlng.lng.toFixed(5)}</div>`;
            let found = false;
            const pt = turf.point([e.latlng.lng, e.latlng.lat]);

            // 레이어 관리(legend)에 표시된 순서대로 검사 (UI 상단 = 화면 최상단 = 팝업 최상단)
            const legendItems = Array.from(document.getElementById('legendList').children);
            const orderedIds = legendItems.map(item => item.id);
            
            // 혹시라도 레전드에 없는 레이어가 있다면 뒤에 추가 (안전 장치)
            for (let id in layers) {
                if (!orderedIds.includes(id)) orderedIds.push(id);
            }

            orderedIds.forEach(id => {
                if (!layers[id]) return;
                const layer = layers[id].layer;
                
                // TIF (GeoRasterLayer) 등 eachLayer가 없는 레이어는 건너뛰기
                if (typeof layer.eachLayer !== 'function') return;

                layer.eachLayer(function(featureLayer) {
                    if (featureLayer.feature && featureLayer.feature.geometry) {
                        const geo = featureLayer.feature;
                        const type = geo.geometry.type;
                        let isHit = false;

                        try {
                            if (type === 'Polygon' || type === 'MultiPolygon') {
                                isHit = turf.booleanPointInPolygon(pt, geo);
                            } else if (type === 'LineString' || type === 'MultiLineString') {
                                const dist = turf.pointToLineDistance(pt, geo, {units: 'meters'});
                                isHit = (dist < 30);
                            } else if (type === 'Point' || type === 'MultiPoint') {
                                const dist = turf.distance(pt, geo, {units: 'meters'});
                                isHit = (dist < 30);
                            }
                        } catch (err) {
                            console.warn("도형 검사 중 오류 무시:", err);
                        }

                        if (isHit) {
                            found = true;
                            popupContent += `<div style="margin-bottom: 10px; border-bottom: 1px solid #ddd; padding-bottom: 5px;">`;
                            popupContent += `<strong>📌 ${layers[id].name}</strong><br>`;
                            for (let key in geo.properties) {
                                popupContent += `<span style="font-size: 12px;"><b>${key}:</b> ${geo.properties[key]}</span><br>`;
                            }
                            popupContent += `</div>`;
                        }
                    }
                });
            });

            L.popup()
                .setLatLng(e.latlng)
                .setContent(`<div style="max-height: 250px; overflow-y: auto; padding-right: 10px;">${popupContent}</div>`)
                .openOn(map);
        });

        document.getElementById('fileInput').addEventListener('change', function(e) {
            const files = e.target.files;
            if (!files || files.length === 0) return;
            
            Array.from(files).forEach(file => {
                const isTif = file.name.toLowerCase().endsWith('.tif') || file.name.toLowerCase().endsWith('.tiff');
                const fileName = file.name;
                
                const id = "layer_" + layerCount++;
                map.createPane(id);
                
                const item = document.createElement('div');
                item.className = 'legend-item'; item.id = id;
                item.innerHTML = `<div class="item-row"><span style="font-size:12px; color:#666;">⏳ ${fileName} 로딩중...</span></div>`;
                document.getElementById('legendList').appendChild(item);
                document.getElementById('legendBox').style.display = 'block';
                updateAllLayersZIndex(); // 초기 순서 즉시 부여
                
                const reader = new FileReader();
                reader.onload = function(event) {
                    const arrayBuffer = event.target.result;
                    if (isTif) {
                        try {
                            if (typeof parseGeoraster === 'undefined') throw new Error("GeoRaster 라이브러리가 로드되지 않았습니다. 인터넷 연결을 확인해주세요.");
                            if (typeof GeoRasterLayer === 'undefined') throw new Error("GeoRasterLayer 라이브러리가 로드되지 않았습니다.");

                            parseGeoraster(arrayBuffer).then(georaster => {
                                const newLayer = new GeoRasterLayer({
                                    georaster: georaster,
                                    opacity: 1.0,
                                    resolution: 256,
                                    pane: id
                                }).addTo(map);
                                
                                layers[id] = { layer: newLayer, type: 'tif', name: fileName, arrayBuffer: arrayBuffer.slice(0) };
                                if(typeof saveExternalLayersToDB === 'function') saveExternalLayersToDB();
                                
                                item.innerHTML = `
                                    <div class="item-row">
                                        <span style="font-size:12px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:140px; flex-grow:1;">${fileName}</span>
                                        <div style="display: flex; gap: 4px; align-items: center;">
                                            <button class="zoom-btn" onclick="zoomToLayer('${id}')" title="위치 찾기">🔍</button>
                                            <button class="toggle-btn" onclick="toggleLayerVisibility('${id}', this)">숨기기</button>
                                            <button class="del-btn" onclick="removeLayer('${id}')">삭제</button>
                                        </div>
                                    </div>
                                    <div style="margin-top: 5px; display: flex; align-items: center; gap: 5px;">
                                        <span style="font-size: 11px;">투명도</span>
                                        <input type="range" class="opacity-slider" min="0" max="1" step="0.05" value="1" oninput="updateOpacity('${id}', this.value)" style="flex-grow: 1;">
                                    </div>
                                `;
                                
                                try {
                                    if (newLayer.getBounds) map.fitBounds(newLayer.getBounds());
                                } catch (e) { console.warn("Bounds 설정 실패", e); }
                                
                            }).catch(err => {
                                console.error("GeoTIFF 프로미스 에러:", err);
                                item.innerHTML = `<div class="item-row"><span style="font-size:12px; color:red;">❌ ${fileName} 로드 실패</span><button class="del-btn" onclick="removeLayer('${id}')">삭제</button></div>`;
                            });
                        } catch (syncErr) {
                            console.error("GeoTIFF 동기 에러:", syncErr);
                            item.innerHTML = `<div class="item-row"><span style="font-size:12px; color:red;">❌ ${fileName} 초기화 실패</span><button class="del-btn" onclick="removeLayer('${id}')">삭제</button></div>`;
                        }
                    } else {
                        shp(arrayBuffer).then(geojson => {
                            const color = colors[layerCount % colors.length];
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
                            if(typeof saveExternalLayersToDB === 'function') saveExternalLayersToDB();

                            let opacitySliderHtml = isPolygon ? `<span style="font-size: 11px; margin-left: 5px;">투명도</span><input type="range" class="opacity-slider" min="0" max="1" step="0.1" value="0" oninput="updateOpacity('${id}', this.value)" style="flex-grow: 1;">` : '';

                            item.innerHTML = `
                                <div class="item-row">
                                    <span style="font-size:12px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:140px; flex-grow:1;">${fileName.replace('.zip', '')}</span>
                                    <div style="display: flex; gap: 4px; align-items: center;">
                                        <button class="zoom-btn" onclick="zoomToLayer('${id}')" title="위치 찾기">🔍</button>
                                        <button class="toggle-btn" onclick="toggleLayerVisibility('${id}', this)">숨기기</button>
                                        <button class="del-btn" onclick="removeLayer('${id}')">삭제</button>
                                    </div>
                                </div>
                                <div style="margin-top: 5px; display: flex; align-items: center; gap: 5px;">
                                    <span style="font-size: 11px;">색상</span>
                                    <input type="color" class="color-input" value="${color}" oninput="updateColor('${id}', this.value)" style="width: 20px; height: 20px; padding: 0; border: 1px solid #ccc; border-radius: 4px; cursor: pointer;">
                                    ${opacitySliderHtml}
                                </div>
                            `;
                        }).catch(err => {
                            item.innerHTML = `<div class="item-row"><span style="font-size:12px; color:red;">❌ ${fileName} 파싱 실패</span><button class="del-btn" onclick="removeLayer('${id}')">삭제</button></div>`;
                        });
                    }
                };
                reader.readAsArrayBuffer(file);
            });
            
            this.value = '';
        });

        function updateColor(id, color) { if (layers[id] && layers[id].type === 'shp') { layers[id].layer.setStyle({ color: color }); layers[id].color = color; } }
        function updateOpacity(id, val) { 
            if (layers[id]) { 
                if (layers[id].type === 'tif' && layers[id].layer.setOpacity) {
                    layers[id].layer.setOpacity(parseFloat(val));
                } else if (layers[id].type === 'shp' || layers[id].layer.setStyle) {
                    layers[id].layer.setStyle({ fillOpacity: parseFloat(val) }); 
                }
            } 
        }
        
        function toggleLayerVisibility(id, btn) {
            if (layers[id]) {
                if (map.hasLayer(layers[id].layer)) {
                    map.removeLayer(layers[id].layer);
                    btn.innerText = "보이기";
                    btn.style.background = "#7f8c8d"; // 숨김 상태일 때 회색으로 변경
                } else {
                    layers[id].layer.addTo(map);
                    btn.innerText = "숨기기";
                    btn.style.background = "#f39c12"; // 활성 상태일 때 원래 주황색으로 복구
                }
            }
        }

        function zoomToLayer(id) {
            if (layers[id] && layers[id].layer) {
                if (layers[id].bounds) {
                    map.fitBounds(layers[id].bounds);
                } else if (layers[id].layer.getBounds) {
                    map.fitBounds(layers[id].layer.getBounds());
                }
            }
        }

        function removeLayer(id) { 
            map.removeLayer(layers[id].layer); 
            document.getElementById(id).remove(); 
            delete layers[id]; 
            if (typeof saveExternalLayersToDB === 'function') saveExternalLayersToDB(); 
            const pane = map.getPane(id);
            if (pane) pane.remove();
        }

        function updateAllLayersZIndex() {
            const items = Array.from(document.getElementById('legendList').children);
            items.forEach((item, index) => { 
                if (layers[item.id]) {
                    const zIndex = 500 - index;
                    const pane = map.getPane(item.id);
                    if (pane) pane.style.zIndex = zIndex;
                } 
            });
            if (typeof saveExternalLayersToDB === 'function') saveExternalLayersToDB();
        }

        new Sortable(document.getElementById('legendList'), { animation: 150, filter: 'input, button', preventOnFilter: false, onEnd: function() {
            updateAllLayersZIndex();
        }});

    window.clearSitData = function() {
        if(!confirm("정말 모든 상황도를 지우시겠습니까?")) return;
        window.clearSitDataSilently();
        window.autoSaveSitData();
    };
    
    window.clearSitDataSilently = function() {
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
                let styleObj = { color: data.props.color, weight: data.props.weight, fillOpacity: data.props.opacity, pane: 'sitPolygonPane', dashArray: data.props.lineStyle === 'dashed' ? '10, 10' : '' };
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
        window.autoSaveSitData();
        const savedData = localStorage.getItem('gps_sit_data');
        if (!savedData || savedData === '[]') { alert("저장할 상황도가 없습니다."); return; }
        const blob = new Blob([savedData], {type: "application/json"});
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
                const dataArray = JSON.parse(e.target.result);
                window.renderImportedSitData(dataArray);
                window.autoSaveSitData();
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
    window.autoSaveSitData = function() {
        if (autoSaveSitTimer) clearTimeout(autoSaveSitTimer);
        autoSaveSitTimer = setTimeout(() => {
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
                
                if(latlngs) {
                    dataToSave.push({
                        type: layer.sitData.type,
                        props: layer.sitData.props,
                        latlngs: latlngs
                    });
                }
            }
        });
        localStorage.setItem('gps_sit_data', JSON.stringify(dataToSave));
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
            
            dataToSave.push({
                id: id,
                name: layers[id].name,
                type: layers[id].type,
                color: layers[id].color,
                opacity: opacityVal,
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
            await new Promise((resolve) => {
                const isTif = saved.type === 'tif';
                const id = saved.id;
                
                // Adjust layerCount to avoid id collision
                const num = parseInt(id.replace('layer_', ''));
                if (num >= layerCount) layerCount = num + 1;
                
                map.createPane(id);
                
                const item = document.createElement('div');
                item.className = 'legend-item'; item.id = id;
                item.innerHTML = `<div class="item-row"><span style="font-size:12px; color:#666;">⏳ ${saved.name} 로딩중...</span></div>`;
                document.getElementById('legendList').appendChild(item);
                document.getElementById('legendBox').style.display = 'block';
                
                const arrayBuffer = saved.arrayBuffer;
                
                if (isTif) {
                    try {
                        parseGeoraster(arrayBuffer).then(georaster => {
                            const newLayer = new GeoRasterLayer({
                                georaster: georaster,
                                opacity: parseFloat(saved.opacity),
                                resolution: 256,
                                pane: id
                            });
                            
                            if (saved.visible) {
                                newLayer.addTo(map);
                            }
                            
                            layers[id] = { layer: newLayer, type: 'tif', name: saved.name, arrayBuffer: arrayBuffer.slice(0) };
                            
                            item.innerHTML = `
                                <div class="item-row">
                                    <span style="font-size:12px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:140px; flex-grow:1;">${saved.name}</span>
                                    <div style="display: flex; gap: 4px; align-items: center;">
                                        <button class="zoom-btn" onclick="zoomToLayer('${id}')" title="위치 찾기">🔍</button>
                                        <button class="toggle-btn" onclick="toggleLayerVisibility('${id}', this)" style="background: ${saved.visible ? '#3498db' : '#7f8c8d'}">${saved.visible ? '숨기기' : '보이기'}</button>
                                        <button class="del-btn" onclick="removeLayer('${id}')">삭제</button>
                                    </div>
                                </div>
                                <div style="margin-top: 5px; display: flex; align-items: center; gap: 5px;">
                                    <span style="font-size: 11px;">투명도</span>
                                    <input type="range" class="opacity-slider" min="0" max="1" step="0.05" value="${saved.opacity}" oninput="updateOpacity('${id}', this.value)" style="flex-grow: 1;">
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

                        let opacitySliderHtml = isPolygon ? `<span style="font-size: 11px; margin-left: 5px;">투명도</span><input type="range" class="opacity-slider" min="0" max="1" step="0.1" value="${saved.opacity}" oninput="updateOpacity('${id}', this.value)" style="flex-grow: 1;">` : '';

                        item.innerHTML = `
                            <div class="item-row">
                                <span style="font-size:12px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:140px; flex-grow:1;">${saved.name.replace('.zip', '')}</span>
                                <div style="display: flex; gap: 4px; align-items: center;">
                                    <button class="zoom-btn" onclick="zoomToLayer('${id}')" title="위치 찾기">🔍</button>
                                    <button class="toggle-btn" onclick="toggleLayerVisibility('${id}', this)" style="background: ${saved.visible ? '#3498db' : '#7f8c8d'}">${saved.visible ? '숨기기' : '보이기'}</button>
                                    <button class="del-btn" onclick="removeLayer('${id}')">삭제</button>
                                </div>
                            </div>
                            <div style="margin-top: 5px; display: flex; align-items: center; gap: 5px;">
                                <span style="font-size: 11px;">색상</span>
                                <input type="color" class="color-input" value="${saved.color}" oninput="updateColor('${id}', this.value)" style="width: 20px; height: 20px; padding: 0; border: 1px solid #ccc; border-radius: 4px; cursor: pointer;">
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
        updateAllLayersZIndex();
        
    } catch(e) {
        console.error('Failed to load layers from DB', e);
    }
};

window.addEventListener('DOMContentLoaded', () => {
    // delay load slightly to ensure localforage is ready
    setTimeout(window.loadExternalLayersFromDB, 300);
});
