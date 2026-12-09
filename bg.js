// Blocks tab-level navigations started by video embeds (and the ads inside them) on strict sites.
// Content scripts report embed hosts; one session rule blocks main_frame requests they initiate.
const RULE_ID = 9000;
let hosts = new Set();
let ready = chrome.storage.session.get({ embedHosts: [] }).then(r => { hosts = new Set(r.embedHosts); });
chrome.runtime.onMessage.addListener(async (m) => {
  const h = m && m.embed;
  if (typeof h !== 'string' || !/^[a-z0-9.-]+$/i.test(h)) return;
  await ready;
  const host = h.toLowerCase().replace(/^www\./, '');
  if (hosts.has(host)) return;
  hosts.add(host);
  const list = [...hosts].slice(-300);
  await chrome.storage.session.set({ embedHosts: list });
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [RULE_ID],
    addRules: [{ id: RULE_ID, priority: 2, action: { type: 'redirect', redirect: { extensionPath: '/blocked.html' } },
      condition: { resourceTypes: ['main_frame'], initiatorDomains: list } }]
  });
});
