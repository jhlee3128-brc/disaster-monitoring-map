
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
        
        const map = L.map('map').setView(savedCenter, savedZoom);
        
        map.on('moveend', function() {
            const center = map.getCenter();
            localStorage.setItem('loraMapState', JSON.stringify({
                lat: center.lat,
                lng: center.lng,
                zoom: map.getZoom()
            }));
        });
        
        // --- 상황도 전용 최상위 레이어 Pane 생성 (z-index 650으로 가장 위로) ---
        map.createPane('situationPane');
        map.getPane('situationPane').style.zIndex = 650;
        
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

        let currentBasemap = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19 }).addTo(map);

        const basemaps = {
            'topo': { url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', maxZoom: 17 },
            'osm': { url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', maxZoom: 19 },
            'satellite': { url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', maxZoom: 19 }
        };

        function changeBasemap(type) {
            if (currentBasemap) map.removeLayer(currentBasemap);
            currentBasemap = L.tileLayer(basemaps[type].url, { maxZoom: basemaps[type].maxZoom }).addTo(map);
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

        function toggleLegend() { document.getElementById('legendBox').style.display = document.getElementById('legendBox').style.display === 'block' ? 'none' : 'block'; }
        
        // 상황도 패널 열기/닫기
        function toggleSitPanel() { 
            const box = document.getElementById('sitBox');
            if(box.style.display === 'block') {
                box.style.display = 'none';
                setSitMode(null); // 닫을 때 모드 해제
            } else {
                box.style.display = 'block';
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
                let styleObj = { color: color || '#e74c3c', weight: weight || 3, pane: 'situationPane', dashArray: '' };
                if (lineStyle === 'dashed') styleObj.dashArray = '10, 10';
                return styleObj;
            }
            const spec = sitTacticalLines[lineType || '화선'] || sitTacticalLines['화선'];
            let styleObj = { color: spec.color, weight: weight || 3, pane: 'situationPane', dashArray: '' };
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
                    pane: 'situationPane'
                }).addTo(map);
            }
        }

        // 아이콘 선택 UI 렌더링 헬퍼 (신규 메뉴 및 편집 패널 공용)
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
                const onClickFn = isEditMode ? `window.currentEditIconCategory='${cat}'; startSitEdit(sitEditingShape);` : `currentIconCategory='${cat}'; setSitMode('icon');`;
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
                    const onClickFn = isEditMode ? `updateSitEdit('size', ${sitIconDefaultSizes[activeCat]}); updateSitEdit('icon', '${filename}'); startSitEdit(sitEditingShape);` : `sitProps.size=${sitIconDefaultSizes[activeCat]}; sitProps.icon='${filename}'; setSitMode('icon');`;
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
                let x, y;
                
                let rect = null;
                if (sitEditingShape.getElement && sitEditingShape.getElement()) {
                    let el = sitEditingShape.getElement();
                    let innerDiv = el.querySelector('div');
                    rect = (innerDiv || el).getBoundingClientRect();
                }

                if (rect) {
                    if (rect.right + 20 + panelWidth < window.innerWidth) {
                        x = rect.right + 20;
                        y = Math.max(10, rect.top);
                    } else if (rect.left - 20 - panelWidth > 10) {
                        x = rect.left - 20 - panelWidth;
                        y = Math.max(10, rect.top);
                    } else {
                        x = e.originalEvent.clientX - (panelWidth / 2);
                        y = rect.bottom + 20;
                    }
                } else {
                    let bounds;
                    if (sitEditingShape.getBounds) {
                        bounds = sitEditingShape.getBounds();
                    } else if (sitEditingShape.getLatLng) {
                        const ll = sitEditingShape.getLatLng();
                        bounds = L.latLngBounds(ll, ll);
                    }
                    
                    if (bounds && map) {
                        const nw = map.latLngToContainerPoint(bounds.getNorthWest());
                        const se = map.latLngToContainerPoint(bounds.getSouthEast());
                        if (se.x + 20 + panelWidth < window.innerWidth) {
                            x = se.x + 20;
                            y = Math.max(10, nw.y);
                        } else if (nw.x - 20 - panelWidth > 10) {
                            x = nw.x - 20 - panelWidth;
                            y = Math.max(10, nw.y);
                        } else {
                            x = e.originalEvent.clientX - (panelWidth / 2);
                            y = e.originalEvent.clientY + 30;
                        }
                    } else {
                        x = e.originalEvent.clientX + 30;
                        y = e.originalEvent.clientY - 30;
                    }
                }
                
                if (y > window.innerHeight - panelHeight) y = window.innerHeight - panelHeight - 10;
                if (y < 10) y = 10;
                if (x > window.innerWidth - panelWidth) x = window.innerWidth - panelWidth - 10;
                if (x < 10) x = 10;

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
                    pane: 'situationPane'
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
                    draggable: true, pane: 'situationPane'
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
                    draggable: true, pane: 'situationPane'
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
                map.dragging.disable();
                shapeDrawing = true;
                shapeStartLL = e.latlng;
            }
        });

        map.on('mousemove', function(e) {
            if (shapeDrawing && shapeStartLL) {
                let styleObj = { color: sitProps.color, weight: sitProps.weight, fillOpacity: sitProps.opacity, pane: 'situationPane' };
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
                
                if (shapeStartLL.distanceTo(e.latlng) > 1 && sitTempShape) {
                    sitTempShape.sitData = { 
                        type: 'polygon', 
                        props: JSON.parse(JSON.stringify(sitProps))
                    };
                    sitTempShape.sitData.props.shapeDef = { start: [shapeStartLL.lat, shapeStartLL.lng], end: [e.latlng.lat, e.latlng.lng], rotation: 0 };
                    bindSitEditEvent(sitTempShape);
                    if (typeof window.autoSaveSitData === 'function') window.autoSaveSitData();
                    sitTempShape = null; 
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
                    let styleObj = { color: sitProps.color, weight: sitProps.weight, pane: 'situationPane' };
                    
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
                const fileName = file.name.replace('.zip', '');
                const reader = new FileReader();
                reader.onload = function(event) {
                    shp(event.target.result).then(geojson => {
                        const id = "layer_" + layerCount++;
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
                            style: { color: color, weight: 2, fillOpacity: defaultOpacity }
                        }).addTo(map);
                        
                    layers[id] = { layer: newLayer, color: color, name: fileName };

                    const item = document.createElement('div');
                    item.className = 'legend-item'; item.id = id;
                    
                    let opacitySliderHtml = isPolygon ? `<input type="range" class="opacity-slider" min="0" max="1" step="0.1" value="0" oninput="updateOpacity('${id}', this.value)">` : '';

                    item.innerHTML = `
                        <div class="item-row">
                            <input type="color" class="color-input" value="${color}" oninput="updateColor('${id}', this.value)">
                            <span style="font-size:12px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:120px;">${fileName}</span>
                            <div>
                                <button class="toggle-btn" onclick="toggleLayerVisibility('${id}', this)">숨기기</button>
                                <button class="del-btn" onclick="removeLayer('${id}')">삭제</button>
                            </div>
                        </div>
                        ${opacitySliderHtml}
                    `;
                    document.getElementById('legendList').appendChild(item);
                    document.getElementById('legendBox').style.display = 'block';
                });
            };
            reader.readAsArrayBuffer(file);
            });
            
            this.value = '';
        });

        function updateColor(id, color) { if (layers[id]) { layers[id].layer.setStyle({ color: color }); layers[id].color = color; } }
        function updateOpacity(id, val) { if (layers[id]) { layers[id].layer.setStyle({ fillOpacity: parseFloat(val) }); } }
        
        // 레이어 숨기기/보이기 토글 기능 추가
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

        function removeLayer(id) { map.removeLayer(layers[id].layer); document.getElementById(id).remove(); delete layers[id]; }

        new Sortable(document.getElementById('legendList'), { animation: 150, filter: 'input, button', preventOnFilter: false, onEnd: function() {
            const order = Array.from(document.getElementById('legendList').children).reverse();
            order.forEach(item => { if (layers[item.id]) layers[item.id].layer.bringToFront(); });
        }});
    


