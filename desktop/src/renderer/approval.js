'use strict';
/* Approval card window for laptop control. Shows the exact command or full path. */

async function initApproval() {
  const deny = document.getElementById('denyBtn');
  const approve = document.getElementById('approveBtn');
  const always = document.getElementById('alwaysBtn');
  const alwaysLine = document.getElementById('alwaysLine');
  let data = null;
  try { data = await window.rookApproval.get(); } catch (e) { data = null; }
  if (!data) {
    document.getElementById('asked').textContent = 'This request is no longer active.';
    document.getElementById('detail').textContent = '';
    deny.disabled = true;
    approve.disabled = true;
    if (always) always.disabled = true;
    deny.onclick = () => window.rookApproval.answer(false);
    return;
  }
  document.getElementById('actionLabel').textContent = data.title || 'Action';
  document.getElementById('asked').textContent = data.asked || '';
  const badge = document.getElementById('waitingBadge');
  const count = Number(data.waitingCount) || 0;
  if (badge) {
    badge.textContent = count > 0 ? count + ' waiting' : '';
    badge.classList.toggle('hidden', count <= 0);
  }
  const detailLabels = {
    run_command: 'Exact command', open_url: 'Exact URL', open_app: 'Exact app',
    stripe_payment_link: 'Exact amount and what it is for',
    stripe_refund: 'Exact refund amount and payment',
    mail_send: 'Recipient, subject and full message',
    web_action: 'Page, button and values typed by the bot',
    vault_use: 'Saved login details (secret never shown)',
    slack_send: 'Slack workspace, channel and exact message',
    slack_reply: 'Slack workspace, channel, thread and exact reply',
    slack_dm: 'Slack workspace, person and exact message',
    teams_send: 'Teams account, team or chat and exact message',
    x_post: 'Exact post text and character count',
    x_reply: 'Exact reply text and character count',
    booking_confirm: 'Booking details and exact price',
    booking_cancel: 'Booking to cancel',
    payment_use: 'Payment details (card hidden)',
    payment_handoff: 'No payment card saved',
  };
  document.getElementById('detailLabel').textContent = detailLabels[data.action] || 'Full file path';
  document.getElementById('detail').textContent = data.detail || '';
  if (data.extra) {
    document.getElementById('extraWrap').classList.remove('hidden');
    document.getElementById('extra').textContent = data.extra;
  }
  if (data.action === 'payment_use') approve.textContent = 'Approve payment';
  if (data.action === 'payment_handoff') approve.textContent = 'Leave page open';
  if (always && alwaysLine) {
    if (data.alwaysAllowLine) {
      alwaysLine.textContent = data.alwaysAllowLine;
      alwaysLine.classList.remove('hidden');
      always.classList.remove('hidden');
      always.disabled = false;
      always.onclick = () => { deny.disabled = true; approve.disabled = true; always.disabled = true; window.rookApproval.answer('always'); };
    } else {
      alwaysLine.classList.add('hidden');
      always.classList.add('hidden');
      always.disabled = true;
    }
  }
  deny.onclick = () => { deny.disabled = true; approve.disabled = true; if (always) always.disabled = true; window.rookApproval.answer(false); };
  approve.onclick = () => { deny.disabled = true; approve.disabled = true; if (always) always.disabled = true; window.rookApproval.answer(true); };
  approve.focus();
}

document.addEventListener('DOMContentLoaded', initApproval);
