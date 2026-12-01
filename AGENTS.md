# 毛孩找家：給 AI 協作者的專案規則

開始工作前先讀本檔與 `README.md`。使用者若另外提供本機交接檔或「期末專案發想」文件（不在 repo 內），一併讀完再動手；兩者與本檔衝突時，先問使用者。

## 1. 專案目的與範圍

整理農業部「動物認領養」開放資料（[政府資料開放平臺 dataset 85903](https://data.gov.tw/dataset/85903)，每日更新，政府資料開放授權條款－第1版），讓使用者在手機或電腦快速瀏覽全台公立收容所待認養的貓狗，再直接聯絡收容所。這是 AI 課程的期末專案：網站本身不使用 AI 模型或 API 金鑰，AI 只用在開發過程（vibe coding）。

範圍以已繳交的「期末專案發想」為準，現有功能都是發想中承諾的內容：

- 依縣市、種類（狗／貓）、性別、年齡（幼年／成年）、體型篩選；搜尋毛色、品種或收容所名稱；「只看有照片」。
- 排序「最新開放」（預設）與「等待最久」；等待天數由開放認養日期計算，日期空白或在未來的資料不參與「等待最久」。
- 照片卡片顯示照片、性別、毛色、體型、所在收容所與開放認養日期；詳細資料含收容編號（可複製）、絕育、地址、電話、撥打電話與 Google 地圖連結、收容所備註。
- 收藏存在瀏覽器 localStorage，重新整理後保留，可跨縣市查看；分享連結 `?city=<slug>#a=<animal_id>`。
- 開啟網頁時，瀏覽器直接向農業部 API 取得所選縣市的最新名單（使用者 2026-12-01 選定）；2 秒內沒回應先顯示備份資料，回應後換上並提示；連不上時沿用備份並提示。備份資料 `data/` 由 GitHub Actions 在 push、手動執行與每天兩次排程時更新並部署到 GitHub Pages。
- 頁首固定顯示作者列：「期末專案 Final Project」、學校「國立成功大學 NCKU」、中文姓名、學號，以及台灣時間時鐘（使用者要求，方便截圖佐證）；頁尾也有學校、作者與學號。不要移除或改寫這兩處。

不做：線上認養申請、會員或登入、即時通知、後端伺服器、AI 模型、API 金鑰、追蹤碼。新增功能或改變範圍前先問使用者。

## 2. 技術與目錄

只用原生 HTML / CSS / JavaScript 與 Python 3 標準函式庫，不引入框架、CDN、外部字型或套件。

```text
AGENTS.md                     本檔：協作規則
README.md                     給人看的說明
index.html                    唯一頁面（一個 h1）
assets/styles.css             全部樣式（CSS 變數、響應式、reduced-motion）
assets/app.js                 即時資料與備份切換、篩選、排序、卡片、詳細資料、收藏、分享
data/meta.json                總數、收容所數、資料日期、各縣市筆數與農業部縣市代碼（自動產生）
data/city/<slug>.json         各縣市資料（自動產生，不可手改）
scripts/update_data.py        下載開放資料並依縣市分檔
scripts/check_site.py         檢查資料與網頁；失敗時結束碼 1
.github/workflows/pages.yml   每日更新與部署
```

## 3. 資料規格

- 來源 API：`https://data.moa.gov.tw/Service/OpenData/TransService.aspx?UnitId=QcbUEzN6E6DL&IsTransData=1`（約 9 MB JSON）。只保留 `animal_status` 為 `OPEN` 的資料。
- 縣市由 `shelter_address` 開頭判斷（「台」統一為「臺」），共 22 個 slug，見 `update_data.py` 的 `COUNTIES`。
- 縣市檔格式：`{county, slug, shelters: [{name, addr, tel}], animals: [...]}`；動物欄位 `id`、`no`（收容編號）、`kind`、`breed`、`sex`（M/F/N）、`age`（CHILD/ADULT/空白）、`body`（SMALL/MEDIUM/BIG）、`color`、`fixed`（T/F/N）、`open`（ISO 日期或 null）、`s`（收容所索引）、`photo`（https 或空字串），必要時有 `note`、`place`。
- 已知資料狀況：約兩成沒有照片；部分開放日期空白或在未來；`animal_bacterin`（狂犬病疫苗）目前全部為 F，不可信，所以不顯示。收容所接電話時需要收容編號。
- `meta.json` 的每個縣市有 `area`（農業部縣市代碼 `animal_area_pkid`，由資料統計而來），網頁用它查詢即時資料。
- 解析後少於 1000 筆時不覆蓋 `data/`；下載失敗也不動舊資料；在 Windows 上替換資料夾失敗時會放回舊的 `data/`。可用 `--source 檔名.json` 改用手動下載的檔案。
- 即時資料：`app.js` 的 `LIVE_API` 必須與 `update_data.py` 的 `SOURCE_URL` 相同（`check_site.py` 會檢查），查詢時加上 `&animal_area_pkid=<area>`，一次只取一個縣市。API 回應有 `Access-Control-Allow-Origin: *`，但沒有壓縮（2026-12-01 實測：臺南約 0.66 MB，新北約 3.2 MB）。請求不帶 cookie、不送 referrer。
- `app.js` 的 `buildLive()` 與 `update_data.py` 的 `build()` 必須用同一套規則（OPEN 篩選、縣市判斷、欄位、照片 https、日期格式）；改一邊就要改另一邊，並用同一份原始資料比對兩邊的輸出（2026-12-01 比對 22 個縣市 8,755 筆，完全一致）。

## 4. 介面與無障礙

- 主要語言 `zh-Hant`；語氣直接、友善。沿用 `styles.css` 的 CSS 變數（暖白底、墨綠主色、橘色強調），不要另做一套樣式。
- 資料一律用 `textContent` 放入頁面，不把資料字串插進 `innerHTML`。
- 表單要有可見標籤；按鈕可用鍵盤操作且有明顯 focus；收藏按鈕更新 `aria-pressed`；筆數與提示用 `aria-live`；詳細資料用 `<dialog>`。
- 375px 手機寬度不得橫向溢出；尊重 `prefers-reduced-motion`。
- localStorage key：`maohai:favorites:v1`（收藏快照）、`maohai:city`（上次縣市）。無法寫入時顯示提示並維持當次操作。
- 時鐘以 `Intl.DateTimeFormat`（`Asia/Taipei`）每秒更新，格式 `YYYY/MM/DD（週X）HH:MM:SS`，不設 `aria-live`。

## 5. 修改流程

1. 需要新資料時執行 `python scripts/update_data.py`。
2. 執行 `python scripts/check_site.py` 與 `node --check assets/app.js`。
3. 用 `python -m http.server 8000` 預覽，桌面與 375px 都要實際操作：篩選、搜尋、零結果與清除、顯示更多、只看有照片、詳細資料、收藏後重新整理、分享連結，並確認主控台沒有錯誤。改到資料載入時，也要在主控台覆寫 `window.fetch`，模擬農業部連不上與回應變慢，確認備份資料與提示文字。分享連結要開新的頁面測試：同一網址只改 `#` 不會重新載入。
4. 回報修改的檔案、實際執行的檢查與結果、尚未完成之處。沒有實際執行的測試不得寫成已通過。

## 6. 部署

- push 到 `main` 就會部署，**push 前先取得使用者同意**。
- `pages.yml`：push、手動執行，以及每天 21:47 與 09:47 UTC（台灣 05:47、17:47）的排程觸發。排程避開整點與半點，一天兩次互為備援，不要改回一天一次。2026-12-01 台灣 05:30 與 17:47 兩次排程都沒有被 GitHub 執行，所以網頁改為開啟時自己取即時資料，排程只負責更新備份。排程下載失敗時不部署，網站保留上一次成功的資料；push 或手動執行時下載失敗則沿用 repo 內的資料。部署前把 `index.html` 的 `?v=dev` 換成 commit 短 SHA，讓瀏覽器載入新的 CSS 與 JS。
- 公開 repo 若 60 天沒有任何活動，GitHub 會停用排程；需要時到 Actions 頁面重新啟用。

## 7. 不可以做的事

- 作者列的中文姓名與學號是使用者決定公開的；除此之外不在 repo 放其他個資或機密，例如電子郵件、本機路徑、帳號密碼（`check_site.py` 會檢查電子郵件、本機路徑與作者列是否存在）。commit 使用 GitHub noreply 信箱。
- 不宣稱網站是第一個或唯一的認養平台；同類服務已存在。
- 不宣稱動物一定還在收容所；一律提醒「以收容所公告為準」，不提供認養審核或健康判斷。
- 驗收或報告中的數字必須來自實際執行紀錄，不可估計或捏造。
