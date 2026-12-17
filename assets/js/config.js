/**
 * Reperio configuration.
 *
 * Hosted on Vercel, the site talks to /api/* on its own domain. That route is a
 * serverless proxy which holds GAS_URL and REPERIO_TOKEN in Vercel Environment
 * Variables — neither ever reaches the browser.
 *
 * Nothing secret belongs in this file. It is served to every visitor.
 */
window.REPERIO_CONFIG = {
  mode: 'sheet',      // 'sheet' = read/write through /api | 'local' = this browser only
  apiBase: '',        // '' means same origin -> /api/bookmarks
  token: ''           // not used in proxy mode; the proxy supplies it server-side
};
