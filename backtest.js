// ICT Quarterly Theory — Daily Cycle Backtest
// Q1: 18:00-00:00 NY | Q2: 00:00-06:00 NY | Q3: 06:00-12:00 NY | Q4: 12:00-18:00 NY

const Q_SESSIONS = [
  { id: 'Q1', label: 'Q1', startH: 18, endH: 24, session: 'Asian Open'  },
  { id: 'Q2', label: 'Q2', startH:  0, endH:  6, session: 'London Open' },
  { id: 'Q3', label: 'Q3', startH:  6, endH: 12, session: 'NY AM Open'  },
  { id: 'Q4', label: 'Q4', startH: 12, endH: 18, session: 'NY PM Open'  },
];

const Q_COLORS = {
  Q1: '#8bbcfc',
  Q2: '#F0B884',
  Q3: '#0CC1C0',
  Q4: '#ef5350',
};

// NY offset: EST = UTC-5, EDT = UTC-4
// Approximate: use JS Intl to get actual NY hour for each timestamp
function nyHour(ts) {
  const d = new Date(ts);
  const nyStr = d.toLocaleString('en-US', { timeZone: 'America/New_York', hour: 'numeric', hour12: false });
  return parseInt(nyStr, 10);
}

function nyDateStr(ts) {
  return new Date(ts).toLocaleString('en-US', {
    timeZone: 'America/New_York',
    month: 'short', day: 'numeric', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: false,
  });
}

// Which Q does this NY hour belong to?
function classifyHour(h) {
  if (h >= 18) return 'Q1';
  if (h >= 12) return 'Q4';
  if (h >= 6)  return 'Q3';
  return 'Q2';
}

// Build Q periods from hourly [timestamp, price] data
// Returns array of { q, date, candles: [{t, p}] }
function buildQPeriods(hourlyPrices) {
  // Group consecutive same-Q candles into periods
  const periods = [];
  let current = null;

  for (const [ts, price] of hourlyPrices) {
    const h = nyHour(ts);
    const q = classifyHour(h);

    if (!current || current.q !== q) {
      if (current && current.candles.length >= 2) {
        periods.push(current);
      }
      current = { q, candles: [{ t: ts, p: price }] };
    } else {
      current.candles.push({ t: ts, p: price });
    }
  }
  if (current && current.candles.length >= 2) periods.push(current);

  return periods;
}

// Run backtest: for each complete Q period, enter at open, exit at close
function simulateTrades(periods, direction) {
  return periods.map((period) => {
    const entry = period.candles[0].p;
    const exit  = period.candles[period.candles.length - 1].p;
    const pct   = direction === 'long'
      ? ((exit - entry) / entry) * 100
      : ((entry - exit) / entry) * 100;
    const win   = pct > 0;
    const q     = period.q;
    const session = Q_SESSIONS.find(s => s.id === q)?.session ?? '';
    const date  = nyDateStr(period.candles[0].t);
    return { q, session, date, entry, exit, pct, win };
  });
}

// Aggregate stats per Q
function aggregateByQ(trades) {
  const result = {};
  for (const q of ['Q1','Q2','Q3','Q4']) {
    const qt = trades.filter(t => t.q === q);
    const wins = qt.filter(t => t.win).length;
    const total = qt.length;
    const avgPct = total ? qt.reduce((s, t) => s + t.pct, 0) / total : 0;
    const totalPct = qt.reduce((s, t) => s + t.pct, 0);
    result[q] = { wins, total, winRate: total ? (wins / total) * 100 : 0, avgPct, totalPct };
  }
  return result;
}

// ── CoinGecko fetch ───────────────────────────────────────────────────────────
async function fetchHourly(coin, days) {
  const url = `https://api.coingecko.com/api/v3/coins/${coin}/market_chart?vs_currency=usd&days=${days}&interval=hourly`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  return data.prices; // [[timestamp, price], ...]
}

// ── Chart rendering ───────────────────────────────────────────────────────────
let btBarChart = null;

function renderBtChart(stats) {
  const ctx = document.getElementById('btChart');
  if (btBarChart) { btBarChart.destroy(); btBarChart = null; }

  btBarChart = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: ['Q1 Accumulation', 'Q2 Manipulation', 'Q3 Distribution', 'Q4 Cont./Reversal'],
      datasets: [
        {
          label: 'Win Rate %',
          data: ['Q1','Q2','Q3','Q4'].map(q => +stats[q].winRate.toFixed(1)),
          backgroundColor: ['Q1','Q2','Q3','Q4'].map(q => Q_COLORS[q] + 'cc'),
          borderColor:     ['Q1','Q2','Q3','Q4'].map(q => Q_COLORS[q]),
          borderWidth: 1,
          borderRadius: 4,
        },
        {
          label: 'Avg Return %',
          data: ['Q1','Q2','Q3','Q4'].map(q => +stats[q].avgPct.toFixed(2)),
          backgroundColor: ['Q1','Q2','Q3','Q4'].map(q => Q_COLORS[q] + '44'),
          borderColor:     ['Q1','Q2','Q3','Q4'].map(q => Q_COLORS[q]),
          borderWidth: 1,
          borderRadius: 4,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { labels: { color: '#d1d4dc', font: { size: 11 } } },
        tooltip: {
          backgroundColor: '#1e222d',
          borderColor: '#363a45',
          borderWidth: 1,
          titleColor: '#d1d4dc',
          bodyColor: '#d1d4dc',
        },
      },
      scales: {
        x: { ticks: { color: '#787b86' }, grid: { color: 'rgba(42,46,57,0.6)' } },
        y: {
          ticks: { color: '#787b86', callback: v => v + '%' },
          grid: { color: 'rgba(42,46,57,0.6)' },
        },
      },
    },
  });
}

