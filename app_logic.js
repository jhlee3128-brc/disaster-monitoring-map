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
            // 활성 수정 핸들 정리
            if (typeof finishSitEdit === 'function') finishSitEdit();

            // 작업용 UI 숨김
            const controls = document.querySelectorAll('.leaflet-control-container, .legend-toggle, .legend-box, .welcome-btn, .panel-toggle, .segment-group, .lora-panel');
            controls.forEach(el => { if(el) el.style.visibility = 'hidden'; });
            
            // 캡처 영역 특정 UI 숨김 및 이전 상태 기록
            const sitEdit = document.getElementById('sitEditPanel');
            const sitBtn = document.getElementById('sitBtn');
            const sitBox = document.getElementById('sitBox');
            const sitFinishBtn = document.getElementById('sitFinishBtn');
            const captureBtn = document.getElementById('captureBtn');
            const licenseBtn = document.getElementById('licenseBtn');
            const wasSitBoxOpen = sitBox && sitBox.style.display === 'block';
            const wasSitFinishVisible = sitFinishBtn && sitFinishBtn.style.display === 'block';

            if(sitEdit) sitEdit.style.display = 'none';
            if(sitBtn) sitBtn.style.display = 'none';
            if(sitBox) sitBox.style.display = 'none';
            if(sitFinishBtn) sitFinishBtn.style.display = 'none';
            if(captureBtn) captureBtn.style.display = 'none';
            if(licenseBtn) licenseBtn.style.display = 'none';

            // UI 숨김이 화면에 완전히 렌더링되도록 짧은 대기 후 네이티브 캡처 수행
            setTimeout(() => {
                const container = document.getElementById('dashboard-container');
                const rect = container.getBoundingClientRect();
                const dpr = window.devicePixelRatio || 1;

                // 브라우저 뷰포트의 모니터 절대 좌표 추정 (최대화 및 일반 창 모드 모두 대응)
                const borderX = Math.max(0, (window.outerWidth - window.innerWidth * dpr) / 2);
                const headerY = Math.max(0, (window.outerHeight - window.innerHeight * dpr) - borderX);
                const viewportScreenX = (window.screenX || window.screenLeft || 0) * (window.screenX && window.screenX < 100 && dpr > 1 ? dpr : 1) + borderX;
                const viewportScreenY = (window.screenY || window.screenTop || 0) * (window.screenY && window.screenY < 100 && dpr > 1 ? dpr : 1) + headerY;

                const cropX = Math.round(viewportScreenX + rect.left * dpr);
                const cropY = Math.round(viewportScreenY + rect.top * dpr);
                const cropW = Math.round(rect.width * dpr);
                const cropH = Math.round(rect.height * dpr);

                const restoreUI = () => {
                    controls.forEach(el => { if(el) el.style.visibility = 'visible'; });
                    if(sitBtn) {
                        sitBtn.style.display = 'flex';
                        sitBtn.style.background = wasSitBoxOpen ? '#f59e0b' : '#475e78';
                    }
                    if(sitBox && wasSitBoxOpen) sitBox.style.display = 'block';
                    if(sitFinishBtn && wasSitFinishVisible) sitFinishBtn.style.display = 'block';
                    if(captureBtn) captureBtn.style.display = 'block';
                    if(licenseBtn) licenseBtn.style.display = 'block';
                };

                fetch(`/native-capture?x=${cropX}&y=${cropY}&w=${cropW}&h=${cropH}`)
                    .then(response => {
                        if (!response.ok) throw new Error('Native capture failed');
                        return response.blob();
                    })
                    .then(blob => {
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

                        restoreUI();
                    })
                    .catch(err => {
                        console.error('Final capture error:', err);
                        alert('상황도 네이티브 캡처 중 오류가 발생했습니다. 오류 상세: ' + (err.message || String(err)));
                        restoreUI();
                    });
            }, 150);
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
        
        window.saveDashboardData = function() {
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
        };
        const saveDashboardData = window.saveDashboardData;

        window.loadDashboardData = function() {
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
                if (typeof window.updateLeftPanelTotals === 'function') window.updateLeftPanelTotals();
                if (typeof window.updateProgressRate === 'function') window.updateProgressRate();
                document.querySelectorAll('.wind-trigger-container').forEach(trigger => {
                    const hiddenInput = document.getElementById(trigger.dataset.targetInput);
                    const triggerText = document.getElementById(trigger.dataset.targetText);
                    if (hiddenInput && triggerText) triggerText.innerText = hiddenInput.value;
                });
                if (typeof window.updateWindArrowSVG === 'function') window.updateWindArrowSVG();
            } catch(e) { console.error('Dashboard Load Error', e); }
        };
        const loadDashboardData = window.loadDashboardData;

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

        // --- 신규 동원 현황 및 숫자 포맷팅/합산 로직 ---
        function formatNumberWithCommas(value) {
            if (value === undefined || value === null || value === '') return '';
            let cleanVal = String(value).replace(/[^0-9.-]/g, '');
            let parts = cleanVal.split('.');
            parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
            return parts.join('.');
        }

        window.updateLeftPanelTotals = function() {
            function calcTotal(selector) {
                let sum = 0;
                document.querySelectorAll(selector).forEach(el => {
                    let val = parseInt(el.value.replace(/,/g, ''), 10);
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

        function handleAutoCalc(e) {
            let el = e.target;
            let rawStr = el.value.replace(/[^\d]/g, '');
            if (rawStr.length > 5) {
                rawStr = rawStr.slice(0, 5);
            }
            if (rawStr === '') rawStr = '0';
            
            let numValue = parseInt(rawStr, 10);
            if (isNaN(numValue)) numValue = 0;
            
            if (el.value !== formatNumberWithCommas(numValue) || el.value === '') {
                if (e.type === 'input' && rawStr === '0' && el.value === '') {
                    // 삭제 중일 때는 유지
                } else {
                    el.value = formatNumberWithCommas(numValue);
                }
            }

            window.updateLeftPanelTotals();
            if (typeof saveDashboardData === 'function') saveDashboardData();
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

        document.querySelectorAll('.format-number:not(.auto-calc)').forEach(el => {
            el.addEventListener('input', function() {
                this.value = formatNumberWithCommas(this.value);
            });
            el.addEventListener('blur', function() {
                this.value = formatNumberWithCommas(this.value);
            });
        });

// ======== [우측 패널 기능 시작] ======== //

// 1. 심플 풍향 화살표 (SVG 기반) 회전 리스트
window.windDirectionsList = [
    { name: "북", deg: 0, abbr: "N" }, { name: "북북동", deg: 22.5, abbr: "NNE" }, { name: "북동", deg: 45, abbr: "NE" }, { name: "동북동", deg: 67.5, abbr: "ENE" },
    { name: "동", deg: 90, abbr: "E" }, { name: "동남동", deg: 112.5, abbr: "ESE" }, { name: "남동", deg: 135, abbr: "SE" }, { name: "남남동", deg: 157.5, abbr: "SSE" },
    { name: "남", deg: 180, abbr: "S" }, { name: "남남서", deg: 202.5, abbr: "SSW" }, { name: "남서", deg: 225, abbr: "SW" }, { name: "서남서", deg: 247.5, abbr: "WSW" },
    { name: "서", deg: 270, abbr: "W" }, { name: "서북서", deg: 292.5, abbr: "WNW" }, { name: "북서", deg: 315, abbr: "NW" }, { name: "북북서", deg: 337.5, abbr: "NNW" }
];

// 2. 진화율 자동 계산 로직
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
            rate = Math.min(100, Math.max(0, (done / total) * 100));
        }
        
        // 소수점 첫째자리 반올림
        let finalRate = rate.toFixed(1);
        
        if (rateEl.value !== finalRate) {
            rateEl.value = finalRate;
            if (typeof saveDashboardData === 'function') saveDashboardData();
        }
    }
};

// 한글(IME) 조합 중 글자 잘림 방지 너비 제한 헬퍼
window.trimInputOverflow = function(el, evt) {
    if (!el) return;
    if (evt && evt.isComposing) return;
    while (el.scrollWidth > el.clientWidth + 2 && el.value.length > 0) {
        el.value = el.value.slice(0, -1);
    }
};

document.querySelectorAll('input[type="text"]').forEach(el => {
    el.addEventListener('compositionend', function() {
        if (this.getAttribute('oninput') && this.getAttribute('oninput').includes('trimInputOverflow')) {
            window.trimInputOverflow(this, null);
            if (typeof saveDashboardData === 'function') saveDashboardData();
        }
    });
});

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
    document.querySelectorAll('.format-number').forEach(el => {
        if (el.value) el.value = formatNumberWithCommas(el.value);
    });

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
    }, 300);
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
            if (typeof saveDashboardData === 'function') saveDashboardData();
            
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
            if (typeof saveDashboardData === 'function') saveDashboardData();
            
            closePopover();
        });
    }

    function openPopover(triggerBtn) {
        activeTrigger = triggerBtn;
        
        const hiddenInput = document.getElementById(activeTrigger.dataset.targetInput);
        const initVal = (hiddenInput ? hiddenInput.value : '--풍').replace(/풍/g, '');
        const centerEl = document.getElementById('radial-compass-center');
        if (centerEl) {
            centerEl.style.background = 'rgba(255,255,255,0.05)';
            centerEl.style.borderColor = 'rgba(255,255,255,0.2)';
        }
        inner.querySelectorAll('.compass-btn').forEach(b => {
            b.classList.remove('active');
            if (b.innerText.trim() === initVal) b.classList.add('active');
        });
        if (initVal === '--' && centerEl) {
            centerEl.style.background = 'rgba(96, 165, 250, 0.3)';
            centerEl.style.borderColor = '#60a5fa';
        }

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
// (4) 화살표 방향 및 텍스트 싱크 (SVG) - 기상학적 진행 방향(+180도) 반전 적용
// ----------------------------------------------------
window.updateWindArrowSVG = function() {
    const triggers = document.querySelectorAll('.wind-trigger-container');
    triggers.forEach(trigger => {
        const inputEl = document.getElementById(trigger.dataset.targetInput);
        const arrowEl = document.getElementById(trigger.dataset.targetArrow);
        if (!inputEl || !arrowEl) return;
        
        let text = inputEl.value.trim().toUpperCase();
        let cleanText = text.replace(/풍/g, '').replace(/\s+/g, '');
        
        let targetDeg = null;
        
        if (window.windDirectionsList && cleanText !== '--' && cleanText !== '') {
            let found = window.windDirectionsList.find(d => 
                d.name === cleanText || d.abbr === cleanText
            );
            if (found) {
                targetDeg = (found.deg + 180) % 360;
            }
        }
        
        if (targetDeg !== null) {
            arrowEl.style.display = '';
            arrowEl.style.transform = `rotate(${targetDeg}deg)`;
        } else {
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

