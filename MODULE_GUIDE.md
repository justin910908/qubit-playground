# MODULE_GUIDE：如何新增一個主題

新增主題**只需要在 `src/topics/` 加一個資料夾**，平台程式（`src/platform/`、`src/pages/`）一行都不用改：
首頁卡片、路由、中英切換、預設情境、全螢幕、離線快取都會自動涵蓋新主題。

範本請直接看 `src/topics/01-bloch/`。

## 1. 資料夾與檔案

```
src/topics/NN-<id>/        NN 是兩位數序號，<id> 是網址用的 slug（小寫英數與連字號）
  meta.ts                  標題、摘要、順序、分級
  presets.ts               預設情境（講課用的連結）
  logic.ts                 這個主題的純邏輯（不碰 DOM），可單元測試
  Widget.tsx               互動元件（Preact）
  zh.mdx  en.mdx           內容，中英各一份，結構固定
  <id>.test.ts             測試：至少涵蓋 logic.ts 與本主題的 golden cases
```

`tests/content.test.ts` 會自動檢查每個主題資料夾是否符合以下規定，不符合 `npm run check` 就不會過（CI 也會跑同樣的檢查，沒過就不會部署）。

### meta.ts

```ts
import type { TopicMeta } from '../../platform/registry';
const meta: TopicMeta = {
  id: 'bloch',                     // 必須等於資料夾名稱去掉 "NN-"
  order: 1,                        // 首頁排序與上一頁／下一頁
  level: 'basic',                  // 'basic' | 'advanced'
  title: { zh: '…', en: '…' },
  summary: { zh: '…', en: '…' },   // 首頁卡片上的一兩句話
  stepper: false,                  // 逐步型主題設 true，並在 Widget 裡呼叫 useStepKeys（兩者都有，工具列才顯示鍵盤提示）
};
export default meta;
```

### presets.ts

```ts
import type { Preset } from '../../platform/registry';
const presets: readonly Preset[] = [
  { label: { zh: '…', en: '…' }, state: { th: 1.57, basis: 'x' } },
];
export default presets;
```

`state` 的 key 必須是 Widget 傳給 `useUrlState` 的預設物件裡的 key（不認得的 key 會被忽略，預設情境就會少做一件事而沒有任何提示），
值的型別要和預設值相同。平台把它編成網址 hash（`#th=1.57&basis=x`）。
`tests/content.test.ts` 會檢查每個 key 都在預設物件裡、每個值都是有限的數字、字串或布林；它是直接讀原始碼裡的 `const DEFAULTS = { … }`，
所以預設物件**必須用這個名字、寫在模組最外層**（放在 `Widget.tsx` 或同資料夾的 `.ts` 檔都可以）。

網址裡的數字：整數原樣寫出（seed、步數不會被改動），非整數寫成 10 位有效數字。

## 2. 內容（zh.mdx / en.mdx）的固定結構

九個區塊，順序固定，元件由平台注入，**不需要 import**（只 import 自己的 Widget）：

```mdx
import Widget from './Widget.tsx';

<Goal>            一句話：看完這頁你會懂什麼。</Goal>

<Predict>         先猜再動手：一個讓讀者先預測的問題。
  <div slot="answer"> 答案（按鈕按下才顯示）。</div>
</Predict>

<Interactive presets={props.presets} stepper={props.stepper}>
  <Widget client:load lang="zh" />          ← en.mdx 寫 lang="en"
</Interactive>

<Tasks>           3–5 個 <Task>，每個裡面必須有一個 <Expect>（你應該會看到什麼）。
  <Task> 操作說明 <Expect> 預期現象，盡量給數字。</Expect></Task>
</Tasks>

<Analogy>         給工程師的類比。裡面必須有 <Limit>（類比在哪裡失效）。</Analogy>

<Misconceptions>  至少一個 <Myth claim="誤解的說法"> 更正 </Myth>。</Misconceptions>

<SelfCheck>       剛好 3 個 <Q>，每個裡面一個 <A>（解釋，預設收合）。</SelfCheck>

<MathDetails>     可展開的數學細節。所有近似式都要寫適用範圍。</MathDetails>

<References>      Nielsen & Chuang 的章節編號（§x.y），加上至少一篇附 DOI 的論文。</References>
```

MDX 寫作注意：

