#!/usr/bin/env python3
"""즉문즉설 PWA E2E (Playwright, local server). Usage: python3 tests/e2e.py [base_url]"""
import functools, http.server, socketserver, threading, os, sys, json, time
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(os.path.dirname(HERE), 'app') if os.path.isdir(os.path.join(os.path.dirname(HERE), 'app')) else os.path.dirname(HERE)
BASE = sys.argv[1] if len(sys.argv) > 1 else None
if not BASE:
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
    pg.wait_for_timeout(600)

    # ── 1. catalog load
    total = pg.evaluate('() => window.__jm.S.total')
    check('catalog total 2734', total == 2734, total)
    check('10 categories', pg.locator('#homeCatGrid .cat-card').count() == 10)
    cnts = pg.evaluate('() => window.__jm.S.catList.map(c=>c.count)')
    check('balanced category counts (min>=140, max<=380)', min(cnts) >= 140 and max(cnts) <= 380, cnts)
    check('category counts sum to total', sum(cnts) == 2734, sum(cnts))
    check('home rows chunked to 40', pg.locator('#homeList .ep-row').count() == 40, pg.locator('#homeList .ep-row').count())
    check('hero latest episode', '친구들처럼' in pg.locator('.hero h1').inner_text(), pg.locator('.hero h1').inner_text())
    check('episode row shows category badge', pg.locator('#homeList .ep-row .cat-badge').count() >= 40)

    # scroll lazy load
    pg.evaluate('window.scrollTo(0, document.body.scrollHeight)')
    pg.wait_for_function('() => document.querySelectorAll("#homeList .ep-row").length > 40', timeout=5000)
    check('intersection lazy load appends more rows', pg.locator('#homeList .ep-row').count() > 40, pg.locator('#homeList .ep-row').count())

    # ── 2. search
    pg.evaluate('window.scrollTo(0, 0)')
    pg.fill('#searchInput', '불안')
    pg.wait_for_timeout(500)
    check('search 불안 returns results', pg.locator('#searchList .ep-row').count() > 0, pg.locator('#searchTitle').inner_text())
    n_bul = pg.evaluate('() => window.__jm.S.searchBase.length')
    check('search 불안 count > 100', n_bul > 100, n_bul)
    pg.fill('#searchInput', '2905')
    pg.wait_for_timeout(450)
    first = pg.locator('#searchList .ep-row .ep-title').first.inner_text()
    check('search by episode number 2905', '친구들처럼' in first, first)
    pg.fill('#searchInput', '취업 대학생')
    pg.wait_for_timeout(450)
    check('multi-token search', pg.evaluate('() => window.__jm.S.searchBase.length') > 0, pg.locator('#searchTitle').inner_text())
    pg.fill('#searchInput', '없는단어zzz')
    pg.wait_for_timeout(450)
    check('empty search state', pg.is_visible('#searchEmpty'))
    pg.click('#searchClear')
    pg.wait_for_timeout(400)
    check('clear search restores home', pg.is_visible('#homeDefault') and not pg.is_visible('#searchResults'))

    # ── 3. sort
    pg.click('#homeSort [data-sort="num"]'); pg.wait_for_timeout(400)
    check('sort 회차순 first row = 2905', '친구들처럼' in pg.locator('#homeList .ep-row .ep-title').first.inner_text())
    pg.click('#homeSort [data-sort="short"]'); pg.wait_for_timeout(400)
    durs = pg.evaluate('() => Array.from(document.querySelectorAll("#homeList .ep-row")).slice(0,10).map(r=>r.dataset.epRow).map(id=>window.__jm.S.byId.get(id).dur)')
    check('sort 짧은순 ascending', durs == sorted(durs), durs[:5])
    pg.click('#homeSort [data-sort="new"]'); pg.wait_for_timeout(400)

    # ── 4. category detail + 전체 재생
    pg.click('.nav-btn[data-tab="cats"]'); pg.wait_for_timeout(450)
    check('cats tab lists 10 rows', pg.locator('#catList .cat-row').count() == 10)
    check('topic cloud chips >= 20', pg.locator('#topicCloud .topic-chip').count() >= 20, pg.locator('#topicCloud .topic-chip').count())
    pg.click('#catList [data-cat-open="mind"]'); pg.wait_for_timeout(500)
    check('collection view active', pg.locator('#view-collection').get_attribute('class').find('is-active') >= 0)
    check('collection hero has 전체 재생', '전체 재생' in pg.locator('#colHero [data-col-play]').inner_text())
    check('collection rows show 주제 badge', pg.locator('#colList .ep-row .cat-badge').first.inner_text().strip() == '마음')
    # topic navigation
    pg.click('#colBack'); pg.wait_for_timeout(350)
    pg.click('#catList [data-cat-open="career"]'); pg.wait_for_timeout(500)
    career_ids = pg.evaluate('() => window.__jm.S.colBase.slice()')
    check('career collection count = 222', len(career_ids) == 222, len(career_ids))
    pg.click('#colHero [data-col-play]'); pg.wait_for_timeout(2500)
    st = pg.evaluate('() => ({id: window.__jm.S.player.id, qi: window.__jm.S.player.qi, qlen: window.__jm.S.player.queue.length, label: window.__jm.S.player.qlabel, paused: window.__jm.audio.paused, ct: window.__jm.audio.currentTime, dur: window.__jm.audio.duration, rs: window.__jm.audio.readyState, src: window.__jm.audio.currentSrc})')
    check('전체 재생 sets exclusive queue = category', st['qlen'] == 222 and st['qi'] == 0 and '진로' in st['label'], st['label'])
    check('official Libsyn audio streams & progresses', (not st['paused']) and st['ct'] > 0.5 and st['rs'] >= 2 and 'traffic.libsyn.com' in st['src'], st)
    check('first career ep = 2905', st['id'] == career_ids[0])

    # ── 5. player screen
    pg.click('.nav-btn[data-tab="player"]'); pg.wait_for_timeout(900)
    check('player title + cat badge', '친구들처럼' in pg.locator('#npTitle').inner_text() and '진로' in pg.locator('#npCat').inner_text())
    check('mini player hidden on player tab', not pg.is_visible('#mini'))
    pg.evaluate('() => { window.__jm.audio.currentTime = 100; }'); pg.wait_for_timeout(500)
    t0 = pg.evaluate('() => window.__jm.audio.currentTime')
    pg.click('#npFwd30'); pg.wait_for_timeout(300)
    t1 = pg.evaluate('() => window.__jm.audio.currentTime')
    check('+30s skip', 128 <= t1 - 100 <= 133 or t1 >= 129.5, (t0, t1))
    pg.click('#npBack15'); pg.wait_for_timeout(300)
    t2 = pg.evaluate('() => window.__jm.audio.currentTime')
    check('-15s skip', 13 <= t1 - t2 <= 17, (t1, t2))

    # speed sheet
    pg.click('#npSpeed'); pg.wait_for_timeout(350)
    check('speed sheet opens', pg.is_visible('#sheetSpeed') and pg.locator('#speedList [data-speed]').count() == 5)
    pg.click('#speedList [data-speed="0.8"]'); pg.wait_for_timeout(300)
    check('speed 0.8x applied', abs(pg.evaluate('() => window.__jm.audio.playbackRate') - 0.8) < 1e-6 and '0.8' in pg.locator('#npSpeedLabel').inner_text(), pg.locator('#npSpeedLabel').inner_text())
    pg.click('#npSpeed'); pg.wait_for_timeout(300)
    pg.click('#speedList [data-speed="1.5"]'); pg.wait_for_timeout(300)
    check('speed 1.5x applied', abs(pg.evaluate('() => window.__jm.audio.playbackRate') - 1.5) < 1e-6)
    pg.click('#npSpeed'); pg.wait_for_timeout(300)
    pg.click('#speedList [data-speed="1"]'); pg.wait_for_timeout(300)
    check('speed back 1.0x', abs(pg.evaluate('() => window.__jm.audio.playbackRate') - 1) < 1e-6, pg.locator('#npSpeedLabel').inner_text())

    # next / prev
    pg.click('#npNext'); pg.wait_for_timeout(2200)
    st2 = pg.evaluate('() => ({qi: window.__jm.S.player.qi, id: window.__jm.S.player.id, paused: window.__jm.audio.paused, ct: window.__jm.audio.currentTime})')
    check('next goes to queue index 1', st2['qi'] == 1 and st2['id'] == career_ids[1] and not st2['paused'], st2)
    pg.click('#npPrev'); pg.wait_for_timeout(2000)
    check('prev back to index 0', pg.evaluate('() => window.__jm.S.player.qi') == 0)

    # media session
    ms = pg.evaluate('() => { const m = navigator.mediaSession.metadata; return m ? {title:m.title, artist:m.artist, album:m.album, art:m.artwork.map(a=>a.src), state:navigator.mediaSession.playbackState} : null; }')
    check('MediaSession metadata set', ms and '친구들처럼' in ms['title'] and ms['artist'] == '법륜스님의 즉문즉설' and 'libsyn' in ms['art'][0] and ms['state'] == 'playing', ms)

    # like + playlist via action sheet
    pg.click('#npLike'); pg.wait_for_timeout(300)
    check('like toggled on', pg.evaluate('() => window.__jm.S.likes.has(window.__jm.S.player.id)') and pg.locator('#npLike').get_attribute('class').find('is-on') >= 0)

    # ── 6. resume persistence: save position, reload, restore & continue
    pg.evaluate('() => { window.__jm.audio.currentTime = 42; }'); pg.wait_for_timeout(300)
    pg.click('#npPlay'); pg.wait_for_timeout(300)  # pause -> saves progress
    saved_p = pg.evaluate('() => { const id = window.__jm.S.player.id; return window.__jm.S.progress[id]; }')
    check('progress saved on pause', saved_p and abs(saved_p['p'] - 42) <= 3, saved_p)
    pg.reload(wait_until='domcontentloaded')
    pg.wait_for_function('() => window.__jm && window.__jm.loaded', timeout=30000)
    pg.wait_for_timeout(700)
    restored = pg.evaluate('() => ({id: window.__jm.S.player.id, paused: window.__jm.audio.paused, speed: window.__jm.S.player.speed, likes: Array.from(window.__jm.S.likes)})')
    check('reload restores last episode paused', restored['id'] == career_ids[0] and restored['paused'], restored)
    pg.click('.nav-btn[data-tab="player"]'); pg.wait_for_timeout(500)
    pg.click('#npPlay')
    pg.wait_for_function('() => window.__jm.audio.currentTime >= 40 && !window.__jm.audio.paused', timeout=15000)
    ct_after = pg.evaluate('() => window.__jm.audio.currentTime')
    check('resume continues from saved position (~42s)', 39 <= ct_after <= 60, ct_after)

    # ── 7. playlist create / exclusive playback / reorder / rename
    pg.click('.nav-btn[data-tab="home"]'); pg.wait_for_timeout(400)
    pg.locator('#homeList .ep-row [data-more]').nth(0).click(); pg.wait_for_timeout(350)
    check('actions sheet opens', pg.is_visible('#sheetActions'))
    pg.click('#actList [data-act="playlist"]'); pg.wait_for_timeout(350)
    check('playlist sheet opens with new option', pg.is_visible('#sheetPlaylist') and pg.locator('#plSheetList [data-pl-new]').count() == 1)
    pg.click('#plSheetList [data-pl-new]'); pg.wait_for_timeout(350)
    pg.fill('#nameInput', '출근길 마음')
    pg.click('#nameSubmit'); pg.wait_for_timeout(450)
    pls = pg.evaluate('() => window.__jm.S.playlists')
    check('playlist created with 1 episode', len(pls) == 1 and pls[0]['name'] == '출근길 마음' and len(pls[0]['ids']) == 1, pls)
    pid = pls[0]['id']
    ep_a = pls[0]['ids'][0]
    # add second ep via action sheet
    pg.locator('#homeList .ep-row [data-more]').nth(1).click(); pg.wait_for_timeout(300)
    pg.click('#actList [data-act="playlist"]'); pg.wait_for_timeout(300)
    pg.click('#plSheetList [data-pl-toggle="' + pid + '"]'); pg.wait_for_timeout(350)
    pls = pg.evaluate('() => window.__jm.S.playlists')
    check('second episode added to playlist', len(pls[0]['ids']) == 2, pls[0]['ids'])
    ep_b = pls[0]['ids'][1]
    pg.click('#sheetPlaylist [data-close-sheet]'); pg.wait_for_timeout(250)

    pg.click('.nav-btn[data-tab="lib"]'); pg.wait_for_timeout(400)
    check('lib like pane shows liked rows', pg.locator('#likeList .ep-row').count() >= 1)
    pg.click('#libSeg [data-seg="lists"]'); pg.wait_for_timeout(400)
    check('playlist card shown', pg.locator('#listsWrap .pl-card').count() == 1)
    pg.click('#listsWrap [data-pl-open="' + pid + '"]'); pg.wait_for_timeout(400)
    check('playlist detail rows = 2', pg.locator('#plList .ep-row').count() == 2)
    # reorder: move ep_a down
    pg.click('#plList [data-pl-down="' + ep_a + '"]'); pg.wait_for_timeout(350)
    pls = pg.evaluate('() => window.__jm.S.playlists')
    check('reorder moves item down', pls[0]['ids'] == [ep_b, ep_a], pls[0]['ids'])
    pg.click('#plList [data-pl-up="' + ep_a + '"]'); pg.wait_for_timeout(350)
    pls = pg.evaluate('() => window.__jm.S.playlists')
    check('reorder moves item up', pls[0]['ids'] == [ep_a, ep_b], pls[0]['ids'])
    # exclusive playback from playlist
    pg.click('#playlistDetail [data-pl-play]'); pg.wait_for_timeout(2200)
    stp = pg.evaluate('() => ({q: window.__jm.S.player.queue.slice(), qi: window.__jm.S.player.qi, label: window.__jm.S.player.qlabel, id: window.__jm.S.player.id, paused: window.__jm.audio.paused})')
    check('playlist 전체 재생 exclusive queue', stp['q'] == [ep_a, ep_b] and stp['qi'] == 0 and '출근길 마음' in stp['label'] and not stp['paused'], stp)
    # rename
    pg.click('#playlistDetail [data-pl-rename="' + pid + '"]'); pg.wait_for_timeout(300)
    pg.fill('#nameInput', '아침 모음')
    pg.click('#nameSubmit'); pg.wait_for_timeout(350)
    check('playlist renamed', pg.evaluate('() => window.__jm.S.playlists[0].name') == '아침 모음')
    # remove one
    pg.click('#plList [data-pl-remove="' + ep_b + '"]'); pg.wait_for_timeout(350)
    check('remove episode from playlist', pg.evaluate('() => window.__jm.S.playlists[0].ids') == [ep_a])
    pg.click('#playlistDetail [data-pl-close]'); pg.wait_for_timeout(300)

    # ── 8. sleep timer
    pg.click('.nav-btn[data-tab="player"]'); pg.wait_for_timeout(400)
    pg.click('#npTimer'); pg.wait_for_timeout(350)
    check('timer sheet opens', pg.is_visible('#sheetTimer'))
    pg.click('#timerList [data-timer="15"]'); pg.wait_for_timeout(400)
    sl = pg.evaluate('() => ({mode: window.__jm.S.sleep.mode, endsAt: window.__jm.S.sleep.endsAt, now: Date.now()})')
    check('sleep timer 15 min set', sl['mode'] == 'min' and 14*60000 <= sl['endsAt'] - sl['now'] <= 15*60000 + 500, sl)
    check('timer chip shows countdown', ':' in pg.locator('#npTimerLabel').inner_text(), pg.locator('#npTimerLabel').inner_text())
    pg.click('#npTimer'); pg.wait_for_timeout(300)
    pg.click('#timerList [data-timer="episode"]'); pg.wait_for_timeout(350)
    check('sleep timer 회차 끝까지', pg.evaluate('() => window.__jm.S.sleep.mode') == 'episode')
    # fade test: set a 10s timer by lowering endsAt then watch volume drop & pause
    pg.evaluate('() => { const s = window.__jm.S.sleep; clearInterval(s.interval); s.mode = "min"; s.endsAt = Date.now() + 1500; s.interval = setInterval(() => {}, 9999); }')
    # use real API to run tick: re-set via setSleep(1) would be 1 min; instead invoke via exposed setSleep? Use 30-min then shrink:
    pg.evaluate('() => { window.__jm.setSleep(30); }'); pg.wait_for_timeout(200)
    pg.evaluate('() => { window.__jm.S.sleep.endsAt = Date.now() + 1200; }')
    pg.wait_for_function('() => window.__jm.S.sleep.mode === null && window.__jm.audio.paused', timeout=6000)
    check('sleep timer fires, pauses & restores volume', pg.evaluate('() => window.__jm.audio.paused && window.__jm.audio.volume === 1'))

    # ── 9. theme toggle + persistence
    pg.click('#btnTheme'); pg.wait_for_timeout(350)
    check('theme to sepia', pg.evaluate('() => document.documentElement.dataset.theme') == 'sepia')
    pg.reload(wait_until='domcontentloaded')
    pg.wait_for_function('() => window.__jm && window.__jm.loaded', timeout=30000)
    pg.wait_for_timeout(400)
    check('theme persisted after reload', pg.evaluate('() => document.documentElement.dataset.theme') == 'sepia')
    pg.click('#btnTheme'); pg.wait_for_timeout(250)

    # ── 10. offline save (real single episode) + bulk manager + offline playback
    small = pg.evaluate('() => { const e = window.__jm.S.eps.find(x => x.id === "809da8bca4"); return {id:e.id, size:e.size}; }')
    pg.evaluate('() => window.__jm.loadEpisode("809da8bca4", {autoplay:false})')
    pg.wait_for_timeout(400)
    pg.evaluate('() => { window.__jm.S.offline.auto = false; }')  # manual save for deterministic test
    pg.click('.nav-btn[data-tab="player"]'); pg.wait_for_timeout(400)
    pg.click('#npOffline')
    pg.wait_for_function('() => window.__jm.S.offline.saved.has("809da8bca4")', timeout=60000)
    off = pg.evaluate('() => ({saved: Array.from(window.__jm.S.offline.saved), bytes: window.__jm.S.offline.bytes})')
    check('single episode saved to Cache Storage', '809da8bca4' in off['saved'] and off['bytes'] >= small['size'] * 0.95, off)
    cache_info = pg.evaluate('''async () => { const c = await caches.open("jm-audio-v1"); const ks = await c.keys(); const r = await c.match(ks[0].url); const b = await r.blob(); return {n: ks.length, url: ks[0].url, type: r.headers.get("content-type"), size: b.size, range: r.headers.get("accept-ranges")}; }''')
    check('cache entry is audio/mpeg with Accept-Ranges', cache_info['type'] == 'audio/mpeg' and cache_info['size'] > 500000 and cache_info['range'] == 'bytes' and 'traffic.libsyn.com' in cache_info['url'], cache_info)

    # offline UI
    pg.click('.nav-btn[data-tab="lib"]'); pg.wait_for_timeout(350)
    pg.click('#libSeg [data-seg="offline"]'); pg.wait_for_timeout(500)
    saved_n = pg.evaluate('() => window.__jm.S.offline.saved.size')
    check('offline pane lists saved episodes', pg.locator('#offlineList .ep-row').count() == min(saved_n, 40) and saved_n >= 1, (saved_n, pg.locator('#offlineList .ep-row').count()))
    check('offline card shows usage', '오프라인 저장된 회차' in pg.locator('#offlineCard').inner_text())

    # bulk save via API for 2 tiny eps (notice eps) then cancel/resume checks
    pg.evaluate('() => window.__jm.startBulk(["1d3fb35419", "dcb5136074"], "테스트 일괄")'); pg.wait_for_timeout(600)
    check('bulk pill visible in offline pane', pg.locator('#dlPill').count() == 1 or pg.evaluate('() => !window.__jm.S.offline.bulk'))
    pg.wait_for_function('() => !window.__jm.S.offline.bulk && window.__jm.S.offline.saved.has("dcb5136074")', timeout=60000)
    check('bulk save completes 2 tiny eps', pg.evaluate('() => ["1d3fb35419","dcb5136074"].every(id => window.__jm.S.offline.saved.has(id))'), pg.evaluate('() => window.__jm.S.offline.saved.size'))
    check('bulk finish toast/notif clean', pg.evaluate('() => window.__jm.S.offline.bulk === null'))

    # SW ready + control, then go offline and verify
    pg.evaluate('async () => { await navigator.serviceWorker.ready; }')
    check('service worker active', pg.evaluate('async () => { const r = await navigator.serviceWorker.ready; return !!r.active; }'))
    pg.reload(wait_until='domcontentloaded')
    pg.wait_for_function('() => window.__jm && window.__jm.loaded', timeout=30000)
    pg.wait_for_timeout(800)
    check('page controlled by SW after reload', pg.evaluate('() => !!navigator.serviceWorker.controller'))

    ctx.set_offline(True)
    pg.reload(wait_until='domcontentloaded')
    pg.wait_for_function('() => window.__jm && window.__jm.loaded', timeout=30000)
    pg.wait_for_timeout(600)
    check('offline reload: shell + catalog render', pg.locator('#homeCatGrid .cat-card').count() == 10 and pg.evaluate('() => window.__jm.S.total') == 2734)
    # play the saved episode offline
    pg.evaluate('() => window.__jm.loadEpisode("809da8bca4", {autoplay:true})')
    pg.wait_for_function('() => !window.__jm.audio.paused && window.__jm.audio.currentTime > 0.5 && window.__jm.audio.readyState >= 2', timeout=20000)
    offst = pg.evaluate('() => ({t: window.__jm.audio.currentTime, dur: window.__jm.audio.duration, rs: window.__jm.audio.readyState, src: window.__jm.audio.currentSrc})')
    check('saved episode plays offline (from SW cache)', offst['t'] > 0.5 and offst['dur'] > 20, offst)
    # seeking offline (Range 206 through SW)
    pg.evaluate('() => { window.__jm.audio.currentTime = 15; }'); pg.wait_for_timeout(700)
    seekst = pg.evaluate('() => ({t: window.__jm.audio.currentTime, rs: window.__jm.audio.readyState, paused: window.__jm.audio.paused})')
    check('offline seek works (Range served from cache)', 14 <= seekst['t'] <= 17 and seekst['rs'] >= 2, seekst)
    # offline: unsaved episode fails gracefully
    unsaved_id = pg.evaluate('() => window.__jm.S.eps.find(e => !window.__jm.S.offline.saved.has(e.id)).id')
    pg.evaluate('(id) => { window.__jm.audio.pause(); window.__jm.loadEpisode(id, {autoplay:true}); }', unsaved_id)
    pg.wait_for_timeout(2500)
    check('unsaved episode offline shows error toast', pg.is_visible('#toast') and ('인터넷' in pg.locator('#toast').inner_text() or '불러오지' in pg.locator('#toast').inner_text()), pg.locator('#toast').inner_text())
    ctx.set_offline(False)
    pg.wait_for_timeout(300)

    # ── 11. delete saved + clear
    pg.click('.nav-btn[data-tab="lib"]'); pg.wait_for_timeout(300)
    if not pg.locator('#pane-offline').is_visible():
        pg.click('#libSeg [data-seg="offline"]'); pg.wait_for_timeout(450)
    pg.click('#offlineActions [data-off-clear]'); pg.wait_for_timeout(350)
    check('clear confirm sheet appears', pg.is_visible('#sheetConfirm'))
    pg.click('#confirmOk'); pg.wait_for_timeout(700)
    check('all offline audio cleared', pg.evaluate('async () => { const c = await caches.open("jm-audio-v1"); const k = await c.keys(); return k.length === 0 && window.__jm.S.offline.saved.size === 0; }'))

    # ── 12. playlists persist & delete
    pg.click('#libSeg [data-seg="lists"]'); pg.wait_for_timeout(350)
    pg.click('#listsWrap [data-pl-open]'); pg.wait_for_timeout(350)
    pg.click('#playlistDetail [data-pl-delete]'); pg.wait_for_timeout(350)
    pg.click('#confirmOk'); pg.wait_for_timeout(400)
    check('playlist deleted', pg.evaluate('() => window.__jm.S.playlists.length') == 0)

    pg.wait_for_timeout(500)
    other_errs = [e for e in errs if '503 (Offline)' not in e]
    check('zero console errors (excluding intentional offline 503)', len(other_errs) == 0, other_errs[:6])
    print('info: expected offline 503 console entries during offline-unsaved test:', len(errs) - len(other_errs))
    b.close()

print('\nSUMMARY: %d/%d passed, console errors: %d' % (sum(1 for r in results if r[1]), len(results), len(errs)))
