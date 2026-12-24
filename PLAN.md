# PLAN

Qubit Playground：量子計算的互動教材。每個主題一頁，核心是一個可以動手操作的模擬。
文字型的介紹別人已經做得不錯，本站只做「讀文章得不到的東西」——互動；文字越短越好，深入閱讀連出去。

最高原則：**物理正確，而且看得出為什麼正確**，比主題多重要。

## 1. 讀者與用途

- 主要讀者：電機／資工背景的工程師（熟數位電路、FPGA／ASIC、韌體、錯誤更正碼、線性代數；沒學過量子力學）。次要：物理系大學生。
- 用途一：講課時投影操作（全螢幕、字放大、狀態存在網址、逐步型主題可用鍵盤），學員課後自己玩。
- 用途二：公開給任何想學的人。

## 2. 技術選擇與理由

| 選擇 | 理由 |
|---|---|
| **Astro（靜態輸出）+ MDX** | 內容頁是靜態 HTML，只有互動元件需要 JS（islands）。MDX 讓內容與元件放在同一份檔案，中英各一份。build 時把 KaTeX 轉好，瀏覽器不必載入數學排版引擎。 |
| **Preact（互動元件）** | 元件有很多滑桿與連動讀數，需要宣告式的狀態管理；Preact 執行期只有幾 kB，API 與 React 相同，之後維護的人容易上手。 |
| **TypeScript strict** | 模擬核心是數值程式，`noUncheckedIndexedAccess` 等嚴格選項能擋掉一類索引錯誤。 |
| **不用 3D／圖表函式庫** | Bloch 球用 canvas 正交投影自己畫，圖表用 SVG 自己畫。依賴少、離線包小、投影時可控。 |
| **KaTeX** | 可以在 build 時就把公式排好，瀏覽器不必載入排版引擎；字型與 CSS 由 npm 套件打包，不走 CDN。版本釘在 `rehype-katex` 所用的那一版，公式與樣式表才會一致（`DECISIONS.md` 第 41 條）。 |
| **Vitest** | 與 Vite／Astro 同一套轉譯設定，測試可直接 import 核心。 |
| **手寫 service worker** | 要能離線使用，依賴又越少越好；`tools/make-sw.mjs` 在 build 後列出所有檔案做 precache，不引入 Workbox。頁面採「先連網路，連不上或 3 秒內沒有回應才用快取」，其他檔案（腳本、樣式、字型，檔名帶內容雜湊）採「先用快取」（邏輯在 `tools/sw-lib.mjs`，有測試）。 |
| **版本鎖定** | `package.json` 全部寫死版本（無 `^`），並提交 `package-lock.json`；Python 參考資料用 `tools/requirements.txt` 鎖定。 |

執行期依賴只有：`astro`、`@astrojs/mdx`、`@astrojs/markdown-remark`、`@astrojs/preact`、`preact`、`katex`、`remark-math`、`rehype-katex`。

## 3. 架構

```
src/core/        模擬核心：純 TypeScript 函式庫，不依賴 UI、不碰 DOM（ESLint 規則強制）
  matrix.ts        複數方陣
  gates.ts         閘的矩陣
  statevector.ts   state-vector 模擬器（≤ 20 量子位元）、量測、取樣、約化態、QFT
  density.ts       density matrix 與雜訊通道（Kraus）
  stabilizer.ts    CHP stabilizer tableau、Pauli frame（給量子錯誤更正用）
  hermitian.ts     小型厄米矩陣對角化（複數 Jacobi）
  numbertheory.ts  gcd、模冪、求階、連分數
  algorithms.ts    各主題的封閉式（Grover、Shor 相位估計分佈、CHSH、熱光子…）
  rng.ts           可設定 seed 的亂數與多項式取樣
src/platform/    平台：版面、九段式頁面元件、共用 UI（滑桿、圖表、Bloch 球）、網址狀態、取樣用 Web Worker
src/topics/      每個主題一個資料夾（內容 MDX 中英各一、互動元件、預設情境、測試）
src/pages/       路由（首頁、主題頁、關於頁；中文在 /，英文在 /en/）
tests/           golden cases、核心單元測試、Qiskit 參考比對、獨立驗算比對、內容結構檢查、平台與工具的測試
tools/           gen_reference.py（Qiskit 參考資料）、make-sw.mjs＋sw-lib.mjs（產生離線用的 service worker）、
                 check-offline.mjs＋offline-lib.mjs（檢查成品沒有外部資源）、smoke.mjs＋smoke-lib.mjs（無頭瀏覽器冒煙測試）
.github/workflows/deploy.yml  GitHub Actions 流程：檢查、build、部署
docs/physics.md  全站物理慣例與每個主題的公式、假設、適用範圍、出處
```