- JSX 標籤與 Markdown 內文之間**留一個空行**，內文才會被當成 Markdown 解析（粗體、數學式）。
- 數學式用 `$…$` 與 `$$…$$`（KaTeX，在 build 時轉好）。`<Myth claim="…">` 的 `claim` 是純文字屬性，不能放數學式。
- 文字越短越好。專有名詞第一次出現時中英並列，符號第一次出現時解釋（讀者沒學過 bra-ket）。
- 中英兩份的任務數與誤解數必須相同。

## 3. 互動元件（Widget.tsx）

```tsx
export default function Widget({ lang }: { lang: Lang }): JSX.Element
```

規則：

1. **物理只能來自 `src/core/`**（或本主題 `logic.ts` 中、有測試的純函式）。不要在元件裡手寫機率公式。
   量子量測的機率一律由 Born rule 算出（熱平衡佔據率、古典對照的成功率是公式值，用 `kind="formula"` 標示）；需要新的物理公式時，先寫進 `docs/physics.md`，再放進 `src/core/` 並加測試。
2. **狀態放在網址**：`const [s, set] = useUrlState(DEFAULTS)`。`DEFAULTS` 是模組層級常數，值只能是 number / string / boolean。
   講者要能把目前畫面存成連結。短暫的動畫狀態可以用 `useState`。
   **從網址讀回來的值不可信任**：型別會對，但數值可以是任何東西（別人可以手改連結，例如 `#shots=1e12`、`#shots=0`、`#seed=-3.7`）。
   使用前一律先收斂到合法範圍：seed 用 `clampSeed`（`controls.tsx`），取樣次數用 `clampShots`（`useSampler.ts`）
   或只接受選單裡有的值，其餘的滑桿值用 `Math.min`／`Math.max` 夾住，列舉字串不認得就退回預設值。
   收斂後的值要**同時**用在計算與顯示（例如取樣次數既是送去取樣的次數、也是把次數換成頻率時的除數）。
3. **精確與取樣分開標示**：任何顯示機率（或其他算出來的物理量）的地方都放一個 `ModeBadge`，共三種：

   | 寫法 | 顯示（中／英） | 用在 |
   |---|---|---|
   | `<ModeBadge sampled={false} lang={lang} />` | 精確機率（Born rule）／Exact probability (Born rule) | 由狀態依 Born rule 算出的機率 |
   | `<ModeBadge sampled lang={lang} shots={n} />` | 取樣結果（n 次）／Sampled (n shots) | 帶 seed 的亂數取樣得到的頻率 |
   | `<ModeBadge kind="formula" lang={lang} />` | 公式值（未取樣）／Formula value (not sampled) | 直接由封閉公式算出、與狀態向量無關的量（例如熱光子數） |

   取樣次數由徽章自己寫成「n 次／n shots」，**不要另外寫「N = …」**：N 在 Grover 是項目數、在 Shor 是要分解的數。
   取樣一律用可設定 seed 的 `makeRng`，並提供 `<SeedInput>`。同一個 seed 必須得到同一個結果。
   `SeedInput` 在打字時就會送出新的 seed（欄位空白時除外），所以狀態改變時清掉舊結果，讀者按一次「取樣」就會抽樣。
4. **耗時的 Monte Carlo 放 Web Worker**：一般的多項式取樣用 `useSampler()`（`src/platform/ui/useSampler.ts`）。
   `sampler.run(jobs)` **不會替你修正壞的輸入**：取樣次數不是 1 到 `MAX_SHOTS`（一千萬）之間的整數、seed 不是有限的數、
   或 `probs` 不是機率分佈（有小於 −10⁻¹² 的負值、NaN、總和不是 1）時，它不取樣，而是把 `sampler.error` 設成 true、`sampler.counts` 設成 null。
   （如果它悄悄把次數改掉，畫面上的頻率就會用錯的除數算出來。）請在元件裡顯示 `sampler.error`，不要沿用舊的結果。
   狀態改變時呼叫 `sampler.clear()`，進行中的工作會被放棄。`sampler.run()` 一開始就會清掉舊的 `counts`。
   若用 effect 在狀態改變時清除，要先記下「最後一次送出取樣時的狀態」（ref），狀態相同就不要清，否則可能把剛送出的那一次取消掉。
   需要自訂計算時，在主題資料夾內放自己的 `*.worker.ts`，用 `new Worker(new URL('./x.worker.ts', import.meta.url), { type: 'module' })`。
