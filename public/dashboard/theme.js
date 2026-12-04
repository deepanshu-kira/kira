'use strict';
// Runs before first paint (loaded in <head>) so there is no flash of the wrong theme. Preferences live only in this browser.
(function () {
  const get = (k, d) => { try { return localStorage.getItem(k) || d; } catch { return d; } };
  function apply() {
    const pref = get('kira_theme', 'auto');
    const dark = pref === 'dark' || (pref === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
    const root = document.documentElement;
    root.setAttribute('data-theme', dark ? 'dark' : 'light');
    root.setAttribute('data-fs', get('kira_fs', 'm'));
    root.setAttribute('data-motion', get('kira_motion', 'on'));
    const m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute('content', dark ? '#0a0c11' : '#f4f5f9');
  }
  window.kiraApplyTheme = apply;
  apply();
  try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', apply); } catch { /* old browser */ }
})();