- 新增主題只需新增 `src/topics/NN-id/`，平台用 `import.meta.glob` 自動發現（見 `MODULE_GUIDE.md`）。
- 元件狀態編碼在網址 hash；預設情境就是一組 hash 連結。
- 取樣類計算走 Web Worker（`src/platform/worker/sampler.worker.ts`）。

## 4. 正確性的四層防線

1. **golden cases**（`tests/golden.test.ts`）：一份固定的數值清單（列在該檔案裡），容許誤差 1e-6 × max(1, |期望值|)，也就是期望值不大於 1 時為絕對誤差 1e-6；整數結果要求完全相等，兩個熱光子案例比對四捨五入後的值（見 `DECISIONS.md` 第 24 條）。
2. **封閉式 vs 暴力模擬**（`tests/core.test.ts`）：例如 Grover 封閉式對顯式 oracle＋擴散、Shor 相位估計分佈對完整雙暫存器 state-vector、QFT 電路對 DFT 定義。
3. **外部參考**（`tests/reference.test.ts`）：Qiskit（版本鎖定）跑 39 個隨機電路、numpy 算 6 個隨機厄米矩陣本徵值，逐一比對。
4. **獨立驗算**（`tests/independent.test.ts`）：一支獨立撰寫的程式算出 12 類共 100 個案例，再與核心逐項比對。它由一個自動化流程產生，只拿到 `docs/physics.md` 與輸入、沒看過實作。這一層不是人工審查；物理內容的人工核對記在 `NEEDS_REVIEW.md`。

每個主題另有自己的測試，檢查「畫面上畫的東西」與核心結果一致。

已知限制：手機寬度下圖表的座標字很小（390 px 寬時多半約 6 px），主要數值另外以一般文字列出；投影與桌機不受影響（`NEEDS_REVIEW.md` C 節）。

## 5. 第一批主題

| # | 主題 | 互動重點 | physics.md |
|---|---|---|---|
| 1 | 量子位元與 Bloch 球 | 可拖曳的球、閘＝旋轉動畫、三種基底量測與取樣、全域相位 vs 相對相位 | §1 |
| 2 | 干涉 | H–φ–H、兩條路徑的相量相加、中間量測使條紋消失 | §2 |
| 3 | 糾纏與 CHSH | 兩個閘做 Bell 態、約化態縮到球心、CHSH 的 S 值與取樣誤差 | §3 |
| 4 | Deutsch 演算法 | 逐閘前進後退、完整狀態、phase kickback、古典查詢對照 | §4 |
| 5 | QFT、週期尋找與 Shor | 週期輸入的頻譜與洩漏、N=15／21 完整走一遍（含失敗情況）、兩張帳單 | §5 |
| 6 | Grover | 振幅長條、二維幾何、迭代過頭、平方加速 | §6 |
| 7 | 稀釋冷凍機與熱光子 | 自繪示意圖、頻率／溫度滑桿、Bose–Einstein 光子數 | §7 |

每個主題的公式、慣例、假設、適用範圍與出處都列在 `docs/physics.md` 對應章節。

## 6. 核心裡目前頁面沒有用到的功能

模擬核心比頁面需要的多一些；這些功能都有測試：

- `density.ts` 的雜訊通道（bit flip、phase flip、depolarizing、amplitude／phase damping），慣例見 `docs/physics.md` §8.1
- `stabilizer.ts`：CHP stabilizer tableau 與 Pauli frame，慣例見 §8.2
- `hermitian.ts`：小型厄米矩陣對角化，慣例見 §8.3
- `algorithms.ts` 的 `repetitionLogicalError`：重複碼（多數決）的邏輯錯誤率

## 7. 部署與 CI

- 每次推送到 `main`，GitHub Actions（`.github/workflows/deploy.yml`）依序執行 `npm ci` → lint → 型別檢查 → 測試 → build（最後一步產生 service worker 並檢查沒有外部資源）→ 部署到 GitHub Pages；任何一步失敗就不部署。
- Pull request 只檢查、不部署。GitHub Pages 的來源是「GitHub Actions」（`build_type=workflow`）。
- 純靜態：無後端、無登入、無 cookie、無追蹤、無外部資源。
