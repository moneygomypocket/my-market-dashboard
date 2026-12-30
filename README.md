# 台股每日概況 v0.3.0

[網站](https://moneygomypocket.github.io/my-market-dashboard/) · [更新台股資料與網頁](https://github.com/moneygomypocket/my-market-dashboard/actions/workflows/update-pages.yml)

## 從 v0.2.0 升級

1. 解壓縮更新包，打開 [GitHub 上傳頁](https://github.com/moneygomypocket/my-market-dashboard/upload/main)。把解壓縮後的 scripts、site 和 README.md 拖進去。請保留原有 site/data，勿再套一層專案名稱。確認看到 scripts/update.py 和 site 下的三個檔案後，按 Commit changes。
2. 若上傳清單沒有 .github/workflows/update-pages.yml，打開 [工作流程編輯頁](https://github.com/moneygomypocket/my-market-dashboard/edit/main/.github/workflows/update-pages.yml)，用解壓縮後同名檔案的全部內容取代舊內容，再按 Commit changes。排程放在這個檔案，請確認新版有四行 cron。
3. 到 [Actions](https://github.com/moneygomypocket/my-market-dashboard/actions/workflows/update-pages.yml) 按 Run workflow，選 main 和 all，再按 Run workflow。保留原本的 Pages 設定與 FINMIND_TOKEN。請勿把 Token 寫進公開檔案。
4. 完成發布後開啟網站並重新整理，頁尾應為 v0.3.0。確認均線 MA240 有數值，融資融券明細按「全部」可查看 2020 年起的交易日。若有來源錯誤，先看 Actions 抓取記錄，正常資料仍會發布。

## 每週一至五的台北時間排程

| 預定時間 | 更新內容 | 來源 |
| --- | --- | --- |
| 15:05 | 上市法人、台新現鈔與即期匯率 | TaiwanStockTotalInstitutionalInvestors、台新銀行 |
| 16:05 | 上櫃法人 | TaiwanStockTotalInstitutionalInvestorsTPEx |
| 17:35 | 加權指數日 K、成交金額 | TaiwanStockPrice，代碼 TAIEX |
| 21:05 | 上市融資融券、重試當天缺漏的指數、法人及匯率 | TaiwanStockTotalMarginPurchaseShortSale 等 |

排程為預計開始時間。GitHub 可能延遲，來源也可能尚未公布。證交所年度行事曆已知休市日略過股市更新，匯率仍按平日排程查詢。當日尚無資料時保留日期、數值留空，若選取該日會顯示破折號。過去資料在抓取失敗時保留。

市場概況、法人圖及累計圖統一採用 FinMind 的法人資料，每日合計為外資及陸資、投信及自營商相加。自營商含自行買賣與避險。交易所連結保留供查核。原始金額以元儲存，圖表除以 100,000,000 顯示為億元。

首次執行 all 會回補 2020 年起的資料，另取 2019 年指數計算均線。例行更新從最後一筆往前 7 個日曆日重新核對，依日期合併。個別資料可在 Actions 選 institutional、institutional-otc、index、margin 或 fx 完整重抓。Pages 網頁與 JSON 皆公開。

## 操作

- 市場概況與融資融券都使用三層圖，主圖高度是每個副圖的兩倍。預設 71 個交易日位置，縮放範圍 20 至 250。重整恢復預設。
- 電腦移動滑鼠查價、按住左鍵平移、滾輪縮放。手機輕點查價、左右滑動平移、雙指縮放。鍵盤可聚焦圖表，用左右鍵移動及加減鍵縮放。
- 加權指數顯示 20、60、120、240 日收盤均線。成交金額顯示 5、10 日均值。K 線與成交金額依收盤相對開盤標色，法人柱依當日買賣超正負標色。
- 法人下拉選單預設外資及陸資，也可查看投信、自營商或三大法人合計。法人累計頁仍可選 3 個月、6 個月、YTD，各從區間第一個交易日開始累加。
- 融資融券明細可選 1、3、6 個月或全部，與圖表縮放互相獨立。預設近 6 個月。

## 版本紀錄

- v0.3.0　新增大盤日 K 與同步副圖、縮放平移、十字線、長期歷史及四次排程。更新 Actions 元件以支援 Node.js 24。
- v0.2.0　新增台新即期匯率與上櫃法人累計圖。
- v0.1.0　GitHub Pages 首版，加入融資融券歷史及上市法人累計。
