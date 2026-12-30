const taipei = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei', dateStyle: 'short' });
const clock = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei', dateStyle: 'short', timeStyle: 'short' });
const number = new Intl.NumberFormat('zh-TW');
const decimal = new Intl.NumberFormat('zh-TW', { maximumFractionDigits: 2 });
const signed = new Intl.NumberFormat('zh-TW', { maximumFractionDigits: 2, signDisplay: 'exceptZero' });
const billion = (value) => value / 1e8;
const series = [
  ['foreign', '外資及陸資', '#247694'], ['trust', '投信', '#ad423b'],
  ['dealer', '自營商', '#9b6c10'], ['total', '合計', '#152621'],
];
const up = '#a1293a';
const down = '#17654f';

export function startOfRange(day, months) {
  const [year, month, date] = day.split('-').map(Number);
  const first = new Date(Date.UTC(year, month - 1 - months, 1));
  const last = new Date(Date.UTC(year, month - months, 0)).getUTCDate();
  first.setUTCDate(Math.min(date, last));
  return first.toISOString().slice(0, 10);
}

export function cumulative(rows, period, today, enabled, calendar = {}) {
  const start = period === 'ytd' ? today.slice(0, 4) + '-01-01' : startOfRange(today, Number(period));
  const active = series.slice(0, 3).filter(([key]) => enabled.has(key));
  const totals = new Map(active.map(([key]) => [key, 0]));
  const days = rows.filter((row) => row.date >= start && row.date <= today).map((row) => {
    const bars = active.map(([key, label, color]) => {
      const next = totals.get(key) + row[key];
      totals.set(key, next);
      return { label, color, key, amount: billion(next), daily: billion(row[key]) };
    });
    const total = bars.length ? billion([...totals.values()].reduce((a, b) => a + b, 0)) : null;
    return { date: row.date, bars, total };
  });

  const weekday = new Date(today + 'T00:00:00Z').getUTCDay();
  const calendarKnown = calendar.year === Number(today.slice(0, 4));
  // A pending date is represented separately from a reported zero.
  if (calendarKnown && weekday > 0 && weekday < 6 && !calendar.closed[today] && days.at(-1)?.date !== today) {
    days.push({ date: today, bars: null, total: null });
  }
  return days;
}

const byId = (id) => document.getElementById(id);
const setText = (id, text) => { byId(id).textContent = text; };
const display = (value, format = decimal) => value == null ? '—' : format.format(value);

function tableRow(label, cells) {
  const row = document.createElement('tr');
  const title = document.createElement('th');
  title.scope = 'row';
  title.textContent = label;
  row.append(title);
  for (const [text, sign] of cells) {
    const cell = document.createElement('td');
    cell.textContent = text ?? '—';
    if (sign > 0) cell.className = 'positive';
    if (sign < 0) cell.className = 'negative';
    row.append(cell);
  }
  return row;
}

async function load(name) {
  try {
    const response = await fetch('./data/' + name + '.json', { cache: 'no-cache' });
    if (response.status === 404) return {};
    if (!response.ok) throw new Error('HTTP ' + response.status);
    return await response.json();
  } catch (error) {
    console.warn(name, error);
    return { failed: true };
  }
}

function renderOverview(fx, markets) {
  const currencies = [['USD', '美元'], ['CNY', '人民幣'], ['JPY', '日圓'], ['HKD', '港幣'], ['EUR', '歐元']];
  const quotes = ['buy', 'sell', 'spotBuy', 'spotSell'];
  byId('fx-rows').replaceChildren(...currencies.map(([key, label]) =>
    tableRow(label, quotes.map((side) => [fx[side]?.values[key]]))));
  const quoteTime = (side) => fx[side] ? clock.format(new Date(fx[side].quotedAt)) : '尚無牌告';
  setText('fx-status', fx.failed ? '無法讀取牌告檔' : '現鈔買入 ' + quoteTime('buy') + ' · 賣出 ' + quoteTime('sell'));
  setText('fx-spot-status', fx.failed ? '' : '即期買入 ' + quoteTime('spotBuy') + ' · 賣出 ' + quoteTime('spotSell'));
  for (const market of ['listed', 'otc']) setText(market + '-date', markets[market]?.date ?? '尚無資料');
  byId('market-rows').replaceChildren(...series.map(([key, label]) => tableRow(label,
    ['listed', 'otc'].map((market) => {
      const value = markets[market]?.values[key];
      return [value == null ? '—' : signed.format(billion(value)), value];
    }))));
}