(function() {
    let ws;
    let wsUrl = localStorage.getItem('loraWsUrl') || 'ws://localhost:8765';
    let shouldReconnect = true;
    let reconnectTimeout = 1000;
    let maxReconnectTimeout = 30000;
    let wsRetryTimer = null;
    let leafletMap = null; // Renamed to avoid shadowing the global 'map' instance variable

    const nodes = {}; // id -> { marker, lastSeen, battery, snr, lat, lng, isLocal }
    const nodeCards = {}; // id -> { spanBat, spanSnr, spanTime, spanCoords, inputLat, inputLng, coordEditRow }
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
            connectWs();
            addLog("[System] Leaflet Map instance captured successfully.");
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

    function connectWs() {
        if (wsRetryTimer) clearTimeout(wsRetryTimer);
        try {
            ws = new WebSocket(wsUrl);
            ws.onopen = () => {
                reconnectTimeout = 1000;
                if (wsConnectBtn) wsConnectBtn.innerText = 'Disconnect';
                addLog(`[WS] Connected to ${wsUrl}`);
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
                        } else if (data.id || data.nodeId) {
                            // Single node object
                            handleNodeData(data);
                        } else {
                            // Dict-of-dicts format: { "nodeId1": {...}, "nodeId2": {...} }
                            for (const key in data) {
                                if (data.hasOwnProperty(key)) {
                                    const nodeData = data[key];
                                    if (nodeData && typeof nodeData === 'object') {
                                        if (!nodeData.id && !nodeData.nodeId) nodeData.id = key;
                                        handleNodeData(nodeData);
                                    }
                                }
                            }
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

    async function startWebSerial() {
        if (!navigator.serial) {
            alert("이 브라우저(또는 HTTP 환경)에서는 Web Serial API를 지원하지 않습니다.\nHTTPS 환경이나 크롬/엣지 브라우저를 사용해 주세요.");
            return;
        }
        try {
            if (serialPort) {
                if (serialReader) {
                    await serialReader.cancel();
                }
                await serialPort.close();
                serialPort = null;
                webSerialBtn.innerText = '🔌 USB 장치 선택';
                addLog('[Serial] Closed');
                nodesListDiv.innerHTML = '<div style="color: #e74c3c; font-weight: bold; text-align: center; padding: 20px;">🚨 LoRa 미연결</div>';
                return;
            }

            serialPort = await navigator.serial.requestPort();
            await serialPort.open({ baudRate: 115200 });
            webSerialBtn.innerText = '🔌 USB 연결 해제';
            addLog('[Serial] Port opened at 115200');
            nodesListDiv.innerHTML = '<div style="color: #2ecc71; font-weight: bold; text-align: center; padding: 20px;">✅ LoRa 직접 연결됨</div>';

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
                                    handleNodeData(parsedNodeData);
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

            const hasValidCoords = !isNaN(lat) && !isNaN(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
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

        nodeCards[id] = { cardDiv: card, spanBat, spanSnr, spanTime, spanCoords, inputLat, inputLng, coordEditRow };
    }

    function updateNodeCard(id, hasValidCoords, shouldDrawOnMap) {
        if (!nodeCards[id]) return;
        const card = nodeCards[id];
        const node = nodes[id];
        card.spanBat.innerText = `Bat: ${node.battery}${typeof node.battery === 'number' ? '%' : ''}`;
        card.spanSnr.innerText = `SNR: ${node.snr}dB`;
        
        let gpsStatusText = '';
        if (node.isLocal) {
            gpsStatusText = '<span style="color:#9b59b6;font-weight:bold;">\uc218\ub3d9 \uc704\uce58</span>'; // 수동 위치
            if (card.coordEditRow) card.coordEditRow.style.display = 'flex';
        } else {
            gpsStatusText = shouldDrawOnMap ? '<span style="color:#2ecc71;font-weight:bold;">GPS \uc218\uc2e0</span>' : '<span style="color:#e74c3c;font-weight:bold;">GPS \ub300\uae30</span>';
            if (card.coordEditRow) card.coordEditRow.style.display = 'none';
        }
        
        card.spanTime.innerHTML = `\uc2dc\uac04: ${node.lastSeen.toLocaleTimeString()} | ${gpsStatusText}`; // '시간:'
        card.cardDiv.style.opacity = '1'; // Reset opacity if it was offline

        
        if (hasValidCoords) {
            card.spanCoords.innerText = `\uc704\uce68: [${node.lat.toFixed(5)}, ${node.lng.toFixed(5)}]`; // '위치:'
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

    window.startNewOperation = function() {
        localStorage.removeItem('gps_sit_data');
        window.clearSitDataSilently();
        document.getElementById('welcomeOverlay').style.display = 'none';
    };

    window.loadPreviousOperation = function() {
        document.getElementById('welcomeOverlay').style.display = 'none';
        const savedData = localStorage.getItem('gps_sit_data');
        if (savedData) {
            try {
                const dataArray = JSON.parse(savedData);
                window.renderImportedSitData(dataArray);
            } catch (e) { console.error("상황도 복구 실패", e); }
        }
    };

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
                shape = L.marker(data.latlngs, { icon: createIconMarker(data.props), draggable: true, pane: 'situationPane' }).addTo(map);
            } else if (data.type === 'text') {
                shape = L.marker(data.latlngs, { icon: createTextIcon(data.props), draggable: true, pane: 'situationPane' }).addTo(map);
            } else if (data.type === 'polygon') {
                let styleObj = { color: data.props.color, weight: data.props.weight, fillOpacity: data.props.opacity, pane: 'situationPane', dashArray: data.props.lineStyle === 'dashed' ? '10, 10' : '' };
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

    window.addEventListener('load', () => {
        try {
            window.moveTo(0, 0);
            window.resizeTo(screen.availWidth, screen.availHeight);
        } catch(e) {}

        const saved = localStorage.getItem('gps_sit_data');
        if (!saved || saved === '[]') {
            const btn = document.getElementById('btnLoadPrevious');
            if(btn) {
                btn.disabled = true;
                btn.innerText = "🟠 이전 작업 이어서 하기 (저장된 데이터 없음)";
                btn.style.background = "#bdc3c7";
                btn.style.cursor = "not-allowed";
            }
        }
    });

    if (document.readyState === 'complete') {
        init();
    } else {
        window.addEventListener('load', init);
    }

})();



        (function() {
            const panel = document.getElementById('sitEditPanel');
            const header = document.getElementById('sitEditHeader');
            let isDragging = false, startX, startY, startLeft, startTop;

            header.addEventListener('mousedown', function(e) {
                isDragging = true;
                startX = e.clientX;
                startY = e.clientY;
                startLeft = parseInt(window.getComputedStyle(panel).left, 10) || 0;
                startTop = parseInt(window.getComputedStyle(panel).top, 10) || 0;
                e.preventDefault(); // 선택 방지
            });

            window.addEventListener('mousemove', function(e) {
                if (!isDragging) return;
                panel.style.left = (startLeft + e.clientX - startX) + 'px';
                panel.style.top = (startTop + e.clientY - startY) + 'px';
                panel.style.right = 'auto'; // 드래그 시 right 속성 무효화
            });

            window.addEventListener('mouseup', function() {
                isDragging = false;
            });
        })();
    

