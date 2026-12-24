# 物理慣例與公式（docs/physics.md）

本檔是全站唯一的物理規格。模擬核心 `src/core/`、每個主題頁、所有測試都以這裡為準。
若實作與本檔不一致，以本檔為準並修正實作；若本檔有錯，改本檔並記入 `NEEDS_REVIEW.md`。

出處代號（[NC]、[CHSH] 等）對應檔尾的「出處」一節。標示「未查證」者同時列於 `NEEDS_REVIEW.md`。

---

## 0. 全站慣例

### 0.1 符號
- 量子位元（qubit）的計算基底為 $|0\rangle=\binom{1}{0}$、$|1\rangle=\binom{0}{1}$。
- $|{+}\rangle=(|0\rangle+|1\rangle)/\sqrt2$，$|{-}\rangle=(|0\rangle-|1\rangle)/\sqrt2$，
  $|{+i}\rangle=(|0\rangle+i|1\rangle)/\sqrt2$，$|{-i}\rangle=(|0\rangle-i|1\rangle)/\sqrt2$。
- 虛數單位 $i$；複數共軛 $z^*$；厄米共軛 $U^\dagger$。

### 0.2 量子位元排序（Nielsen & Chuang 慣例）
- 電路圖**最上面的線是第 0 顆量子位元 q0，對應 ket 最左邊的位元**。
- $n$ 個量子位元的基底態 $|b_0 b_1\dots b_{n-1}\rangle$ 在狀態向量中的索引是
  $\text{index}=\sum_{k} b_k\,2^{\,n-1-k}$（q0 是最高位元，big-endian）。
  例：兩個量子位元時 $|q_0q_1\rangle=|10\rangle$ 的索引是 2。
- 注意：Qiskit 用相反的 little-endian。`tools/gen_reference.py` 產生參考資料時已做位元反轉。
- 多量子位元閘的矩陣，以「閘的量子位元引數清單」的順序為基底順序，第一個引數是最高位元。
  例：`cx(control, target)` 的 4×4 矩陣以 $|{\rm control},{\rm target}\rangle$ 排列。

### 0.3 閘的定義
Pauli 矩陣：
$X=\begin{pmatrix}0&1\\1&0\end{pmatrix}$，
$Y=\begin{pmatrix}0&-i\\i&0\end{pmatrix}$，
$Z=\begin{pmatrix}1&0\\0&-1\end{pmatrix}$。

| 名稱 | 矩陣 |
|---|---|
| `h` | $\frac{1}{\sqrt2}\begin{pmatrix}1&1\\1&-1\end{pmatrix}$ |
| `s` | $\mathrm{diag}(1,\,i)$；`sdg` $=\mathrm{diag}(1,\,-i)$ |
| `t` | $\mathrm{diag}(1,\,e^{i\pi/4})$；`tdg` $=\mathrm{diag}(1,\,e^{-i\pi/4})$ |
| `p(λ)`（相位閘） | $\mathrm{diag}(1,\,e^{i\lambda})$ |
| `rx(θ)` | $e^{-i\theta X/2}=\begin{pmatrix}\cos\frac\theta2&-i\sin\frac\theta2\\-i\sin\frac\theta2&\cos\frac\theta2\end{pmatrix}$ |
| `ry(θ)` | $e^{-i\theta Y/2}=\begin{pmatrix}\cos\frac\theta2&-\sin\frac\theta2\\ \sin\frac\theta2&\cos\frac\theta2\end{pmatrix}$ |
| `rz(θ)` | $e^{-i\theta Z/2}=\mathrm{diag}(e^{-i\theta/2},\,e^{i\theta/2})$ |
| `cx(c,t)` | $|0\rangle\langle0|\otimes I+|1\rangle\langle1|\otimes X$ |
| `cz(a,b)` | $\mathrm{diag}(1,1,1,-1)$ |
| `cp(λ)(a,b)` | $\mathrm{diag}(1,1,1,e^{i\lambda})$ |
| `swap(a,b)` | 交換兩個量子位元 |

- 一般旋轉：$R_{\hat n}(\alpha)=e^{-i\alpha\,\hat n\cdot\vec\sigma/2}=\cos\frac\alpha2\,I-i\sin\frac\alpha2\,(n_xX+n_yY+n_zZ)$。
  它讓 Bloch 向量繞 $\hat n$ 軸依**右手定則**轉 $\alpha$。
- `p(λ)` 與 `rz(λ)` 只差全域相位：$p(\lambda)=e^{i\lambda/2}\,rz(\lambda)$。
  同理 $Z=i\,rz(\pi)$、$S=e^{i\pi/4}rz(\pi/2)$、$T=e^{i\pi/8}rz(\pi/4)$、$X=i\,rx(\pi)$、$Y=i\,ry(\pi)$。
  $H=i\,R_{\hat n}(\pi)$，$\hat n=(1,0,1)/\sqrt2$。

### 0.4 量測與機率（Born rule）
- 對狀態 $|\psi\rangle=\sum_x c_x|x\rangle$ 在計算基底量測，得到 $x$ 的機率是 $P(x)=|c_x|^2$。
- 量測單一量子位元 $q$ 得到 $b$ 的機率是所有該位元為 $b$ 的 $|c_x|^2$ 之和；量測後把不符的振幅歸零並重新歸一化。
- 沿 Bloch 軸 $\hat m$ 量測（可觀測量 $\hat m\cdot\vec\sigma$，結果 $\pm1$）：$P(\pm)=\frac{1\pm\vec r\cdot\hat m}{2}$，量測後 Bloch 向量為 $\pm\hat m$。
- 所有量測機率都由 Born rule 算出；熱平衡的激發態佔據率、平均光子數、古典搜尋的成功率則直接由各自的公式算出。
  畫面上「精確機率」、「取樣結果」與「公式值（未取樣）」分開標示。
- 取樣：$N$ 次獨立量測中，事件機率為 $p$ 時，次數服從二項分佈，估計值 $\hat p$ 的標準誤差為 $\sqrt{p(1-p)/N}$。
  亂數產生器是可設定 seed 的 sfc32（以 splitmix32 展開 seed），同 seed 同結果。
  seed 應為 $0$ 到 $2^{32}-1$ 的整數，每個整數對應一串不同的亂數。其他有限數值會先捨去小數（向零）、再取 $\bmod 2^{32}$，
  所以 0.5 與 0、$2^{32}+1$ 與 1 是同一串；不是有限數值的 seed（NaN、$\pm\infty$）視為錯誤。
- 取樣函式只接受機率分佈：每一項是有限數值且 $\ge0$（$-10^{-12}$ 到 0 之間視為浮點誤差，當成 0）、總和與 1 相差不超過 $10^{-9}$（只容許浮點誤差）。
  不符合就報錯，**不會自動重新歸一化**，以免把不是 Born rule 算出來的數字畫成「取樣結果」。取樣次數必須是 $0$ 到 $2^{31}-1$ 的整數（頁面上的取樣器另外限制為 1 到 10 000 000）。

