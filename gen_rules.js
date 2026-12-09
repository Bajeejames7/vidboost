// node gen_rules.js -> rules.json (ad / popunder networks common on free-stream embeds)
const domains = ['doubleclick.net', 'googlesyndication.com', 'googleadservices.com', 'adservice.google.com',
  'popads.net', 'popcash.net', 'propellerads.com', 'onclickads.net', 'exoclick.com', 'exosrv.com', 'juicyads.com',
  'adcash.com', 'a-ads.com', 'hilltopads.net', 'clickadu.com', 'adsterra.com', 'highperformanceformat.com',
  'profitablegatecpm.com', 'trafficjunky.net', 'mgid.com', 'taboola.com', 'outbrain.com', 'revcontent.com',
  'adnxs.com', 'criteo.com', 'pubmatic.com', 'rubiconproject.com', 'amazon-adsystem.com', 'bidgear.com', 'histats.com',
  // pop-under / redirect networks seen on free-stream embeds
  'monetag.com', 'profitablecpmrate.com', 'highcpmrevenuegate.com', 'effectivegatecpm.com', 'effectiveratecpm.com',
  'highperformancedformats.com', 'tsyndicate.com', 'realsrv.com', 'magsrv.com', 'ad-maven.com', 'admaven.com',
  'galaksion.com', 'richads.com', 'pushhouse.io', 'evadav.com', 'adskeeper.com', 'clickaine.com', 'acscdn.com',
  'onclickalgo.com', 'onclckmn.com', 'onclickperformance.com', 'onclickgenius.com', 'zeroredirect1.com',
  'zeroredirect2.com', 'popmyads.com', 'adspyglass.com', 'dtscout.com', 'dtscdn.com', 'whos.amung.us',
  'pushame.com', 'pushnami.com', 'notix.io', 'bngpt.com',
  'adexchangeclear.com', 'trafficstars.com', 'adsco.re', 'redirectthisclick.com', 'runative-syndicate.com',
  't6r-rotator-marketingg.com', 'viihzjap.com',
  // throwaway TLDs the redirect chains hop through (whole TLD blocked)
  'qpon', 'cfd', 'sbs', 'cyou'];
const rules = [...new Set(domains)].map((d, i) => ({
  id: i + 1, priority: 1, action: { type: 'block' },
  condition: { requestDomains: [d], resourceTypes: ['main_frame', 'script', 'sub_frame', 'xmlhttprequest', 'image', 'ping', 'media', 'websocket', 'other'] }
}));
require('fs').writeFileSync(__dirname + '/rules.json', JSON.stringify(rules, null, 1));
console.log(rules.length + ' rules');
