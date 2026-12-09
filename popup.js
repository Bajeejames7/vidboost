const DEF = { enabled: true, buffer: 180, cap: 0, hud: true, startLow: false, shield: true, sandboxEmbeds: false, strictSites: ['vidbox.*', 'vidrift.*'] };
const $ = id => document.getElementById(id);
const label = v => (v >= 60 ? (v / 60) + ' min' : v + ' s');
chrome.storage.sync.get(DEF, s => {
  $('enabled').checked = s.enabled;
  $('buffer').value = s.buffer; $('bv').textContent = label(s.buffer);
  $('cap').value = s.cap;
  $('startLow').checked = s.startLow;
  $('hud').checked = s.hud;
  $('shield').checked = s.shield;
  $('sandboxEmbeds').checked = s.sandboxEmbeds;
});
const save = () => chrome.storage.sync.set({
  enabled: $('enabled').checked, buffer: +$('buffer').value, cap: +$('cap').value,
  startLow: $('startLow').checked, hud: $('hud').checked, shield: $('shield').checked, sandboxEmbeds: $('sandboxEmbeds').checked
});
['enabled', 'cap', 'startLow', 'hud', 'shield', 'sandboxEmbeds'].forEach(id => { $(id).onchange = save; });
$('buffer').oninput = () => { $('bv').textContent = label(+$('buffer').value); save(); };

// strict blocking per site (pop-ups, pop-unders, scripted redirects, overlay links)
chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
  let host = '';
  try { host = new URL(tab.url).hostname.replace(/^www\./, ''); } catch {}
  if (!/^[a-z0-9.-]+\.[a-z]+$/i.test(host)) { $('strict').disabled = true; $('site').textContent = 'this page'; return; }
  $('site').textContent = host;
  chrome.storage.sync.get(DEF, s => {
    const on = d => d.endsWith('.*')
      ? new RegExp('(^|\\.)' + d.slice(0, -2).replace(/\./g, '\\.') + '\\.[a-z]{2,}$', 'i').test(host)
      : d === host || host.endsWith('.' + d);
    $('strict').checked = s.strictSites.some(on);
    $('strict').onchange = () => {
      const list = s.strictSites.filter(d => !on(d));
      if ($('strict').checked) list.push(host.split('.').slice(-2)[0] + '.*');
      s.strictSites = list;
      chrome.storage.sync.set({ strictSites: list });
    };
  });
});