function chart(canvas, days, selected, options) {
  const { width, height } = canvas.getBoundingClientRect();
  if (!width || !height || !days.length) return;
  const scale = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);

  const right = width - 63;
  const step = (right - 4) / days.length;
  const x = (index) => 4 + step * (index + .5);
  const bottom = height - (options.change ? 53 : 25);
  const top = 12;
  const bars = options.mode === 'stack';
  const candles = options.mode === 'candle';
  const values = bars ? days.flatMap(({ bars }) => [
    (bars ?? []).reduce((sum, bar) => sum + Math.min(0, bar.amount), 0),
    (bars ?? []).reduce((sum, bar) => sum + Math.max(0, bar.amount), 0),
  ]) : candles ? days.flatMap(({ index }) => index ? [index.low, index.high] : [])
    : days.map(options.value).filter(Number.isFinite);
  if (!values.length) return;
  const low = Math.min(...values);
  const high = Math.max(...values);
  const padding = Math.max((high - low) * .08, 1);
  const y = (value) => bottom - (value - low + padding) / (high - low + 2 * padding) * (bottom - top);
  const barWidth = Math.max(.7, Math.min(11, step * .7));
  ctx.font = '12px system-ui';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#405c53';
  const ticks = bars && low < 0 && high > 0 ? [low, 0, high] : [low, (low + high) / 2, high];
  for (const tick of new Set(ticks)) {
    ctx.strokeStyle = tick === 0 ? '#aabdb3' : '#e2eae5';
    ctx.beginPath();
    ctx.moveTo(4, y(tick));
    ctx.lineTo(right, y(tick));
    ctx.stroke();
    ctx.fillText(decimal.format(tick), right + 5, y(tick));
  }

  if (bars) {
    days.forEach(({ bars }, index) => {
      let positive = 0;
      let negative = 0;
      for (const { amount, color } of bars ?? []) {
        const offset = amount >= 0 ? positive : negative;
        ctx.fillStyle = color;
        ctx.fillRect(x(index) - barWidth / 2, y(Math.max(offset, offset + amount)), barWidth,
          Math.abs(y(offset) - y(offset + amount)));
        if (amount >= 0) positive += amount;
        else negative += amount;
      }
    });
  }
  if (candles) {
    days.forEach(({ index }, i) => {
      if (!index) return;
      ctx.fillStyle = ctx.strokeStyle = index.close >= index.open ? up : down;
      ctx.beginPath();
      ctx.moveTo(x(i), y(index.high));
      ctx.lineTo(x(i), y(index.low));
      ctx.stroke();
      ctx.fillRect(x(i) - barWidth / 2, Math.min(y(index.open), y(index.close)), barWidth,
        Math.max(1, Math.abs(y(index.open) - y(index.close))));
    });
  } else {
    ctx.strokeStyle = options.color;
    ctx.lineWidth = 1.65;
    ctx.beginPath();
    let connected = false;
    let count = 0;
    let last;
    days.forEach((day, i) => {
      const value = bars ? day.total : options.value(day);
      if (!Number.isFinite(value)) {
        connected = false;
        return;
      }
      last = [x(i), y(value)];
      if (connected) ctx.lineTo(...last);
      else ctx.moveTo(...last);
      connected = true;
      count++;
    });
    ctx.stroke();
    if (count === 1) {
      ctx.fillStyle = options.color;
      ctx.fillRect(last[0] - 2, last[1] - 2, 4, 4);
    }
  }

  if (options.change) {
    const changes = days.map(options.change);
    const peak = Math.max(1, ...changes.map((change) => Math.abs(change ?? 0)));
    const baseline = height - 34;
    ctx.strokeStyle = '#aabdb3';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(4, baseline);
    ctx.lineTo(right, baseline);
    ctx.stroke();
    changes.forEach((change, index) => {
      if (!change) return;
      const length = change / peak * 12;
      ctx.fillStyle = length > 0 ? up : down;
      ctx.fillRect(x(index) - barWidth / 2, baseline - Math.max(0, length), barWidth, Math.abs(length));
    });
    ctx.fillStyle = '#405c53';
    ctx.fillText('0', right + 5, baseline);
  }

  ctx.strokeStyle = '#657b6e';
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  ctx.moveTo(x(selected), top);
  ctx.lineTo(x(selected), height - 20);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = '#405c53';
  const tickCount = Math.min(days.length, width < 450 ? 3 : 6);
  for (let i = 0; i < tickCount; i++) {
    const index = Math.round(i * (days.length - 1) / Math.max(1, tickCount - 1));
    const label = days[index].date.slice(5).replace('-', '/');
    const labelWidth = ctx.measureText(label).width;
    ctx.fillText(label, Math.max(4, Math.min(x(index) - labelWidth / 2, right - labelWidth)), height - 10);
  }
}

