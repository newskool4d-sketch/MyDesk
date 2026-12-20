# MacBook에서 MyDesk 사용하기

**지금 MyDesk로 Windows 앱을 조작하려면 아이폰이나 아이패드를 Windows PC에 연결하세요.** MacBook에서 작업하면서 옆에 둔 Windows PC를 제어할 수 있습니다. 버튼으로 여는 앱, RAM 사용량, AI 작업창과 잔여량은 모두 그 PC 기준입니다.

**MacBook의 앱을 제어하려면 macOS용 MyDesk가 필요합니다.** 현재 배포본은 Windows x64용으로 빌드(`build.ps1`)하며 WinForms와 WebView2(`Program.cs`)를 사용합니다. Mac에 화면 확장 드라이버를 설치하거나 대시보드(`ui/index.html`)를 Safari에서 열어도 Windows 명령을 전달하는 코드(`ui/dashboard.js`)가 작동하지 않습니다.

## 오늘 사용할 수 있는 구성

| 원하는 일 | 연결과 조작 방법 | 확인할 점 |
| --- | --- | --- |
| MacBook 옆에서 Windows PC 조작 | iPhone 13 Pro Max 또는 iPad Pro 11을 Windows PC에 USB로 연결하고 spacedesk Viewer에서 연결합니다. | Windows에서 **Win + P → 확장**을 선택합니다. 자세한 절차는 [MyDesk 사용 안내](README.md)와 [spacedesk USB 안내](https://manual.spacedesk.net/iOSUSBCableConnection.html)를 참고하세요. |
| iPad에 Mac 앱 표시 | MacBook과 iPad를 USB로 연결하거나 무선으로 [Sidecar](https://support.apple.com/ko-kr/102597)를 사용합니다. | 일반 Mac 앱의 창을 옮겨 화면 크기와 입력 방식을 미리 시험할 수 있습니다. |
| iPhone으로 Mac 앱 조작 | Apple의 [iPhone 미러링](https://support.apple.com/ko-kr/120421)은 Mac에서 잠긴 iPhone을 제어하는 기능입니다. | iPhone 화면을 눌러 Mac에 명령을 보내려면 별도의 터치 입력 경로가 필요합니다. |

### iPad Pro 11로 Mac 화면부터 시험하기

1. **호환성을 확인합니다.** iPad Pro 전 모델이 Sidecar 대상입니다. MacBook Air는 2018년 이후, MacBook과 MacBook Pro는 2016년 이후 모델이 대상이며 최소 운영체제는 macOS Catalina 10.15와 iPadOS 13입니다. 두 기기에서 이중 인증을 쓰는 동일한 Apple 계정으로 로그인합니다. [Apple의 Sidecar 요구 사항](https://support.apple.com/ko-kr/102597)
2. **화면을 연결합니다.** 데이터 전송이 가능한 USB 케이블로 연결하고 iPad에서 해당 Mac을 신뢰합니다. Mac에서 디스플레이 설정을 열어 iPad를 확장 화면으로 선택한 뒤, 일반 앱 창을 iPad 쪽으로 옮겨 봅니다. 무선으로 시험한다면 Wi-Fi, Bluetooth, Handoff를 켜고 Mac의 인터넷 공유와 iPad의 셀룰러 연결 공유를 꺼야 합니다. [Apple의 연결 안내](https://support.apple.com/ko-kr/102597)
3. **입력을 따로 확인합니다.** macOS 27과 iPadOS 27을 모두 충족하면 손가락으로 Mac 창과 메뉴를 조작하는 범위가 넓어집니다. 이전 버전에서는 두 손가락 스크롤 등 일부 제스처만 지원하므로 클릭은 호환 Apple Pencil이나 Mac의 마우스·트랙패드로 시험합니다. [Apple의 Sidecar 입력 안내](https://support.apple.com/ko-kr/102597)

### 두 기기 모두 손가락으로 조작하려면

[spacedesk의 Mac용 드라이버](https://www.spacedesk.net/download/)는 macOS 14.4 이상용 베타입니다. [공통 시스템 요구 사항](https://manual.spacedesk.net/SystemRequirements.html)에는 iPhone·iPad Viewer와 iOS USB 연결이 기재돼 있습니다. 다만 [USB 설정 설명](https://manual.spacedesk.net/iOSUSBCableConnection.html)은 Windows 서비스 확인을 전제로 합니다. 이 자료만으로는 **Mac 베타에서 두 기기의 USB 연결, 터치 전달, 재연결이 모두 동작하는지 확인할 수 없습니다.** 도입을 검토한다면 일반 Mac 앱으로 각 기기의 화면 확장과 터치 위치를 먼저 확인하세요.

## macOS용 MyDesk 개발 제안

아래는 향후 구현 순서입니다. 현재 Mac용 설치 파일은 제공하지 않습니다.

1. **Mac에서 동작하는 첫 화면** — 기존 HTML·CSS와 A/B/C 배치를 재사용하고, [WebKit 메시지 처리](https://developer.apple.com/documentation/webkit/wkscriptmessagehandler)와 [NSWorkspace](https://developer.apple.com/documentation/appkit/nsworkspace)로 지정한 앱 실행과 전환부터 구현합니다. Mac의 CPU·RAM을 직접 읽고, 지원하지 않는 지표는 비워 둡니다.
2. **기기별 연결과 저장** — iPad는 Sidecar를 먼저 시험합니다. iPhone은 Mac용 spacedesk 베타의 입력을 검증한 후 연결 방식을 결정합니다. 대안은 같은 네트워크에서 쌍으로 등록한 기기만 허용하는 Safari 터치 화면입니다. 이 경우 암호화된 연결과 허용 명령 목록을 설계하고, 인증 정보나 원본 작업창을 기본 전송 대상에서 제외합니다. 각 기기의 마지막 배치와 테마는 Mac에 별도로 저장합니다.
3. **AI 상태와 창 미리보기** — Codex·Claude·Antigravity의 Mac용 앱과 CLI에서 실제 조회 가능한 진행 상태, 잔여량, 초기화 시각부터 확인합니다. 제공하지 않는 값은 추정하지 않습니다. Windows 전용 미리보기(`LivePreview.cs`)는 [ScreenCaptureKit](https://developer.apple.com/documentation/screencapturekit)으로 대체하는 방안을 시험합니다.

**권한은 기능별로 요청합니다.** 다른 앱의 UI를 읽거나 제어할 때는 [손쉬운 사용](https://support.apple.com/ko-kr/guide/mac-help/mh43185/mac), 화면 미리보기를 사용할 때는 [화면 및 시스템 오디오 기록](https://support.apple.com/ko-kr/guide/mac-help/mchld6aa7d23/mac)의 허용 범위를 확인합니다. 사용자가 거절해도 해당 기능만 비활성화하고 기본 화면은 유지하는 방향으로 설계합니다.

## Mac 실기기 검증 목록

- [ ] MacBook 모델·칩·macOS 버전과 각 모바일 기기의 OS 버전을 확인합니다.
- [ ] iPad에서 확장 화면과 손가락 입력을 각각 시험하고 Apple Pencil·트랙패드 동작과 구분합니다.
- [ ] iPhone에서 USB와 무선을 각각 시험합니다. 세로·가로 전환 후 네 모서리의 버튼과 음량 슬라이더가 손가락 위치에 맞게 반응하는지 확인합니다.
- [ ] Mac용 앱을 구현한 뒤에는 기기를 번갈아 연결하고 절전 복귀 후에도 배치와 테마가 서로 섞이지 않는지 확인합니다.
- [ ] Mac 앱 실행, AI별 잔여량과 갱신 시각, 권한을 거절했을 때의 동작을 확인합니다.

2026년 12월 20일 기준으로 Windows 소스와 공식 자료를 대조했습니다. MacBook의 모델과 운영체제는 확인 전이며, macOS에서 설치·실행·USB 연결은 시험하지 않았습니다.
