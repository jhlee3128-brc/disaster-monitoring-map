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
                const scale = window.currentDashboardScale || 1;
                panel.style.left = (startLeft + (e.clientX - startX) / scale) + 'px';
                panel.style.top = (startTop + (e.clientY - startY) / scale) + 'px';
                panel.style.right = 'auto'; // 드래그 시 right 속성 무효화
            });

            window.addEventListener('mouseup', function() {
                isDragging = false;
            });
        })();
        // 1. 반응형 스케일링 (1920x1080 캔버스 유지)
        window.currentDashboardScale = 1;
        function resizeDashboard() {
            const container = document.getElementById('dashboard-container');
            const wrapper = document.getElementById('dashboard-wrapper');
            const scaleX = window.innerWidth / 1920;
            const scaleY = window.innerHeight / 1080;
            const scale = Math.min(scaleX, scaleY); // 비율 유지하며 축소/확대
            window.currentDashboardScale = scale;
            container.style.transform = `scale(${scale})`;
            
            // transform-origin: 0 0 이므로 직접 수동 중앙 정렬 계산
            const scaledWidth = 1920 * scale;
            const scaledHeight = 1080 * scale;
            container.style.left = `${(window.innerWidth - scaledWidth) / 2}px`;
            container.style.top = `${(window.innerHeight - scaledHeight) / 2}px`;
        }
        window.addEventListener('resize', resizeDashboard);
        resizeDashboard();

        // 2. 위기 경보 색상 연동
        function changeAlertLevel(level) {
            const header = document.getElementById('header-panel');
            header.className = 'panel-outer'; // reset
            header.classList.add('theme-' + level);
            saveDashboardData(); // 변경 시 즉시 저장
        }

        // 3. 캡처 (Export) 기능
        function captureDashboard() {
            // 작업용 UI 숨김
            const controls = document.querySelectorAll('.leaflet-control-container, .legend-toggle, .legend-box, .welcome-btn, .panel-toggle, .segment-group, .lora-panel');
            controls.forEach(el => { if(el) el.style.visibility = 'hidden'; });
            
            // 캡처 영역 특정 UI 숨김
            const sitEdit = document.getElementById('sitEditPanel');
            const sitBtn = document.getElementById('sitBtn');
            const sitBox = document.getElementById('sitBox');
            const captureBtn = document.getElementById('captureBtn');
            if(sitEdit) sitEdit.style.display = 'none';
            if(sitBtn) sitBtn.style.display = 'none';
            if(sitBox) sitBox.style.display = 'none';
            if(captureBtn) captureBtn.style.display = 'none';

            // 로딩 오버레이 표시
            const overlay = document.getElementById('captureOverlay');
            overlay.style.display = 'flex';

            // 타일 로딩을 위해 1.5초 대기
            setTimeout(() => {
                const container = document.getElementById('dashboard-container');
                const originalTransform = container.style.transform;
                const originalLeft = container.style.left;
                const originalTop = container.style.top;
                // 스케일 해제하여 원본 해상도(1920x1080) 복구 (캡처 시 정확한 16:9 비율 및 고해상도 보장)
                container.style.transform = 'none';
                container.style.left = '0';
                container.style.top = '0';
                
                htmlToImage.toBlob(container, {
                    pixelRatio: 1, // 화면 1:1 선명 해상도 (텍스트 레이아웃 변형 및 넘침 방지)
                    backgroundColor: '#ffffff',
                    filter: (node) => {
                        if (node.classList) {
                            if (node.classList.contains('sit-vertex-marker') || 
                                node.classList.contains('sit-mid-marker') ||
                                node.classList.contains('leaflet-control-container') ||
                                node.classList.contains('lora-panel')) {
                                return false;
                            }
                        }
                        if (node.id === 'captureOverlay' || node.id === 'captureBtn' || node.id === 'licenseBtn' || node.id === 'licenseOverlay') {
                            return false;
                        }
                        return true;
                    }
                }).then(blob => {
                    const now = new Date();
                    const yyyy = now.getFullYear();
                    const mm = String(now.getMonth() + 1).padStart(2, '0');
                    const dd = String(now.getDate()).padStart(2, '0');
                    const hh = String(now.getHours()).padStart(2, '0');
                    const min = String(now.getMinutes()).padStart(2, '0');
                    const ss = String(now.getSeconds()).padStart(2, '0');
                    const timestamp = `${yyyy}${mm}${dd}-${hh}${min}${ss}`;
                    
                    const link = document.createElement('a');
                    link.download = `산불통합상황도_${timestamp}.png`;
                    const url = URL.createObjectURL(blob);
                    link.href = url;
                    link.click();
                    setTimeout(() => URL.revokeObjectURL(url), 5000);

                    // 원상 복구
                    container.style.transform = originalTransform;
                    container.style.left = originalLeft;
                    container.style.top = originalTop;
                    controls.forEach(el => { if(el) el.style.visibility = 'visible'; });
                    if(sitBtn) sitBtn.style.display = 'flex';
                    if(captureBtn) captureBtn.style.display = 'block';
                    overlay.style.display = 'none';
                }).catch(err => {
                    console.error('Capture error details:', err);
                    const errorMsg = (err && err.message) ? err.message : ((err && err.target && err.target.src) ? '이미지 로드 실패: ' + err.target.src : '지도 타일 또는 외부 이미지 CORS 로딩 실패');
                    alert('캡처 중 오류가 발생했습니다: ' + errorMsg);
                    container.style.transform = originalTransform;
                    container.style.left = originalLeft;
                    container.style.top = originalTop;
                    controls.forEach(el => { if(el) el.style.visibility = 'visible'; });
                    if(sitBtn) sitBtn.style.display = 'flex';
                    if(captureBtn) captureBtn.style.display = 'block';
                    overlay.style.display = 'none';
                });
            }, 1500);
        }

        // 3.5. Leaflet 전역 마우스 좌표 역보정 패치 (CSS transform: scale 완벽 대응)
        // 기존의 L.Map.prototype 오버라이드 대신, 최하위 코어 유틸리티인 L.DomEvent.getMousePosition을 패치하여 모든 드래그/클릭 엔진 완벽 복구
        if (typeof L !== 'undefined' && L.DomEvent && L.DomEvent.getMousePosition) {
            const originalGetMousePosition = L.DomEvent.getMousePosition;
            L.DomEvent.getMousePosition = function (e, container) {
                const point = originalGetMousePosition.call(L.DomEvent, e, container);
                if (window.currentDashboardScale && window.currentDashboardScale !== 1) {
                    return point.divideBy(window.currentDashboardScale);
                }
                return point;
            };
        }

        // 4. 자동 저장 (LocalStorage)
        const dashDataKey = 'dash_auto_save_data';
        
        function saveDashboardData() {
            const data = {};
            document.querySelectorAll('[data-save]').forEach(el => {
                const key = el.getAttribute('data-save');
                // input/select는 value, div/span/td는 innerHTML
                data[key] = el.value !== undefined ? el.value : el.innerHTML;
            });
            // 위기 경보 상태 별도 저장
            const alertSelect = document.getElementById('alertLevel');
            if(alertSelect) data['alert-level-val'] = alertSelect.value;
            
            localStorage.setItem(dashDataKey, JSON.stringify(data));
        }

        function loadDashboardData() {
            const savedStr = localStorage.getItem(dashDataKey);
            if (!savedStr) return;
            try {
                const data = JSON.parse(savedStr);
                // 과거 데이터 호환성 패치: 주민대피(r-evac) 항목에 '명'이 포함되어 저장된 경우 숫자만 추출
                if (data['r-evac'] && data['r-evac'].includes('명')) {
                    const numMatch = data['r-evac'].match(/\d+/);
                    data['r-evac'] = numMatch ? numMatch[0] : '0';
                }
                
                // 과거 데이터 호환성 패치: 인명/시설피해(r-dmg) 단일 필드를 두 개로 분할
                if (data['r-dmg']) {
                    const parts = data['r-dmg'].split('/');
                    const humanPart = parts[0] ? parts[0].match(/\d+/) : null;
                    const facilPart = parts[1] ? parts[1].match(/\d+/) : null;
                    if (!data['r-dmg-human']) data['r-dmg-human'] = humanPart ? humanPart[0] : '0';
                    if (!data['r-dmg-facil']) data['r-dmg-facil'] = facilPart ? facilPart[0] : '0';
                    delete data['r-dmg'];
                }

                document.querySelectorAll('[data-save]').forEach(el => {
                    const key = el.getAttribute('data-save');
                    if (data[key] !== undefined) {
                        let valToSet = data[key];
                        
                        // 과거 데이터 호환성 패치: 빈 문자열로 저장되어 있던 값 복원
                        if (valToSet === '') {
                            if (el.classList.contains('auto-calc')) valToSet = '0';
                            if (el.classList.contains('progress-calc')) valToSet = '0.0';
                        }
                        
                        // 로드 시점에 format-number 클래스가 있으면 포맷 적용
                        if (el.classList.contains('format-number')) {
                            valToSet = formatNumberWithCommas(String(valToSet));
                        }
                        if (el.value !== undefined) el.value = valToSet;
                        else el.innerHTML = valToSet;
                    }
                });
                
                if (data['alert-level-val']) {
                    const alertSelect = document.getElementById('alertLevel');
                    if (alertSelect) {
                        alertSelect.value = data['alert-level-val'];
                        changeAlertLevel(data['alert-level-val']); // 색상 반영
                    }
                }

                // 기준일자 요일 자동 계산 초기화
                if (typeof updateReportWeekday === 'function') updateReportWeekday();
            } catch(e) { console.error('Dashboard Load Error', e); }
        }

        // 입력 발생 시마다 저장 이벤트 바인딩
        document.querySelectorAll('[data-save]').forEach(el => {
            el.addEventListener('input', saveDashboardData);
            // contenteditable은 blur시에도 한번더 안전하게 저장
            if (el.getAttribute('contenteditable') === 'true') {
                el.addEventListener('blur', saveDashboardData);
            }
        });

        // 날짜/시간 입력창 편의 기능 (전체 선택 및 0 채우기)
        document.querySelectorAll('.date-part-input').forEach(el => {
            // 클릭(포커스) 시 전체 텍스트 선택
            el.addEventListener('focus', function() {
                this.select();
            });
            // 포커스를 잃을 때 1자리 숫자면 앞에 0을 채움
            el.addEventListener('blur', function() {
                let val = this.value.replace(/[^\d]/g, '');
                if (val.length === 1 && this.getAttribute('maxlength') === '2') {
                    this.value = '0' + val;
                    if (typeof saveDashboardData === 'function') saveDashboardData();
                } else if (val.length === 0) {
                    const ml = this.getAttribute('maxlength');
                    this.value = ml === '4' ? '0000' : (ml === '3' ? '0' : '00');
                    if (typeof saveDashboardData === 'function') saveDashboardData();
                }
            });
        });

        // 기준일자 요일 자동 계산 로직
        function updateReportWeekday() {
            const prefixes = ['report', 'alert'];
            prefixes.forEach(prefix => {
                const yStr = document.querySelector(`[data-save="${prefix}-year"]`)?.value;
                const mStr = document.querySelector(`[data-save="${prefix}-month"]`)?.value;
                const dStr = document.querySelector(`[data-save="${prefix}-day"]`)?.value;
                const weekSpan = document.getElementById(`${prefix}-weekday`);
                if (weekSpan && yStr && mStr && dStr) {
                    const year = parseInt(yStr, 10);
                    const month = parseInt(mStr, 10);
                    const day = parseInt(dStr, 10);
                    
                    if (isNaN(year) || isNaN(month) || isNaN(day) || year === 0 || month < 1 || month > 12 || day < 1 || day > 31) {
                        weekSpan.innerText = '--';
                    } else {
                        // year is 4 digits now, use it directly
                        const date = new Date(year, month - 1, day);
                        if (!isNaN(date.getTime())) {
                            const weekdays = ['일', '월', '화', '수', '목', '금', '토'];
                            weekSpan.innerText = weekdays[date.getDay()];
                        }
                    }
                }
            });
        }
        
        ['report-year', 'report-month', 'report-day', 'alert-year', 'alert-month', 'alert-day'].forEach(id => {
            const el = document.querySelector(`[data-save="${id}"]`);
            if (el) el.addEventListener('input', updateReportWeekday);
        });

        // 시작 시 데이터 로드
        window.addEventListener('DOMContentLoaded', loadDashboardData);

        window.resetDashboardInputs = function() {
            document.querySelectorAll('[data-save]').forEach(el => {
                const defaultVal = el.getAttribute('value');
                if (defaultVal !== null) {
                    el.value = defaultVal;
                } else if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
                    el.value = '';
                } else {
                    el.innerHTML = '';
                }
            });
            if (typeof window.updateLeftPanelTotals === 'function') window.updateLeftPanelTotals();
            if (typeof window.updateProgressRate === 'function') window.updateProgressRate();
            if (typeof updateReportWeekday === 'function') updateReportWeekday();
            document.querySelectorAll('.format-number').forEach(el => {
                if (el.value) {
                    const raw = el.value.replace(/,/g, '');
                    el.value = formatNumberWithCommas(raw);
                }
            });
            document.querySelectorAll('.wind-trigger-container').forEach(trigger => {
                const inputEl = document.getElementById(trigger.dataset.targetInput);
                const textEl = document.getElementById(trigger.dataset.targetText);
                if (inputEl) inputEl.value = '--풍';
                if (textEl) textEl.innerText = '--풍';
            });
            if (typeof window.updateWindArrowSVG === 'function') window.updateWindArrowSVG();
            const alertSelect = document.getElementById('alertLevel');
            if (alertSelect && typeof changeAlertLevel === 'function') changeAlertLevel(alertSelect.value);
        }

        // --- 신규 동원 현황 카드 로직 ---
        function formatNumberWithCommas(x) {
            return x.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
        }

        function handleAutoCalc(e) {
            let el = e.target;
            let rawStr = el.value.replace(/[^\d]/g, '');
            if (rawStr.length > 5) {
                rawStr = rawStr.slice(0, 5);
            }
            if (rawStr === '') rawStr = '0';
            
            let numValue = parseInt(rawStr, 10);
            if (isNaN(numValue)) numValue = 0;
            
            // 입력창 갱신
            if (el.value !== formatNumberWithCommas(numValue) || el.value === '') {
                // 커서 맨 뒤로 이동 방지를 위해 조심해야하지만 간단한 구현을 위해 덮어쓰기
                // 빈 값일때는 0으로 덮어쓰지 않고 놔두기(focus/blur 로직에서 처리)
                if(e.type === 'input' && rawStr === '0' && el.value === '') {
                   // do nothing if they are deleting
                } else {
                    el.value = formatNumberWithCommas(numValue);
                }
            }

            // 합산
            if (el.classList.contains('heli-calc')) updateSum('heli-calc', 'total-heli');
            if (el.classList.contains('person-calc')) updateSum('person-calc', 'total-personnel');
            if (el.classList.contains('equip-calc')) updateSum('equip-calc', 'total-equip');
            
            if (typeof saveDashboardData === 'function') saveDashboardData();
        }

        function updateSum(className, totalId) {
            let sum = 0;
            document.querySelectorAll('.' + className).forEach(input => {
                let val = parseInt(input.value.replace(/,/g, ''), 10);
                if (!isNaN(val)) sum += val;
            });
            let totalEl = document.getElementById(totalId);
            if (totalEl) totalEl.innerText = formatNumberWithCommas(sum);
        }

        document.querySelectorAll('.auto-calc').forEach(el => {
            el.addEventListener('input', handleAutoCalc);
            el.addEventListener('focus', function() {
                if (this.value === '0') this.value = '';
            });
            el.addEventListener('blur', function() {
                if (this.value === '') this.value = '0';
                handleAutoCalc({target: this});
            });
        });

        // 초기 로드 시 합계 갱신
        window.addEventListener('DOMContentLoaded', () => {
            setTimeout(() => {
                // 기존 저장된 데이터를 포맷팅
                document.querySelectorAll('.auto-calc').forEach(el => {
                    let num = parseInt(el.value.replace(/,/g, ''), 10) || 0;
                    el.value = formatNumberWithCommas(num);
                });
                updateSum('heli-calc', 'total-heli');
                updateSum('person-calc', 'total-personnel');
                updateSum('equip-calc', 'total-equip');
            }, 500);
        });


