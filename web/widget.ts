/**
 * Remote Micro-Frontend Web Component entry (`<etf-replication-lab>`).
 *
 * Designed to be dynamically imported into `dabuside/invest-dashboard` (or any
 * other host shell) via native ESM without iframes:
 * - Shadow DOM encapsulates layout styles while inheriting shared CSS Design Tokens
 *   (--bg-color, --card-bg, --text-primary, --primary, --viz-series-*, etc.).
 * - Uses Web Awesome (@awesome.me/webawesome) components for consistent Light/Dark
 *   form controls, badges, buttons, callouts, and loading skeletons.
 * - Exposes `setContext({ theme, profile })` and `theme` attribute, automatically
 *   repainting Canvas 2D charts on theme switches.
 * - Emits `composed: true` CustomEvents (`lab:ready`, `lab:error`, `lab:navigate`).
 */
const WA_LOADERS: ReadonlyArray<readonly [string, () => Promise<unknown>]> = [
  ['wa-badge', () => import('@awesome.me/webawesome/dist/components/badge/badge.js')],
  ['wa-button', () => import('@awesome.me/webawesome/dist/components/button/button.js')],
  ['wa-callout', () => import('@awesome.me/webawesome/dist/components/callout/callout.js')],
  ['wa-input', () => import('@awesome.me/webawesome/dist/components/input/input.js')],
  ['wa-option', () => import('@awesome.me/webawesome/dist/components/option/option.js')],
  ['wa-select', () => import('@awesome.me/webawesome/dist/components/select/select.js')],
  ['wa-skeleton', () => import('@awesome.me/webawesome/dist/components/skeleton/skeleton.js')],
];

let waReadyPromise: Promise<void> | null = null;

/** Only dynamically import & define `wa-*` components not already registered by the host shell. */
function ensureWaComponents(): Promise<void> {
  if (!waReadyPromise) {
    waReadyPromise = Promise.all(
      WA_LOADERS.map(async ([tag, load]) => {
        if (typeof customElements !== 'undefined' && !customElements.get(tag)) {
          await load();
        }
      }),
    ).then(() => undefined);
  }
  return waReadyPromise;
}
import waThemeCss from '@awesome.me/webawesome/dist/styles/themes/default.css?inline';
import labStyleCss from './style.css?inline';

import type { ReplicationMethod } from '../src/types.ts';
import { compute } from '../src/model.ts';
import { ALL_METHODS, METHOD_LABELS, methodRequiredCount } from '../src/domain/portfolio.ts';
import { CAPITAL_PRESETS, capitalLabel, setRenderRoot } from './format.ts';
import {
  renderBacktest,
  renderDecomp,
  renderDilution,
  renderHeader,
  renderIpo,
  renderMethodology,
  renderMethods,
  renderPortfolio,
  renderSensitivity,
  renderSweep,
  renderTax,
  renderVerdict,
} from './panels.ts';
import type { AppState, EtfLabGlobal, LabData } from './types.ts';

export interface LabHostContext {
  theme?: 'dark' | 'light';
  profile?: {
    defaultCapital?: number;
    currency?: 'CNY';
  };
}

const WIDGET_TAG = 'etf-replication-lab';

