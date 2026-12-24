# Qubit Playground

量子計算的互動教材：每個主題一頁，核心是一個可以動手操作的模擬，讓你自己拉參數、看結果、修正直覺。

**線上網址：<https://justin910908.github.io/qubit-playground/>**　·　[English README](README.en.md)

文字型的量子計算介紹已經有人寫得很好，本站不重寫文章，只做讀文章得不到的東西：互動。

## 主題

| # | 主題 | 你可以動手做的事 |
|---|---|---|
| 1 | 量子位元與 Bloch 球 | 拖曳球上的狀態、套用閘看它繞哪個軸轉、在 Z／X／Y 基底量測與取樣 |
| 2 | 干涉 | 調相位看兩條路徑的振幅相加或相消；中間多量一次，條紋消失 |
| 3 | 糾纏與 CHSH | 用兩個閘做 Bell 態、看約化態縮到球心、調量測角度讓 S 超過 2 |
| 4 | Deutsch 演算法 | 逐閘前進後退，看 phase kickback 怎麼發生 |
| 5 | QFT、週期尋找與 Shor | 看週期變成尖峰；N = 15、21 的 Shor 從頭走到因數（含失敗情況） |
| 6 | Grover | 看振幅被放大、幾何上每次轉 2θ、迭代太多次反而變差 |
| 7 | 稀釋冷凍機與熱光子 | 調頻率與溫度，算熱光子數，看 GHz 的量子位元為什麼要放在 mK |

每頁結構相同：一句話目標 → 先猜再動手 → 互動元件 → 引導任務 → 給工程師的類比與其極限 → 常見誤解 → 自我檢查 → 數學細節 → 出處。

## 講課模式

- 互動元件可全螢幕（按 `F`），字會放大到投影看得清楚。
- 狀態編碼在網址裡：調好後按「複製目前狀態的連結」即可事先準備情境；每頁附預設情境。
- 逐步型主題支援鍵盤：`→` 下一步、`←` 上一步、`R` 回到起點（正在輸入框裡打字時不作用）。
  全螢幕時簡報筆的按鍵也有效：`Space`／`Page Down` 下一步、`Page Up` 上一步、`Home` 回到起點；
  不在全螢幕時這幾個鍵照常捲動頁面。
- 網站在線上開過一次之後離線可用（service worker 預先快取全站；有網路時頁面仍先向伺服器要最新版，3 秒內沒有回應才改用快取）。
  沒有網路的場地也可以在本機跑 `npm run preview`。

## 物理正確性

「物理正確，而且看得出為什麼正確」是本站的第一優先。

- 全站慣例、每個主題的公式、假設、適用範圍與出處：[`docs/physics.md`](docs/physics.md)
- 可以用紙筆核對的案例：[`VERIFICATION.md`](VERIFICATION.md)
- 還需要人工核對的事項：[`NEEDS_REVIEW.md`](NEEDS_REVIEW.md)
- 測試分四層：一份固定的 golden cases（`tests/golden.test.ts`）；封閉式對暴力模擬；與 Qiskit（版本鎖定）隨機電路逐一比對；
  以及一支獨立撰寫的程式，替另外 100 個案例各自算出答案，再與本站的模擬核心逐項比對——它由一個自動化的 agent 產生，只拿到 `docs/physics.md` 與這些案例的輸入、沒看過這裡的程式。
  第四層不是人工審查；物理內容的人工核對進度記在 `NEEDS_REVIEW.md`。

發現錯誤請開 [issue](https://github.com/justin910908/qubit-playground/issues)。

## 開發

需要 Node.js ≥ 22.23.4（建議 24）。

```bash
npm ci
npm run dev        # 開發伺服器 http://localhost:4321/qubit-playground/
npm run check      # lint + 型別檢查 + 測試
npm run build      # 輸出 dist/（含離線用的 sw.js，並檢查沒有外部資源）
npm run preview    # 預覽 build 結果
npm run smoke      # 需先 build 並開著 preview：用無頭瀏覽器開每一頁，檢查錯誤與有沒有連到站外
```

`node tools/smoke.mjs --fullscreen --width 1280 --height 720` 另外檢查講課模式（全螢幕）有沒有東西左右超出畫面（內容比螢幕高時要往下捲，這一點不檢查）；
`node tools/smoke.mjs --offline` 會在最後切斷網路，把每一頁再從離線快取開一次。

`npm run preview` 會在 `localhost:4321` 註冊離線用的 service worker；之後在同一個位址跑 `npm run dev` 時，
開發版的頁面會自動把它移除並重新載入一次，不會看到舊的快取內容。
萬一還是看到舊內容：瀏覽器的開發者工具 → Application → Service Workers → Unregister（或清除 `localhost:4321` 的網站資料）。

### 部署

推送到 `main` 之後，GitHub Actions（[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml)）會自動執行：lint → 型別檢查 → 測試 → build → 部署到 GitHub Pages；任何一步失敗就不部署。
Pull request 只檢查、不部署。GitHub Pages 的來源要設成「GitHub Actions」（Settings → Pages）。

重新產生 Qiskit 參考資料（平常不需要）：

```bash
python -m venv tools/.venv
tools/.venv/Scripts/pip install -r tools/requirements.txt   # macOS/Linux: tools/.venv/bin/pip
tools/.venv/Scripts/python tools/gen_reference.py
```

- 架構與技術選擇：[`PLAN.md`](PLAN.md)　·　取捨紀錄：[`DECISIONS.md`](DECISIONS.md)
- 新增主題：[`MODULE_GUIDE.md`](MODULE_GUIDE.md)（只需新增一個資料夾，不必改平台程式）
- 模擬核心 `src/core/` 是不依賴 UI 的純 TypeScript 函式庫：state-vector、density matrix 與雜訊通道、stabilizer／Pauli frame、厄米矩陣對角化、可設定 seed 的亂數。

## 隱私

純靜態網站：無後端、無登入、不蒐集個資、不放追蹤型分析、不載入任何外部資源
（`npm run build` 的最後一步會檢查成品，發現任何外部資源就失敗；`npm run smoke` 再用瀏覽器實際確認沒有對站外的連線）。

## 授權

- 程式碼：[MIT](LICENSE)
- 教材內容（文字與圖）：[CC BY-NC-SA 4.0](LICENSE-CONTENT.md)
- 第三方元件（KaTeX 及其字型、Preact、Astro 等）：[各自的授權全文](public/THIRD-PARTY-LICENSES.txt)

© 2026 Yu-Che (Justin) Lee