// ======== [동적 우측 패널 기능 시작] ======== //

// 1. 심플 풍향 화살표 (SVG 기반) 회전 로직
window.windDirectionsList = [
    { name: "북", deg: 0, abbr: "N" }, { name: "북북동", deg: 22.5, abbr: "NNE" }, { name: "북동", deg: 45, abbr: "NE" }, { name: "동북동", deg: 67.5, abbr: "ENE" },
    { name: "동", deg: 90, abbr: "E" }, { name: "동남동", deg: 112.5, abbr: "ESE" }, { name: "남동", deg: 135, abbr: "SE" }, { name: "남남동", deg: 157.5, abbr: "SSE" },
    { name: "남", deg: 180, abbr: "S" }, { name: "남남서", deg: 202.5, abbr: "SSW" }, { name: "남서", deg: 225, abbr: "SW" }, { name: "서남서", deg: 247.5, abbr: "WSW" },
    { name: "서", deg: 270, abbr: "W" }, { name: "서북서", deg: 292.5, abbr: "WNW" }, { name: "북서", deg: 315, abbr: "NW" }, { name: "북북서", deg: 337.5, abbr: "NNW" }
];

window.updateWindArrowSVG = function() {
    const inputEl = document.getElementById('current-wind-dir');
    const arrowEl = document.getElementById('current-wind-arrow');
    if (!inputEl || !arrowEl) return;
    
    let text = inputEl.value.trim().toUpperCase();
    let cleanText = text.replace(/풍/g, '').replace(/\s+/g, '');
    
    // '--풍' 등 미지정 값이면 화살표 숨김
    if (cleanText === '--' || cleanText === '') {
        arrowEl.style.display = 'none';
        return;
    }
    
    let degree = null; 
    let match = window.windDirectionsList.find(d => d.name === cleanText || d.abbr === cleanText);
    
    if (match) {
        degree = match.deg;
    } else {
        const sorted = [...window.windDirectionsList].sort((a,b) => b.name.length - a.name.length);
        for (let k of sorted) {
            if (cleanText.includes(k.name)) {
                degree = k.deg;
                break;
            }
        }
    }
    
    if (degree !== null) {
        // 기상학적 표출 방식(혹은 사용자 시각적 선호도)에 맞춰 화살표 방향 180도 반전
        degree = (degree + 180) % 360;
        arrowEl.style.display = '';
        arrowEl.style.transform = `rotate(${degree}deg)`;
    } else {
        arrowEl.style.display = 'none';
    }
};

