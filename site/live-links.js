// Each session has its own AWS origin. The GitHub session link is always available.
const index = 'https://raw.githubusercontent.com/AndrewHYi/nr-fargate-lb-sign-research/live-fargate/README.md';

async function showLiveApps() {
  const response = await fetch(index, {cache: 'no-store', credentials: 'omit'});
  if (!response.ok) return;
  const text = await response.text();
  const open = /^<!-- public-fargate:\d+-\d+ phase=open expires=(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ) -->/.exec(text);
  const menu = /^\[Open the AWS demo menu\]\((https:\/\/[a-z0-9]+\.execute-api\.[a-z0-9-]+\.amazonaws\.com)\/\)/m.exec(text);
  if (!open || !menu || !(Date.now() < Date.parse(open[1]))) return;
  const allDemos = menu[1] + '/a/sublimate/gallery/';
  if (text.includes('[Open all upload demos](' + allDemos + ')')) {
    document.querySelector('[data-session-menu]').href = allDemos;
  }
  for (const [demo, route] of [['before', '/a/evaporate/?scenario=cross'], ['after', '/a/sublimate/?scenario=success']]) {
    const link = document.querySelector('[data-demo="' + demo + '"]');
    link.href = menu[1] + route;
    link.hidden = false;
  }
  // Use the deployed catalog so links match the images serving this session.
  const catalog = await fetch(menu[1] + '/a/sublimate/implementations.json', {credentials: 'omit'});
  if (!catalog.ok) return;
  const after = document.querySelector('[data-demo="after"]');
  const links = document.createDocumentFragment();
  for (const {id, label} of await catalog.json()) {
    if (typeof id !== 'string' || !/^[a-z][a-z0-9-]*$/.test(id) || typeof label !== 'string') continue;
    const link = document.createElement('a');
    link.href = menu[1] + '/a/sublimate/?' + new URLSearchParams({scenario: 'success', implementation: id});
    link.textContent = 'After · ' + label;
    links.append(link);
  }
  after.after(links);
}

showLiveApps().catch(() => { /* The session index still works if the status request fails. */ });
