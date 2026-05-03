const COIN_LABELS = {
  bitcoin: 'Bitcoin / USD',
  ethereum: 'Ethereum / USD',
  solana: 'Solana / USD',
  ripple: 'XRP / USD',
  dogecoin: 'Dogecoin / USD',
};

const state = {
  coin: 'bitcoin',
  days: 30,
  chart: null,
};

// ── DOM refs ──────────────────────────────────────────────────────────────────
const coinSelect      = document.getElementById('coinSelect');
const currentPriceEl  = document.getElementById('currentPrice');
const priceChangeEl   = document.getElementById('priceChange');
const symbolLabel     = document.getElementById('symbolLabel');
const loadingOverlay  = document.getElementById('loadingOverlay');
const errorOverlay    = document.getElementById('errorOverlay');
const ohlcBar         = document.getElementById('ohlcBar');
const canvas          = document.getElementById('priceChart');
const intervalBtns    = document.querySelectorAll('.interval-btn');

// ── API ───────────────────────────────────────────────────────────────────────
async function fetchOHLC(coin, days) {
  // CoinGecko OHLC endpoint returns [timestamp, open, high, low, close]
  const url = `https://api.coingecko.com/api/v3/coins/${coin}/ohlc?vs_currency=usd&days=${days}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function fetchCurrentPrice(coin) {
  const url = `https://api.coingecko.com/api/v3/simple/price?ids=${coin}&vs_currencies=usd&include_24hr_change=true`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

// ── Chart helpers ─────────────────────────────────────────────────────────────
function buildCandlestickData(rawOHLC) {
  return rawOHLC.map(([t, o, h, l, c]) => ({
    x: t,
    o: o,
    h: h,
    l: l,
    c: c,
  }));
}

function formatPrice(n) {
  if (n >= 1000) return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (n >= 1)    return n.toLocaleString('en-US', { minimumFractionDigits: 4, maximumFractionDigits: 4 });
  return n.toLocaleString('en-US', { minimumFractionDigits: 6, maximumFractionDigits: 6 });
}

function pickTimeUnit(days) {
  if (days === 'max' || days >= 365) return 'month';
  if (days >= 90) return 'week';
  if (days >= 7)  return 'day';
  return 'hour';
}

// ── Render ────────────────────────────────────────────────────────────────────
function renderChart(data) {
  if (state.chart) {
    state.chart.destroy();
    state.chart = null;
  }

  const isDays1 = state.days === 1;
  const timeUnit = pickTimeUnit(state.days === 'max' ? 9999 : Number(state.days));

  state.chart = new Chart(canvas, {
    type: 'candlestick',
    data: {
      datasets: [{
        label: COIN_LABELS[state.coin],
        data: data,
        color: {
          up:   '#26a69a',
          down: '#ef5350',
          unchanged: '#787b86',
        },
        borderColor: {
          up:   '#26a69a',
          down: '#ef5350',
          unchanged: '#787b86',
        },
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 300 },
      layout: { padding: { top: 10, right: 12, bottom: 4, left: 0 } },
      plugins: {
        legend: { display: false },
        tooltip: {
          mode: 'index',
          intersect: false,
          backgroundColor: '#1e222d',
          borderColor: '#363a45',
          borderWidth: 1,
          titleColor: '#d1d4dc',
          bodyColor: '#d1d4dc',
          padding: 10,
          callbacks: {
            title(items) {
              const ts = items[0]?.parsed?.x;
              if (!ts) return '';
              return new Date(ts).toLocaleString('en-US', {
                month: 'short', day: 'numeric', year: 'numeric',
                hour: isDays1 ? '2-digit' : undefined,
                minute: isDays1 ? '2-digit' : undefined,
              });
            },
            label(item) {
              const { o, h, l, c } = item.parsed;
              return [
                `O: $${formatPrice(o)}`,
                `H: $${formatPrice(h)}`,
                `L: $${formatPrice(l)}`,
                `C: $${formatPrice(c)}`,
              ];
            },
          },
        },
      },
      scales: {
        x: {
          type: 'time',
          time: {
            unit: timeUnit,
            displayFormats: {
              hour:  'HH:mm',
              day:   'MMM d',
              week:  'MMM d',
              month: 'MMM yyyy',
            },
          },
          ticks: {
            color: '#787b86',
            maxRotation: 0,
            autoSkipPadding: 16,
          },
          grid: {
            color: 'rgba(42,46,57,0.8)',
            drawBorder: false,
          },
        },
        y: {
          position: 'right',
          ticks: {
            color: '#787b86',
            callback: (v) => '$' + formatPrice(v),
          },
          grid: {
            color: 'rgba(42,46,57,0.8)',
            drawBorder: false,
          },
        },
      },
      onHover(_, elements) {
        if (!elements.length) {
          ohlcBar.innerHTML = '';
          return;
        }
        const pt = elements[0].element.$context?.raw;
        if (!pt) return;
        const chg = pt.c - pt.o;
        const chgPct = (chg / pt.o * 100).toFixed(2);
        const cls = chg >= 0 ? 'up' : 'dn';
        ohlcBar.innerHTML =
          `<span>O <em class="${cls}">$${formatPrice(pt.o)}</em></span>` +
          `<span>H <em class="${cls}">$${formatPrice(pt.h)}</em></span>` +
          `<span>L <em class="${cls}">$${formatPrice(pt.l)}</em></span>` +
          `<span>C <em class="${cls}">$${formatPrice(pt.c)}</em></span>` +
          `<span><em class="${cls}">${chg >= 0 ? '+' : ''}${chgPct}%</em></span>`;
      },
    },
  });
}

function updatePriceHeader(priceData) {
  const info = priceData[state.coin];
  if (!info) return;
  const price = info.usd;
  const change = info.usd_24h_change;
  currentPriceEl.textContent = '$' + formatPrice(price);
  priceChangeEl.textContent = `${change >= 0 ? '+' : ''}${change.toFixed(2)}%`;
  priceChangeEl.className = 'price-change ' + (change >= 0 ? 'positive' : 'negative');
}

// ── Load flow ─────────────────────────────────────────────────────────────────
async function loadChartData() {
  loadingOverlay.style.display = 'flex';
  errorOverlay.style.display   = 'none';
  ohlcBar.innerHTML = '';

  symbolLabel.textContent = COIN_LABELS[state.coin];

  try {
    const [rawOHLC, priceData] = await Promise.all([
      fetchOHLC(state.coin, state.days),
      fetchCurrentPrice(state.coin),
    ]);

    const candleData = buildCandlestickData(rawOHLC);
    renderChart(candleData);
    updatePriceHeader(priceData);
    loadingOverlay.style.display = 'none';
  } catch (err) {
    console.error('Chart load failed:', err);
    loadingOverlay.style.display = 'none';
    errorOverlay.style.display   = 'flex';
  }
}

// ── Event listeners ───────────────────────────────────────────────────────────
coinSelect.addEventListener('change', (e) => {
  state.coin = e.target.value;
  loadChartData();
});

intervalBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    intervalBtns.forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    const val = btn.dataset.days;
    state.days = val === 'max' ? 'max' : Number(val);
    loadChartData();
  });
});

// ── Init ──────────────────────────────────────────────────────────────────────
loadChartData();