// 2. 동적 범례 생성 로직
window.updateDynamicLegend = function() {
    const legendContainer = document.getElementById('dynamic-legend');
    if (!legendContainer) return;
    if (!window.map) return;

    const collectedItems = new Set();
    const itemsData = [];

    window.map.eachLayer(layer => {
        if (layer.sitData && layer.sitData.props) {
            const props = layer.sitData.props;
            let typeKey = '';
            let renderHtml = '';
            let category = '기타';

            if (layer.sitData.type === 'icon' && props.iconUrl) {
                let iconName = props.iconUrl.split('/').pop().replace('.png', '');
                let displayName = iconName;
                if(iconName.startsWith('시설-')) { displayName = iconName.replace('시설-', ''); category = '시설'; }
                else if(iconName.startsWith('헬기-')) { displayName = iconName.replace('헬기-', ''); category = '헬기'; }
                else if(iconName.startsWith('인력-')) { displayName = iconName.replace('인력-', ''); category = '인력'; }
                else if(iconName.startsWith('차량-')) { displayName = iconName.replace('차량-', ''); category = '차량'; }
                
                typeKey = 'icon_' + iconName;
                
                if (!collectedItems.has(typeKey)) {
                    collectedItems.add(typeKey);
                    renderHtml = `<div style="display: flex; align-items: center; gap: 6px;"><img src="${props.iconUrl}" style="width: 16px; height: 16px; object-fit: contain;"><span>${displayName}</span></div>`;
                    itemsData.push({ category, html: renderHtml });
                }
            } else if (layer.sitData.type === 'line' || layer.sitData.type === 'polygon' || layer.sitData.type === 'solidLine' || layer.sitData.type === 'dashedLine') {
                if (props.lineType && props.lineType !== 'none') {
                    typeKey = 'line_' + props.lineType;
                    if (!collectedItems.has(typeKey)) {
                        collectedItems.add(typeKey);
                        category = '전술선';
                        
                        let strokeColor = props.color || '#e74c3c';
                        let dashArray = props.dashArray || (props.lineType.includes('dash') ? '4' : '0');
                        let lineHtml = `<svg width="24" height="6" style="display:block;"><line x1="0" y1="3" x2="24" y2="3" stroke="${strokeColor}" stroke-width="3" stroke-dasharray="${dashArray}"></line></svg>`;
                        
                        let displayName = '전술선';
                        if(props.lineType === 'fireLine') displayName = '산불진행선';
                        else if(props.lineType === 'fireLineDone') displayName = '진화완료선';
                        else if(props.lineType === 'hose') displayName = '소방호스';
                        
                        renderHtml = `<div style="display: flex; align-items: center; gap: 6px;">${lineHtml}<span>${displayName}</span></div>`;
                        itemsData.push({ category, html: renderHtml });
                    }
                }
            }
        }
    });

    const catOrder = { '전술선': 1, '시설': 2, '차량': 3, '인력': 4, '헬기': 5, '기타': 6 };
    itemsData.sort((a, b) => (catOrder[a.category] || 99) - (catOrder[b.category] || 99));

    if (itemsData.length === 0) {
        legendContainer.innerHTML = '<div style="color:#94a3b8; width: 100%; text-align: center;">표시된 범례가 없습니다.</div>';
    } else {
        legendContainer.innerHTML = itemsData.map(item => item.html).join('');
    }
};

