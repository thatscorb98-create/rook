'use strict';
const fs = require('fs');
const { connect, sleep, closeWhatsNew, showView } = require('./cdp-helper');
async function overlayText(cdp) {
  return await cdp.evalJs(`(()=>{const ov=document.getElementById('alarmOverlay'); if(!ov) return null; return {hidden:ov.classList.contains('hidden'), text:ov.innerText, label:document.getElementById('alarmLabel').textContent, due:document.getElementById('alarmDue').textContent, wake:document.getElementById('alarmWake').textContent};})()`);
}
(async () => {
  const cdp = await connect();
  await cdp.viewport(1280, 800);
  await sleep(1800); await closeWhatsNew(cdp); await sleep(300);
  // 1. Due-while-closed catch-up: seeded overdue alarm fires on launch.
  let ov = await overlayText(cdp);
  for (let i = 0; i < 20 && (!ov || ov.hidden); i++) { await sleep(300); ov = await overlayText(cdp); }
  console.log('CATCHUP OVERLAY >>', JSON.stringify(ov));
  fs.writeFileSync('/tmp/p64_catchup.txt', JSON.stringify(ov, null, 2));
  await cdp.shot('desktop-catchup-1280x800.png');
  await cdp.viewport(640, 800); await cdp.shot('desktop-catchup-640x800.png');
  await cdp.viewport(390, 844); await cdp.shot('desktop-catchup-390x844.png');
  await cdp.viewport(1280, 800);
  // Snooze 5 from the ringing card.
  await cdp.evalJs(`(()=>{ const b=document.getElementById('alarmSnooze5'); if(b){b.click(); return true;} return false; })()`);
  await sleep(700);
  let st = await cdp.evalJs(`window.rook.alarmsList()`);
  const snoozed = (st.alarms || []).find((a) => a.snoozeUntil > 0);
  console.log('SNOOZE >>', JSON.stringify({ snoozed: !!snoozed, snoozeUntil: snoozed && snoozed.snoozeUntil, mins: snoozed ? Math.round((snoozed.snoozeUntil - Date.now()) / 60000) : 0, overlay: (await overlayText(cdp)).hidden }));
  fs.writeFileSync('/tmp/p64_snooze.txt', JSON.stringify({ snoozed, state: st }, null, 2).slice(0, 2000));
  await showView(cdp, 'timers');
  await cdp.shot('desktop-alarms-snoozed-1280x800.png');

  // 2. Real ring while the window is hidden in the tray, with a bot wake-up.
  const target = await cdp.evalJs(`(()=>{ const d=new Date(); d.setSeconds(0,0); d.setMinutes(d.getMinutes()+1); if(d.getTime()-Date.now()<8000) d.setMinutes(d.getMinutes()+1); return {hour:d.getHours(), minute:d.getMinutes(), at:d.getTime()}; })()`);
  const saved = await cdp.evalJs(`window.rook.alarmsSave({type:'alarm', label:'wake Scout', kind:'once', hour:${target.hour}, minute:${target.minute}, wakePrompt:'check the leads', botId:2})`);
  console.log('SAVED WAKE >>', JSON.stringify({ ok: saved.ok, id: saved.alarm && saved.alarm.id, message: saved.message, target }));
  fs.writeFileSync('/tmp/p64_wake_saved.txt', JSON.stringify({ saved, target }, null, 2));
  await showView(cdp, 'chat');
  // Hide the window into the tray with the real close path (window close hides when tray exists).
  await cdp.evalJs(`window.close()`);
  await sleep(700);
  const hiddenBefore = await cdp.evalJs(`document.hidden`);
  console.log('HIDDEN BEFORE RING >>', hiddenBefore);
  const id = saved.alarm.id;
  let ringing = false;
  for (let i = 0; i < 110; i++) {
    await sleep(600);
    const s = await cdp.evalJs(`window.rook.alarmsList()`);
    const a = (s.alarms || []).find((x) => x.id === id);
    if (a && a.ringingAt > 0) { ringing = true; break; }
  }
  await sleep(500);
  const hiddenAfter = await cdp.evalJs(`document.hidden`);
  ov = await overlayText(cdp);
  console.log('HIDDEN RING >>', JSON.stringify({ ringing, hiddenBefore, hiddenAfter, overlay: ov }));
  await cdp.shot('desktop-ring-hidden-1280x800.png');
  // Wait for the scripted bot wake-up answer to appear on the ringing card.
  let wakeSeen = '';
  for (let i = 0; i < 25; i++) {
    await sleep(500);
    ov = await overlayText(cdp);
    wakeSeen = (ov && ov.wake) || '';
    if (wakeSeen.includes('Three new leads')) break;
  }
  console.log('WAKE RESULT >>', wakeSeen);
  st = await cdp.evalJs(`window.rook.alarmsList()`);
  const wakeAlarm = (st.alarms || []).find((a) => a.id === id);
  fs.writeFileSync('/tmp/p64_wake_done.txt', JSON.stringify({ hiddenBefore, hiddenAfter, ringing, overlay: ov, wakeAlarm }, null, 2));
  await cdp.viewport(1280, 800); await cdp.shot('desktop-ring-wake-1280x800.png');
  await cdp.viewport(640, 800); await cdp.shot('desktop-ring-wake-640x800.png');
  await cdp.viewport(390, 844); await cdp.shot('desktop-ring-wake-390x844.png');
  await cdp.viewport(1280, 800);
  // Dismiss stops the ring and the alarm.
  await cdp.evalJs(`(()=>{ const b=document.getElementById('alarmDismiss'); if(b){b.click(); return true;} return false; })()`);
  await sleep(700);
  ov = await overlayText(cdp);
  st = await cdp.evalJs(`window.rook.alarmsList()`);
  const dismissed = (st.alarms || []).find((a) => a.id === id);
  console.log('DISMISS >>', JSON.stringify({ overlayHidden: ov.hidden, enabled: dismissed && dismissed.enabled, ringing: dismissed && dismissed.ringingAt > 0, lastRangAt: dismissed && dismissed.lastRangAt }));
  fs.writeFileSync('/tmp/p64_dismiss.txt', JSON.stringify({ overlayHidden: ov.hidden, dismissed }, null, 2));
  await sleep(1000);
  await showView(cdp, 'chat');
  const chatText = await cdp.evalJs(`document.getElementById('messages').innerText`);
  console.log('CHAT AFTER WAKE >>', chatText.slice(-1200).replace(/\n+/g, ' | '));
  fs.writeFileSync('/tmp/p64_chat_b.txt', chatText);
  await cdp.shot('desktop-chat-wake-answer-1280x800.png');
  await showView(cdp, 'timers');
  const alarmsText = await cdp.evalJs(`document.getElementById('timersBody').innerText`);
  fs.writeFileSync('/tmp/p64_alarms_b.txt', alarmsText);
  await cdp.shot('desktop-alarms-after-1280x800.png');
  fs.writeFileSync('/tmp/p64_quit_b', String(Date.now()));
  await sleep(900);
  console.log('DRIVE B DONE');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
