# 벡터 퍼텐셜 시각화 (VectViolence)

설계서는 [DESIGN.md](DESIGN.md). 구현 작업 전에 먼저 읽는다. 무엇이 완료·예정·계획 밖·버그인지는 [STATUS.md](STATUS.md).

## 실행

빌드 단계가 없는 정적 페이지다. 모듈과 웹 워커 때문에 `file://`로 직접 열면 동작하지 않으니 폴더에서 정적 서버를 띄운다.

```
python3 -m http.server 8000     # 또는 npm run serve
```

브라우저에서 `http://localhost:8000`.

## 테스트

```
npm test
```

## 파일

| 파일 | 역할 |
|---|---|
| `index.html`, `style.css` | 화면 틀, 오른쪽 접이식 패널 |
| `app.js` | three.js 장면, 단면 평면, 화살표·색, 조작과 단축키 |
| `worker.js` | 단면 격자 위 A, B 계산 (웹 워커 여러 개가 행을 나눠 맡음) |
| `physics.js` | 직선 조각의 A, B 닫힌 식 (설계서 3절) |
| `contour.js` | 단면 격자 위 A_n 등고선 (마칭 스퀘어, M4b) |
| `charge.js` | 시험 전하 보리스 궤적, 도선까지 거리 (M8) |
| `fieldlines.js` | 공간 보기 유선·흩뿌린 점 |
| `presets.js` | 프리셋 도선 형상과 기본 단면·레이어. 솔레노이드는 기본이 무한장(해석해), 옵션으로 유한(고리 20개) |
| `sw.js` | 서비스 워커 (아래 캐시) |
| `vendor/three.min.js` | three.js에서 app.js가 쓰는 것과 OrbitControls만 묶은 파일. `tools/build-vendor.sh`로 다시 만든다 |

## 캐시 (라즈베리파이 서버 부하 줄이기)

- 서비스 워커가 첫 접속 때 앱 파일 전부(약 650KB, gzip이면 약 170KB)를 기기에 받아 둔다. 그 뒤로는 오프라인에서도 열리고, 서버는 재방문 때 `sw.js` 하나가 바뀌었는지만 확인한다.
- 앱 파일을 고치면 **반드시 `npm run stamp`**. `sw.js`의 VERSION이 파일 내용 해시로 바뀌고, 이미 접속한 폰은 다음 방문 때 새 파일을 한 번에 받는다. 잊으면 `npm test`가 실패한다.
- 서비스 워커는 **https 또는 localhost**에서만 동작한다. 파이를 http로만 내보내면 브라우저 HTTP 캐시에만 기대게 된다(배포 단계 M9에서 https를 붙이는 게 좋다).
- 서버 설정 권장: `sw.js`와 `index.html`은 `Cache-Control: no-cache`, 나머지는 짧은 max-age + ETag. gzip(또는 br) 압축을 켠다.

## 단축키

`1`–`5` 프리셋(5 = 샌드박스) · `R` 처음 시점 · `P` 발표 보기 · `Q` 패널 접기 · `S` 공간/단면 · `O` 단면 겹쳐 보기 · `B` 자기력선 · `Space` 보기/편집 · `C` 쿨롱 게이지 · `U` 붓질 하나 지우기 · `L` 등고선 · `H` 값 읽기 · `Enter` 재생/정지 · `K` 척도 고정 · `I` 전류 애니메이션 · `Z`/`X`/`Y` 단면 xy/yz/zx

폰(폭 700px 이하)은 오른쪽 아래 "☰ 조작"으로 아래 서랍을 엽니다. 한 손가락 회전(편집 상태에서는 도구), 두 손가락 확대·이동, 길게 누르기 = 값 읽기.

## 배포 (GitHub Pages가 주, 라즈베리파이는 선택)

`.github/workflows/pages.yml`이 `main`에 올라올 때마다(또는 Actions 탭 "Pages 백업"에서 수동 실행) 테스트를 돌리고 앱 파일만 Pages에 올린다.
처음 한 번만 저장소 **Settings → Pages → Source를 "GitHub Actions"**로 바꾼다. 주소는 `https://potato03kth.github.io/VectViolence/` (https라서 서비스 워커 캐시도 동작한다).
학생 접속 QR은 앱 카메라 칸의 "QR (학생 접속)" 버튼(`qr.svg`), 인쇄용은 `docs/qr.png`. 시연 노트북은 현장 네트워크에 기대지 않도록 로컬로 띄운다(위 "실행").
