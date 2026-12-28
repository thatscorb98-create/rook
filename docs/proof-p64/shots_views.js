'use strict';
const fs = require('fs');
const { connect, sleep, closeWhatsNew, showView } = require('./cdp-helper');
(async () => {
  const cdp = await connect();
  await cdp.viewport(1280, 800);
  await sleep(1600); await closeWhatsNew(cdp); await sleep(300);
  await showView(cdp, 'timers');
  const text = await cdp.evalJs(`document.getElementById('timersBody').innerText`);
  console.log('VIEW TEXT >>', text.slice(0, 1800).replace(/\n+/g, ' | '));
  fs.writeFileSync(process.env.SHOT_TEXT || '/tmp/p64_view.txt', text);
  await cdp.shot(process.env.SHOT_PREFIX + '-1280x800.png');
  await cdp.viewport(640, 800); await cdp.shot(process.env.SHOT_PREFIX + '-640x800.png');
  await cdp.viewport(390, 844); await cdp.shot(process.env.SHOT_PREFIX + '-390x844.png');
  fs.writeFileSync(process.env.QUIT_FILE, String(Date.now()));
  await sleep(900);
  console.log('VIEWS DONE');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
