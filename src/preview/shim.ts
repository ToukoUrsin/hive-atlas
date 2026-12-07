// Stand-ins for @devvit/web/client when the game runs as the web preview (outside Reddit).
export const context = {};

export function requestExpandedMode(_e: unknown, entry: string) {
  window.location.href = `/${entry}.html`;
}

export function navigateTo(url: string) {
  window.open(url, '_blank', 'noopener');
}

export function showToast(text: string | { text: string }) {
  const msg = typeof text === 'string' ? text : text.text;
  document.querySelectorAll('[data-toast]').forEach((t) => t.remove());
  const el = document.createElement('div');
  el.dataset.toast = '1';
  el.textContent = msg;
  el.setAttribute('role', 'status');
  el.style.cssText =
    'position:fixed;left:50%;bottom:64px;max-width:calc(100vw - 32px);text-align:center;transform:translateX(-50%);background:#1d2433;color:#f5f0e6;padding:10px 16px;border-radius:999px;font:14px system-ui;z-index:99;box-shadow:0 6px 20px rgba(0,0,0,.2)';
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 2600);
}
