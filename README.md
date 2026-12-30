# 台股每日概況

GitHub Pages 版本。網頁讀取已發布的 JSON，行情資料由 GitHub Actions 抓取。
資料目錄初始為空，第一次從 Actions 執行 **更新台股資料與網頁 → Run workflow → all** 後才會出現真實數字。

| 資料 | 執行時間（台北） | 來源 |
|---|---|---|
| 三大法人日買賣超與上市累計 | 交易日 15:05 起查詢 | FinMind、證交所、櫃買中心 |
| 上櫃三大法人累計 | 交易日 21:30 起查詢 | FinMind 上櫃整體市場三大法人買賣金額 |
| 上市融資融券與加權指數日 K | 交易日 21:30 起查詢 | FinMind |
| 台新現鈔與即期牌告 | 週一至週五 15:05 起查詢 | 台新銀行 |

## 初次部署

1. 將本目錄內容上傳至 my-market-dashboard 儲存庫的預設分支，包含隱藏的 .github 資料夾。
2. 在 GitHub 的 **Settings → Pages → Build and deployment → Source** 選 **GitHub Actions**。
3. 若 FinMind 匿名查詢遇到用量上限，在 **Settings → Secrets and variables → Actions** 新增 `FINMIND_TOKEN`。Token 從 FinMind 帳戶取得，請存成 Secret。不得列入公開檔案。
4. 到 **Actions → 更新台股資料與網頁** 手動執行 **all**。查詢部分失敗時，執行記錄會顯示來源錯誤；其他資料仍可發布。
5. 執行後開啟 Pages 提供的網址。確認資料日期與來源日期一致，再驗證兩個排程。

## 使用與維護

- 可在 Actions 分別補跑 institutional、institutional-otc、margin 或 fx。台新牌告顯示各欄位的原始牌告時間。
- GitHub 排程是開始查詢時間，可能延遲。來源尚未公布時可稍後手動補抓。
- 更新回傳的歷史按日期合併，缺資料或下載失敗時保留舊值。開休市依證交所年度行事曆；臨時休市會依來源是否有當日資料呈現。
- 公開 Pages 上的網頁和 JSON 可供外部瀏覽，只放可公開的資料。
- 本機預覽：在專案目錄執行 python -m http.server 8000 --directory site，瀏覽 http://localhost:8000/。
- 本機更新：python scripts/update.py institutional --initial，可將 institutional 換成 margin 或 fx。Python 需支援 Asia/Taipei 時區；GitHub Actions 使用 Ubuntu。

## v0.2.0

市場概況新增台新即期買入、賣出。匯率跟隨 15:05 排程更新。法人累計新增上櫃市場圖表，隨 21:30 排程查詢。

既有儲存庫更新這一版時，提交 .github/workflows/update-pages.yml、scripts/update.py、site/index.html、site/dashboard.css、site/dashboard.mjs 和本檔案。首次發布新版可在 Actions 執行 all。

## v0.1.0

新增 GitHub Pages 版，拆分三組資料工作。融資融券歷史預設近半年。法人提供 3 個月、6 個月、YTD，從畫面第一個交易日起累計，合計線只加總所勾選的法人。