5. **逐步型主題**：`meta.stepper = true`，並用 `useStepKeys({ next, prev, reset })` 接上鍵盤（可另外給 `last`，接 End 鍵）。規則由平台決定，不必自己判斷：
   - `→` 下一步、`←` 上一步、`R` 回到起點：在整頁有效；但正在文字／數字輸入框、下拉選單裡，或按著 Ctrl／Alt／Meta 時不作用
     （按著 Shift 時方向鍵也不作用）。焦點在滑桿上時，方向鍵照常移動滑桿，不會換步。
   - `Space`／`Page Down` 下一步、`Page Up` 上一步、`Home` 回到起點、`End` 最後一步：**只在全螢幕時**有效（簡報筆），平常照舊捲動頁面。
     焦點在按鈕、核取方塊或 `role="button"` 的元素上時，`Space` 仍然是「按下它」；連結只由 Enter 開啟，所以 `Space` 照樣是下一步。
   - `reset` 只回到起點（步驟 0、k = 0…），保留讀者選好的題目；工具列的「重設」按鈕才會把所有參數還原成預設值。
   - 自己畫的可點擊元素請用 `<button>`，或加上 `role="button"`、`tabindex="0"` 並同時處理 Enter 與 Space。
6. **動畫**：`const tween = useTween()`；`tween(毫秒, frame, done)` 開始（會取消進行中的那一個），`tween.cancel()` 立刻停止，
   `tween.finish()` 直接跳到結尾。**被取消或被取代的動畫不會呼叫 `done`**，所以不要把「寫入狀態」放在 `done` 裡：
   先 `set(新狀態)`，再只用動畫去畫中間的過程；狀態被其他途徑改變（預設情境、重設、拖曳、量測）時呼叫 `tween.cancel()`。
7. **投影可讀**：尺寸用 `em`（全螢幕時整個元件的字級會放大，1280 px 寬時約為平常的 1.3 倍，寬螢幕上限 30 px）。
   使用 `global.css` 裡的 `.w`、`.w-grid`、`.w-col`、`.w-panel`、`.w-row`、`.w-explain`、`.w-note`、`.w-table`、`.btn` 等類別。
   `.w-col.sticky` 讓主圖在另一欄捲動時留在畫面上（講課模式兩欄時也有效）。
   顏色只用 CSS 變數（`var(--accent)`、`var(--c0)`…），深淺色主題才會都正確（這些顏色在兩種主題下對背景的對比都 ≥ 4.5:1，有測試）。
   圖表的 `width` 比預設的 460 寬很多時，把它包在 `<div class="w-scroll">` 裡：窄螢幕上它會保持最小寬度並可左右捲動，
   而不是把字縮到看不見。送出前用 `node tools/smoke.mjs --fullscreen --width 1280 --height 720` 確認全螢幕時沒有東西左右超出畫面
   （內容比螢幕高時要往下捲，這一點不檢查）。
   可能比面板寬的表格，包在 `<div class="w-table-scroll">` 裡，它會在面板內左右捲動，不會蓋過面板邊框。
   自己畫的 SVG 裡，會被曲線或參考線穿過的文字加上 `class="halo"`（面板底色的描邊），並寫在那些線之後（後寫的畫在上面）。
8. **雙語**：元件內的字串放在檔案開頭的 `const T = { zh: {…}, en: {…} }`。
9. **不載入任何外部資源**（CDN、字型、圖片、分析）。圖一律用 SVG 或 canvas 自己畫。
   Widget 裡若要顯示連到新網站的連結（zh.mdx／en.mdx 裡的連結不受限），要先把該網域加進 `tools/offline-lib.mjs` 的 `SCRIPT_URL_HOSTS`，否則 build 的離線檢查會失敗。
10. **Bloch 球只表示單一量子位元**。多量子位元時只能傳入約化態的 Bloch 向量。
    箭頭轉到球的背面時不能直接拖曳（拖曳只會轉動視角），說明文字要告訴讀者先把球轉過來。
11. **給螢幕閱讀器的文字**：`Bars` 與 `AmplitudeBars` 會自動把數值寫進 `aria-label`（你給的 `ariaLabel` 會放在前面當標題）；
    `Curve` 會把圖上看得到的文字（座標軸標題、圖例、標記與參考線的標籤）放進 `aria-label`，曲線的數值不會逐點列出，
    需要時請用 `ariaLabel` 補一句話說明曲線的走勢。有 `onPick` 的 `Bars`（32 根以內）每一根都能用 Tab 聚焦、用 Enter／Space 選取。

平台提供的共用元件（`src/platform/ui/`）：

