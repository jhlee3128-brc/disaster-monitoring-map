import sys

new_html = """                <div class="dash-title">동원 현황</div>
                
                <!-- 헬기 카드 -->
                <div class="stat-card">
                    <div class="stat-header">
                        <div class="title">헬기</div>
                        <div class="total-group">
                            <span class="total-num" id="total-heli">0</span>
                            <span class="unit">대</span>
                        </div>
                    </div>
                    <div class="stat-body stat-grid-2">
                        <div class="stat-item"><div class="label">√산림청</div><input type="text" class="val-input auto-calc heli-calc" data-save="h-1" value="0" maxlength="7"></div>
                        <div class="stat-item"><div class="label">√지자체</div><input type="text" class="val-input auto-calc heli-calc" data-save="h-2" value="0" maxlength="7"></div>
                        <div class="stat-item"><div class="label">√소방청</div><input type="text" class="val-input auto-calc heli-calc" data-save="h-3" value="0" maxlength="7"></div>
                        <div class="stat-item"><div class="label">√국방부</div><input type="text" class="val-input auto-calc heli-calc" data-save="h-4" value="0" maxlength="7"></div>
                        <div class="stat-item"><div class="label">√국립공원</div><input type="text" class="val-input auto-calc heli-calc" data-save="h-5" value="0" maxlength="7"></div>
                        <div class="stat-item"><div class="label">√경찰청</div><input type="text" class="val-input auto-calc heli-calc" data-save="h-6" value="0" maxlength="7"></div>
                        <div class="stat-item"><div class="label">▶</div><input type="text" class="val-input auto-calc heli-calc" data-save="h-7" value="0" maxlength="7"></div>
                    </div>
                </div>

                <!-- 인력 카드 -->
                <div class="stat-card">
                    <div class="stat-header">
                        <div class="title">인력</div>
                        <div class="total-group">
                            <span class="total-num" id="total-personnel">0</span>
                            <span class="unit">명</span>
                        </div>
                    </div>
                    <div class="stat-body stat-grid-2">
                        <div class="stat-item"><div class="label">√진화대</div><input type="text" class="val-input auto-calc person-calc" data-save="p-1" value="0" maxlength="7"></div>
                        <div class="stat-item"><div class="label">√공무원</div><input type="text" class="val-input auto-calc person-calc" data-save="p-5" value="0" maxlength="7"></div>
                        <div class="stat-item"><div class="label">√소방</div><input type="text" class="val-input auto-calc person-calc" data-save="p-2" value="0" maxlength="7"></div>
                        <div class="stat-item"><div class="label">√의소대</div><input type="text" class="val-input auto-calc person-calc" data-save="p-6" value="0" maxlength="7"></div>
                        <div class="stat-item"><div class="label">√군부대</div><input type="text" class="val-input auto-calc person-calc" data-save="p-3" value="0" maxlength="7"></div>
                        <div class="stat-item"><div class="label">√경찰</div><input type="text" class="val-input auto-calc person-calc" data-save="p-7" value="0" maxlength="7"></div>
                        <div class="stat-item"><div class="label">√산림조합</div><input type="text" class="val-input auto-calc person-calc" data-save="p-4" value="0" maxlength="7"></div>
                        <div class="stat-item"><div class="label">√기타</div><input type="text" class="val-input auto-calc person-calc" data-save="p-8" value="0" maxlength="7"></div>
                    </div>
                </div>

                <!-- 장비 카드 -->
                <div class="stat-card">
                    <div class="stat-header">
                        <div class="title">장비</div>
                        <div class="total-group">
                            <span class="total-num" id="total-equip">0</span>
                            <span class="unit">대</span>
                        </div>
                    </div>
                    <div class="stat-body stat-grid-1">
                        <div class="stat-item"><div class="label">√산불지휘차·진화차</div><input type="text" class="val-input auto-calc equip-calc" data-save="e-1" value="0" maxlength="7"></div>
                        <div class="stat-item"><div class="label">√소방차</div><input type="text" class="val-input auto-calc equip-calc" data-save="e-2" value="0" maxlength="7"></div>
                        <div class="stat-item"><div class="label">√기  타</div><input type="text" class="val-input auto-calc equip-calc" data-save="e-3" value="0" maxlength="7"></div>
                    </div>
                </div>

                <!-- 현장통합지휘본부 카드 -->
                <div class="stat-card" style="margin-top: 25px;">
                    <div class="stat-header center-title">
                        <div class="title">현장통합지휘본부</div>
                    </div>
                    <div class="stat-body stat-grid-1" style="padding-left:15px; padding-bottom: 12px; padding-top: 12px;">
                        <div class="stat-item"><div class="label">√본부장 :</div><input type="text" class="val-text-input" data-save="cmd-1" value=""></div>
                        <div class="stat-item"><div class="label">▶ 보좌 :</div><input type="text" class="val-text-input" data-save="cmd-2" value=""></div>
                        <div class="stat-item"><div class="label">▶ 산림청</div><input type="text" class="val-text-input" data-save="cmd-3" value=""></div>
                        <div class="stat-item"><div class="label">√지휘본부 :</div><input type="text" class="val-text-input" data-save="cmd-4" value=""></div>
                    </div>
                </div>"""

with open('index.html', encoding='utf-8') as f:
    lines = f.readlines()

start = -1
end = -1
for i, l in enumerate(lines):
    if '<table class="dash-table">' in l and start == -1:
        start = i
    if '<!-- 우측 패널 -->' in l:
        end = i - 2
        break

if start != -1 and end != -1:
    del lines[start:end+1]
    lines.insert(start, new_html + '\n')
    with open('index.html', 'w', encoding='utf-8') as f:
        f.writelines(lines)
    print('HTML modified successfully.')
else:
    print('Could not find bounds.', start, end)
