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
            const controls = document.querySelectorAll('.leaflet-control-container, .legend-toggle, .legend-box, .welcome-btn, .panel-toggle, .segment-group');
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
                // 스케일 해제하여 원본 해상도(1920x1080) 복구 (캡처 시 정확한 16:9 비율 및 고해상도 보장)
                container.style.transform = 'none';
                
                html2canvas(container, {
                    scale: 2, // 고해상도 2배수 (3840 x 2160)
                    useCORS: true,
                    logging: false,
                    backgroundColor: '#ffffff'
                }).then(canvas => {
                    const link = document.createElement('a');
                    link.download = `산불상황도_${new Date().getTime()}.png`;
                    link.href = canvas.toDataURL('image/png');
                    link.click();

                    // 원상 복구
                    container.style.transform = originalTransform;
                    controls.forEach(el => { if(el) el.style.visibility = 'visible'; });
                    if(sitBtn) sitBtn.style.display = 'flex';
                    if(captureBtn) captureBtn.style.display = 'block';
                    overlay.style.display = 'none';
                }).catch(err => {
                    alert('캡처 중 오류가 발생했습니다: ' + err);
                    container.style.transform = originalTransform;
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
                document.querySelectorAll('[data-save]').forEach(el => {
                    const key = el.getAttribute('data-save');
                    if (data[key] !== undefined) {
                        if (el.value !== undefined) el.value = data[key];
                        else el.innerHTML = data[key];
                    }
                });
                
                if (data['alert-level-val']) {
                    const alertSelect = document.getElementById('alertLevel');
                    if (alertSelect) {
                        alertSelect.value = data['alert-level-val'];
                        changeAlertLevel(data['alert-level-val']); // 색상 반영
                    }
                }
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

        // 시작 시 데이터 로드
        window.addEventListener('DOMContentLoaded', loadDashboardData);

        // 기존 웰컴 모달 '새 작업 시작(초기화)' 덮어쓰기
        const originalStartNew = window.startNewOperation;
        window.startNewOperation = function() {
            const savedMap = localStorage.getItem('gps_sit_data');
            const savedDash = localStorage.getItem(dashDataKey);
            const hasData = (savedMap && savedMap !== '[]') || (savedDash && savedDash.length > 5 && savedDash !== '{}');
            
            // 데이터가 없을 경우 타이핑 묻지 않고 즉각 통과
            if (!hasData) {
                if (typeof originalStartNew === 'function') originalStartNew();
                else {
                    document.getElementById('welcomeOverlay').style.display = 'none';
                }
                return;
            }

            const confirmText = prompt("기존 작업이 완전히 삭제됩니다.\n진행하시려면 '초기화'를 입력해주세요.");
            if (confirmText === '초기화') {
                localStorage.removeItem(dashDataKey); // 대시보드 데이터 삭제
                if (typeof originalStartNew === 'function') originalStartNew(); // 기존 지도 데이터 삭제
                else {
                    localStorage.removeItem('loraMapState');
                    localStorage.removeItem('gps_sit_data');
                    location.reload();
                }
            } else {
                alert("초기화가 취소되었습니다.");
            }
        };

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

// 1. 풍향 화살표 자동 회전 로직
// 1. 풍향 화살표 자동 회전 로직 (Canvas 기반)
window.windDirectionsList = [
    { name: "북", deg: 0 }, { name: "북북동", deg: 22.5 }, { name: "북동", deg: 45 }, { name: "동북동", deg: 67.5 },
    { name: "동", deg: 90 }, { name: "동남동", deg: 112.5 }, { name: "남동", deg: 135 }, { name: "남남동", deg: 157.5 },
    { name: "남", deg: 180 }, { name: "남남서", deg: 202.5 }, { name: "남서", deg: 225 }, { name: "서남서", deg: 247.5 },
    { name: "서", deg: 270 }, { name: "서북서", deg: 292.5 }, { name: "북서", deg: 315 }, { name: "북북서", deg: 337.5 }
];

window.updateWindArrow = function(dirText) {
    const canvas = document.getElementById('wind-compass');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const width = canvas.width;
    const height = canvas.height;
    const centerX = width / 2;
    const centerY = height / 2;
    const radius = width / 2 - 15;

    let cleanText = dirText.replace(/풍/g, '').replace(/\s+/g, '');
    let degree = 270; // Default (서풍 = 270)

    let match = window.windDirectionsList.find(d => d.name === cleanText);
    if (match) {
        degree = match.deg;
    } else {
        const sorted = [...window.windDirectionsList].sort((a,b) => b.name.length - a.name.length);
        for(let k of sorted) {
            if(cleanText.includes(k.name)) {
                degree = k.deg;
                break;
            }
        }
    }

    // 캔버스 초기화
    ctx.clearRect(0, 0, width, height);

    // 바깥쪽 링
    ctx.beginPath();
    ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.2)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // 16방위 눈금 (Ticks)
    for (let i = 0; i < 16; i++) {
        const angleDeg = i * 22.5;
        const angleRad = (angleDeg - 90) * Math.PI / 180;
        const isCardinal = (i % 4 === 0);
        
        let tickLen = isCardinal ? 6 : 3;
        const x1 = centerX + (radius - tickLen) * Math.cos(angleRad);
        const y1 = centerY + (radius - tickLen) * Math.sin(angleRad);
        const x2 = centerX + radius * Math.cos(angleRad);
        const y2 = centerY + radius * Math.sin(angleRad);

        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.strokeStyle = isCardinal ? '#cbd5e1' : '#64748b';
        ctx.lineWidth = isCardinal ? 2 : 1;
        ctx.stroke();
    }

    // 방위 글자 (N, E, S, W)
    ctx.font = 'bold 10px Pretendard, sans-serif';
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', centerX, centerY - radius + 10);
    ctx.fillText('S', centerX, centerY + radius - 10);
    ctx.fillText('E', centerX + radius - 10, centerY);
    ctx.fillText('W', centerX - radius + 10, centerY);

    // 화살표 그리기 (Active Angle)
    const activeAngle = (degree - 90) * Math.PI / 180;
    const pointerLen = radius - 15;

    ctx.save();
    ctx.translate(centerX, centerY);
    ctx.rotate(activeAngle);

    // 글로우 이펙트
    ctx.shadowColor = '#3b82f6';
    ctx.shadowBlur = 8;

    // 화살표 머리
    ctx.beginPath();
    ctx.moveTo(pointerLen, 0);
    ctx.lineTo(-6, -5);
    ctx.lineTo(-2, 0);
    ctx.lineTo(-6, 5);
    ctx.closePath();
    ctx.fillStyle = '#3b82f6';
    ctx.fill();

    // 꼬리 선
    ctx.beginPath();
    ctx.moveTo(-2, 0);
    ctx.lineTo(-pointerLen + 15, 0);
    ctx.strokeStyle = '#1d4ed8';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.restore();

    // 정중앙 점
    ctx.beginPath();
    ctx.arc(centerX, centerY, 3, 0, Math.PI * 2);
    ctx.fillStyle = '#3b82f6';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1;
    ctx.stroke();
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
        
        const windDirInput = document.querySelector('[data-save="wind-dir"]');
        if(windDirInput) window.updateWindArrow(windDirInput.value || windDirInput.innerText);

        const compassCanvas = document.getElementById('wind-compass');
        if(compassCanvas) {
            compassCanvas.style.cursor = 'pointer';
            compassCanvas.addEventListener('click', function(e) {
                const rect = compassCanvas.getBoundingClientRect();
                const x = e.clientX - rect.left - compassCanvas.width / 2;
                const y = e.clientY - rect.top - compassCanvas.height / 2;
                
                let angleRad = Math.atan2(y, x);
                let angleDeg = angleRad * (180 / Math.PI) + 90;
                if (angleDeg < 0) angleDeg += 360;

                let closest = window.windDirectionsList[0];
                let minDiff = 360;
                window.windDirectionsList.forEach(item => {
                    let diff = Math.abs(angleDeg - item.deg);
                    if(diff > 180) diff = 360 - diff;
                    if(diff < minDiff) {
                        minDiff = diff;
                        closest = item;
                    }
                });

                if(windDirInput) {
                    if(windDirInput.tagName === 'INPUT') {
                        windDirInput.value = closest.name + '풍';
                        windDirInput.dispatchEvent(new Event('input', {bubbles: true}));
                    }
                    else {
                        windDirInput.innerText = closest.name + '풍';
                        windDirInput.dispatchEvent(new Event('input', {bubbles: true}));
                    }
                }
                window.updateWindArrow(closest.name);
            });
        }
    }
}, 1500);
// ======== [동적 우측 패널 기능 끝] ======== //

// 3. 진화율 자동 계산 로직
window.updateProgressRate = function() {
    const totalEl = document.querySelector('[data-save="r-total"]');
    const doneEl = document.querySelector('[data-save="r-done"]');
    const rateEl = document.querySelector('[data-save="progress-rate"]');
    
    if (totalEl && doneEl && rateEl) {
        let total = parseFloat(totalEl.value) || 0;
        let done = parseFloat(doneEl.value) || 0;
        let rate = 0;
        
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

window.addEventListener('DOMContentLoaded', () => {
    setTimeout(window.updateProgressRate, 600);
});