setTimeout(() => {
    const _originalAutoSave = window.autoSaveSitData;
    window.autoSaveSitData = function() {
        if(typeof _originalAutoSave === 'function') _originalAutoSave();
        if(typeof window.updateDynamicLegend === 'function') window.updateDynamicLegend();
    };

    if (window.map) {
        window.map.on('layerremove', function(e) {
            if(e.layer && e.layer.sitData) {
                setTimeout(() => { if(typeof window.updateDynamicLegend === 'function') window.updateDynamicLegend(); }, 50);
            }
        });
        window.map.on('layeradd', function(e) {
            if(e.layer && e.layer.sitData) {
                setTimeout(() => { if(typeof window.updateDynamicLegend === 'function') window.updateDynamicLegend(); }, 50);
            }
        });
        window.updateDynamicLegend();
        
        // 캔버스 초기화 로직 (삭제됨)
    }
}, 1500);
// ======== [동적 우측 패널 기능 끝] ======== //

// 3. 진화율 자동 계산 로직
window.updateProgressRate = function() {
    const totalEl = document.querySelector('[data-save="r-total"]');
    const doneEl = document.querySelector('[data-save="r-done"]');
    const rateEl = document.querySelector('[data-save="progress-rate"]');
    
    if (totalEl && doneEl && rateEl) {
        let total = parseFloat(totalEl.value.replace(/,/g, '')) || 0;
        let done = parseFloat(doneEl.value.replace(/,/g, '')) || 0;
        let rate = 0;
        
        // 잔여화선(r-line) 자동 계산: 전체 - 완료
        const lineEl = document.querySelector('[data-save="r-line"]');
        if (lineEl) {
            let remain = total - done;
            if (remain < 0) remain = 0;
            let formattedRemain = formatNumberWithCommas(remain.toFixed(1));
            if (lineEl.value !== formattedRemain) {
                lineEl.value = formattedRemain;
            }
        }
        
        if (total > 0) {
            rate = (done / total) * 100;
        }
        
        // 소수점 첫째자리 반올림
        let finalRate = rate.toFixed(1);
        
        if (rateEl.value !== finalRate) {
            rateEl.value = finalRate;
            if (typeof saveDashboardData === 'function') saveDashboardData();
        }
    }
};

