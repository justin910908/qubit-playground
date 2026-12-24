// @ts-check
import { unified } from '@astrojs/markdown-remark';
import mdx from '@astrojs/mdx';
import preact from '@astrojs/preact';
import { defineConfig } from 'astro/config';
import rehypeKatex from 'rehype-katex';
import remarkMath from 'remark-math';
import rehypeKeepPunctuation from './src/platform/rehype-keep-punctuation.mjs';

// Deployed to GitHub Pages as a project site. Override with SITE / BASE for another host.
export default defineConfig({
  site: process.env.SITE ?? 'https://justin910908.github.io',
  base: process.env.BASE ?? '/qubit-playground',
  trailingSlash: 'always',
  integrations: [preact(), mdx()],
  markdown: {
    // KaTeX runs at build time; the browser only needs the bundled CSS and fonts.
    processor: unified({ remarkPlugins: [remarkMath], rehypePlugins: [rehypeKatex, rehypeKeepPunctuation], smartypants: false }),
  },
  build: { format: 'directory' },
});
