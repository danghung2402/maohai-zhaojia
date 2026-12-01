# 毛孩找家

全台公立收容所待認養貓狗，一頁看完。網站整理農業部「動物認領養」開放資料，可以依縣市、種類、性別、年齡與體型篩選，依「等待最久」或「最新開放」排序，點開卡片查看收容編號、絕育狀態、收容所地址與電話，並把喜歡的毛孩收藏在自己的瀏覽器。

這是 AI 課程的期末專案作品：網站本身不使用 AI 模型或 API 金鑰，開發過程以 AI 程式助理協作（vibe coding）。

## 運作方式

```text
開啟網頁 → 瀏覽器向農業部 API 取得所選縣市的最新名單 → 使用者篩選、收藏、聯絡收容所
取不到時改用備份：GitHub Actions 下載 → Python 精簡並依縣市分檔 → GitHub Pages 發布
```

- `index.html`、`assets/`：純 HTML、CSS、JavaScript 的靜態網頁。開啟時直接向農業部 API 取得所選縣市的最新名單（依縣市約數 KB 到 3 MB）；2 秒內沒回應就先顯示備份資料，回應後再換上；連不上時顯示提示並沿用備份。收藏存在瀏覽器的 localStorage。
- `scripts/update_data.py`：下載開放資料（約 9 MB），只保留網站需要的欄位，依縣市輸出備份 `data/city/<縣市>.json` 與 `data/meta.json`（含網頁查詢即時資料用的縣市代碼）。只用 Python 標準函式庫；下載不完整時不會覆蓋舊資料。
- `scripts/check_site.py`：檢查資料筆數、欄位、日期格式、照片網址、縣市代碼與網頁引用的檔案。
- `.github/workflows/pages.yml`：每次 push、手動執行，以及每天台灣時間 05:47 與 17:47 的排程，更新備份資料並部署到 GitHub Pages。GitHub 的排程可能延誤或略過（2026-12-01 兩次排程都沒有執行），所以網頁本身會去取即時資料。

## 在自己的電腦預覽

```bash
python scripts/update_data.py      # 下載最新資料（可略過，repo 內已有一份）
python scripts/check_site.py       # 檢查資料與網頁
python -m http.server 8000         # 再打開 http://localhost:8000
```

排程下載失敗時不會重新部署，備份資料保留上一次成功更新的版本。若 GitHub Actions 長期無法連到開放資料網站，可以在自己的電腦執行 `update_data.py` 後把 `data/` 推上 GitHub，網站功能不受影響。也可以先手動下載 JSON，再用 `python scripts/update_data.py --source 檔名.json` 轉檔。

## 資料來源與限制

- 資料來源：農業部「動物認領養」開放資料（[政府資料開放平臺 dataset 85903](https://data.gov.tw/dataset/85903)），依政府資料開放授權條款－第1版使用。照片直接連到開放資料提供的網址。
- 名單在開啟網頁時向農業部取得，但收容所登錄資料可能有時間差，毛孩可能已被認養，認養前請以收容所公告為準。
- 部分欄位由各收容所填寫，可能空白或不一致；網站只整理與顯示公開資料，不提供認養審核或健康判斷。
- 開放日期空白或在未來的資料不參與「等待最久」排序。