document.querySelectorAll('.progress-calc').forEach(el => {
    el.addEventListener('input', window.updateProgressRate);
    el.addEventListener('blur', function() {
        if (this.value === '') this.value = '0.0';
        window.updateProgressRate();
    });
    el.addEventListener('focus', function() {
        if (this.value === '0.0' || this.value === '0') this.value = '';
    });
});

// 천단위 콤마 자동 포맷팅 로직 추가
function formatNumberWithCommas(value) {
    if (!value) return '';
    // 숫자, 소수점, 마이너스 기호 외 제거
    let cleanVal = value.replace(/[^0-9.-]/g, '');
    let parts = cleanVal.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    return parts.join('.');
}

document.querySelectorAll('.format-number').forEach(el => {
    el.addEventListener('input', function() {
        // 커서 위치 유지를 위해 콤마 개수 변화를 추적하는 방식이 완벽하지만, 간단히 적용
        this.value = formatNumberWithCommas(this.value);
    });
    el.addEventListener('blur', function() {
        this.value = formatNumberWithCommas(this.value);
    });
});

// 좌측 패널(헬기, 인력, 장비) 자동 합계 로직 복구
window.updateLeftPanelTotals = function() {
    function calcTotal(selector) {
        let sum = 0;
        document.querySelectorAll(selector).forEach(el => {
            let val = parseInt(el.value.replace(/,/g, ''), 10); // 포맷팅된 콤마 무시
            if (!isNaN(val)) sum += val;
        });
        return sum;
    }

    const totalHeli = document.getElementById('total-heli');
    const totalPerson = document.getElementById('total-personnel');
    const totalEquip = document.getElementById('total-equip');

    if (totalHeli) totalHeli.innerText = formatNumberWithCommas(String(calcTotal('.heli-calc')));
    if (totalPerson) totalPerson.innerText = formatNumberWithCommas(String(calcTotal('.person-calc')));
    if (totalEquip) totalEquip.innerText = formatNumberWithCommas(String(calcTotal('.equip-calc')));
};

