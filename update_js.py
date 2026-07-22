import sys

js_code = '''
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
'''

with open('app_logic.js', 'a', encoding='utf-8') as f:
    f.write(js_code)
print('JS appended successfully.')