function makePicker(id, canvases, onDay) {
  const slider = byId(id + '-day');
  let days = [];
  const redraw = () => {
    const selected = Number(slider.value);
    if (!days[selected]) return;
    setText(id + '-date', days[selected].date);
    slider.setAttribute('aria-valuetext', days[selected].date);
    onDay(days[selected]);
    for (const [canvas, options] of canvases) chart(canvas, days, selected, options);
  };
  slider.addEventListener('input', redraw);
  for (const [canvas] of canvases) {
    const move = (event) => {
      const bounds = canvas.getBoundingClientRect();
      const index = Math.floor(days.length * (event.clientX - bounds.left - 4) / (bounds.width - 67));
      const next = String(Math.max(0, Math.min(days.length - 1, index)));
      if (next !== slider.value) {
        slider.value = next;
        redraw();
      }
    };
    canvas.addEventListener('pointermove', (event) => { if (event.pointerType === 'mouse') move(event); });
    canvas.addEventListener('click', move);
    new ResizeObserver(redraw).observe(canvas);
  }
  return (next, preserve) => {
    const prior = preserve && days[Number(slider.value)]?.date;
    days = next;
    slider.max = Math.max(0, days.length - 1);
    const savedIndex = days.findIndex((row) => row.date === prior);
    slider.value = savedIndex >= 0 ? savedIndex : Math.max(0, days.length - (days.at(-1)?.bars === null ? 2 : 1));
    redraw();
  };
}

function periodButtons(id, onPeriod) {
  const buttons = [...byId(id + '-period').querySelectorAll('button')];
  for (const button of buttons) button.addEventListener('click', () => {
    for (const other of buttons) other.setAttribute('aria-pressed', String(button === other));
    onPeriod(button.dataset.period);
  });
}

function renderMargin(margin, prices, today) {
  const index = new Map((prices.rows ?? []).map((row) => [row.date, row]));
  const setDays = makePicker('margin', [
    [byId('price-chart'), { mode: 'candle' }],
    [byId('margin-chart'), { mode: 'line', color: '#247694', value: (row) => row.margin == null ? null : billion(row.margin),
      change: (row) => row.marginChange == null ? null : billion(row.marginChange) }],
    [byId('short-chart'), { mode: 'line', color: '#17654f', value: (row) => row.short, change: (row) => row.shortChange }],
  ], (day) => {
    setText('price-reading', day.index ? ['open', 'high', 'low', 'close'].map((key, i) =>
      ['開', '高', '低', '收'][i] + ' ' + decimal.format(day.index[key])).join('　') : '當日無指數資料');
    setText('margin-reading', day.margin == null ? '當日無融資資料'
      : decimal.format(billion(day.margin)) + '　增減 ' + signed.format(billion(day.marginChange)));
    setText('short-reading', day.short == null ? '當日無融券資料'
      : number.format(day.short) + '　增減 ' + signed.format(day.shortChange));
  });
  const merged = new Map((margin.rows ?? []).map((row) => [row.date, { ...row, index: index.get(row.date) }]));
  for (const [date, row] of index) if (!merged.has(date)) merged.set(date, { date, index: row });

  const render = (period) => {
    const start = startOfRange(today, Number(period));
    const visible = [...merged.values()].filter((row) => row.date >= start && row.date <= today)
      .sort((a, b) => a.date.localeCompare(b.date));
    const details = visible.filter((row) => row.margin != null);
    byId('margin-charts').hidden = !visible.length;
    byId('margin-details').hidden = !details.length;
    byId('price-panel').hidden = !visible.some((row) => row.index);
    const dates = [];
    if (details.length) dates.push('融資融券至 ' + details.at(-1).date);
    const lastPrice = visible.findLast((row) => row.index);
    if (lastPrice) dates.push('日 K 至 ' + lastPrice.date);
    setText('margin-status', dates.join(' · ') || (margin.failed || prices.failed ? '資料讀取失敗' : '尚無已發布資料'));
    byId('margin-rows').replaceChildren(...details.toReversed().map((row) => {
      const price = row.index;
      const percent = price && price.close !== price.change ? price.change * 100 / (price.close - price.change) : null;
      return tableRow(row.date, [
        [decimal.format(billion(row.margin))], [signed.format(billion(row.marginChange)), row.marginChange],
        [number.format(row.short)], [signed.format(row.shortChange), row.shortChange], [display(price?.close)],
        [percent == null ? '—' : signed.format(percent) + '%', percent],
        [price ? decimal.format(billion(price.turnover)) : '—'],
      ]);
    }));
    setDays(visible, false);
  };
  periodButtons('margin', render);
  render('6');
}

