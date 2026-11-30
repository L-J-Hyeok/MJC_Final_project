# 기기로움 뉴스 연결 점검표

2026-11-30 로컬 공개 카탈로그와 뉴스 API를 조회하고 프런트에 포함된 편집 기사와 합쳤다. 기기 상세에서 쓰는 제품군·모델 ID 매칭과 원문 날짜 정렬 규칙을 그대로 적용했다.

- 공개 기사 114편 중 61편을 추가했고, 신규 기사 19편에 사진과 이용 조건을 연결했다.
- 공개 모델 183개 중 160개 상세에 관련 뉴스가 표시된다. 미연결 모델은 109개에서 23개로 줄었다.
- 신규로 연결한 모델 86개의 상세 주소를 검증했다. 색상·용량 옵션은 모델 집계에서 합산했다.

| 제품군 | 공개 모델 | 작업 전 미연결 | 작업 후 미연결 | 신규 연결 |
| --- | ---: | ---: | ---: | ---: |
| 스마트폰 | 44 | 18 | 1 | 17 |
| 태블릿 | 31 | 17 | 5 | 12 |
| 노트북 | 49 | 40 | 13 | 27 |
| 스마트워치 | 15 | 11 | 0 | 11 |
| 이어폰 | 30 | 17 | 3 | 14 |
| 스피커 | 14 | 6 | 1 | 5 |
| 전체 | 183 | 109 | 23 | 86 |

## 연결된 기사가 없는 제품

