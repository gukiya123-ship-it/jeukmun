#!/usr/bin/env python3
"""즉문즉설 — 한쪽 채널만 나오는 회차 자동 밸런스(Web Audio) E2E (Playwright, local server).

실제 정토회 Libsyn MP3로 검증한다.
 - 제2905회(최신, 원본 오른쪽 −25.6 dB) → 자동으로 왼쪽 채널을 양쪽에 라우팅(mode 'L'), 출력 L/R 레벨 동일
 - 제2890회(정상 모노 듀얼) → 스테레오 모드 유지('stereo')
 - 양쪽 듣기 토글 끄기/켜기 + localStorage 유지
 - 오프라인 캐시(SW Range 206) 상태에서도 보정 동작
"""
import functools, http.server, socketserver, threading, os, sys, time
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(os.path.dirname(HERE), 'app')

class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass

httpd = socketserver.ThreadingTCPServer(('127.0.0.1', 0), functools.partial(Q, directory=ROOT))
httpd.daemon_threads = True
threading.Thread(target=httpd.serve_forever, daemon=True).start()
BASE = f'http://127.0.0.1:{httpd.server_address[1]}/index.html'

results = []
def check(name, cond, extra=''):
    results.append((name, bool(cond), extra))
    print(('PASS ' if cond else 'FAIL ') + name + ((' | ' + str(extra)) if extra else ''))
    if not cond:
        raise AssertionError(name + ' :: ' + str(extra))

def avg_levels(pg, n=5, gap=0.18):
    pg.wait_for_timeout(600)  # 게인 램프(setTargetAtTime 0.04s)가 끝난 뒤 측정
    acc = {'srcL': 0.0, 'srcR': 0.0, 'outL': 0.0, 'outR': 0.0, 'k': 0}
    for _ in range(n):
        lv = pg.evaluate('() => window.__jm.balance.levels()')
        if lv:
            for k in ('srcL', 'srcR', 'outL', 'outR'):
                acc[k] += 10 ** (lv[k] / 10)
            acc['k'] += 1
        pg.wait_for_timeout(int(gap * 1000))
    k = max(1, acc['k'])
    import math
    return {k2: 10 * math.log10(acc[k2] / k + 1e-12) for k2 in ('srcL', 'srcR', 'outL', 'outR')}

