# 즉문즉설 — 법륜스님의 즉문즉설 공식 팟캐스트 PWA

정토회(JUNGTO)의 공식 팟캐스트 **법륜스님의 즉문즉설**(전체 2,734회)을 주제별 카테고리로 골라 듣는 PWA입니다.
Classic Hall · ClearDay 계열의 저자극 다크(기본) + 세피아 테마, 순수 HTML/CSS/JS(빌드 없음), GitHub Pages 배포.

- 라이브: <https://gukiya123-ship-it.github.io/jeukmun/>
- 음원: 정토회 공식 Libsyn RSS `https://rss.libsyn.com/shows/34389/destinations/81802.xml`의 enclosure URL을 그대로 스트리밍합니다. **음원 파일을 복제·재배포하지 않습니다.**

## 기능

- **홈** — 최신 회차 히어로, 검색(제목·회차번호·해시태그·설명·카테고리), 정렬(최신순/회차순/짧은순), 10개 카테고리 카드, 이어 듣기, 청크 지연 렌더링(40개씩)으로 2,734회 목록도 부드럽게 스크롤
- **카테고리** — 모든 회차를 제목·해시태그·설명으로 분류한 10개 최상위 카테고리(각 카드: 아이콘·색·이름·부제·회차 수·`전체 재생`) + 세부 주제 24개
  - 마음·불안·자존감 347 · 인간관계·소통 279 · 진로·취업·미래 222 · 직장·돈·사업 239 · 연애·결혼·부부 338 · 가족·부모·자녀 340 · 공부·습관·집중 218 · 건강·질병·죽음 233 · 삶·수행·사회 376 · 모아듣기·강연 142
- **재생** — 공식 커버 아트, 진행 바(드래그 탐색), `-15초` / `+30초`, 배속(0.8/1/1.25/1.5/2×), 수면 타이머(15/30/60분·회차 끝까지, 8초 페이드아웃), 반복(끔/전체/한 회), 좋아요, 모음집 담기, 오프라인 저장, 재생 목록 시트
- **한쪽만 나오는 회차 자동 보정 (`양쪽 듣기`)** — 일부 회차(예: 2026-12 제2897~2905회)는 원본 MP3의 오른쪽 채널이 −25 dB가량 눌려 있어 이어폰에서 왼쪽만 들립니다. 재생 중 Web Audio(`ChannelSplitterNode`)로 채널별 레벨을 재서 한쪽이 6 dB 이상 작으면 더 큰 채널을 좌우 양쪽에 똑같이 보내고, 균형이 돌아오면 원래 스테레오로 되돌립니다. 재생 화면의 `양쪽 듣기` 칩으로 끄고 켤 수 있고(기본 켜짐), 보정 중에는 칩에 점이 표시됩니다. `crossOrigin="anonymous"`(Libsyn `ACAO:*`)로 동작하며 오프라인 캐시 재생에서도 같습니다.
- **이어 듣기** — 회차별 재생 위치를 `localStorage`에 자동 저장, 다시 재생하면 멈춘 지점부터 이어서(완청 표시)
- **보관함** — 좋아요 · 이어 듣기 · 나만의 모음집(생성/이름 변경/삭제/순서 변경/빼기, 전용 재생 목록으로 배타적 재생) · 오프라인 저장 관리
- **백그라운드 재생 · 잠금화면** — 순수 `HTMLAudioElement` 재생 + `MediaSession` 메타데이터/핸들러(play, pause, seekbackward 15s, seekforward 30s, previoustrack, nexttrack, seekto)로 잠금 화면·알림 카드 제어
- **오프라인** — 앱 셸(HTML/CSS/JS/카탈로그/폰트/아이콘)은 Service Worker가 캐시, 회차 음원은 사용자가 저장한 것만 전용 Cache Storage(`jm-audio-v1`)에 보관하고 Range 요청(206)에도 응답해 오프라인 탐색을 지원
  - 회차별 `오프라인 저장`, 카테고리·모음집 `오프라인 일괄 저장`(필요 용량 안내 후 시작, 일시정지/계속/취소), 재생한 회차 자동 저장(기본 켜짐, 최대 2GB, 보관함에서 끄기/비우기 가능)
  - 전체 2,734회 용량은 약 46.5GB이므로 첫 설치 때 몰래 전부 받지 않습니다.

## 데이터 파이프라인

`scripts/build_catalog.py`가 공식 RSS를 파싱해 `episodes.json`을 만듭니다.

- 메타데이터·공식 오디오 URL만 저장 (음원 파일 없음)
- 회차 번호/제목 정리(‘제2905회’, ‘재2556회’, 번호 없는 옛 제목은 설명 첫 문장을 질문 제목으로 사용)
- 해시태그 정제(색상 코드 `ffffff;` 등 노이즈 제거), 요약문 생성
- 카테고리 분류: 카테고리별 키워드 가중치(제목 1.6 · 해시태그 1.4 · 본문 0.55) + 균형 보정 계수, 월별 모아듣기·강연·공지는 별도 `모아듣기·강연` 카테고리
- `.github/workflows/refresh-feed.yml`이 매일 05:30(KST) RSS를 다시 받아 `episodes.json`이 바뀌면 자동 커밋

```bash
curl -fsSL -o rss.xml "https://rss.libsyn.com/shows/34389/destinations/81802.xml"
python3 scripts/build_catalog.py rss.xml episodes.json
```

## 로컬 확인

```bash
cd app   # (repo root)
python3 -m http.server 8080
# http://localhost:8080
```

## 테스트

`tests/e2e.py` — Playwright E2E: 카탈로그 로드(2,734회), 검색, 카테고리 필터/전체 재생, 실제 공식 음원 스트리밍 재생·진행, -15/+30초, 배속, 이어 듣기 저장, 모음집 생성·배타 재생, 수면 타이머, MediaSession 메타데이터/핸들러, 테마 전환, 오프라인 저장·재생, 오프라인 셸 리로드, 콘솔 오류 0건 확인.

## 저작권 · 출처

- 팟캐스트 「법륜스님의 즉문즉설」 © 정토회(JUNGTO) · 저작권법에 의해 보호를 받는 저작물이므로 무단전재와 복제를 금합니다.
- 공식 링크: <https://www.jungto.org> · YouTube <https://www.youtube.com/@법륜스님의희망세상만들기> · <https://www.youtube.com/c/JungtoOrg>
- 공식 RSS: <https://rss.libsyn.com/shows/34389/destinations/81802.xml>
- 앱 코드: MIT (폰트 Pretendard · Gowun Batang: SIL Open Font License 1.1)