// ── UI update ─────────────────────────────────────────────────────────────────
function updateCards(stats) {
  const best = Object.entries(stats).sort((a,b) => b[1].winRate - a[1].winRate)[0][0];

  for (const q of ['Q1','Q2','Q3','Q4']) {
    const s = stats[q];
    const wr = s.winRate.toFixed(1);
    const card = document.getElementById(`card-${q}`);

    document.getElementById(`wr-${q}`).textContent = `${wr}% win rate`;

    const bar = document.getElementById(`bar-${q}`);
    bar.style.width = `${wr}%`;
    bar.style.background = Q_COLORS[q];

    document.getElementById(`stats-${q}`).textContent =
      `${s.wins}W / ${s.total - s.wins}L · avg ${s.avgPct >= 0 ? '+' : ''}${s.avgPct.toFixed(2)}% · total ${s.totalPct >= 0 ? '+' : ''}${s.totalPct.toFixed(1)}%`;

    card.classList.toggle('bt-card-best', q === best);
  }
}

function updateTable(trades) {
  const tbody = document.getElementById('btTableBody');
  tbody.innerHTML = '';
  document.getElementById('btTradeCount').textContent = `(${trades.length} trades)`;

  // Most recent first
  const sorted = [...trades].reverse();
  for (const t of sorted) {
    const tr = document.createElement('tr');
    tr.className = t.win ? 'bt-win' : 'bt-loss';
    tr.innerHTML = `
      <td>${t.date}</td>
      <td><span class="bt-q-badge" style="background:${Q_COLORS[t.q]}22;color:${Q_COLORS[t.q]};border:1px solid ${Q_COLORS[t.q]}55">${t.q}</span></td>
      <td>${t.session}</td>
      <td>$${t.entry.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})}</td>
      <td>$${t.exit.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})}</td>
      <td class="${t.win ? 'cell-green' : 'cell-red'}">${t.pct >= 0 ? '+' : ''}${t.pct.toFixed(2)}%</td>
      <td><span class="bt-result ${t.win ? 'bt-result-win' : 'bt-result-loss'}">${t.win ? 'WIN' : 'LOSS'}</span></td>
    `;
    tbody.appendChild(tr);
  }
}

// ── Main runner ───────────────────────────────────────────────────────────────
async function runBacktest() {
  const coin      = document.getElementById('coinSelect').value;
  const days      = parseInt(document.getElementById('btDays').value, 10);
  const direction = document.getElementById('btDir').value;

  document.getElementById('btLoading').style.display  = 'flex';
  document.getElementById('btError').style.display    = 'none';
  document.getElementById('btCards').style.display    = 'none';
  document.getElementById('btChartWrap').style.display = 'none';
  document.getElementById('btTableWrap').style.display = 'none';

  const coinLabels = {
    bitcoin: 'BTC/USD', ethereum: 'ETH/USD', solana: 'SOL/USD',
    ripple: 'XRP/USD', dogecoin: 'DOGE/USD',
  };
  document.getElementById('btSubtitle').textContent =
    `${coinLabels[coin]} · ${days}-day lookback · ${direction === 'long' ? 'Long' : 'Short'} entries · Daily Q1-Q4 (NY time)`;

  try {
    const hourlyPrices = await fetchHourly(coin, days);
    const periods = buildQPeriods(hourlyPrices);
    const trades  = simulateTrades(periods, direction);
    const stats   = aggregateByQ(trades);

    updateCards(stats);
    renderBtChart(stats);
    updateTable(trades);

    document.getElementById('btCards').style.display     = 'grid';
    document.getElementById('btChartWrap').style.display = 'block';
    document.getElementById('btTableWrap').style.display = 'block';
  } catch (err) {
    console.error('Backtest error:', err);
    document.getElementById('btError').style.display = 'flex';
  } finally {
    document.getElementById('btLoading').style.display = 'none';
  }
}

// ── Tab switching ─────────────────────────────────────────────────────────────
document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');

    const tab = btn.dataset.tab;
    document.getElementById('chartTab').style.display     = tab === 'chart'     ? 'flex' : 'none';
    document.getElementById('backtestTab').style.display  = tab === 'backtest'  ? 'flex' : 'none';
    document.getElementById('intervalButtons').style.display = tab === 'chart'  ? 'flex' : 'none';

    if (tab === 'backtest') runBacktest();
  });
});

document.getElementById('runBacktest').addEventListener('click', runBacktest);