const PANEL_TEMPLATE = `
<div class="lab-root" id="labRoot">
  <header class="hero">
    <div class="wrap">
      <div class="hero-top">
        <div>
          <p class="kicker">华夏国证自由现金流 ETF (159201) · 基于真实公开数据的量化研究</p>
          <h1>个人复制策略收益实验室</h1>
        </div>
        <div class="hero-actions">
          <wa-button id="navFundBtn" size="small" variant="neutral" appearance="outlined" pill>
            查看 159201 估值明细 →
          </wa-button>
        </div>
      </div>
      <p class="sub" id="fundLine">加载数据中……</p>
      <div class="legend" aria-label="数据来源图例">
        <wa-badge variant="success" pill>真实披露数据</wa-badge>
        <wa-badge variant="brand" pill>历史统计估计</wa-badge>
        <wa-badge variant="warning" pill>模型假设</wa-badge>
      </div>
    </div>
  </header>

  <div id="loadingBox" class="widget-loading">
    <wa-skeleton effect="pulse"></wa-skeleton>
    <wa-skeleton effect="pulse"></wa-skeleton>
    <wa-skeleton effect="pulse"></wa-skeleton>
  </div>

  <div id="errorBox" style="display:none;margin:16px 0;">
    <wa-callout variant="danger" id="errorCallout">加载量化数据失败，请稍后重试。</wa-callout>
  </div>

  <main class="wrap" id="labMain" style="display:none;">
    <section class="card controls" aria-label="输入">
      <h2>两个输入，其余全部自动计算</h2>
      <div class="control-grid">
        <div class="control">
          <wa-input id="capital" type="number" label="本金（元）" min="10000" step="10000" value="1000000"></wa-input>
          <div class="quick" id="capitalQuick"></div>
        </div>
        <div class="control">
          <wa-select id="method" label="拟合方式"></wa-select>
          <p class="hint" id="methodHint"></p>
        </div>
      </div>
    </section>

    <section class="card verdict" aria-label="结论">
      <h2>① 综合结论 <span class="tag t-statistical">历史统计估计</span></h2>
      <div id="verdict"></div>
    </section>

    <section class="card" aria-label="收益分解">
      <h2>② 收益分解：超额来自哪里 <span class="tag t-statistical">历史统计估计</span></h2>
      <p class="note">个人复制相对直接买 159201 的年化差异，单位 %/年。正为个人占优。</p>
      <div id="decomp"></div>
    </section>

    <section class="card" aria-label="组合">
      <h2>③ 我的组合 <span class="tag t-disclosed">真实披露数据</span></h2>
      <div id="portfolio"></div>
    </section>

    <section class="card" aria-label="打新">
      <h2>④ 网上打新期望 <span class="tag t-statistical">历史统计估计</span></h2>
      <div id="ipo"></div>
    </section>

    <section class="card" aria-label="股息与税">
      <h2>⑤ 股息与税收链条 <span class="tag t-disclosed">真实披露数据</span> + <span class="tag t-statistical">历史统计估计</span></h2>
      <div id="tax"></div>
    </section>

    <section class="card" aria-label="回测">
      <h2>⑥ 历史回测 <span class="tag t-disclosed">真实披露数据</span></h2>
      <p class="note">按各报告期披露权重持有至下期披露，样本外。基金成立于 2025-02-19，此前无真实持仓。<b>本节曲线只含股票价格路径，不含网上打新期望收益、股息税差、费用差异——那三项只存在于 ① 的前瞻模型里。</b></p>
      <div class="charts">
        <div>
          <h3>累计收益曲线（归一，仅股票价格）</h3>
          <canvas id="chartCum" width="860" height="300"></canvas>
        </div>
        <div>
          <h3>回撤曲线（仅股票价格）</h3>
          <canvas id="chartDd" width="860" height="200"></canvas>
        </div>
      </div>
      <div id="backtestTable"></div>
    </section>

    <section class="card" aria-label="资金规模">
      <h2>⑦ 资金规模效应 <span class="tag t-statistical">历史统计估计</span></h2>
      <p class="note">同一拟合方式下，本金从 10 万到 1000 万的年化超额（%/年）与打新/税务贡献。</p>
      <div id="sweep"></div>
    </section>

    <section class="card" aria-label="方法对比">
      <h2>⑧ 拟合方式对比（当前本金） <span class="tag t-statistical">历史统计估计</span></h2>
      <div id="methods"></div>
    </section>

    <section class="card" aria-label="敏感性">
      <h2>⑨ 结论有多脆弱：敏感性 <span class="tag t-assumption">模型假设</span></h2>
      <p class="note">保持本金与拟合方式不变，只动三个最不确定的假设，看结论何时翻转。</p>
      <div id="sensitivity"></div>
    </section>

    <section class="card" aria-label="基金打新">
      <h2>⑩ 基金规模稀释：159201 自己的打新还剩多少 <span class="tag t-disclosed">真实披露数据</span></h2>
      <div id="dilution"></div>
    </section>

    <section class="card" aria-label="方法与来源">
      <h2>⑪ 方法、假设与数据来源</h2>
      <div id="methodology"></div>
    </section>
  </main>
</div>
`;

const ETF_LAB_ENGINE: EtfLabGlobal = {
  compute: (dataset, capital, method, knobs) =>
    compute(dataset as unknown as Parameters<typeof compute>[0], capital, method, knobs),
  methodRequiredCount,
  METHOD_LABELS,
  ALL_METHODS,
};

let cachedDataset: Promise<LabData> | null = null;

