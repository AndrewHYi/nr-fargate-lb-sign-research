// Each session has its own AWS origin. The GitHub session link is always available.
const index = 'https://raw.githubusercontent.com/AndrewHYi/nr-fargate-lb-sign-research/live-fargate/README.md';

async function showLiveApps() {
  const response = await fetch(index, {cache: 'no-store', credentials: 'omit'});
  if (!response.ok) return;
  const text = await response.text();
  const open = /^<!-- public-fargate:\d+-\d+ phase=open expires=(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ) -->/.exec(text);
  const menu = /^\[Open the AWS demo menu\]\((https:\/\/[a-z0-9]+\.execute-api\.[a-z0-9-]+\.amazonaws\.com)\/\)/m.exec(text);
  if (!open || !menu || !(Date.now() < Date.parse(open[1]))) return;
  for (const [demo, route] of [['before', '/a/evaporate/?scenario=cross'], ['after', '/a/sublimate/?scenario=success']]) {
    const link = document.querySelector('[data-demo="' + demo + '"]');
    link.href = menu[1] + route;
    link.hidden = false;
  }
}

showLiveApps().catch(() => { /* The session index still works if the status request fails. */ });
