// Toolbar popup: read-only view of the budget plus the snooze button.
// Polls the worker once a second while open; all logic stays in the worker.
const $ = (id) => document.getElementById(id);

function clock(ms) {
  const total = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function minutes(ms) {
  const m = Math.ceil(ms / 60000);
  return m === 1 ? '1 minute' : `${m} minutes`;
}

function describe(st) {
  if (st.watching && st.phase === 'pounce') return 'Budget spent. Miso is pouncing.';
  if (st.watching) return `Watching now. ${clock(st.leftMs)} left.`;
  if (st.refillInMs != null) {
    const spent = st.phase === 'pounce' ? 'Budget spent. ' : '';
    return `${spent}Refills in ${minutes(st.refillInMs)} if you stay away.`;
  }
  return 'Fresh budget. Not on a tracked site.';
}

function render(st) {
  $('used').innerHTML = `${clock(st.usedMs)} <span>/ ${clock(st.limitMs)}</span>`;
  const fill = $('fill');
  fill.style.width = `${Math.min(100, (st.usedMs / st.limitMs) * 100)}%`;
  fill.className = `fill ${st.phase}`;
  $('line').textContent = describe(st);

  const btn = $('snooze');
  btn.disabled = !st.canSnooze;
  btn.title =
    st.phase === 'ok' ? 'Available once the warning starts'
    : st.snoozeInMs > 0 ? `Next snooze in ${minutes(st.snoozeInMs)}`
    : '';
}

async function refresh() {
  try {
    render(await chrome.runtime.sendMessage({ type: 'getStatus' }));
  } catch (err) {
    $('line').textContent = `Can't reach Focus Cat: ${err.message}`;
  }
}

$('snooze').addEventListener('click', async () => {
  const r = await chrome.runtime.sendMessage({ type: 'snooze' });
  $('note').textContent = r.ok
    ? 'Fine. Five more minutes.'
    : r.reason === 'cooldown'
      ? `Already snoozed. Next one in ${minutes(r.retryInMs)}.`
      : 'Not needed yet.';
  refresh();
});

$('settings').addEventListener('click', () => chrome.runtime.openOptionsPage());

refresh();
setInterval(refresh, 1000);
