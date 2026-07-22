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