document.querySelectorAll('.auto-calc').forEach(el => {
    el.addEventListener('input', window.updateLeftPanelTotals);
    el.addEventListener('blur', function() {
        if (this.value === '') {
            this.value = '0';
            window.updateLeftPanelTotals();
            if (typeof saveDashboardData === 'function') saveDashboardData();
        }
    });
    el.addEventListener('focus', function() {
        if (this.value === '0') this.value = '';
    });
});

window.addEventListener('DOMContentLoaded', () => {
    // 최초 로드 시 HTML의 기본값에도 콤마 포맷팅을 적용
    document.querySelectorAll('.format-number').forEach(el => {
        if (el.value) el.value = formatNumberWithCommas(el.value);
    });

    // 풍향 입력 필드(드롭다운)에 화살표 연동 및 자동 저장 이벤트 추가
    const currentWindDirInput = document.getElementById('current-wind-dir');
    if (currentWindDirInput) {
        currentWindDirInput.addEventListener('change', function() {
            window.updateWindArrowSVG();
            if (typeof saveDashboardData === 'function') saveDashboardData();
        });
    }

    setTimeout(() => {
        window.updateProgressRate();
        window.updateLeftPanelTotals();
        if (typeof window.updateWindArrowSVG === 'function') window.updateWindArrowSVG();
    }, 600);
});







