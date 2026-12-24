/** UI strings and language helpers. Traditional Chinese is the default; English lives under /en/. */
export type Lang = 'zh' | 'en';
export type L10n = Readonly<Record<Lang, string>>;

export const SITE_NAME = 'Qubit Playground';
export const AUTHOR = 'Yu-Che (Justin) Lee';
export const REPO_URL = 'https://github.com/justin910908/qubit-playground';

const base = import.meta.env.BASE_URL.replace(/\/$/, '');

export function langFromUrl(url: URL): Lang {
  return url.pathname.startsWith(`${base}/en/`) || url.pathname === `${base}/en` ? 'en' : 'zh';
}

/** Site-relative path → full path including the base and the language prefix. */
export function href(lang: Lang, path: string): string {
  const clean = path.replace(/^\/+/, '');
  return `${base}/${lang === 'en' ? 'en/' : ''}${clean}`;
}

export function asset(path: string): string {
  return `${base}/${path.replace(/^\/+/, '')}`;
}

export const ui = {
  tagline: { zh: '量子計算的互動教材：自己拉參數、看結果、修正直覺。', en: 'Interactive quantum computing: move the sliders, watch the result, fix your intuition.' },
  topics: { zh: '主題', en: 'Topics' },
  about: { zh: '關於與慣例', en: 'About & conventions' },
  switchLang: { zh: 'English', en: '中文' },
  theme: { zh: '切換深淺色', en: 'Toggle theme' },
  basic: { zh: '初階', en: 'Basic' },
  advanced: { zh: '進階', en: 'Advanced' },
  all: { zh: '全部', en: 'All' },
  goal: { zh: '看完這頁你會懂', en: 'After this page you will understand' },
  predict: { zh: '先猜再動手', en: 'Predict first' },
  reveal: { zh: '我猜好了，看答案', en: 'I have a guess — show the answer' },
  interactive: { zh: '動手', en: 'Hands-on' },
  tasks: { zh: '引導任務', en: 'Guided tasks' },
  expect: { zh: '你應該會看到', en: 'You should see' },
  analogy: { zh: '給工程師的類比', en: 'An analogy for engineers' },
  limit: { zh: '類比在哪裡失效', en: 'Where the analogy breaks' },
  myths: { zh: '常見誤解', en: 'Common misconceptions' },
  myth: { zh: '誤解', en: 'Myth' },
  fact: { zh: '其實', en: 'Actually' },
  selfcheck: { zh: '自我檢查', en: 'Self-check' },
  answer: { zh: '看解釋', en: 'Show explanation' },
  math: { zh: '數學細節', en: 'Math details' },
  mathOpen: { zh: '點開看公式與適用範圍', en: 'Expand for formulas and their range of validity' },
  refs: { zh: '出處與延伸閱讀', en: 'Sources and further reading' },
  presets: { zh: '預設情境：', en: 'Presets:' },
  fullscreen: { zh: '全螢幕（F）', en: 'Fullscreen (F)' },
  copyLink: { zh: '複製目前狀態的連結', en: 'Copy link to this state' },
  copied: { zh: '已複製', en: 'Copied' },
  copyPrompt: { zh: '無法自動複製，請手動複製這個連結：', en: 'Could not copy automatically. Copy this link by hand:' },
  skip: { zh: '跳到主要內容', en: 'Skip to main content' },
  reset: { zh: '重設', en: 'Reset' },
  keys: { zh: '鍵盤：→ 下一步　← 上一步　R 回到起點', en: 'Keyboard: → next, ← back, R back to start' },
  prev: { zh: '上一個主題', en: 'Previous topic' },
  next: { zh: '下一個主題', en: 'Next topic' },
  footerLicense: {
    zh: '程式碼以 MIT 授權；教材內容以 CC BY-NC-SA 4.0 授權。',
    en: 'Code under MIT; teaching content under CC BY-NC-SA 4.0.',
  },
  footerPrivacy: {
    zh: '本站不蒐集個資、不放追蹤型分析、不載入外部資源，離線也能用。',
    en: 'No personal data, no tracking analytics, no external resources; works offline.',
  },
  source: { zh: '原始碼', en: 'Source' },
} satisfies Record<string, L10n>;