function renderInstitutional(id, snapshot, today, calendar) {
  const enabled = new Set(series.slice(0, 3).map(([key]) => key));
  let period = '6';
  const readings = new Map();
  for (const [key, label, color] of series) {
    const item = document.createElement(key === 'total' ? 'span' : 'label');
    item.className = key;
    if (key !== 'total') {
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = true;
      input.addEventListener('change', () => {
        if (input.checked) enabled.add(key);
        else enabled.delete(key);
        render(true);
      });
      item.append(input);
    }
    const dot = document.createElement('span');
    dot.className = 'swatch';
    dot.style.backgroundColor = color;
    const number = document.createElement('strong');
    readings.set(key, number);
    item.append(dot, label, number);
    byId(id + '-legend').append(item);
  }
  const setDays = makePicker(id, [[byId(id + '-chart'), { mode: 'stack', color: series.at(-1)[2] }]], (day) => {
    const values = new Map((day.bars ?? []).map(({ key, amount }) => [key, amount]));
    values.set('total', day.total);
    for (const [key, element] of readings) element.textContent = values.get(key) == null ? '' : signed.format(values.get(key));
    const daily = (day.bars ?? []).map(({ label, daily }) => label + ' ' + signed.format(daily));
    setText(id + '-daily', day.bars === null ? '今日尚無公布資料'
      : daily.length ? '當日買賣超（億元）　' + daily.join('　') : '勾選法人類別以顯示買賣超');
  });

  function render(preserve = false) {
    const visible = cumulative(snapshot.rows ?? [], period, today, enabled, calendar);
    const latest = visible.findLast((row) => row.bars !== null);
    const pending = visible.at(-1)?.bars === null;
    const holiday = calendar.closed?.[today];
    const status = [];
    if (latest) status.push(visible[0].date + ' 至 ' + latest.date);
    else status.push(snapshot.failed ? '法人資料讀取失敗' : '所選期間尚無已發布資料');
    if (pending) status.push(today + ' 尚無公布資料');
    if (holiday) status.push(today + ' 休市');
    setText(id + '-status', status.join(' · '));
    byId(id + '-body').hidden = !visible.length;
    setDays(visible, preserve);
  }
  periodButtons(id, (next) => {
    period = next;
    render();
  });
  render();
}

async function init() {
  const today = taipei.format(new Date());
  setText('today', today + ' 台北時間');
  byId('today').dateTime = today;
  const pages = [...document.querySelectorAll('nav a')];
  function navigate() {
    const requested = location.hash.slice(1);
    const active = pages.some((link) => link.dataset.page === requested) ? requested : 'overview';
    for (const link of pages) {
      const selected = link.dataset.page === active;
      byId(link.dataset.page).hidden = !selected;
      if (selected) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
  }
  window.addEventListener('hashchange', navigate);
  navigate();
  const [fx, markets, calendar, margin, prices, institutional, otc] = await Promise.all(
    ['fx', 'market', 'calendar', 'margin', 'index', 'institutional', 'institutional-otc'].map(load));
  renderOverview(fx, markets);
  renderMargin(margin, prices, today);
  renderInstitutional('institutional', institutional, today, calendar);
  renderInstitutional('otc-institutional', otc, today, calendar);
}

if (typeof document !== 'undefined') init();
