/**
 * 159201 replication lab standalone entry point.
 *
 * Honours the two-inputs-only contract: capital + method are the only controls.
 * Also wires the standalone Light/Dark theme toggle so Canvas charts repaint
 * using live CSS Design Tokens.
 */
import type { ReplicationMethod } from '../src/types.ts';
import { $, CAPITAL_PRESETS, capitalLabel } from './format.ts';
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
import type { AppState } from './types.ts';

const THEME_STORAGE_KEY = 'preferred-theme';

const state: AppState = {
  capital: 1_000_000,
  method: 'top10_weighted',
};

const quickButtons: Array<{ capital: number; button: HTMLButtonElement }> = [];

function syncQuickButtons(): void {
  for (const item of quickButtons) {
    if (item.button.classList) {
      item.button.classList.toggle('active', item.capital === state.capital);
    }
  }
}

function renderDynamic(opts: { methodChanged?: boolean } = {}): void {
  const current = EtfLab.compute(LAB_DATA, state.capital, state.method);
  renderVerdict(current, state);
  renderDecomp(current);
  renderPortfolio(current, state);
  renderIpo(current);
  renderTax(current, state);
  if (opts.methodChanged) {
    renderBacktest(state.method);
    renderSweep(state);
  }
  renderMethods(state);
  renderSensitivity(state);
  syncQuickButtons();
}

function resolveInitialTheme(): 'dark' | 'light' {
  try {
    const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(THEME_STORAGE_KEY) : null;
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // Ignore storage restriction in sandboxed origins.
  }
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

function setupStandaloneTheme(): void {
  if (typeof document === 'undefined' || !document.documentElement) return;
  const toggleBtn = document.getElementById('themeToggle');
  let current = resolveInitialTheme();

  const apply = (theme: 'dark' | 'light', repaint: boolean): void => {
    current = theme;
    document.documentElement.setAttribute('data-theme', theme);
    if (toggleBtn) {
      toggleBtn.textContent = theme === 'dark' ? '☀️ 亮色模式' : '🌙 暗色模式';
    }
    if (repaint) {
      renderBacktest(state.method);
    }
  };

  apply(current, false);
  if (toggleBtn) {
    toggleBtn.addEventListener('click', () => {
      const next: 'dark' | 'light' = current === 'dark' ? 'light' : 'dark';
      try {
        if (typeof localStorage !== 'undefined') localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {
        // Ignore storage error.
      }
      apply(next, true);
    });
  }
}

function boot(): void {
  setupStandaloneTheme();

  const methodSel = $('method') as HTMLSelectElement;
  for (const m of EtfLab.ALL_METHODS) {
    const opt = document.createElement('option');
    opt.value = m;
    opt.textContent = EtfLab.METHOD_LABELS[m] ?? m;
    methodSel.appendChild(opt);
  }
  methodSel.value = state.method;
  $('methodHint').textContent = EtfLab.METHOD_LABELS[state.method] ?? '';
  methodSel.addEventListener('change', () => {
    state.method = methodSel.value as ReplicationMethod;
    $('methodHint').textContent = EtfLab.METHOD_LABELS[state.method] ?? '';
    renderDynamic({ methodChanged: true });
  });

  const capInput = $('capital') as HTMLInputElement;
  capInput.addEventListener('input', () => {
    const v = Number(capInput.value);
    if (Number.isFinite(v) && v > 0) {
      state.capital = Math.floor(v);
      renderDynamic();
    }
  });

  const quick = $('capitalQuick');
  for (const c of CAPITAL_PRESETS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = capitalLabel(c);
    btn.addEventListener('click', () => {
      state.capital = c;
      capInput.value = String(c);
      renderDynamic();
    });
    quick.appendChild(btn);
    quickButtons.push({ capital: c, button: btn });
  }

  // Static panels render once; dynamic + method panels render on initial boot.
  renderHeader();
  renderDilution();
  renderMethodology();
  renderDynamic({ methodChanged: true });
}

if (typeof document !== 'undefined' && document.readyState !== 'loading') {
  boot();
} else if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', boot);
}