### 0.5 Bloch 球
- 純態 $|\psi\rangle=\cos\frac\theta2|0\rangle+e^{i\varphi}\sin\frac\theta2|1\rangle$（已去掉全域相位），$0\le\theta\le\pi$，$0\le\varphi<2\pi$。
- Bloch 向量 $\vec r=(\sin\theta\cos\varphi,\ \sin\theta\sin\varphi,\ \cos\theta)$。
  $|0\rangle$ 在 $+z$（北極）、$|1\rangle$ 在 $-z$、$|{+}\rangle$ 在 $+x$、$|{+i}\rangle$ 在 $+y$。
- 一般（含混合態）：$\rho=\frac12(I+\vec r\cdot\vec\sigma)$，
  $r_x=2\,\mathrm{Re}\,\rho_{01}$、$r_y=-2\,\mathrm{Im}\,\rho_{01}$、$r_z=\rho_{00}-\rho_{11}$；
  purity $\mathrm{Tr}\rho^2=\frac{1+|\vec r|^2}{2}$。
- **Bloch 球只表示單一量子位元**。多量子位元的糾纏態只能顯示各自的約化態（reduced state）
  $\rho_A=\mathrm{Tr}_B\,|\psi\rangle\langle\psi|$，其 Bloch 向量長度 $<1$。
- 正交的兩個態在球上互為對蹠點（夾角 180°，不是 90°）：$|\langle\psi_1|\psi_2\rangle|^2=\frac{1+\vec r_1\cdot\vec r_2}{2}$。

### 0.6 單位與常數（SI 2019 精確值）
- $h=6.626\,070\,15\times10^{-34}$ J·s，$k_B=1.380\,649\times10^{-23}$ J/K，$e=1.602\,176\,634\times10^{-19}$ C。
- 頻率 $f$（Hz）與角頻率 $\omega=2\pi f$（rad/s）分開寫。能量以 $E/h$ 表示時標明單位 Hz（或 GHz）。

### 0.7 用語
- 本站「ECC」只指 Error Correction Code（錯誤更正碼）。橢圓曲線密碼一律寫 ECDSA、ECDH 或全名。
- 「物理量子位元」（physical qubit）與「邏輯量子位元」（logical qubit）分開寫。
- PQC（後量子密碼）是跑在古典硬體上的演算法，不是 QKD（量子金鑰分發）。
- 不寫「量子電腦同時嘗試所有答案」。不寫量子電腦時程預測；資源估計只引用有日期的文獻。

---

## 1. 量子位元與 Bloch 球

- 公式：§0.3–0.5。
- 全域相位：$e^{i\gamma}|\psi\rangle$ 與 $|\psi\rangle$ 對任何量測給出相同機率；元件中另外保留 $\gamma$ 只是為了讓讀者看到「兩個振幅的相位一起轉、但球上的點不動」。
- 相對相位 $\varphi$ 可觀測：Z 基底看不到（$P(0)=\cos^2\frac\theta2$ 與 $\varphi$ 無關），X 基底 $P(+)=\frac{1+\sin\theta\cos\varphi}{2}$、Y 基底 $P(+i)=\frac{1+\sin\theta\sin\varphi}{2}$。
- 假設：理想純態、理想投影量測、沒有雜訊。
- golden：$H|0\rangle=(1,1)/\sqrt2$；$rx(\pi/2)|0\rangle$ 的 Bloch 向量 $=(0,-1,0)$。
- 出處：[NC] §1.2、§1.3.1、§2.2.7、§4.2。

## 2. 干涉

- 電路：$|0\rangle \to H \to p(\varphi) \to H \to$ 量測。
  輸出振幅 $c_0=\frac{1+e^{i\varphi}}{2}$、$c_1=\frac{1-e^{i\varphi}}{2}$，
  $P(0)=\cos^2\frac\varphi2$，$P(1)=\sin^2\frac\varphi2$。
  把 $p(\varphi)$ 換成 $rz(\varphi)$ 只差全域相位，機率相同。
- 對照組（中間在 Z 基底量測一次、結果不看）：中間狀態變成古典混合 $\rho=\frac12(|0\rangle\langle0|+|1\rangle\langle1|)$，
  之後 $P(0)=\frac12$，與 $\varphi$ 無關。這是「機率相加」：兩條路徑各自貢獻 $|\tfrac12|^2$ 與 $|\tfrac12e^{i\varphi}|^2$，和為 $\tfrac14+\tfrac14=\tfrac12$；沒有交叉項。
- 部分量測（以機率 $\eta$ 發生中間量測；把非對角元乘上 $1-\eta$，對應 §8.1 相位阻尼取 $\sqrt{1-\lambda}=1-\eta$）：
  $P(0)=\frac{1+(1-\eta)\cos\varphi}{2}$，條紋能見度（visibility）$V=1-\eta$。
- 假設：單一量子位元、理想閘；$\eta$ 模型是「以機率 $\eta$ 做一次投影量測」，不對應特定硬體。
- golden：$\varphi=\pi/3$ → $P(0)=0.75$。
- 出處：[NC] §1.3.1、§1.4.3（干涉在演算法中的角色）、§8.3（相位阻尼）。

## 3. 糾纏與 CHSH

- Bell 態：$|00\rangle \xrightarrow{H\text{ on }q_0}\frac{|00\rangle+|10\rangle}{\sqrt2}\xrightarrow{cx(q_0,q_1)}|\Phi^+\rangle=\frac{|00\rangle+|11\rangle}{\sqrt2}$。
- 元件另外允許把 $H$ 換成 $ry(\alpha)$：$\cos\frac\alpha2|00\rangle+\sin\frac\alpha2|11\rangle$；$\alpha=\pi/2$ 即 $|\Phi^+\rangle$。
  此時兩邊約化態的 Bloch 向量都是 $(0,0,\cos\alpha)$，purity $=\frac{1+\cos^2\alpha}{2}$。
  $|\Phi^+\rangle$ 的約化態是 $I/2$，purity $=0.5$。
- 量測：兩邊各自在 x–z 平面上選角度，可觀測量 $A(a)=\cos a\,Z+\sin a\,X$（結果 $\pm1$）。
  實作：先作用 $ry(-a)$ 再量 Z（$A(a)=ry(a)\,Z\,ry(-a)$）。
- 關聯值 $E(a,b)=\langle\psi|A(a)\otimes A(b)|\psi\rangle=P_{++}+P_{--}-P_{+-}-P_{-+}$。
  對 $|\Phi^+\rangle$：$E(a,b)=\cos(a-b)$。
  對 $\cos\frac\alpha2|00\rangle+\sin\frac\alpha2|11\rangle$：$E(a,b)=\cos a\cos b+\sin\alpha\,\sin a\sin b$。