errs = []
with sync_playwright() as p:
    b = p.chromium.launch(args=['--autoplay-policy=no-user-gesture-required'])
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True,
                        user_agent='Mozilla/5.0 (Linux; Android 15; SM-S947N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36')
    pg = ctx.new_page()
    pg.on('console', lambda m: errs.append('console:' + m.text) if m.type == 'error' else None)
    pg.on('pageerror', lambda e: errs.append('pageerror:' + str(e)))
    pg.goto(BASE, wait_until='domcontentloaded')
    pg.wait_for_function('() => window.__jm && window.__jm.loaded', timeout=30000)
    pg.wait_for_function('() => navigator.serviceWorker && navigator.serviceWorker.controller', timeout=20000)
    pg.wait_for_timeout(500)
    # 자동 오프라인 저장은 테스트 중 대용량 다운로드를 시작하지 않도록 끈다
    pg.evaluate("() => { window.__jm.S.offline.auto = false; }")

    ep = pg.evaluate("() => { const m = {}; for (const e of window.__jm.S.eps) { if (e.n === 2905) m.bad = e; if (e.n === 2890) m.good = e; if (e.n === 2904) m.bad2 = e; } return Object.fromEntries(Object.entries(m).map(([k, e]) => [k, { id: e.id, audio: e.audio }])); }")
    print('eps', {k: v['id'] for k, v in ep.items()})

    # ── 1. 기본 설정
    st0 = pg.evaluate('() => window.__jm.balance.state()')
    check('양쪽 듣기 기본 켜짐', st0['enabled'] is True and st0['mode'] == 'stereo' and st0['ctx'] is None, st0)
    check('자동 재생 전에는 Web Audio 그래프 없음(평범한 audio)', st0['ctx'] is None, st0)

    # ── 2. 최신 회차(오른쪽 −25.6 dB) 재생 → 자동 보정
    pg.evaluate("(id) => { window.__jm.playQueue([id], 0, '테스트'); }", ep['bad']['id'])
    pg.wait_for_function("() => !window.__jm.audio.paused && window.__jm.audio.readyState >= 3 && window.__jm.audio.currentTime > 1", timeout=25000)
    check('2905 스트리밍 재생 시작', pg.evaluate("() => !window.__jm.audio.paused && window.__jm.audio.currentTime > 1"))
    pg.wait_for_function("() => window.__jm.balance.state().mode === 'L'", timeout=20000)
    st = pg.evaluate('() => window.__jm.balance.state()')
    check('2905 → 자동으로 왼쪽 채널을 양쪽에 라우팅 (mode L)', st['mode'] == 'L' and st['ctx'] == 'running', st)
    lv = avg_levels(pg)
    print('levels(2905)', lv)
    check('2905 원본 채널 차이 실측 큰 상태 (src L≫R)', lv['srcL'] - lv['srcR'] > 15, lv)
    check('2905 출력 L/R 레벨 같음 (차이 < 1.5 dB)', abs(lv['outL'] - lv['outR']) < 1.5, lv)
    check('2905 출력이 무음 아님 (outL > −45 dB)', lv['outL'] > -45 and lv['outR'] > -45, lv)
    check('2905 원본은 여전히 L≫R (우리가 출력만 보정)', lv['srcL'] - lv['srcR'] > 8, lv)
    check('플레이어 칩 is-fixing 표시', pg.evaluate("() => document.querySelector('#npBalance').classList.contains('is-fixing')"))
    check('플레이어 칩 라벨 양쪽 듣기', pg.locator('#npBalanceLabel').inner_text() == '양쪽 듣기', pg.locator('#npBalanceLabel').inner_text())
    t1 = pg.evaluate('() => window.__jm.audio.currentTime')
    pg.wait_for_timeout(1200)
    t2 = pg.evaluate('() => window.__jm.audio.currentTime')
    check('2905 재생 시간 진행', t2 > t1 + 0.5, (t1, t2))

    # ── 3. 정상 회차(2890) → 스테레오 복귀
    pg.evaluate("(id) => { window.__jm.playQueue([id], 0, '테스트'); }", ep['good']['id'])
    pg.wait_for_function("() => !window.__jm.audio.paused && window.__jm.audio.readyState >= 3 && window.__jm.audio.currentTime > 1", timeout=25000)
    pg.wait_for_function("() => window.__jm.balance.state().mode === 'stereo'", timeout=20000)
    st = pg.evaluate('() => window.__jm.balance.state()')
    check('2890 → 스테레오 모드 유지', st['mode'] == 'stereo', st)
    lv = avg_levels(pg)
    print('levels(2890)', lv)
    check('2890 출력은 원본 스테레오 그대로 통과 (L/R 차이 유지)', abs((lv['outL'] - lv['outR']) - (lv['srcL'] - lv['srcR'])) < 1.0 and lv['outL'] > -45, lv)

    # ── 4. 토글 끄고 켜기
    pg.click('.nav-btn[data-tab="player"]'); pg.wait_for_timeout(300)
    pg.click('#npBalance'); pg.wait_for_timeout(200)
    st = pg.evaluate('() => window.__jm.balance.state()')
    check('토글 끄면 enabled=false', st['enabled'] is False, st)
    check('토글 끄면 라벨 양쪽 듣기 끔', pg.locator('#npBalanceLabel').inner_text() == '양쪽 듣기 끔', pg.locator('#npBalanceLabel').inner_text())
    check('토글 끄면 localStorage 저장', pg.evaluate("() => JSON.parse(localStorage.getItem('jm_set_v1')).balance") is False)
    pg.evaluate("(id) => { window.__jm.playQueue([id], 0, '테스트'); }", ep['bad']['id'])
    pg.wait_for_function("() => !window.__jm.audio.paused && window.__jm.audio.readyState >= 3 && window.__jm.audio.currentTime > 1", timeout=25000)
    pg.wait_for_timeout(3000)
    st = pg.evaluate('() => window.__jm.balance.state()')
    check('끈 상태에서는 2905도 보정 안 함 (mode stereo)', st['enabled'] is False and st['mode'] == 'stereo', st)
    lv = avg_levels(pg, n=3)
    print('levels(2905, off)', lv)
    check('끈 상태 출력은 원본 그대로 (오른쪽 작음)', lv['srcL'] - lv['srcR'] > 8 and lv['outL'] - lv['outR'] > 8, lv)
    pg.click('#npBalance'); pg.wait_for_timeout(200)
    pg.wait_for_function("() => window.__jm.balance.state().mode === 'L'", timeout=20000)
    st = pg.evaluate('() => window.__jm.balance.state()')
    check('다시 켜면 2905 보정 재개 (mode L)', st['enabled'] is True and st['mode'] == 'L', st)

    # ── 5. 오프라인 캐시(SW Range 206) 상태에서도 보정
    pg.evaluate("() => { window.__jm.S.offline.auto = false; }")
    saved = pg.evaluate("async (id) => { const ok = await window.__jm.saveEpisode(id); return { ok, saved: Array.from(window.__jm.S.offline.saved) }; }", ep['bad2']['id'])
    check('2904 오프라인 저장', saved['ok'] and ep['bad2']['id'] in saved['saved'], saved)
    ctx.set_offline(True)
    pg.reload(wait_until='domcontentloaded')
    pg.wait_for_function('() => window.__jm && window.__jm.loaded', timeout=30000)
    pg.wait_for_timeout(600)
    pg.evaluate("() => { window.__jm.S.offline.auto = false; }")
    pg.evaluate("(id) => { window.__jm.playQueue([id], 0, '오프라인'); }", ep['bad2']['id'])
    pg.wait_for_function("() => !window.__jm.audio.paused && window.__jm.audio.readyState >= 3 && window.__jm.audio.currentTime > 1", timeout=20000)
    pg.wait_for_function("() => window.__jm.balance.state().mode === 'L'", timeout=20000)
    st = pg.evaluate('() => window.__jm.balance.state()')
    lv = avg_levels(pg)
    print('levels(2904 offline cached)', lv)
    check('오프라인 캐시 재생 + 자동 보정 (mode L)', st['mode'] == 'L' and st['ctx'] == 'running', st)
    check('오프라인 캐시 출력 L/R 균형 · 무음 아님', abs(lv['outL'] - lv['outR']) < 1.5 and lv['outL'] > -45, lv)
    # 캐시 음원 Range 206 응답 확인 (SW)
    rng = pg.evaluate("""async (url) => { const r = await fetch(url, { headers: { Range: 'bytes=100-299' } }); const b = await r.arrayBuffer(); return { status: r.status, len: b.byteLength, cr: r.headers.get('content-range'), acao: r.headers.get('access-control-allow-origin') }; }""", ep['bad2']['audio'])
    check('SW 캐시 음원 Range 206 + ACAO', rng['status'] == 206 and rng['len'] == 200 and rng['acao'] == '*', rng)
    ctx.set_offline(False)

    # ── 6. 설정 유지 (새로고침 후)
    pg.reload(wait_until='domcontentloaded')
    pg.wait_for_function('() => window.__jm && window.__jm.loaded', timeout=30000)
    pg.wait_for_timeout(400)
    st = pg.evaluate('() => window.__jm.balance.state()')
    check('새로고침 후에도 양쪽 듣기 설정 유지', st['enabled'] is True, st)
    check('새로고침 직후에는 그래프 없음(재생 전)', st['ctx'] is None, st)

    hard = [e for e in errs if 'net::ERR_INTERNET_DISCONNECTED' not in e and 'Failed to fetch' not in e and '503 (Offline)' not in e]
    check('콘솔 오류 없음', len(hard) == 0, hard[:5])
    b.close()

print('\n================================')
print('PASSED %d · FAILED %d' % (sum(1 for r in results if r[1]), sum(1 for r in results if not r[1])))
sys.exit(0 if all(r[1] for r in results) else 1)