| 檔案 | 內容 |
|---|---|
| `hooks.ts` | `useUrlState`、`useStepKeys`、`useTween`（動畫）、`useRedrawTick`（主題、全螢幕或螢幕縮放比例改變時重畫 canvas） |
| `controls.tsx` | `Slider`、`Tabs`、`Readout`、`ModeBadge`、`SeedInput`、`clampSeed`、`SEED_MAX`、`Exponents`／`SvgExponents`（把 `sci()` 的上標字元畫成一般大小的數字再抬高，分別用在 HTML 與 SVG `<text>` 裡） |
| `charts.tsx` | `Bars`（長條圖，可疊精確值虛線與誤差棒；`valueDigits` 設定數值標籤的小數位數，預設 3）、`Curve`（折線圖）、`AmplitudeBars`（振幅大小＋相位顏色）、`PhaseLegend` |
| `BlochSphere.tsx` | 可拖曳的 Bloch 球（canvas）；箭頭顏色可以用 CSS 變數（例如 `var(--c2)`），標籤位置由平台避開重疊 |
| `format.ts` | `fx`、`piFrac`、`deg`、`sci`、`pct`、`ket`、`phaseColor`（`sci` 遇到 NaN 顯示「—」、無限大顯示「∞」） |
| `useSampler.ts` | 取樣用 Web Worker 的 hook，以及 `clampShots`、`MAX_SHOTS` |

平台內部、主題通常不必直接使用的純函式（都有測試，在 `tests/platform.test.ts`）：
`src/platform/keys.ts`（鍵盤規則）、`timing.ts`（動畫與延遲寫入）、`urlstate.ts`（網址狀態的編碼與解碼）、
`worker/jobs.ts`（取樣工作的檢查與計算）、`ui/blochcamera.ts`（Bloch 球的投影與拖曳判定）、`ui/blochlabels.ts`（Bloch 球的標籤位置與顏色）、`ui/chartmath.ts`（座標軸刻度）、`ui/labels.ts`（徽章與圖表的文字）。

## 4. 測試

- `logic.ts` 的每個函式都要有測試；動畫或圖上畫的東西若是「另一條計算路徑」，要測它和 core 的結果一致
  （例：Bloch 主題測「動畫的轉軸與角度」和「閘矩陣作用後的 Bloch 向量」相同）。
- 把這個主題的 golden cases 寫成測試。**不可為了讓測試通過而修改期望值或放寬容差**；
  若認為數值有錯，寫進 `NEEDS_REVIEW.md` 並附推導。
- 在 `VERIFICATION.md` 加 3 個可以手算的案例；在 `docs/physics.md` 加上本主題用到的公式、假設、適用範圍、出處。
- 出處必須實際查證（DOI 連得到、標題作者相符）。查不到就寫「未查證」並列進 `NEEDS_REVIEW.md`。

## 5. 送出前

```
npm run check      # lint + 型別檢查 + 全部測試
npm run build      # 產生 dist/ 與離線用的 service worker
npm run preview    # 另開一個終端機
node tools/smoke.mjs --shots some/dir     # 用無頭瀏覽器開每一頁，檢查 console 錯誤、有沒有連到站外，並截圖
node tools/smoke.mjs --fullscreen --width 1280 --height 720 --only topics   # 講課模式：全螢幕時有沒有東西左右超出畫面（要往下捲的不算）
node tools/smoke.mjs --offline            # 切斷網路後，每一頁是否都能從離線快取開啟
```

## 6. 用語與物理的硬性規定（摘自 docs/physics.md）

- 量子位元排序採 Nielsen & Chuang：最上面的線是 q0，是 ket 最左邊的位元。
- `rz(θ) = exp(−iθZ/2)`，`rx`、`ry` 同理。
- 不寫「同時嘗試所有答案」。Grover 是平方加速。不寫量子電腦時程預測；資源估計只引用有日期的文獻並標年份。
- 「ECC」只指 Error Correction Code；橢圓曲線密碼寫 ECDSA、ECDH 或全名。
- 分清楚物理量子位元與邏輯量子位元、頻率與角頻率。
- 密碼學示範一律標示「教學玩具，不安全，請勿實際使用」。標準文件的數字必須從原文件查證並附連結。
- 做量子錯誤更正主題時標明雜訊模型（code capacity、phenomenological、circuit level）。
- 不複製任何網站、教科書、論文的文字與圖片；不放未發表的實驗數據、照片、廠商圖面或商標；已發表的數值只能少量引用，並標明出處與年份。