// --- 16방위 비주얼 팝오버(Radial Dial) 공용 구현 로직 ---
function initRadialDial() {
    const triggers = document.querySelectorAll('.wind-trigger-container');
    const popover = document.getElementById('radial-compass-popover');
    const inner = document.getElementById('radial-compass-inner');
    
    if (!popover || !inner || !window.windDirectionsList || triggers.length === 0) return;
    if (popover.dataset.initialized) return;
    popover.dataset.initialized = "true";

    let activeTrigger = null;

    // localStorage 복원 후 트리거 텍스트 동기화 (모든 트리거 대상)
    setTimeout(() => {
        triggers.forEach(trigger => {
            const hiddenInput = document.getElementById(trigger.dataset.targetInput);
            const triggerText = document.getElementById(trigger.dataset.targetText);
            if (hiddenInput && triggerText) {
                // 초기값 로드
                triggerText.innerText = hiddenInput.value;
            }
        });
        if (window.updateWindArrowSVG) window.updateWindArrowSVG();
    }, 200);

    const radiusPct = 38; 
    
    // 팝오버 버튼 생성
    window.windDirectionsList.forEach(dir => {
        const btn = document.createElement('div');
        btn.className = 'compass-btn';
        if (dir.deg % 90 === 0) btn.classList.add('main-dir');
        
        let paddedName = dir.name;
        if (dir.name.length === 1) paddedName = '  ' + dir.name + '  '; 
        else if (dir.name.length === 2) paddedName = ' ' + dir.name + ' '; 
        
        btn.innerText = paddedName;
        btn.dataset.deg = dir.deg;
        btn.dataset.fullName = dir.name.endsWith('풍') ? dir.name : dir.name + '풍';
        
        const radian = (dir.deg - 90) * (Math.PI / 180);
        const xPct = 50 + Math.cos(radian) * radiusPct;
        const yPct = 50 + Math.sin(radian) * radiusPct;
        
        btn.style.position = 'absolute';
        btn.style.left = xPct + '%';
        btn.style.top = yPct + '%';
        
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (!activeTrigger) return;
            
            document.querySelectorAll('.compass-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            // 센터 십자 하이라이트 해제
            const ctr = document.getElementById('radial-compass-center');
            if (ctr) { ctr.style.background = 'rgba(255,255,255,0.05)'; ctr.style.borderColor = 'rgba(255,255,255,0.2)'; }
            
            const hiddenInput = document.getElementById(activeTrigger.dataset.targetInput);
            const triggerText = document.getElementById(activeTrigger.dataset.targetText);
            
            if (triggerText) triggerText.innerText = btn.dataset.fullName;
            if (hiddenInput) {
                hiddenInput.value = btn.dataset.fullName;
                hiddenInput.dispatchEvent(new Event('input', { bubbles: true }));
                hiddenInput.dispatchEvent(new Event('change', { bubbles: true }));
            }
            
            if (window.updateWindArrowSVG) window.updateWindArrowSVG();
            if (typeof saveAutoData === 'function') saveAutoData();
            
            closePopover();
        });
        
        inner.appendChild(btn);
    });

    // 가운데 십자 버튼 클릭 → '--풍' 선택
    const centerBtn = document.getElementById('radial-compass-center');
    if (centerBtn) {
        centerBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (!activeTrigger) return;
            
            document.querySelectorAll('.compass-btn').forEach(b => b.classList.remove('active'));
            centerBtn.style.background = 'rgba(96, 165, 250, 0.3)';
            centerBtn.style.borderColor = '#60a5fa';
            
            const hiddenInput = document.getElementById(activeTrigger.dataset.targetInput);
            const triggerText = document.getElementById(activeTrigger.dataset.targetText);
            
            if (triggerText) triggerText.innerText = '--풍';
            if (hiddenInput) {
                hiddenInput.value = '--풍';
                hiddenInput.dispatchEvent(new Event('input', { bubbles: true }));
                hiddenInput.dispatchEvent(new Event('change', { bubbles: true }));
            }
            
            if (window.updateWindArrowSVG) window.updateWindArrowSVG();
            if (typeof saveAutoData === 'function') saveAutoData();
            
            closePopover();
        });
    }

    function openPopover(triggerBtn) {
        activeTrigger = triggerBtn;
        
        // 현재 활성 값에 맞춰 버튼 하이라이트
        const hiddenInput = document.getElementById(activeTrigger.dataset.targetInput);
        const initVal = (hiddenInput ? hiddenInput.value : '--풍').replace(/풍/g, '');
        const centerEl = document.getElementById('radial-compass-center');
        // 센터 초기화
        if (centerEl) {
            centerEl.style.background = 'rgba(255,255,255,0.05)';
            centerEl.style.borderColor = 'rgba(255,255,255,0.2)';
        }
        inner.querySelectorAll('.compass-btn').forEach(b => {
            b.classList.remove('active');
            if (b.innerText.trim() === initVal) b.classList.add('active');
        });
        // '--' 값이면 가운데 십자 하이라이트
        if (initVal === '--' && centerEl) {
            centerEl.style.background = 'rgba(96, 165, 250, 0.3)';
            centerEl.style.borderColor = '#60a5fa';
        }

        // 팝오버 위치를 클릭한 트리거 근처로 할지, 부모 기준으로 할지 결정
        // 기존엔 stat-card 부모 기준으로 하단에 표시했으므로 그대로 유지
        popover.style.display = 'block';
        popover.style.opacity = '0';
        popover.style.transform = 'scale(0.95)';
        popover.offsetHeight;
        popover.style.opacity = '1';
        popover.style.transform = 'scale(1)';
    }
    
    function closePopover() {
        popover.style.opacity = '0';
        popover.style.transform = 'scale(0.95)';
        setTimeout(() => { popover.style.display = 'none'; activeTrigger = null; }, 200);
    }
    
    triggers.forEach(triggerBtn => {
        triggerBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (popover.style.display === 'none' || popover.style.display === '' || activeTrigger !== triggerBtn) {
                openPopover(triggerBtn);
            } else {
                closePopover();
            }
        });
    });

    document.addEventListener('click', (e) => {
        if (popover.style.display === 'block') {
            const path = e.composedPath ? e.composedPath() : [];
            const isClickInsidePopover = path.length > 0 ? path.includes(popover) : popover.contains(e.target);
            
            if (!isClickInsidePopover) {
                let clickedOnTrigger = false;
                triggers.forEach(t => { 
                    if (path.length > 0 ? path.includes(t) : t.contains(e.target)) {
                        clickedOnTrigger = true; 
                    }
                });
                if (!clickedOnTrigger) closePopover();
            }
        }
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && popover.style.display === 'block') {
            closePopover();
        }
    });
}