function resolveDatasetUrl(overrideUrl: string | null): string {
  if (overrideUrl && overrideUrl.trim().length > 0) return overrideUrl.trim();
  return new URL('./dataset.trimmed.json', import.meta.url).toString();
}

function loadDataset(url: string): Promise<LabData> {
  if (!cachedDataset) {
    cachedDataset = fetch(url).then(async (res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status} loading ${url}`);
      return (await res.json()) as LabData;
    });
  }
  return cachedDataset;
}

class EtfReplicationLabElement extends HTMLElement {
  static observedAttributes = ['theme', 'capital', 'data-url'];

  private readonly shadow: ShadowRoot;
  private readonly state: AppState = {
    capital: 1_000_000,
    method: 'top10_weighted',
  };
  private labData: LabData | null = null;
  private booted = false;
  private quickButtons: Array<{ capital: number; button: HTMLElement }> = [];

  constructor() {
    super();
    this.shadow = this.attachShadow({ mode: 'open' });
  }

  connectedCallback(): void {
    if (!this.booted) {
      this.booted = true;
      this.renderShell();
      this.syncTheme(this.resolveTheme());
      void this.hydrate();
    }
  }

  disconnectedCallback(): void {
    setRenderRoot(null);
  }

  attributeChangedCallback(name: string, _oldValue: string | null, newValue: string | null): void {
    if (name === 'theme' && (newValue === 'dark' || newValue === 'light')) {
      this.syncTheme(newValue);
      if (this.labData) this.repaintCharts();
    } else if (name === 'capital' && newValue) {
      const cap = Number(newValue);
      if (Number.isFinite(cap) && cap > 0) {
        this.state.capital = Math.floor(cap);
        this.syncCapitalInput();
        if (this.labData) this.renderDynamic();
      }
    }
  }

  /** Host shell lifecycle API: push theme & user profile updates into Shadow DOM. */
  public setContext(ctx: LabHostContext): void {
    if (ctx.theme === 'dark' || ctx.theme === 'light') {
      this.setAttribute('theme', ctx.theme);
      this.syncTheme(ctx.theme);
      if (this.labData) this.repaintCharts();
    }
    const defaultCap = ctx.profile?.defaultCapital;
    if (typeof defaultCap === 'number' && Number.isFinite(defaultCap) && defaultCap > 0) {
      this.state.capital = Math.floor(defaultCap);
      this.syncCapitalInput();
      if (this.labData) this.renderDynamic();
    }
  }

  private resolveTheme(): 'dark' | 'light' {
    const attr = this.getAttribute('theme');
    if (attr === 'dark' || attr === 'light') return attr;
    const hostAttr = document.documentElement.getAttribute('data-theme');
    return hostAttr === 'dark' ? 'dark' : 'light';
  }

  private syncTheme(theme: 'dark' | 'light'): void {
    const root = this.shadow.getElementById('labRoot');
    if (root) {
      root.classList.toggle('wa-dark', theme === 'dark');
    }
  }

  private renderShell(): void {
    this.shadow.innerHTML = `<style>${waThemeCss}\n${labStyleCss}</style>${PANEL_TEMPLATE}`;
    const navBtn = this.shadow.getElementById('navFundBtn');
    navBtn?.addEventListener('click', () => {
      this.dispatchEvent(
        new CustomEvent('lab:navigate', {
          bubbles: true,
          composed: true,
          detail: { path: '/funds/159201', code: '159201', label: '华夏国证自由现金流 ETF' },
        }),
      );
    });
  }

  private async hydrate(): Promise<void> {
    const url = resolveDatasetUrl(this.getAttribute('data-url'));
    try {
      const [data] = await Promise.all([loadDataset(url), ensureWaComponents()]);
      this.labData = data;
      const g = globalThis as unknown as { LAB_DATA: LabData; EtfLab: EtfLabGlobal };
      g.LAB_DATA = data;
      g.EtfLab = ETF_LAB_ENGINE;

      const loadingBox = this.shadow.getElementById('loadingBox');
      const labMain = this.shadow.getElementById('labMain');
      if (loadingBox) loadingBox.style.display = 'none';
      if (labMain) labMain.style.display = 'block';

      this.bindControls();
      this.withScopedRoot(() => {
        renderHeader();
        renderDilution();
        renderMethodology();
        this.renderDynamic({ methodChanged: true });
      });

      this.dispatchEvent(
        new CustomEvent('lab:ready', {
          bubbles: true,
          composed: true,
          detail: { tagName: WIDGET_TAG, version: '1.0' },
        }),
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const loadingBox = this.shadow.getElementById('loadingBox');
      const errorBox = this.shadow.getElementById('errorBox');
      const callout = this.shadow.getElementById('errorCallout');
      if (loadingBox) loadingBox.style.display = 'none';
      if (errorBox) errorBox.style.display = 'block';
      if (callout) callout.textContent = `加载 159201 量化实验数据失败：${msg}`;

      this.dispatchEvent(
        new CustomEvent('lab:error', {
          bubbles: true,
          composed: true,
          detail: { tagName: WIDGET_TAG, message: msg },
        }),
      );
    }
  }

  private bindControls(): void {
    const methodSel = this.shadow.getElementById('method') as (HTMLElement & { value: string }) | null;
    const methodHint = this.shadow.getElementById('methodHint');
    if (methodSel) {
      methodSel.innerHTML = ALL_METHODS.map(
        (m) => `<wa-option value="${m}">${METHOD_LABELS[m] ?? m}</wa-option>`,
      ).join('');
      methodSel.value = this.state.method;
      if (methodHint) methodHint.textContent = METHOD_LABELS[this.state.method] ?? '';
      methodSel.addEventListener('change', () => {
        const next = methodSel.value as ReplicationMethod;
        if (!next) return;
        this.state.method = next;
        if (methodHint) methodHint.textContent = METHOD_LABELS[next] ?? '';
        this.renderDynamic({ methodChanged: true });
      });
    }

    const capInput = this.shadow.getElementById('capital') as (HTMLElement & { value: string }) | null;
    if (capInput) {
      capInput.value = String(this.state.capital);
      capInput.addEventListener('input', () => {
        const v = Number(capInput.value);
        if (Number.isFinite(v) && v > 0) {
          this.state.capital = Math.floor(v);
          this.renderDynamic();
        }
      });
    }

    const quick = this.shadow.getElementById('capitalQuick');
    if (quick) {
      quick.innerHTML = '';
      this.quickButtons = [];
      for (const c of CAPITAL_PRESETS) {
        const btn = document.createElement('wa-button');
        btn.setAttribute('size', 'small');
        btn.setAttribute('pill', '');
        btn.textContent = capitalLabel(c);
        btn.addEventListener('click', () => {
          this.state.capital = c;
          this.syncCapitalInput();
          this.renderDynamic();
        });
        quick.appendChild(btn);
        this.quickButtons.push({ capital: c, button: btn });
      }
    }
  }

  private syncCapitalInput(): void {
    const capInput = this.shadow.getElementById('capital') as (HTMLElement & { value: string }) | null;
    if (capInput) capInput.value = String(this.state.capital);
  }

  private syncQuickButtons(): void {
    for (const item of this.quickButtons) {
      const active = item.capital === this.state.capital;
      item.button.setAttribute('variant', active ? 'brand' : 'neutral');
      item.button.setAttribute('appearance', active ? 'accent' : 'outlined');
    }
  }

  private withScopedRoot(fn: () => void): void {
    setRenderRoot(this.shadow);
    try {
      fn();
    } finally {
      setRenderRoot(null);
    }
  }

  private repaintCharts(): void {
    if (!this.labData) return;
    this.withScopedRoot(() => {
      renderBacktest(this.state.method);
    });
  }

  private renderDynamic(opts: { methodChanged?: boolean } = {}): void {
    if (!this.labData) return;
    this.withScopedRoot(() => {
      const current = ETF_LAB_ENGINE.compute(this.labData!, this.state.capital, this.state.method);
      renderVerdict(current, this.state);
      renderDecomp(current);
      renderPortfolio(current, this.state);
      renderIpo(current);
      renderTax(current, this.state);
      if (opts.methodChanged) {
        renderBacktest(this.state.method);
        renderSweep(this.state);
      }
      renderMethods(this.state);
      renderSensitivity(this.state);
      this.syncQuickButtons();
    });
  }
}

export function registerEtfReplicationLab(): void {
  if (typeof customElements !== 'undefined' && !customElements.get(WIDGET_TAG)) {
    customElements.define(WIDGET_TAG, EtfReplicationLabElement);
  }
}

registerEtfReplicationLab();