- CHSH：$S=E(a,b)+E(a,b')+E(a',b)-E(a',b')$。
  局域隱變數理論：$|S|\le2$。量子力學上限（Tsirelson bound）：$|S|\le2\sqrt2$。
- 減號的位置：減號可以放在四項中的任何一項。把四個關聯值依 $E(a,b),E(a,b'),E(a',b),E(a',b')$ 的順序記為 $E_1,\dots,E_4$，
  四種放法是 $S_k=\sum_jE_j-2E_k$（$k=1,\dots,4$；上面的 $S$ 就是 $S_4$）。把 $a\leftrightarrow a'$ 或 $b\leftrightarrow b'$ 對調就是換一種放法，
  所以局域隱變數模型必須讓四個 $|S_k|$ **都**不超過 2；只看其中一個不夠
  （例：$|\Phi^+\rangle$、$a=0,\ a'=\pi/2,\ b=-\pi/4,\ b'=\pi/4$ 時 $S_4=0$，但 $S_3=2\sqrt2$）。
  每邊兩種設定、兩種結果時，反過來也成立：四個 $|S_k|\le2$，而且單看一邊的機率不受對方設定影響（量子態一定如此）時，
  一定有 16 張確定性答案表（$A,A',B,B'\in\{\pm1\}$）的機率混合能重現那四張聯合機率表。
  這個充分性，文獻上通常引用 A. Fine, Phys. Rev. Lett. 48, 291 (1982)；本站**未查證**這篇論文，所以頁面上不引用它（列於 `NEEDS_REVIEW.md`），
  改以數值驗證：`src/topics/03-entanglement/entanglement.test.ts` 對 16 張表的混合做暴力搜尋，結果與「四個 $|S_k|\le2$」的判斷逐例相同。
  元件四種放法都檢查（`localModelExists`）。