// ----------------------------------------------------
// (4) 화살표 방향 및 텍스트 싱크 (SVG) - 공용화
// ----------------------------------------------------
window.updateWindArrowSVG = function() {
    // 모든 트리거에 연결된 화살표 업데이트
    const triggers = document.querySelectorAll('.wind-trigger-container');
    triggers.forEach(trigger => {
        const inputEl = document.getElementById(trigger.dataset.targetInput);
        const arrowEl = document.getElementById(trigger.dataset.targetArrow);
        if (!inputEl || !arrowEl) return;
        
        let text = inputEl.value.trim().toUpperCase();
        let cleanText = text.replace(/풍/g, '').replace(/\s+/g, '');
        
        let targetDeg = null;
        
        if (window.windDirectionsList) {
            let found = window.windDirectionsList.find(d => 
                d.name === cleanText || d.abbr === cleanText
            );
            if (found) {
                targetDeg = found.deg;
            }
        }
        
        if (targetDeg !== null) {
            arrowEl.style.display = '';
            arrowEl.style.transform = `rotate(${targetDeg}deg)`;
        } else {
            // '--풍' 등 매칭 안 되는 값이면 화살표 숨김
            arrowEl.style.display = 'none';
        }
    });
};

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
        initRadialDial();
        if (typeof window.updateWindArrowSVG === 'function') window.updateWindArrowSVG();
    });
} else {
    initRadialDial();
    if (typeof window.updateWindArrowSVG === 'function') window.updateWindArrowSVG();
}

// ----------------------------------------------------
// (5) 오픈소스 라이선스 모달 조작 함수
// ----------------------------------------------------
window.openLicenseModal = function() {
    const overlay = document.getElementById('licenseOverlay');
    if (overlay) overlay.style.display = 'flex';
};

window.closeLicenseModal = function() {
    const overlay = document.getElementById('licenseOverlay');
    if (overlay) overlay.style.display = 'none';
};

document.addEventListener('DOMContentLoaded', () => {
    const overlay = document.getElementById('licenseOverlay');
    if (overlay) {
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay) closeLicenseModal();
        });
    }
});