| 제품군 | 모델 | 모델 ID |
| --- | --- | --- |
| 스마트폰 | [Galaxy Z Flip7 FE](http://localhost:8080/products/smartphone/90000131?variant=90001445) | 90000131 |
| 태블릿 | [iPad (A16) Wi-Fi](http://localhost:8080/products/tablet/1) | 1 |
| 태블릿 | [Legion Tab (Y700 2nd Gen)](http://localhost:8080/products/tablet/29) | 29 |
| 태블릿 | [Lenovo Tab P12 Pro](http://localhost:8080/products/tablet/31) | 31 |
| 태블릿 | [Lenovo Tab P11 Pro (2nd Gen)](http://localhost:8080/products/tablet/32) | 32 |
| 태블릿 | [Lenovo Tab M11](http://localhost:8080/products/tablet/33) | 33 |
| 노트북 | [Galaxy Book4 360](http://localhost:8080/products/laptop/42) | 42 |
| 노트북 | [LG UltraGear 17 게이밍](http://localhost:8080/products/laptop/47) | 47 |
| 노트북 | [LG gram Pro AI 16 (2026)](http://localhost:8080/products/laptop/74) | 74 |
| 노트북 | [LG 울트라PC 15](http://localhost:8080/products/laptop/75) | 75 |
| 노트북 | [MacBook Air 15 (M5)](http://localhost:8080/products/laptop/105) | 105 |
| 노트북 | [Acer Swift Go 14](http://localhost:8080/products/laptop/113) | 113 |
| 노트북 | [Dell XPS 13 (9340)](http://localhost:8080/products/laptop/118) | 118 |
| 노트북 | [MSI Prestige 16 AI+ (C3M)](http://localhost:8080/products/laptop/119) | 119 |
| 노트북 | [LG gram 17 (2025)](http://localhost:8080/products/laptop/129) | 129 |
| 노트북 | [LG gram 15 (2025)](http://localhost:8080/products/laptop/130) | 130 |
| 노트북 | [LG gram 14 (2025)](http://localhost:8080/products/laptop/131) | 131 |
| 노트북 | [HP Victus 16](http://localhost:8080/products/laptop/132) | 132 |
| 노트북 | [HP OMEN 16](http://localhost:8080/products/laptop/136) | 136 |
| 이어폰 | [Galaxy Buds2 Pro (24bit 하이파이)](http://localhost:8080/products/earbuds/59) | 59 |
| 이어폰 | [JBL Tour Pro 3](http://localhost:8080/products/earbuds/111) | 111 |
| 이어폰 | [LG xboom Buds](http://localhost:8080/products/earbuds/138) | 138 |
| 스피커 | [Harman Kardon Onyx Studio 9](http://localhost:8080/products/speaker/99) | 99 |

## 개별 기사와 연결된 제품

| 제품군 | 모델 | 모델 ID | 상세에 표시되는 기사 |
| --- | --- | --- | --- |
| 스마트폰 | iPhone 16 Pro Max | 90000105 | [아이폰 16 프로와 프로 맥스, 카메라 컨트롤로 무엇이 달라졌나](http://localhost:8080/news/iphone-16-pro-camera-control) |
| 스마트폰 | iPhone 16 Pro | 90000106 | [아이폰 16 프로와 프로 맥스, 카메라 컨트롤로 무엇이 달라졌나](http://localhost:8080/news/iphone-16-pro-camera-control) |
| 스마트폰 | iPhone 16 Plus | 90000107 | [iPhone 16·16 Plus 공개, 카메라 조작용 버튼 추가](http://localhost:8080/news/release-iphone-16) |
| 스마트폰 | iPhone 16 | 90000108 | [iPhone 16·16 Plus 공개, 카메라 조작용 버튼 추가](http://localhost:8080/news/release-iphone-16) |
| 스마트폰 | iPhone 15 Plus | 90000109 | [아이폰 15와 15 플러스, 화면 크기 외에 공통으로 바뀐 점은?](http://localhost:8080/news/iphone-15-display-usbc) |
| 스마트폰 | iPhone 15 Pro Max | 90000110 | [아이폰 15 프로와 프로 맥스, 망원 카메라가 갈리는 지점](http://localhost:8080/news/iphone-15-pro-telephoto) |
| 스마트폰 | iPhone 15 Pro | 90000111 | [아이폰 15 프로와 프로 맥스, 망원 카메라가 갈리는 지점](http://localhost:8080/news/iphone-15-pro-telephoto) |
| 스마트폰 | iPhone 15 | 90000112 | [아이폰 15와 15 플러스, 화면 크기 외에 공통으로 바뀐 점은?](http://localhost:8080/news/iphone-15-display-usbc) |
| 스마트폰 | Galaxy S24 FE | 90000113 | [One UI 7 정식 배포 일정 공개…갤럭시 S24·폴드6·플립6부터](http://localhost:8080/news/update-galaxy-one-ui-7) |
| 스마트폰 | Galaxy Z Fold6 | 90000114 | [One UI 7 정식 배포 일정 공개…갤럭시 S24·폴드6·플립6부터](http://localhost:8080/news/update-galaxy-one-ui-7) |
| 스마트폰 | Galaxy Z Flip6 | 90000115 | [One UI 7 정식 배포 일정 공개…갤럭시 S24·폴드6·플립6부터](http://localhost:8080/news/update-galaxy-one-ui-7) |
| 스마트폰 | Galaxy A35 5G | 90000116 | [갤럭시 A35 5G, 사진을 많이 찍을 때 저장 공간을 늘릴 수 있을까?](http://localhost:8080/news/galaxy-a35-storage-water) |
| 스마트폰 | Galaxy S24 Ultra | 90000117 | [One UI 7 정식 배포 일정 공개…갤럭시 S24·폴드6·플립6부터](http://localhost:8080/news/update-galaxy-one-ui-7) |
| 스마트폰 | Galaxy S24+ | 90000118 | [One UI 7 정식 배포 일정 공개…갤럭시 S24·폴드6·플립6부터](http://localhost:8080/news/update-galaxy-one-ui-7) |
| 스마트폰 | Galaxy S24 | 90000119 | [One UI 7 정식 배포 일정 공개…갤럭시 S24·폴드6·플립6부터](http://localhost:8080/news/update-galaxy-one-ui-7) |
| 스마트폰 | Galaxy S23 Ultra | 90000120 | [One UI 7 정식 배포 일정 공개…갤럭시 S24·폴드6·플립6부터](http://localhost:8080/news/update-galaxy-one-ui-7) |
| 스마트폰 | Galaxy A25 5G | 90000121 | [갤럭시 A25 5G, 사진과 영상에서 손떨림 보정은 어떻게 쓰일까?](http://localhost:8080/news/galaxy-a25-camera-stabilization) |
| 스마트폰 | Galaxy A15 LTE | 90000122 | [갤럭시 A15 LTE, 화면과 통신에서 먼저 확인할 점은?](http://localhost:8080/news/galaxy-a15-lte-display) |
| 스마트폰 | Galaxy A16 LTE | 90000123 | [갤럭시 A16 LTE, 오래 쓸 생각이라면 업데이트 약속을 어떻게 볼까?](http://localhost:8080/news/galaxy-a16-lte-updates) |
| 스마트폰 | Galaxy S25 | 90000124 | [갤럭시 S25 시리즈 공개, 앱을 넘나드는 AI 작업 소개](http://localhost:8080/news/release-galaxy-s25-series) |
| 스마트폰 | Galaxy S25+ | 90000125 | [갤럭시 S25 시리즈 공개, 앱을 넘나드는 AI 작업 소개](http://localhost:8080/news/release-galaxy-s25-series) |
| 스마트폰 | Galaxy S25 Ultra | 90000126 | [갤럭시 S25 시리즈 공개, 앱을 넘나드는 AI 작업 소개](http://localhost:8080/news/release-galaxy-s25-series) |
| 스마트폰 | Galaxy S25 Edge | 90000127 | [갤럭시 S25 엣지 국내 판매 시작…얇은 본체에 바뀐 카메라 구성](http://localhost:8080/news/launch-galaxy-s25-edge-kr) |
| 스마트폰 | Galaxy S25 FE | 90000128 | [갤럭시 S25 FE 공개, One UI 8을 기본으로 탑재](http://localhost:8080/news/release-galaxy-s25-fe) |
| 스마트폰 | Galaxy Z Fold7 | 90000129 | [갤럭시 Z 폴드7·플립7 글로벌 출시…두 종류의 접는 화면](http://localhost:8080/news/launch-galaxy-fold7-flip7) |
| 스마트폰 | Galaxy Z Flip7 | 90000130 | [갤럭시 Z 폴드7·플립7 글로벌 출시…두 종류의 접는 화면](http://localhost:8080/news/launch-galaxy-fold7-flip7) |
| 스마트폰 | Galaxy A36 5G | 90000132 | [삼성, 갤럭시 A56·A36·A26의 글로벌 판매 시작](http://localhost:8080/news/release-galaxy-a-series-2025) |
| 스마트폰 | Galaxy A17 LTE | 90000133 | [갤럭시 A17 LTE, 저녁 사진에 손떨림 보정을 더했다](http://localhost:8080/news/galaxy-a17-lte-ois) |
| 스마트폰 | Galaxy S26 | 90000134 | [삼성, 갤럭시 S26 공개…울트라에 측면 시야 제한 기능](http://localhost:8080/news/release-galaxy-s26) |
| 스마트폰 | Galaxy S26+ | 90000135 | [삼성, 갤럭시 S26 공개…울트라에 측면 시야 제한 기능](http://localhost:8080/news/release-galaxy-s26) |
| 스마트폰 | Galaxy S26 Ultra | 90000136 | [삼성, 갤럭시 S26 공개…울트라에 측면 시야 제한 기능](http://localhost:8080/news/release-galaxy-s26) |
| 스마트폰 | Galaxy S26 FE | 90000137 | [갤럭시 S26 FE, 사진은 찍은 뒤 어느 단계까지 손볼 수 있을까?](http://localhost:8080/news/galaxy-s26-fe-photo-editing) |
| 스마트폰 | Galaxy A37 5G | 90000138 | [갤럭시 A37 5G, 야외에서 쓰는 사람에게 바뀐 점은?](http://localhost:8080/news/galaxy-a37-5g-ip68) |
| 스마트폰 | Galaxy Z Fold8 Ultra | 90000139 | [폴드8 울트라·폴드8·플립8, 접는 방식이 생활에서 어떻게 다를까?](http://localhost:8080/news/galaxy-z8-foldables-three-formats) |
| 스마트폰 | Galaxy Z Fold8 | 90000140 | [폴드8 울트라·폴드8·플립8, 접는 방식이 생활에서 어떻게 다를까?](http://localhost:8080/news/galaxy-z8-foldables-three-formats) |
| 스마트폰 | Galaxy Z Flip8 | 90000141 | [폴드8 울트라·폴드8·플립8, 접는 방식이 생활에서 어떻게 다를까?](http://localhost:8080/news/galaxy-z8-foldables-three-formats) |
| 스마트폰 | iPhone 16e | 90000145 | [iPhone 16e 공개, Apple 자체 설계 모뎀 C1 첫 탑재](http://localhost:8080/news/release-iphone-16e) |
| 스마트폰 | iPhone 17 | 90000146 | [iPhone 17 공개, 기본형에 ProMotion과 새 초광각 카메라](http://localhost:8080/news/feature-iphone-17) |
| 스마트폰 | iPhone Air | 90000147 | [아이폰 에어, 더 얇은 본체를 선택하면 카메라도 달라질까?](http://localhost:8080/news/iphone-air-thin-design) |
| 스마트폰 | iPhone 17e | 90000150 | [Apple, iPhone 17e에 MagSafe 추가…기본 용량 256GB](http://localhost:8080/news/release-iphone-17e) |
| 스마트폰 | iPhone 18 Pro | 90000151 | [iPhone 18 Pro·Pro Max 매장 판매 시작](http://localhost:8080/news/launch-iphone-18-pro) |
| 스마트폰 | iPhone 18 Pro Max | 90000152 | [iPhone 18 Pro·Pro Max 매장 판매 시작](http://localhost:8080/news/launch-iphone-18-pro) |
| 스마트폰 | iPhone Duo | 90000153 | [iPhone Duo, 접었을 때와 펼쳤을 때 무엇이 달라지나](http://localhost:8080/news/feature-iphone-duo) |
| 태블릿 | Galaxy Tab S9 FE+ | 7 | [갤럭시 탭 S9 FE와 FE+, 필기와 자료를 한 화면에 띄우면?](http://localhost:8080/news/galaxy-tab-s9-fe-pen-two-sizes) |
| 태블릿 | Galaxy Tab S9 | 8 | [갤럭시 탭 S9·S9+·S9 울트라, 같은 OLED라도 어떤 크기가 맞을까?](http://localhost:8080/news/galaxy-tab-s9-screen-sizes) |
| 태블릿 | Galaxy Tab S9+ | 9 | [갤럭시 탭 S9·S9+·S9 울트라, 같은 OLED라도 어떤 크기가 맞을까?](http://localhost:8080/news/galaxy-tab-s9-screen-sizes) |
| 태블릿 | iPad Air 11 (M3) | 11 | [M3 iPad Air와 새 키보드, 태블릿 작업 환경 살펴보기](http://localhost:8080/news/d8a43848-f903-403d-a629-e21809570363) |
| 태블릿 | iPad Air 13 (M3) | 12 | [M3 iPad Air와 새 키보드, 태블릿 작업 환경 살펴보기](http://localhost:8080/news/d8a43848-f903-403d-a629-e21809570363) |
| 태블릿 | iPad Pro 13 (M4) | 13 | [M4 iPad Pro와 Pencil Pro, 창작 도구 관점에서 보기](http://localhost:8080/news/12661566-c55e-4d9d-a38e-4a95602ca222) |
| 태블릿 | iPad Pro 11 (M4) | 14 | [M4 iPad Pro와 Pencil Pro, 창작 도구 관점에서 보기](http://localhost:8080/news/12661566-c55e-4d9d-a38e-4a95602ca222) |
| 태블릿 | iPad Air 13 (M2) | 15 | [13형 M2 아이패드 에어, 넓어진 화면은 문서를 볼 때 어떻게 쓰일까?](http://localhost:8080/news/ipad-air-m2-13-workspace) |
| 태블릿 | iPad mini (A17 Pro) | 16 | [A17 Pro iPad mini, 작은 태블릿의 세대를 읽는 법](http://localhost:8080/news/baf3d395-0147-48bb-b87a-602a19c4eb12) |
| 태블릿 | Galaxy Tab S10 Ultra | 17 | [갤럭시 탭 S10+와 울트라, 큰 화면에서 필기는 어떻게 달라질까?](http://localhost:8080/news/galaxy-tab-s10-ultra-plus-workspace) |
| 태블릿 | Galaxy Tab S10+ | 18 | [갤럭시 탭 S10+와 울트라, 큰 화면에서 필기는 어떻게 달라질까?](http://localhost:8080/news/galaxy-tab-s10-ultra-plus-workspace) |
| 태블릿 | Galaxy Tab S9 Ultra | 19 | [갤럭시 탭 S9·S9+·S9 울트라, 같은 OLED라도 어떤 크기가 맞을까?](http://localhost:8080/news/galaxy-tab-s9-screen-sizes) |
| 태블릿 | Galaxy Tab S9 FE | 20 | [갤럭시 탭 S9 FE와 FE+, 필기와 자료를 한 화면에 띄우면?](http://localhost:8080/news/galaxy-tab-s9-fe-pen-two-sizes) |
| 태블릿 | Legion Tab (Y700 2024 3rd Gen) | 30 | [리전 탭 3세대, 8.8형 화면으로 휴대용 게임기를 대신할 수 있을까?](http://localhost:8080/news/lenovo-legion-tab-gen3-gaming) |
| 태블릿 | Galaxy Tab S11 | 77 | [갤럭시 탭 S11 공개…DeX에서 태블릿과 외부 화면을 함께 쓴다](http://localhost:8080/news/release-galaxy-tab-s11) |
| 태블릿 | Galaxy Tab S11 Ultra | 78 | [갤럭시 탭 S11 공개…DeX에서 태블릿과 외부 화면을 함께 쓴다](http://localhost:8080/news/release-galaxy-tab-s11) |
| 태블릿 | Galaxy Tab S10 FE | 79 | [Galaxy Tab S10 FE·FE+, 두 모델을 구분해 보기](http://localhost:8080/news/6d64d8c3-e52a-497e-abe9-b965a06f8813) |
| 태블릿 | Lenovo Idea Tab Pro 12.7 | 80 | [아이디어 탭 프로, 영상에서 찾은 내용을 곧바로 노트에 옮길 수 있을까?](http://localhost:8080/news/lenovo-idea-tab-pro-lesson-notes) |
| 태블릿 | iPad Air 11 (M4) | 101 | [M4 iPad Air 공개, 11형과 13형 모두 메모리 확대](http://localhost:8080/news/release-ipad-air-m4) |
| 태블릿 | iPad Air 13 (M4) | 102 | [M4 iPad Air 공개, 11형과 13형 모두 메모리 확대](http://localhost:8080/news/release-ipad-air-m4) |
| 태블릿 | iPad Pro 11 (M5) | 103 | [M5 iPad Pro 공개…외부 화면에 최대 120Hz 출력](http://localhost:8080/news/release-ipad-pro-m5) |
| 태블릿 | iPad Pro 13 (M5) | 104 | [M5 iPad Pro 공개…외부 화면에 최대 120Hz 출력](http://localhost:8080/news/release-ipad-pro-m5) |
| 태블릿 | Galaxy Tab A9+ | 108 | [갤럭시 탭 A9+, 강의 화면과 메모를 함께 띄울 수 있을까?](http://localhost:8080/news/galaxy-tab-a9-plus-multiwindow) |
| 태블릿 | Galaxy Tab S10 FE+ | 120 | [Galaxy Tab S10 FE·FE+, 두 모델을 구분해 보기](http://localhost:8080/news/6d64d8c3-e52a-497e-abe9-b965a06f8813) |
| 태블릿 | Galaxy Tab S10 Lite | 125 | [삼성, S펜을 기본 제공하는 갤럭시 탭 S10 라이트 공개](http://localhost:8080/news/release-galaxy-tab-s10-lite) |
| 태블릿 | Lenovo Tab Plus | 133 | [레노버 탭 플러스, 태블릿을 세워두면 스피커로도 쓸 수 있을까?](http://localhost:8080/news/lenovo-tab-plus-jbl-kickstand) |
| 노트북 | MacBook Air 13 (M5) | 2 | [M5 MacBook Air 공개, 기본 저장 공간 512GB로 확대](http://localhost:8080/news/feature-macbook-air-m5) |
| 노트북 | MacBook Pro 16 (M3 Max) | 34 | [M3 맥북 프로, 같은 이름인데 칩에 따라 무엇이 달라질까?](http://localhost:8080/news/macbook-pro-m3-lineup) |
| 노트북 | MacBook Pro 14 (M3 Pro) | 35 | [M3 맥북 프로, 같은 이름인데 칩에 따라 무엇이 달라질까?](http://localhost:8080/news/macbook-pro-m3-lineup) |
| 노트북 | MacBook Pro 14 (M3) | 36 | [M3 맥북 프로, 같은 이름인데 칩에 따라 무엇이 달라질까?](http://localhost:8080/news/macbook-pro-m3-lineup) |
| 노트북 | MacBook Air 15 (M3) | 37 | [M3 MacBook Air 13·15, 화면 크기부터 비교하기](http://localhost:8080/news/548a3dd8-29e4-4c28-b33f-bd0dcce14ad1) |
| 노트북 | MacBook Air 13 (M3) | 38 | [M3 MacBook Air 13·15, 화면 크기부터 비교하기](http://localhost:8080/news/548a3dd8-29e4-4c28-b33f-bd0dcce14ad1) |
| 노트북 | Galaxy Book4 Ultra | 39 | [갤럭시 북4 프로와 울트라, 터치 화면은 같아도 쓰임은 어떻게 다를까?](http://localhost:8080/news/galaxy-book4-pro-ultra-touch) |
| 노트북 | Galaxy Book4 Pro 16 | 40 | [갤럭시 북4 프로와 울트라, 터치 화면은 같아도 쓰임은 어떻게 다를까?](http://localhost:8080/news/galaxy-book4-pro-ultra-touch) |
| 노트북 | Galaxy Book4 Pro 14 | 41 | [갤럭시 북4 프로와 울트라, 터치 화면은 같아도 쓰임은 어떻게 다를까?](http://localhost:8080/news/galaxy-book4-pro-ultra-touch) |
| 노트북 | Galaxy Book3 Pro 16 | 43 | [갤럭시 북3 프로 16 공개, 세로가 넓어진 화면은 어디서 편할까?](http://localhost:8080/news/galaxy-book3-pro-16-display) |
| 노트북 | LG gram Pro 16 | 44 | [2024 LG 그램, 14형·16형과 그램 프로는 어떻게 고를까?](http://localhost:8080/news/lg-gram-2024-sizes) |
| 노트북 | LG gram 16 (2024) | 45 | [2024 LG 그램, 14형·16형과 그램 프로는 어떻게 고를까?](http://localhost:8080/news/lg-gram-2024-sizes) |
| 노트북 | LG gram 14 (2024) | 46 | [2024 LG 그램, 14형·16형과 그램 프로는 어떻게 고를까?](http://localhost:8080/news/lg-gram-2024-sizes) |
| 노트북 | ThinkPad X1 Carbon Gen 12 | 48 | [씽크패드 X1 카본 12세대, 키보드와 화상회의에서 달라진 점은?](http://localhost:8080/news/thinkpad-x1-carbon-gen12-keyboard) |
| 노트북 | Legion Pro 7i Gen 9 | 49 | [리전 프로 7i 9세대, 장시간 게임에서 어떤 설계를 봐야 할까?](http://localhost:8080/news/legion-pro-7i-gen9-cooling) |
| 노트북 | Yoga Slim 7i Aura Edition | 50 | [요가 슬림 7i 아우라 에디션, 집중 모드는 무엇을 바꿔줄까?](http://localhost:8080/news/yoga-slim-7i-aura-smart-modes) |
| 노트북 | ROG Zephyrus G16 (2024) | 51 | [2024 제피러스 G16, OLED 화면과 휴대성을 함께 바꾼 이유](http://localhost:8080/news/rog-zephyrus-g16-2024-oled) |
| 노트북 | Zenbook 14 OLED (2024) | 52 | [젠북 14 OLED UX3405, 이동 중에도 도크 없이 쓸 수 있을까?](http://localhost:8080/news/zenbook-14-oled-ux3405) |
| 노트북 | TUF Gaming A15 (2023) | 53 | [2023 TUF 게이밍 A15, 이동과 게임 사이에서 그래픽을 어떻게 전환할까?](http://localhost:8080/news/asus-tuf-a15-2023-mux) |
| 노트북 | MacBook Air 13 (M4) | 65 | [M4 MacBook Air 공개, 내장 화면과 외부 화면 2대 동시 지원](http://localhost:8080/news/release-macbook-air-m4) |
| 노트북 | MacBook Air 15 (M4) | 66 | [M4 MacBook Air 공개, 내장 화면과 외부 화면 2대 동시 지원](http://localhost:8080/news/release-macbook-air-m4) |
| 노트북 | MacBook Pro 14 (M4) | 67 | [M4 맥북 프로, 화면 크기와 칩 중 무엇부터 고를까?](http://localhost:8080/news/macbook-pro-m4-lineup) |
| 노트북 | MacBook Pro 14 (M4 Pro) | 68 | [M4 맥북 프로, 화면 크기와 칩 중 무엇부터 고를까?](http://localhost:8080/news/macbook-pro-m4-lineup) |
| 노트북 | MacBook Pro 14 (M4 Max) | 69 | [M4 맥북 프로, 화면 크기와 칩 중 무엇부터 고를까?](http://localhost:8080/news/macbook-pro-m4-lineup) |
| 노트북 | MacBook Pro 16 (M4 Pro) | 70 | [M4 맥북 프로, 화면 크기와 칩 중 무엇부터 고를까?](http://localhost:8080/news/macbook-pro-m4-lineup) |
| 노트북 | MacBook Pro 16 (M4 Max) | 71 | [M4 맥북 프로, 화면 크기와 칩 중 무엇부터 고를까?](http://localhost:8080/news/macbook-pro-m4-lineup) |
| 노트북 | Galaxy Book5 Pro 16 | 72 | [삼성, 갤럭시 북5 프로와 북5 360을 CES에서 공개](http://localhost:8080/news/release-galaxy-book5-pro) |
| 노트북 | Galaxy Book5 Pro 360 | 73 | [갤럭시 북5 프로 360, 타이핑하다 바로 화면에 필기할 수 있을까?](http://localhost:8080/news/galaxy-book5-pro-360-hinge) |
| 노트북 | ASUS ROG Zephyrus G14 | 76 | [2025 제피러스 G14, 작은 작업용 노트북에 외장 그래픽이 필요한 순간](http://localhost:8080/news/rog-zephyrus-g14-2025) |
| 노트북 | MacBook Pro 14 (M5) | 93 | [Apple, M5 MacBook Pro 14 공개…새 GPU와 앱 작업 사례 소개](http://localhost:8080/news/release-macbook-pro-14-m5) |
| 노트북 | Galaxy Book5 Pro 14 | 94 | [삼성, 갤럭시 북5 프로와 북5 360을 CES에서 공개](http://localhost:8080/news/release-galaxy-book5-pro) |
| 노트북 | Galaxy Book6 Pro 16 | 95 | [삼성, CES 2026에서 갤럭시 북6 시리즈 공개](http://localhost:8080/news/release-galaxy-book6) |
| 노트북 | ASUS Zenbook S 14 | 96 | [젠북 S 14 UX5406, 얇은 본체에서도 작업용 포트를 남겼다](http://localhost:8080/news/zenbook-s14-ux5406-portability) |
| 노트북 | ASUS TUF Gaming A14 | 97 | [TUF 게이밍 A14, 14형으로 줄여도 저장 장치를 늘릴 수 있을까?](http://localhost:8080/news/asus-tuf-a14-first-14-inch) |
| 노트북 | LG gram Pro 16 (2025) | 128 | [2025 LG 그램 프로 16, 휴대폰 파일을 PC로 옮기는 방법은?](http://localhost:8080/news/lg-gram-pro-16-2025-connectivity) |
| 노트북 | Lenovo Legion 5i Gen 11 | 139 | [리전 5i 11세대, 이동용 노트북과 게임용 노트북을 한 대로 쓸까?](http://localhost:8080/news/lenovo-legion-5i-gen11-ces) |
| 스마트워치 | Galaxy Watch7 Bluetooth 40 mm | 3 | [갤럭시 워치7과 울트라, 운동 기록과 아웃도어 조작은 어떻게 다를까?](http://localhost:8080/news/galaxy-watch7-ultra-outdoor) |
| 스마트워치 | Galaxy Watch8 44mm | 6 | [갤럭시 워치8·워치8 클래식 공개, 수면 일정 안내 추가](http://localhost:8080/news/release-galaxy-watch8) |
| 스마트워치 | Apple Watch Series 11 46mm | 10 | [Apple Watch Series 11 공개, 수면 점수와 최대 24시간 사용](http://localhost:8080/news/feature-apple-watch-series-11) |
| 스마트워치 | Apple Watch Series 10 46mm | 21 | [애플 워치 시리즈 10, 42mm와 46mm에서 같은 글이 어떻게 보일까?](http://localhost:8080/news/apple-watch-series-10-screen-sizes) |
| 스마트워치 | Apple Watch Series 10 42mm | 22 | [애플 워치 시리즈 10, 42mm와 46mm에서 같은 글이 어떻게 보일까?](http://localhost:8080/news/apple-watch-series-10-screen-sizes) |
| 스마트워치 | Apple Watch Ultra 2 49mm | 23 | [애플 워치 울트라 2, 야외 운동에서 손목을 보는 방식이 달라질까?](http://localhost:8080/news/apple-watch-ultra-2-outdoor-display) |
| 스마트워치 | Apple Watch Series 9 45mm | 24 | [애플 워치 시리즈 9, 화면에 손이 닿지 않을 때 더블 탭은 어디에 쓸까?](http://localhost:8080/news/apple-watch-series-9-double-tap) |
| 스마트워치 | Galaxy Watch Ultra 47mm | 25 | [갤럭시 워치7과 울트라, 운동 기록과 아웃도어 조작은 어떻게 다를까?](http://localhost:8080/news/galaxy-watch7-ultra-outdoor) |
| 스마트워치 | Galaxy Watch7 44mm | 26 | [갤럭시 워치7과 울트라, 운동 기록과 아웃도어 조작은 어떻게 다를까?](http://localhost:8080/news/galaxy-watch7-ultra-outdoor) |
| 스마트워치 | Galaxy Watch6 Classic 47mm | 27 | [갤럭시 워치6 클래식, 돌아온 회전 베젤은 언제 유용할까?](http://localhost:8080/news/galaxy-watch6-classic-rotating-bezel) |
| 스마트워치 | Galaxy Watch FE 40mm | 28 | [갤럭시 워치 FE 40mm, 평소에 매일 차고 쓰는 기능은 무엇일까?](http://localhost:8080/news/galaxy-watch-fe-40-routine) |
| 스마트워치 | Galaxy Watch8 40mm | 81 | [갤럭시 워치8·워치8 클래식 공개, 수면 일정 안내 추가](http://localhost:8080/news/release-galaxy-watch8) |
| 스마트워치 | Galaxy Watch8 Classic 46mm | 82 | [갤럭시 워치8·워치8 클래식 공개, 수면 일정 안내 추가](http://localhost:8080/news/release-galaxy-watch8) |
| 스마트워치 | Galaxy Watch9 40mm | 109 | [갤럭시 워치9 40mm·44mm, 밤에도 차려면 어떤 크기가 좋을까?](http://localhost:8080/news/galaxy-watch9-two-sizes) |
| 스마트워치 | Galaxy Watch9 44mm | 110 | [갤럭시 워치9 40mm·44mm, 밤에도 차려면 어떤 크기가 좋을까?](http://localhost:8080/news/galaxy-watch9-two-sizes) |
| 이어폰 | Galaxy Buds3 | 4 | [Galaxy Z Fold6·Flip6와 Buds3, 함께 공개된 기기들](http://localhost:8080/news/3649a062-2295-48b6-ac28-479990ca300a) |
| 이어폰 | AirPods Pro 2 (USB-C MagSafe) | 54 | [AirPods 4와 Pro 2 청각 건강 발표, 모델별로 나눠 보기](http://localhost:8080/news/04e6aa3f-48c2-446e-a2e6-dd967ec8b03e) |
| 이어폰 | AirPods 4 (노이즈 캔슬링 모델) | 55 | [AirPods 4와 Pro 2 청각 건강 발표, 모델별로 나눠 보기](http://localhost:8080/news/04e6aa3f-48c2-446e-a2e6-dd967ec8b03e) |
| 이어폰 | AirPods 4 (일반 모델) | 56 | [AirPods 4와 Pro 2 청각 건강 발표, 모델별로 나눠 보기](http://localhost:8080/news/04e6aa3f-48c2-446e-a2e6-dd967ec8b03e) |
| 이어폰 | Galaxy Buds3 Pro | 57 | [Galaxy Z Fold6·Flip6와 Buds3, 함께 공개된 기기들](http://localhost:8080/news/3649a062-2295-48b6-ac28-479990ca300a) |
| 이어폰 | Galaxy Buds FE (가성비 ANC) | 58 | [갤럭시 버즈 FE, 윙팁을 바꾸면 착용은 어떻게 달라질까?](http://localhost:8080/news/galaxy-buds-fe-fit) |
| 이어폰 | Sony WF-1000XM5 이어폰 | 60 | [소니 WF-1000XM5, 이동 중 소리를 줄이고 대화할 때는?](http://localhost:8080/news/sony-wf-1000xm5-quiet-controls) |
| 이어폰 | Sony LinkBuds S 이어폰 | 61 | [링크버즈 S 어스 블루, 달라진 것은 소리일까 소재일까?](http://localhost:8080/news/sony-linkbuds-s-earth-blue-material) |
| 이어폰 | Bose QuietComfort Ultra Earbuds | 62 | [보스 콰이어트컴포트 울트라 이어버드, 고개를 돌리면 소리도 움직일까?](http://localhost:8080/news/bose-qc-ultra-earbuds-spatial) |
| 이어폰 | Bose QuietComfort Earbuds (2024) | 63 | [2024년형 보스 콰이어트컴포트 이어버드, 손이 바쁠 때 어떻게 조작할까?](http://localhost:8080/news/bose-qc-earbuds-2024-touch) |
| 이어폰 | Sennheiser Momentum True Wireless 4 | 64 | [모멘텀 트루 와이어리스 4, 새 코덱은 어떤 기기에서 의미가 있을까?](http://localhost:8080/news/sennheiser-momentum-tw4-codecs) |
| 이어폰 | Galaxy Buds4 Pro | 83 | [삼성, 버즈4 두 모델 공개…오픈형과 밀폐형으로 구성](http://localhost:8080/news/release-galaxy-buds4) |
| 이어폰 | Sennheiser Accentum True Wireless | 84 | [악센텀 트루 와이어리스, 이어팁이 소음 제어에 중요한 이유](http://localhost:8080/news/sennheiser-accentum-true-wireless-fit) |
| 이어폰 | AirPods Pro 3 | 98 | [AirPods Pro 3 공개, 운동 중 심박수 기록 지원](http://localhost:8080/news/release-airpods-pro-3) |
| 이어폰 | Galaxy Buds4 | 107 | [삼성, 버즈4 두 모델 공개…오픈형과 밀폐형으로 구성](http://localhost:8080/news/release-galaxy-buds4) |
| 이어폰 | JBL Live Beam 3 | 114 | [JBL 라이브 빔 3, 휴대폰을 꺼내지 않고 케이스에서 무엇을 바꿀까?](http://localhost:8080/news/jbl-live-beam-3-smart-case) |
| 이어폰 | JBL Tune Buds 2 | 115 | [JBL 튠 버즈 2와 빔 2, 두 이어폰의 모양 차이는 어디서 느낄까?](http://localhost:8080/news/jbl-tune-buds-2-beam-2-fit) |
| 이어폰 | JBL Tune Beam 2 | 116 | [JBL 튠 버즈 2와 빔 2, 두 이어폰의 모양 차이는 어디서 느낄까?](http://localhost:8080/news/jbl-tune-buds-2-beam-2-fit) |
| 이어폰 | Sennheiser Momentum Sport | 117 | [모멘텀 스포츠, 운동 중 음악과 기록을 한 이어폰에서 이어갈 수 있을까?](http://localhost:8080/news/sennheiser-momentum-sport-exercise) |
| 이어폰 | Galaxy Buds3 FE | 121 | [삼성, Galaxy Buds3 FE 공개…블레이드 디자인과 ANC 도입](http://localhost:8080/news/feature-galaxy-buds3-fe) |
| 이어폰 | Sony WF-1000XM6 | 122 | [소니, WF-1000XM6 발표…노이즈 캔슬링 처리 구조 변경](http://localhost:8080/news/release-sony-wf-1000xm6) |
| 이어폰 | Sony LinkBuds Fit | 123 | [소니, 주변 소리를 다르게 다루는 링크버즈 Fit·Open 공개](http://localhost:8080/news/release-sony-linkbuds-fit-open) |
| 이어폰 | Sony LinkBuds Open | 124 | [소니, 주변 소리를 다르게 다루는 링크버즈 Fit·Open 공개](http://localhost:8080/news/release-sony-linkbuds-fit-open) |
| 이어폰 | Sony WF-C710N | 126 | [Sony WF-C710N 공개, 소음 제어와 통화 경험 소개](http://localhost:8080/news/c7c8a1e6-0f7c-4854-9a46-9a83cfac7354) |
| 이어폰 | Sony WF-C510 | 127 | [소니 WF-C510, 노트북에서 듣다가 휴대폰 전화를 받을 수 있을까?](http://localhost:8080/news/sony-wf-c510-two-devices) |
| 이어폰 | Bose Ultra Open Earbuds | 134 | [보스 울트라 오픈 이어버드, 귓구멍을 막지 않으면 무엇이 달라질까?](http://localhost:8080/news/bose-ultra-open-cuff) |
| 이어폰 | Bose QuietComfort Ultra Earbuds (2nd Gen) | 137 | [보스 콰이어트컴포트 울트라 2세대, 충전 케이스가 일상에서 바꾸는 점](http://localhost:8080/news/bose-qc-ultra-earbuds-gen2-wireless-case) |
| 스피커 | JBL Flip 7 | 5 | [JBL Flip 7·Charge 6 공개, Auracast와 배터리 모드 추가](http://localhost:8080/news/feature-jbl-flip-7-charge-6) |
| 스피커 | JBL Charge 6 | 85 | [JBL Flip 7·Charge 6 공개, Auracast와 배터리 모드 추가](http://localhost:8080/news/feature-jbl-flip-7-charge-6) |
| 스피커 | JBL Xtreme 4 | 86 | [JBL, Xtreme 4·Clip 5·Go 4에 Auracast 연결 추가](http://localhost:8080/news/release-jbl-portables-auracast) |
| 스피커 | JBL Clip 5 | 87 | [JBL, Xtreme 4·Clip 5·Go 4에 Auracast 연결 추가](http://localhost:8080/news/release-jbl-portables-auracast) |
| 스피커 | JBL Pulse 5 | 88 | [JBL 펄스 5와 붐박스 3, 같은 휴대용 스피커라도 어디서 쓸까?](http://localhost:8080/news/jbl-pulse-5-boombox-3-outdoors) |
| 스피커 | JBL Boombox 3 | 89 | [JBL 펄스 5와 붐박스 3, 같은 휴대용 스피커라도 어디서 쓸까?](http://localhost:8080/news/jbl-pulse-5-boombox-3-outdoors) |
| 스피커 | JBL Authentics 300 | 90 | [JBL 어센틱스 300, 거실 스피커를 다른 방에서도 쓸 수 있을까?](http://localhost:8080/news/jbl-authentics-300-home-and-battery) |
| 스피커 | LG xboom Bounce | 91 | [LG, will.i.am과 협업한 xboom 스피커 CES에서 공개](http://localhost:8080/news/release-lg-xboom-william) |
| 스피커 | LG xboom Grab | 92 | [LG, will.i.am과 협업한 xboom 스피커 CES에서 공개](http://localhost:8080/news/release-lg-xboom-william) |
| 스피커 | Harman Kardon Go + Play 3 | 100 | [하만카돈 고 + 플레이 3, 손잡이 달린 스피커를 집 안에서 어떻게 둘까?](http://localhost:8080/news/harman-kardon-go-play-3-position) |
| 스피커 | Sony ULT FIELD 7 | 106 | [소니 ULT 필드 7, 두 가지 저음 모드는 어떻게 다를까?](http://localhost:8080/news/sony-ult-field-7-bass-modes) |
| 스피커 | JBL Go 4 | 112 | [JBL, Xtreme 4·Clip 5·Go 4에 Auracast 연결 추가](http://localhost:8080/news/release-jbl-portables-auracast) |
| 스피커 | LG xboom Stage 301 | 135 | [LG, will.i.am과 협업한 xboom 스피커 CES에서 공개](http://localhost:8080/news/release-lg-xboom-william) |