- 四個角度都可自由選（限 x–z 平面）時，$\cos\frac\alpha2|00\rangle+\sin\frac\alpha2|11\rangle$ 能達到的最大值是 $S_{\max}=2\sqrt{1+\sin^2\alpha}$。
  推導：$E(a,b)=\hat a^{\,T}T\,\hat b$，$\hat a=(\sin a,\cos a)$，$T=\mathrm{diag}(\sin\alpha,1)$；令 $\hat b+\hat b'=2\cos\theta\,\hat c$、$\hat b-\hat b'=2\sin\theta\,\hat c'$（$\hat c\perp\hat c'$），取 $\hat a\parallel T\hat c$、$\hat a'\parallel T\hat c'$，得 $S_{\max}=2\sqrt{|T\hat c|^2+|T\hat c'|^2}=2\lVert T\rVert_F$。這是本站自行推導的結果（未引用文獻，列於 `NEEDS_REVIEW.md`）；$\alpha=\pi/2$ 時回到 $2\sqrt2$，$\alpha=0$（乘積態）時為 2。
- 達到 $S_{\max}$ 的一組角度（不是唯一的一組）：$a=0,\ a'=\pi/2,\ b=-b'=\arctan(\sin\alpha)$。
  推導：令 $b=-b'=\theta$，代入上面的 $E$：$E(0,\pm\theta)=\cos\theta$，$E(\pi/2,\pm\theta)=\pm\sin\alpha\sin\theta$，
  所以 $S=2\cos\theta+2\sin\alpha\sin\theta=2\sqrt{1+\sin^2\alpha}\,\cos(\theta-\theta_0)$，$\tan\theta_0=\sin\alpha$；取 $\theta=\theta_0$ 即得 $S_{\max}$。
  $\alpha=\pi/2$ 時 $\theta_0=45^\circ$（golden case 的角度），$\alpha=\pi/4$ 時 $\theta_0\approx35.26^\circ$。
  元件的「這個狀態的最佳角度」按鈕對一般狀態用同一個做法（`optimalAngles`：$\hat a\parallel T\hat z$、$\hat a'\parallel T\hat x$、$\tan\theta=|T\hat x|/|T\hat z|$）。
- 取樣：每組設定各做 $N$ 次，$\hat E=(N_{\rm same}-N_{\rm diff})/N$，標準誤差 $\sqrt{(1-E^2)/N}$；
  四組互相獨立，$\hat S$ 的標準誤差 $\sigma_S$ 為四項平方和開根號。
- 取樣面板的教學門檻（常數 `CLAIM_SIGMAS = 2`）：只有在 $|\hat S|>2$、$|\hat S|-2\ge2\sigma_S$ **而且**精確的 $|S|>2$ 時，才說「可以宣稱違反」。
  這是為了教學選的數字，不是任何實驗的證明標準。四種減號放法的精確值都不超過 2、而取樣值仍過了門檻時，畫面稱它為統計起伏造成的假警報。
  若本頁的 $|S|\le2$、但換一種放法就超過 2，畫面不下判斷，只請讀者先對調角度再取樣。
  假警報有多常發生：精確值恰為 2 時，在常態分佈近似下（取樣次數多時成立）約 2.3%（$P(Z\ge2)=0.02275$）；
  取樣次數少、而關聯值又接近 $\pm1$ 時，次數的分佈離常態很遠，假警報會多出好幾倍。
  例：$|\Phi^+\rangle$、$a=0,\ a'=3.75^\circ$（滑桿一格）、$b=b'=0$ 時 $E=(1,1,0.99786,0.99786)$、$S=2$；
  每組取樣 100 次時 $\sigma_S=0.00925$，只要第四組「兩邊結果不同」的次數比第三組多出一次，$\hat S-2=0.02$ 就超過 $2\sigma_S=0.0185$；
  第四組比第三組多（一次以上）的機率約 9%（二項分佈直接計算 9.2%，是常態近似值的四倍；元件自己的取樣器跑 seed 0 … 1999 得到的比例與此相符）；
  同一組角度取樣 1000 次時是 4.2%，10000 次時回到 2.0%（皆為二項分佈直接計算，釘在 `entanglement.test.ts`）。
  所以**不能**不加條件地寫成「最多 2%」；頁面的寫法是「常態分佈近似成立時最高約 2%，取樣次數少、關聯值又接近 ±1 時可以高出好幾倍」。
- 假設：理想態、理想量測、沒有偵測漏洞之類的實驗細節。
- golden：$a=0,\ a'=\pi/2,\ b=\pi/4,\ b'=-\pi/4$ → $S=2\sqrt2$。
- 出處：[NC] §1.3.6、§2.4.3、§2.6；[Bell]、[CHSH]、[Tsirelson]；實驗 [Aspect]、[Hensen]。

## 4. Deutsch 演算法

- 問題：$f:\{0,1\}\to\{0,1\}$，判斷 $f$ 是常數（$f(0)=f(1)$）還是平衡（$f(0)\ne f(1)$）。古典需要查詢 2 次，量子 1 次。
- Oracle：$U_f|x\rangle|y\rangle=|x\rangle|y\oplus f(x)\rangle$，$x$ 在 q0、$y$ 在 q1。四種實作：
  $f=0$：$I$；$f=1$：$X$ on q1；$f(x)=x$：$cx(q_0,q_1)$；$f(x)=\bar x$：$cx(q_0,q_1)$ 後 $X$ on q1。
- 步驟與狀態（$|q_0q_1\rangle$）：
  1. $|00\rangle$
  2. $X$ on q1 → $|01\rangle$
  3. $H\otimes H$ → $|{+}\rangle|{-}\rangle=\frac12(|00\rangle-|01\rangle+|10\rangle-|11\rangle)$
  4. $U_f$ → $\frac{1}{\sqrt2}\big[(-1)^{f(0)}|0\rangle+(-1)^{f(1)}|1\rangle\big]\otimes|{-}\rangle$（phase kickback：$U_f|x\rangle|{-}\rangle=(-1)^{f(x)}|x\rangle|{-}\rangle$）
  5. $H$ on q0 → $(-1)^{f(0)}\,|f(0)\oplus f(1)\rangle\otimes|{-}\rangle$
  6. 量測 q0：得到 $f(0)\oplus f(1)$，機率 1。
- golden：常數 → 量到 0 的機率為 1；平衡 → 量到 1 的機率為 1。
- 出處：[NC] §1.4.3；[Deutsch85]；[CEMM98]（現行的單次查詢、確定性版本）。

## 5. QFT、週期尋找與 Shor

### 5.1 QFT
- 定義（$Q=2^t$）：$\mathrm{QFT}|j\rangle=\frac{1}{\sqrt Q}\sum_{k=0}^{Q-1}e^{2\pi i jk/Q}|k\rangle$；逆變換把指數變號。
  暫存器的整數值 $j=\sum_k b_k2^{t-1-k}$（q0 是最高位元）。
- 電路（作用在 q0…q(t−1)）：對 $k=0,\dots,t-1$ 依序：`h(k)`，再對 $m=k+1,\dots,t-1$ 作 `cp(π/2^{m-k})(m,k)`；
  最後把位元順序反轉（`swap(k, t-1-k)`）。共 $t(t+1)/2$ 個閘加上 $\lfloor t/2\rfloor$ 個 swap。
- 週期輸入：$|\psi\rangle=\frac{1}{\sqrt{M}}\sum_{j=0}^{M-1}|x_0+jr\rangle$，$M=\lceil(Q-x_0)/r\rceil$，$0\le x_0<r$。
  輸出機率 $P(y)=\frac{1}{QM}\,\frac{\sin^2(\pi Mry/Q)}{\sin^2(\pi ry/Q)}$（分母為 0 時取 $M/Q$）。
  位移 $x_0$ 只透過齒數 $M$ 影響 $P(y)$：齒數相同的兩個 $x_0$ 給出完全相同的 $P(y)$（只差輸出相位）。$r\mid Q$ 時所有 $x_0$ 的 $M$ 都等於 $Q/r$，$P(y)$ 與 $x_0$ 無關；$r\nmid Q$ 時 $M$ 可能差 1，$P(y)$ 也不同，齒數少時差別明顯。
  $r\mid Q$：恰有 $r$ 個尖峰在 $y=kQ/r$，各 $1/r$。$r\nmid Q$：$kQ/r$ 不是整數的尖峰落在鄰近的整數格並展寬（等同 FFT 的頻譜洩漏）；
  $kQ/r$ 恰為整數的尖峰（$k=0$ 一定是）高度為 $M/Q$，在 $r\ll Q$ 時幾乎不展寬。
  例：$Q=64$、$r=6$、$x_0=0$ 時 $y=0$ 與 $y=32$ 的機率是 $0.1719$、相鄰格只有約 $0.0002$，其餘四個尖峰會展寬。

### 5.2 Shor（求階 order finding）
- 給定 $N$ 與 $1<a<N$、$\gcd(a,N)=1$，$r$ 是使 $a^r\equiv1\pmod N$ 的最小正整數。
- 本站**不模擬模冪電路**：$a^x \bmod N$ 以古典方式計算。只計算相位估計暫存器（$t$ 個量子位元）的量測分佈。
  模冪之後兩個暫存器的狀態是 $\frac{1}{\sqrt Q}\sum_{x=0}^{Q-1}|x\rangle|a^x \bmod N\rangle$。$a^x \bmod N$ 只由 $x_0=x \bmod r$ 決定，且 $x_0=0,\dots,r-1$ 給出 $r$ 個不同的值，
  所以把 $x$ 依 $x_0$ 分組後是 $\frac{1}{\sqrt Q}\sum_{x_0=0}^{r-1}\sqrt{M_{x_0}}\,|\mathrm{comb}_{x_0}\rangle|a^{x_0} \bmod N\rangle$，
  其中 $|\mathrm{comb}_{x_0}\rangle$ 是 §5.1 位移 $x_0$ 的週期態，$M_{x_0}=\lceil (Q-x_0)/r\rceil$ 是它的齒數
  （也就是 $0\le x<Q$ 之中 $x\equiv x_0 \pmod r$ 的個數；$\sum_{x_0}M_{x_0}=Q$。$x_0\ge Q$ 時沒有齒，$M_{x_0}$ 取 0）。
  對第二暫存器求跡（等價於先量它、但不看結果），第一暫存器是這 $r$ 個週期態的混合，**權重是 $M_{x_0}/Q$**：
  $$\rho=\sum_{x_0=0}^{r-1}\frac{M_{x_0}}{Q}\,|\mathrm{comb}_{x_0}\rangle\langle\mathrm{comb}_{x_0}|.$$
  只有 $r\mid Q$ 時各權重才相等（都是 $1/r$）。$r\nmid Q$ 時 $M_{x_0}$ 有兩種值、相差 1，**不是等機率混合**
  （例：$N=21$、$a=2$、$r=6$、$Q=1024$：$x_0=0,1,2,3$ 的權重是 $171/1024$，$x_0=4,5$ 是 $170/1024$）。
  把每個權重乘上 §5.1 的 $P(y)=\frac{1}{QM_{x_0}}\frac{\sin^2(\pi M_{x_0}ry/Q)}{\sin^2(\pi ry/Q)}$ 再相加，$M_{x_0}$ 約掉：
  $$P(y)=\frac{1}{Q^2}\sum_{x_0=0}^{r-1}\frac{\sin^2(\pi M_{x_0}ry/Q)}{\sin^2(\pi ry/Q)},\quad M_{x_0}=\Big\lceil\frac{Q-x_0}{r}\Big\rceil,$$
  分母為 0 的項取 $M_{x_0}^2$。此式對任何 $t$ 精確（在「模冪是理想的」前提下）；測試以直接算出的密度矩陣逐項核對。
  $r\mid Q$ 時 $P(y)=1/r$ 於 $y=kQ/r$，其餘為 0。
  上例中 $P(0)=\sum M_{x_0}^2/Q^2=174764/1048576\approx0.16666794$；若誤當成等機率混合會算出 $1/6\approx0.16666667$。
- 後處理：把 $y/Q$ 展成連分數，取分母 $<N$ 的最後一個漸近分數 $s'/r'$，再檢查是否 $a^{r'}\equiv1\pmod N$。
  - 檢查通過只能證明 **$r$ 整除 $r'$**（$r'$ 是 $r$ 的倍數），不能證明 $r'=r$。
  - [NC] 定理 5.1 保證的是：若 $|y/Q-s/r|\le\frac{1}{2r^2}$（$0\le s<r$），則約分後的 $s/r$ 是 $y/Q$ 的**某一個**漸近分數。
    它沒有說那一個就是「分母 $<N$ 的最後一個」。
  - 本站的選法在下列條件下保證選對：$Q\ge N^2$，而且 $y$ 是最接近 $sQ/r$ 的整數（即 $|y/Q-s/r|\le\frac{1}{2Q}$）。
    此時選到的 $s'/r'$ 恰是約分後的 $s/r$，$r'=r/\gcd(s,r)$。若 $\gcd(s,r)=1$ 則 $r'=r$，檢查通過；
    否則 $r'$ 是 $r$ 的真因數，檢查不通過，需重跑。
    理由：分母 $<N$ 的任何其他分數與 $s/r$ 相差超過 $1/N^2$，所以與 $y/Q$ 相差超過 $\frac{1}{2N^2}\ge\frac{1}{2Q}$，比 $s/r$ 遠；而漸近分數是一個比一個接近 $y/Q$ 的。
  - 其他情況（$Q<N^2$，或 $y$ 不是最接近任何 $sQ/r$ 的整數）沒有保證：$r'$ 可能與 $r$ 無關（檢查不通過），
    也可能是 $r$ 的**真倍數**（檢查通過，但 $r'\ne r$）。
    例：$N=21$、$a=2$（$r=6$）、$Q=64$、$y=25$：漸近分數依序為 $0,\frac12,\frac13,\frac25,\frac7{18},\frac9{23},\frac{25}{64}$，選到 $r'=18$，而 $2^{18}\equiv1\pmod{21}$。
    只滿足定理 5.1 的條件也不夠：$N=21$、$a=4$（$r=3$）、$Q=512$、$y=143$ 時 $|y/Q-\frac13|\le\frac1{18}$，選到的卻是 $r'=18$。
  - 要確認 $r'$ 就是 $r$，再做一步古典檢查：對 $r'$ 的每個質因數 $p$ 都有 $a^{r'/p}\not\equiv1\pmod N$。
    核心函式 `orderFromMeasurement` 的 `valid` 只代表「$a^{r'}\equiv1$」，`isOrder` 才代表「$r'=r$」。
- 因數：若 $r$ 為偶數且 $a^{r/2}\not\equiv-1\pmod N$，則 $\gcd(a^{r/2}\pm1,N)$ 是非平凡因數。
  失敗情況：(i) $\gcd(a,N)>1$（直接得到因數，不需要量子部分）；(ii) $r$ 為奇數；(iii) $a^{r/2}\equiv-1$；
  (iv) 量到 $y=0$，或尖峰對應的 $s$ 與 $r$ 不互質：即使選對了 $s/r$，也只得到真因數 $r'=r/\gcd(s,r)$（$y=0$ 時 $r'=1$），$a^{r'}\not\equiv1$；
  (v) 選到的漸近分數不是 $s/r$（$y$ 落在尖峰之間，或 $Q<N^2$）：$r'$ 可能與 $r$ 無關（$a^{r'}\not\equiv1$），也可能是 $r$ 的真倍數 $r'=mr$（$a^{r'}\equiv1$，檢查通過）。
  拿真倍數去求因數：$m$ 為偶數時 $a^{r'/2}\equiv1$，$\gcd$ 只給出平凡因數；$m$ 為奇數且 $r$ 為偶數時 $a^{r'/2}\equiv a^{r/2}$，結果與用 $r$ 相同
  （上例 $r'=18$：$2^9\equiv8\equiv2^3$，仍得到 7 與 3）。
- golden：$N=15,a=7$ → $r=4$，因數 3、5，$y/Q\in\{0,\frac14,\frac12,\frac34\}$ 各 1/4；
  $N=15,a=14$ → $r=2$，$14\equiv-1$，失敗；$N=21,a=2$ → $r=6$，$2^3=8$，$\gcd(7,21)=7$、$\gcd(9,21)=3$。
- 出處：[NC] §5.1、§5.2、§5.3；[Shor97]；[Coppersmith94]。資源估計（附年份，本站不做預測）：[GE21]、[Gidney25]。

## 6. Grover

- 搜尋空間 $N$ 個項目、其中 $M$ 個被標記（$0<M<N$）。$\sin\theta=\sqrt{M/N}$，$0<\theta<\pi/2$。（[NC] 把這個角記作 $\theta/2$，所以書中一次迭代轉的是 $\theta$。）
- $|\alpha\rangle$：未標記項目的等權疊加；$|\beta\rangle$：標記項目的等權疊加。
  初始 $|s\rangle=\cos\theta|\alpha\rangle+\sin\theta|\beta\rangle$。
  一次 Grover 迭代 $G=(2|s\rangle\langle s|-I)\,O$（$O$ 把標記項目的振幅變號）在這個二維平面上轉 $2\theta$：
  $G^k|s\rangle=\cos((2k+1)\theta)|\alpha\rangle+\sin((2k+1)\theta)|\beta\rangle$。
- 成功率 $P_k=\sin^2((2k+1)\theta)$。每個標記項目的振幅 $\sin((2k+1)\theta)/\sqrt M$，每個未標記項目 $\cos((2k+1)\theta)/\sqrt{N-M}$。
- 最佳迭代次數（第一個峰）：$k_{\rm opt}=\mathrm{round}\big(\frac{\pi}{4\theta}-\frac12\big)$（剛好在 .5 時取較小者）。
  $M\ll N$ 時 $k_{\rm opt}\approx\lfloor\frac\pi4\sqrt{N/M}\rfloor$（取整數後，在 $M/N\le0.1$、$N\le4096$ 的全部組合中與真正的最佳值相差不超過 1 次；元件一律用上面的精確式）。
- 這是**平方加速**（查詢次數 $O(\sqrt{N/M})$ 對古典 $O(N/M)$），不是指數加速；且已證明為最佳 [BBBV97]、[Zalka99]。
- 古典對照（隨機、不重複地查）。三個不同的量，不要混用：
  - 查 $k$ 次、其中至少碰到一個標記項目的機率：$1-\binom{N-M}{k}/\binom{N}{k}$（`classicalFound`）。
  - **與 $P_k$ 同一把尺的成功率**（元件畫的古典曲線與讀數，`src/topics/06-grover/logic.ts` 的 `classicalSuccess`）：
    用掉 $k$ 次查詢之後，交出**一個不再驗證**的答案。Grover 交出的是量測結果；古典做法是查到了就交出查到的那一個，
    沒查到就從還沒查過的 $N-k$ 個項目裡隨機猜一個。只有 $k$ 次查詢和最後那一猜全部落空才算失敗：
    $\dfrac{\binom{N-M}{k}}{\binom{N}{k}}\cdot\dfrac{N-M-k}{N-k}=\dfrac{\binom{N-M}{k+1}}{\binom{N}{k+1}}$
    （因為 $\binom{n}{k+1}=\binom{n}{k}\frac{n-k}{k+1}$，分子分母的 $k+1$ 約掉），所以
    $$P^{\rm cl}_k=1-\binom{N-M}{k+1}\Big/\binom{N}{k+1},$$
    也就是上一項把 $k$ 換成 $k+1$；$k\ge N-M$ 時為 1。$k=0$ 時是 $M/N$，與 Grover 的 $P_0=\sin^2\theta$ 相同，兩條曲線從同一點出發。
    $M=1$ 時化簡為 $(k+1)/N$（例：$N=8$、$k=2$ 是 $3/8$；$N=1024$、$k=25$ 是 $26/1024$）。
    它隨 $k$ 只增不減，是組合公式的值，不是由狀態向量算出的機率。
  - 找到第一個標記項目為止的平均查詢次數：$(N+1)/(M+1)$（`classicalMeanQueries`）。這是**次數**，不是機率，不能和 $P_k$ 畫在同一條縱軸上比較。
- $b$ 位元金鑰（$N=2^b$、$M=1$）：古典平均約 $2^{b-1}$ 次，Grover 約 $\frac\pi4 2^{b/2}$ 次**循序**的 oracle 呼叫——等效安全強度減半，不是歸零。
- 假設：理想 oracle、無雜訊；$M$ 已知。
- golden：$N=4,M=1,k=1$ → $P=1$；$N=8,M=1,k=2$ → $121/128$；$N=1024,M=1$ → $k_{\rm opt}=25$。
- 出處：[NC] §6.1；[Grover97]；[BBHT98]。

## 7. 稀釋冷凍機與熱光子

- Bose–Einstein 分佈：頻率 $f$ 的單一電磁模態在溫度 $T$ 的熱平衡下，平均光子數
  $$\bar n=\frac{1}{e^{hf/k_BT}-1}.$$
- 特徵溫度 $T^*=hf/k_B$（$f=5$ GHz → $T^*\approx0.240$ K）。
- 近似式與適用範圍（令 $x=hf/k_BT$；相對誤差指 $|\text{近似值}-\bar n|/\bar n$）：
  - 高溫 $k_BT\gg hf$：$\bar n\approx k_BT/hf-\frac12=\frac1x-\frac12$。相對誤差隨 $x$ 單調增加，
    **$x<0.3194$ 時小於 1%**（$x=0.3$ 時是 0.87%）。界線是方程式「相對誤差 = 1%」的數值根 $x=0.319416\ldots$（二分法求得，沒有封閉式）；
    頁面印的 0.3194 是把根**向下**取到四位，所以「$x<0.3194$」本身是成立的敘述。
  - 低溫 $k_BT\ll hf$：$\bar n\approx e^{-x}$。相對誤差恰為 $e^{-x}$，**$x>\ln100\approx4.605$ 時小於 1%**（$\ln100=4.60517\ldots$）。
  - 兩者之間（$0.319416\ldots\le x\le\ln100$，元件稱為過渡區）兩個近似式的誤差都不小於 1%，只能用完整公式。

  這兩個界線就是 `src/topics/07-fridge/logic.ts` 的 `HIGH_T_MAX_X` 與 `LOW_T_MIN_X`，頁面上印成「$x<0.3194$」與「$x>\ln100\approx4.605$」。
  元件一律用完整公式，近似式只列出來對照。
- 二能階系統（能隙 $hf$）在熱平衡下的激發態佔據率 $P_e=\frac{1}{1+e^{hf/k_BT}}$。
- 假設：熱平衡。實際量子位元的有效溫度還可能受訊號線上的熱輻射與衰減配置（見 [Krinner19]）、超導體中的熱準粒子等影響；
  [Jin15] 的量測中，冷凍機冷到一定程度後殘餘激發不再下降，量子位元比冷凍機更熱。本頁只算理想熱平衡。
- 各溫度級的溫度取自 [Krinner19] 表 1，是**一台已發表的機器在空機狀態下**（安裝完成後）量到的數值。
  原文說這些數值對當時的脈衝管式稀釋冷凍機是典型的；本站只把它們當成一台機器的範例，不宣稱是通用值：
  35 K、2.85 K、882 mK、82 mK、6 mK（由最高溫的一級到混合室）。畫面上標示為「範例」；室溫另取 300 K（概略值，不出自該表）。
  不同機型、不同負載下的數值都不同。除了鋁的超導轉變溫度（約 1.2 K，[CM58]）以外，本頁不得使用這張表以外的實驗數據。
- golden：5 GHz、20 mK → $\bar n\approx6.2\times10^{-6}$；5 GHz、4 K → $\bar n\approx16.2$。
- 出處：[NC] §7.3（諧振子）；[Krinner19]；[Jin15]；[CM58]；[Pobell]。

---

## 8. 模擬核心的其他慣例（目前的頁面沒有用到）

### 8.1 Density matrix 與雜訊通道
通道以 Kraus 算符表示，$\rho\to\sum_kK_k\rho K_k^\dagger$，$\sum_kK_k^\dagger K_k=I$。
- bit flip($p$)：$\{\sqrt{1-p}\,I,\ \sqrt p\,X\}$；phase flip($p$)：$\{\sqrt{1-p}\,I,\ \sqrt p\,Z\}$；bit-phase flip($p$)：$\{\sqrt{1-p}\,I,\ \sqrt p\,Y\}$。
- depolarizing($p$)：$\rho\to(1-p)\rho+p\,\frac I2$，即 $\{\sqrt{1-\tfrac{3p}{4}}I,\ \sqrt{\tfrac p4}X,\ \sqrt{\tfrac p4}Y,\ \sqrt{\tfrac p4}Z\}$（[NC] 式 8.102 的參數化）。Bloch 向量縮短為 $(1-p)\vec r$。
  注意這裡的 $p$ **不是**「發生錯誤的機率」：$X$、$Y$、$Z$ 各以 $p/4$ 發生，發生某種 Pauli 錯誤的總機率是 $3p/4$。
  §8.2 的 Pauli frame 用另一種參數（錯誤機率 $p_{\rm err}$），兩者的換算見該節。
- amplitude damping($\gamma$)：$K_0=\mathrm{diag}(1,\sqrt{1-\gamma})$，$K_1=\sqrt\gamma\,|0\rangle\langle1|$。
- phase damping($\lambda$)：$K_0=\mathrm{diag}(1,\sqrt{1-\lambda})$，$K_1=\mathrm{diag}(0,\sqrt\lambda)$；非對角元乘上 $\sqrt{1-\lambda}$。
- 出處：[NC] §8.3。

### 8.2 Stabilizer 與 Pauli frame
- Stabilizer tableau 依 [AG04] 的 CHP 演算法（H、S、CNOT、Z 基底量測）。
- Pauli frame：每個量子位元記兩個位元 $(x,z)$ 代表累積的 Pauli 錯誤 $X^xZ^z$（忽略相位）。
  傳播規則：`h`：$x\leftrightarrow z$；`s`：$z\mathrel{\oplus}=x$；`cx(c,t)`：$x_t\mathrel{\oplus}=x_c$、$z_c\mathrel{\oplus}=z_t$；`cz(a,b)`：$z_a\mathrel{\oplus}=x_b$、$z_b\mathrel{\oplus}=x_a$。
  這些規則就是 $P\to UPU^\dagger$（忽略相位）：例如 $HXH=Z$、$SXS^\dagger=Y$、CNOT 把控制位元上的 $X$ 傳到目標位元、把目標位元上的 $Z$ 傳到控制位元。
  Z 型 stabilizer（一組量子位元上的 $Z$ 乘積）的 syndrome 位元 $=$ 這些量子位元 $x$ 位元的 XOR；X 型則取 $z$ 位元。
- Pauli frame 的雜訊（每個量子位元獨立）：
  - bit flip($p$)：以機率 $p$ 作用 $X$。與 §8.1 的 bit flip($p$) 相同。
  - Pauli depolarizing($p_{\rm err}$)（函式 `pauliDepolarizingNoise`）：以機率 $p_{\rm err}$ 發生錯誤，錯誤是 $X$、$Y$、$Z$ 的機率各 $p_{\rm err}/3$；不出錯的機率 $1-p_{\rm err}$。
    這是「錯誤機率」的參數化（討論碼的臨界錯誤率時用的那一種），**與 §8.1 的 depolarizing($p$) 不是同一個 $p$**。
    由 $X\rho X+Y\rho Y+Z\rho Z=2I-\rho$（單一量子位元、$\mathrm{Tr}\rho=1$）得
    $(1-p_{\rm err})\rho+\frac{p_{\rm err}}{3}(2I-\rho)=\big(1-\tfrac43p_{\rm err}\big)\rho+\tfrac43p_{\rm err}\frac I2$，
    所以兩者是同一個通道的條件是 $p=\tfrac43\,p_{\rm err}$（反過來 $p_{\rm err}=\tfrac34\,p$）；Bloch 向量縮短為 $(1-\tfrac43p_{\rm err})\vec r$。
    §8.1 的寫法要求 $p\le1$，即 $p_{\rm err}\le\tfrac34$（$p_{\rm err}=\tfrac34$ 是完全去極化）。
    例：$p_{\rm err}=0.3$ ↔ $p=0.4$，縮短因子 0.6；若把 0.3 直接代入 §8.1 會得到 0.7，錯誤機率只有 0.225。
- 三量子位元 bit-flip 碼：stabilizer $Z_1Z_2$、$Z_2Z_3$；$X$ 錯在第 1、2、3 顆 → syndrome 10、11、01。

### 8.3 厄米矩陣對角化
複數 Jacobi 法（循環掃描），輸出由小到大排序的本徵值與對應的單位本徵向量。適用於維度約 ≤ 100 的稠密矩陣。
- 輸入檢查：任何一項不是有限數值就報錯；$|H_{ij}-H_{ji}^*|$ 超過 $10^{-9}\times\max|H_{kl}|$ 就視為非厄米而報錯。
  門檻相對於矩陣自己的尺度，所以能量用焦耳（約 $10^{-24}$）或用 Hz（約 $10^{9}$）表示都一樣。門檻以內的不對稱以 $(H_{ij}+H_{ji}^*)/2$ 消去。
- 停止條件：每個非對角元都滿足 $|H_{pq}|\le10^{-14}\sqrt{|H_{pp}H_{qq}|}$（相對於它所耦合的**兩個**能階都可忽略），
  而且非對角部分整體 $\le10^{-14}\,\lVert H\rVert_F$（$\lVert\cdot\rVert_F$ 是所有元素平方和開根號）。只用後者會漏掉「兩個很接近的小能階旁邊有一個很大的能階」的情況：
  例如 $\mathrm{diag}(1,\ 1.001,\ 10^{12})$ 加上前兩階之間的耦合 0.005，正確的低能階是 $1.0005\pm\sqrt{0.0005^2+0.005^2}$（能隙 0.01005，不是 0.001）。
  100 次掃描內未達成就報錯，不回傳未收斂的結果。
- 精度：殘差 $\lVert Hv-\lambda v\rVert$ 約為 維度 $\times10^{-15}\times\max|H_{ij}|$（雙精度的極限）。
  因此遠小於最大元素的本徵值只保證絕對精度；相對精度取決於矩陣元素本身能把它決定到多準。

---

## 9. 出處

全部於 2026-12-23 查證（[CM58]、[Coppersmith94] 與 NIST IR 8547 的定稿日期於 2026-12-24 查證）：DOI 以 Crossref 紀錄核對標題、作者、期刊、卷期頁碼；arXiv 以 arXiv API 核對；
[NC] 的章節編號以 Cambridge University Press 公開的目錄 PDF 核對。查證紀錄與未查證事項見 `NEEDS_REVIEW.md`。

**教科書**
- [NC] M. A. Nielsen, I. L. Chuang, *Quantum Computation and Quantum Information: 10th Anniversary Edition*, Cambridge University Press (2010). doi:10.1017/CBO9780511976667。
  用到的章節：§1.2 Quantum bits；§1.3.1 Single qubit gates；§1.3.6 Example: Bell states；§1.4.2 Quantum parallelism；§1.4.3 Deutsch's algorithm；
  §1.4.4 The Deutsch–Jozsa algorithm；§2.2.3 Quantum measurement；§2.2.7 Phase；§2.4.3 The reduced density operator；§2.6 EPR and the Bell inequality；
  §4.2 Single qubit operations；§5.1 The quantum Fourier transform；§5.2 Phase estimation；§5.3 Applications: order-finding and factoring；§5.4.1 Period-finding；
  §6.1 The quantum search algorithm（6.1.1–6.1.4）；§6.6 Optimality of the search algorithm；§7.3 Harmonic oscillator quantum computer；
  §8.3 Examples of quantum noise and quantum operations（8.3.3–8.3.6）；§10.5 Stabilizer codes。
  只引用章節編號，不重製書中文字或習題。
- [Pobell] F. Pobell, *Matter and Methods at Low Temperatures*, 3rd ed., Springer (2007). doi:10.1007/978-3-540-46360-3。

**主題 1**
- [Bloch46] F. Bloch, "Nuclear Induction", Phys. Rev. 70, 460 (1946). doi:10.1103/PhysRev.70.460。
- [FVH57] R. P. Feynman, F. L. Vernon, R. W. Hellwarth, "Geometrical Representation of the Schrödinger Equation for Solving Maser Problems", J. Appl. Phys. 28, 49 (1957). doi:10.1063/1.1722572。

**主題 2、4**
- [Deutsch85] D. Deutsch, "Quantum theory, the Church–Turing principle and the universal quantum computer", Proc. R. Soc. Lond. A 400, 97 (1985). doi:10.1098/rspa.1985.0070。
- [DJ92] D. Deutsch, R. Jozsa, "Rapid solution of problems by quantum computation", Proc. R. Soc. Lond. A 439, 553 (1992). doi:10.1098/rspa.1992.0167。
- [CEMM98] R. Cleve, A. Ekert, C. Macchiavello, M. Mosca, "Quantum algorithms revisited", Proc. R. Soc. Lond. A 454, 339 (1998). doi:10.1098/rspa.1998.0164。

**主題 3**
- [EPR] A. Einstein, B. Podolsky, N. Rosen, Phys. Rev. 47, 777 (1935). doi:10.1103/PhysRev.47.777。
- [Bell] J. S. Bell, "On the Einstein Podolsky Rosen paradox", Physics Physique Fizika 1, 195 (1964). doi:10.1103/PhysicsPhysiqueFizika.1.195。
- [CHSH] J. F. Clauser, M. A. Horne, A. Shimony, R. A. Holt, "Proposed Experiment to Test Local Hidden-Variable Theories", Phys. Rev. Lett. 23, 880 (1969). doi:10.1103/PhysRevLett.23.880。
- [Tsirelson] B. S. Cirel'son, "Quantum generalizations of Bell's inequality", Lett. Math. Phys. 4, 93 (1980). doi:10.1007/BF00417500。
- [Aspect] A. Aspect, J. Dalibard, G. Roger, "Experimental Test of Bell's Inequalities Using Time-Varying Analyzers", Phys. Rev. Lett. 49, 1804 (1982). doi:10.1103/PhysRevLett.49.1804。
- [Hensen] B. Hensen et al., "Loophole-free Bell inequality violation using electron spins separated by 1.3 kilometres", Nature 526, 682 (2015). doi:10.1038/nature15759。

**主題 5**
- [Shor97] P. W. Shor, "Polynomial-Time Algorithms for Prime Factorization and Discrete Logarithms on a Quantum Computer", SIAM J. Comput. 26, 1484 (1997). doi:10.1137/S0097539795293172。
- [Coppersmith94] D. Coppersmith, "An approximate Fourier transform useful in quantum factoring"（1994 IBM 內部報告）, arXiv:quant-ph/0201067。報告編號未查證，故不寫。
- [EJ96] A. Ekert, R. Jozsa, "Quantum computation and Shor's factoring algorithm", Rev. Mod. Phys. 68, 733 (1996). doi:10.1103/RevModPhys.68.733。
- [Vandersypen01] L. M. K. Vandersypen et al., "Experimental realization of Shor's quantum factoring algorithm using nuclear magnetic resonance", Nature 414, 883 (2001). doi:10.1038/414883a。
- [GE21] C. Gidney, M. Ekerå, "How to factor 2048 bit RSA integers in 8 hours using 20 million noisy qubits", Quantum 5, 433 (2021). doi:10.22331/q-2021-04-15-433。
- [Gidney25] C. Gidney, "How to factor 2048 bit RSA integers with less than a million noisy qubits", arXiv:2505.15917（2025-05-21，預印本）。
- [IR8547] NIST IR 8547, "Transition to Post-Quantum Cryptography Standards"（2026 年 10 月定稿）. doi:10.6028/NIST.IR.8547。
- [FIPS203/204/205] NIST FIPS 203、204、205（2024-08-13）. doi:10.6028/NIST.FIPS.203、.204、.205。本站目前只放連結，未引用其中任何數字。

**主題 6**
- [Grover97] L. K. Grover, "Quantum Mechanics Helps in Searching for a Needle in a Haystack", Phys. Rev. Lett. 79, 325 (1997). doi:10.1103/PhysRevLett.79.325。
- [BBHT98] M. Boyer, G. Brassard, P. Høyer, A. Tapp, "Tight Bounds on Quantum Searching", Fortschr. Phys. 46, 493 (1998). doi:10.1002/(SICI)1521-3978(199806)46:4/5<493::AID-PROP493>3.0.CO;2-P。
- [BBBV97] C. H. Bennett, E. Bernstein, G. Brassard, U. Vazirani, "Strengths and Weaknesses of Quantum Computing", SIAM J. Comput. 26, 1510 (1997). doi:10.1137/S0097539796300933。
- [Zalka99] C. Zalka, "Grover's quantum searching algorithm is optimal", Phys. Rev. A 60, 2746 (1999). doi:10.1103/PhysRevA.60.2746。
- [NIST-FAQ] NIST Post-Quantum Cryptography FAQ（關於 AES 金鑰長度的條目，2018-11-18 加入），https://csrc.nist.gov/projects/post-quantum-cryptography/faqs ，2026-12-23 讀取。

**主題 7**
- [Krinner19] S. Krinner et al., "Engineering cryogenic setups for 100-qubit scale superconducting circuit systems", EPJ Quantum Technology 6, 2 (2019). doi:10.1140/epjqt/s40507-019-0072-0（CC BY 4.0）。
- [Jin15] X. Y. Jin et al., "Thermal and Residual Excited-State Population in a 3D Transmon Qubit", Phys. Rev. Lett. 114, 240501 (2015). doi:10.1103/PhysRevLett.114.240501（只引用其定性結論，未引用其數值）。
- [CM58] J. F. Cochran, D. E. Mapother, "Superconducting Transition in Aluminum", Phys. Rev. 111, 132 (1958). doi:10.1103/PhysRev.111.132。

**模擬核心**
- [AG04] S. Aaronson, D. Gottesman, "Improved simulation of stabilizer circuits", Phys. Rev. A 70, 052328 (2004). doi:10.1103/PhysRevA.70.052328。
