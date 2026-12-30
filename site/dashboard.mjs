const taipei = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei', dateStyle: 'short' });
const clock = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei', dateStyle: 'short', timeStyle: 'short' });
const number = new Intl.NumberFormat('zh-TW');
const decimal = new Intl.NumberFormat('zh-TW', { maximumFractionDigits: 2 });
const signed = new Intl.NumberFormat('zh-TW', { maximumFractionDigits: 2, signDisplay: 'exceptZero' });
const toYi = (value) => value / 1e8;
const series = [
  ['foreign', '外資及陸資', '#247694'], ['trust', '投信', '#ad423b'],
  ['dealer', '自營商', '#9b6c10'], ['total', '合計', '#152621'],
];
const up = '#d0414b';
const down = '#008569';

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
      return { label, color, key, amount: toYi(next), daily: toYi(row[key]) };
    });
    const total = bars.length ? toYi([...totals.values()].reduce((a, b) => a + b, 0)) : null;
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

function renderOverview(fx, markets, institutional, otc) {
  // Use the same session and amount as the daily and cumulative panels.
  for (const [name, data] of [['listed', institutional], ['otc', otc]]) {
    const row = data.rows?.at(-1);
    if (row) markets[name] = { date: row.date, values: { ...row, total: row.foreign + row.trust + row.dealer } };
  }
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
      return [value == null ? '—' : signed.format(toYi(value)), value];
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
  const bottom = height - 25;
  const top = 12;
  const values = days.flatMap(({ bars }) => [
    (bars ?? []).reduce((sum, bar) => sum + Math.min(0, bar.amount), 0),
    (bars ?? []).reduce((sum, bar) => sum + Math.max(0, bar.amount), 0),
  ]);
  if (!values.length) return;
  const low = Math.min(...values);
  const high = Math.max(...values);
  const padding = Math.max((high - low) * .08, 1);
  const y = (value) => bottom - (value - low + padding) / (high - low + 2 * padding) * (bottom - top);
  const barWidth = Math.max(.7, Math.min(11, step * .7));
  ctx.font = '12px system-ui';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#405c53';
  const ticks = low < 0 && high > 0 ? [low, 0, high] : [low, (low + high) / 2, high];
  for (const tick of new Set(ticks)) {
    ctx.strokeStyle = tick === 0 ? '#aabdb3' : '#e2eae5';
    ctx.beginPath();
    ctx.moveTo(4, y(tick));
    ctx.lineTo(right, y(tick));
    ctx.stroke();
    ctx.fillText(decimal.format(tick), right + 5, y(tick));
  }

  {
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
  {
    ctx.strokeStyle = options.color;
    ctx.lineWidth = 1.65;
    ctx.beginPath();
    let connected = false;
    let count = 0;
    let last;
    days.forEach((day, i) => {
      const value = day.total;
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

function renderMarginTable(days, today) {
  const available = days.filter(d => d.margin != null);
  byId('margin-details').hidden = !available.length;
  function render(period) {
    const start = period === 'all' ? '2020-01-01' : startOfRange(today, Number(period));
    const details = available.filter(d => d.date >= start);
    byId('margin-rows').replaceChildren(...details.reverse().map((row) => {
      const price = row.index;
      const percent = price && price.close !== price.change ? price.change * 100 / (price.close - price.change) : null;
      return tableRow(row.date, [
        [decimal.format(toYi(row.margin))], [signed.format(toYi(row.marginChange)), row.marginChange],
        [number.format(row.short)], [signed.format(row.shortChange), row.shortChange], [display(price?.close)],
        [percent == null ? '—' : signed.format(percent) + '%', percent],
        [price ? decimal.format(toYi(price.turnover)) : '—'],
      ]);
    }));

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

// Daily TAIEX panels. All x coordinates use the same ordered trading sessions.
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const pricePeriods = [20, 60, 120, 240];
const amountPeriods = [5, 10];
const palette = ['#8047c2', '#0879b6', '#be4e80', '#ad6505'];
const plotRight = width => width - (width < 460 ? 70 : 82);
const ink = '#153d37';
const fullNumber = new Intl.NumberFormat('zh-TW', {minimumFractionDigits: 2, maximumFractionDigits: 2});
const axisNumber = new Intl.NumberFormat('zh-TW', {maximumFractionDigits: 0});
const changePct = p => p && p.close > p.change ? p.change * 100 / (p.close - p.change) : null;

export function tradingDays(prices = [], flows = [], balances = [], today, calendar = {}) {
  const map = new Map();
  function session(date) {
    if (!map.has(date)) map.set(date, { date });
    return map.get(date);
  }
  for (const p of prices) session(p.date).index = p;
  for (const f of flows) session(f.date).flow = { ...f, total: f.foreign + f.trust + f.dealer };
  for (const b of balances) Object.assign(session(b.date), b);
  const wd = new Date(today + 'T00:00:00Z').getUTCDay();
  if (wd > 0 && wd < 6 && calendar.year === Number(today.slice(0, 4)) && !calendar.closed?.[today]) session(today);
  const days = [...map.values()].filter(d => d.date <= today).sort((a,b) => a.date.localeCompare(b.date));
  // Compute before slicing the window. A missing session never contributes a zero.
  for (const [field, periods, get] of [
    ['ma', pricePeriods, d => d.index?.close],
    ['vma', amountPeriods, d => d.index?.turnover],
  ]) {
    const sums = periods.map(() => 0);
    let valid = 0;
    days.forEach((d,i) => {
      const x = get(d);
      valid = Number.isFinite(x) ? valid + 1 : 0;
      d[field] = periods.map((n,j) => {
        if (!valid) sums[j] = 0;
        else sums[j] += x - (valid > n ? get(days[i-n]) : 0);
        return valid >= n ? sums[j] / n / (field === 'ma' ? 1 : 1e8) : null;
      });
    });
  }
  return days.filter(d => d.date >= '2020-01-01');
}

export function zoomWindow(total, count, anchor, fraction) {
  const size = clamp(Math.round(count), Math.min(20,total), Math.min(250,total));
  return { size, start: clamp(Math.round(anchor - fraction * size), 0, total - size) };
}

function scales(width, height, rows, pane) {
  const right = plotRight(width);
  const bottom = height - (pane.last ? 25 : 8) - (pane.change ? 28 : 0);
  const top = 10;
  const step = (right - 4) / rows.length;
  const x = i => 4 + (i + .5) * step;
  const all = rows.flatMap(d => [
    ...(pane.candle ? [d.index?.low, d.index?.high] : [pane.value(d)]),
    ...(d[pane.ma] || [])
  ]).filter(Number.isFinite);
  if (pane.bars || !all.length) all.push(0);
  let low = Math.min(...all), high = Math.max(...all);
  const pad = (high - low || Math.abs(high) || 1) * .065;
  if (low !== 0 || !pane.bars) low -= pad;
  if (high !== 0 || !pane.bars || low === 0) high += pad;
  const y = n => bottom - (n - low) * (bottom - top) / (high - low);
  const invert = py => low + (bottom - py) * (high - low) / (bottom - top);
  return { right, bottom, top, step, x, y, invert, low, high };
}

function paint(canvas, pane, rows, mark, pointer) {
  const {width:w, height:h} = canvas.getBoundingClientRect();
  if (!w || !h) return;
  const ratio = window.devicePixelRatio || 1;
  const W = Math.round(w * ratio), H = Math.round(h * ratio);
  if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
  const c = canvas.getContext('2d');
  c.setTransform(ratio,0,0,ratio,0,0);
  c.clearRect(0,0,w,h);
  c.font = '12px system-ui, sans-serif';
  c.textBaseline = 'middle';
  const {right,bottom,top,step,x,y,invert,low,high} = scales(w,h,rows,pane);
  const barWidth = Math.max(.72, Math.min(step * .72, 24));
  function line(ax,ay,bx,by,color,weight=1) {
    c.strokeStyle = color;
    c.lineWidth = weight;
    c.beginPath(); c.moveTo(ax,ay); c.lineTo(bx,by); c.stroke();
  }
  function label(text,px,py,color='#546d65',limit=right) {
    const len = c.measureText(text).width;
    c.fillStyle = color;
    c.fillText(text,clamp(px-len/2,1,limit-len),py);
  }
  function flag(text,px,py,span) {
    c.fillStyle=ink;
    c.fillRect(px,py-10,span,20);
    c.fillStyle='white';
    c.fillText(text,px+4,py,span-8);
  }
  const count = pane.candle ? 5 : 2;
  const ticks = Array.from({length: count+1},(_,i)=>low + i*(high-low)/count);
  if (low < 0 && high > 0) {
    const mid = Math.round(-low/(high-low)*count);
    ticks[mid] = 0;
  }
  for (const t of ticks) {
    line(4,y(t),right,y(t),Math.abs(t)<1e-8?'#adbfba':'#e6eeea');
    c.fillStyle='#536a62';
    c.fillText((high-low<10 ? decimal : axisNumber).format(t),right+6,y(t),w-right-8);
  }
  const lastY = pane.last ? h-24 : h-2;
  const nLabels = Math.min(rows.length, Math.max(2, Math.floor(right / 88)));
  for (let j=0; j<nLabels; j++) {
    const i = Math.round((rows.length-1)*j/(nLabels-1));
    line(x(i),top,x(i),lastY,'#edf2ef');
    if (pane.last) label(rows[i].date.slice(5).replace('-','/'),x(i),h-10);
  }
  function column(i,a,b,color) {
    c.fillStyle=color;
    c.fillRect(x(i)-barWidth/2,Math.min(a,b),barWidth,Math.max(1,Math.abs(a-b)));
  }
  function curve(get,color,weight=1.5) {
    c.beginPath();
    c.strokeStyle=color; c.lineWidth=weight;
    let connected=false;
    rows.forEach((d,i) => {
      const v=get(d);
      if (!Number.isFinite(v)) { connected=false; return; }
      if (connected) c.lineTo(x(i),y(v)); else c.moveTo(x(i),y(v));
      if (!connected && !Number.isFinite(get(rows[i+1] || {}))) {
        c.fillStyle=color; c.fillRect(x(i)-1.5,y(v)-1.5,3,3);
      }
      connected=true;
    });
    c.stroke();
  }
  rows.forEach((d,i)=>{
    const p = d.index;
    const color = p && p.close > p.open ? up : p && p.close < p.open ? down : '#788982';
    if (pane.candle && p) {
      line(x(i),y(p.high),x(i),y(p.low),color,Math.min(1,step*.75));
      column(i,y(p.open),y(p.close),color);
    } else if (pane.bars) {
      const v = pane.value(d);
      if (Number.isFinite(v)) column(i,y(v),y(0),pane.ma ? color : v>0 ? up : v<0 ? down : '#788982');
    }
  });
  if (pane.ma) pane.periods.forEach((n,j)=>curve(d=>d[pane.ma]?.[j],palette[j],1.35));
  if (pane.change) {
    curve(pane.value,pane.color,1.8);
    const base = bottom + 16;
    const peak = Math.max(1,...rows.map(d=>Math.abs(pane.change(d) ?? 0)));
    line(4,base,right,base,'#b8cbc2');
    rows.forEach((d,i)=>{
      const delta=pane.change(d);
      if (delta) column(i,base,base-12*delta/peak,delta>0 ? up : down);
    });
  }
  if (mark == null) return;
  c.setLineDash([4,3]);
  line(x(mark),0,x(mark),lastY,ink);
  if (pointer.canvas === canvas && pointer.y >= top && pointer.y <= bottom) {
    line(4,pointer.y,right,pointer.y,ink);
    flag((pane.integer?axisNumber:fullNumber).format(invert(pointer.y)),right+1,pointer.y,w-right-1);
  }
  c.setLineDash([]);
  if (pane.last) flag(rows[mark].date,clamp(x(mark)-42,0,right-84),h-10,84);
}

function technical(root, days, marginMode) {
  const price = { title:'加權指數', candle:true, ma:'ma', periods:pricePeriods };
  const turnover = {title:'成交金額', bars:true, ma:'vma', periods:amountPeriods,
    value:d=>d.index ? toYi(d.index.turnover) : null};
  let group = 'foreign';
  const flow = {title:'法人買賣超', bars:true, last:true,
    value:d=>d.flow ? toYi(d.flow[group]) : null};
  const margin = {title:'融資餘額', color:'#247694', value:d=>d.margin == null ? null : toYi(d.margin),
    change:d=>d.marginChange == null ? null : toYi(d.marginChange)};
  const short = {title:'融券餘額', color:down, last:true, integer:true,
    value:d=>d.short, change:d=>d.shortChange};
  const panes = marginMode ? [price,margin,short] : [price,turnover,flow];
  if (!days.some(d=>d.index || (marginMode ? d.margin != null : d.flow))) {
    root.textContent = (marginMode?'融資融券':'加權指數') + ' · 尚未取得資料';
    return;
  }
  const latest = days.findLast(d=>d.index);
  const other = days.findLast(d=>marginMode ? d.margin != null : d.flow);
  const title = marginMode ? '上市融資融券' : '加權指數';
  root.innerHTML = `
    <div class="heading chart-title">
      <h2>${title}<small>日 K</small></h2>
      <div class="range-info"></div>
    </div>
    <div class="quote"><time></time><strong></strong><span></span></div>
    <div class="ohlc"></div>
    <div class="pane-stack" tabindex="0" role="group" aria-label="${title}，方向鍵移動、加減鍵縮放"></div>
    <div class="plot-note">
      <span>日 K 至 ${latest?.date ?? '—'}　${marginMode ? '融資融券' : '上市法人'}至 ${other?.date ?? '—'}</span>
      <span class="mouse-hint">左右拖曳平移 · 滾輪縮放</span><span class="touch-hint">輕點查價 · 滑動平移 · 雙指縮放</span>
    </div>`;
  const stack = root.querySelector('.pane-stack');
  const quote = root.querySelector('.quote');
  const ohlc = root.querySelector('.ohlc');
  const range = root.querySelector('.range-info');
  for (const pane of panes) {
    const el = document.createElement('div');
    el.className = pane.candle ? 'pane primary' : 'pane';
    const unit = pane.integer ? '交易單位' : '億元';
    el.innerHTML = `<div class="pane-head">
      ${pane.candle ? '' : '<h3>'+pane.title+' <small>'+unit+'</small></h3>'}
      ${pane === flow ? '<select aria-label="法人類別"><option value="foreign">外資及陸資</option><option value="trust">投信</option><option value="dealer">自營商</option><option value="total">三大法人合計</option></select>' : ''}
      <span class="reading"></span>
      ${pane.ma ? '<div class="averages"></div>' : ''}
    </div><canvas aria-label="${pane.title}走勢"></canvas>`;
    stack.append(el);
    pane.canvas = el.querySelector('canvas');
    pane.reading = el.querySelector('.reading');
    if (pane.ma) {
      pane.labels = pane.periods.map((n,j)=>{
        const item = document.createElement('span');
        item.style.color = palette[j];
        el.querySelector('.averages').append(item);
        return item;
      });
    }
    if (pane === flow) {
      const select = el.querySelector('select');
      select.value = group;
      select.addEventListener('change',()=>{ group=select.value; redraw(); });
    }
  }

  let view = zoomWindow(days.length,71,days.length,1);
  let pointer = null, frame = 0;
  function render() {
    frame=0;
    const rows = days.slice(view.start,view.start+view.size);
    const mark = pointer ? clamp(Math.floor(pointer.fx * view.size),0,view.size-1) : null;
    const d = mark != null ? rows[mark] :
      rows.findLast(day=>day.index || (marginMode ? day.margin != null : day.flow)) ?? rows.at(-1);
    const p = d.index;
    range.textContent = rows[0].date.replaceAll('-','/')+' – '+rows.at(-1).date.replaceAll('-','/')+'  ·  '+rows.length+' 日';
    quote.children[0].textContent = d.date;
    quote.children[1].textContent = p ? fullNumber.format(p.close) : '—';
    quote.children[2].textContent = p ? signed.format(p.change)+'  ('+display(changePct(p),signed)+'%)' : '';
    quote.dataset.sign = !p || !p.change ? '' : p.change>0 ? 'up':'down';
    ohlc.textContent = ['open','high','low','close'].map((k,i)=>['開','高','低','收'][i]+' '+display(p?.[k],fullNumber)).join('　');
    for (const pane of panes) {
      if (pane.ma) pane.labels.forEach((item,j)=>{
        item.textContent = 'MA'+pane.periods[j]+'  '+display(d[pane.ma][j],fullNumber);
      });
      if (!pane.candle) {
        const v = pane.value(d);
        const ch = pane.change ? pane.change(d) : pane===flow ? v : null;
        pane.reading.className = 'reading '+(ch>0?'positive':ch<0?'negative':'');
        pane.reading.textContent = v == null ? '—' :
          display(v,pane===flow?signed:pane.integer?axisNumber:fullNumber)
          + (pane.change ? '　增減 '+display(ch,signed) : '');
      }
      paint(pane.canvas,pane,rows,mark,pointer);
    }
  }
  function redraw() { if (!frame) frame=requestAnimationFrame(render); }
  function position(canvas,pt) {
    const b = canvas.getBoundingClientRect();
    const right = plotRight(b.width);
    return {canvas, fx:clamp((pt.clientX-b.left-4)/(right-4),0,1), y:pt.clientY-b.top, width:right-4};
  }
  function zoom(count,anchor,fraction) {
    view=zoomWindow(days.length,count,anchor,fraction);
    redraw();
  }
  function pan(start,dx,width) {
    view.start=clamp(start-Math.round(dx*view.size/width),0,days.length-view.size);
    pointer=null;
    redraw();
  }
  function begin(canvas,pt) {
    return {canvas, x:pt.clientX,y:pt.clientY,start:view.start,width:position(canvas,pt).width};
  }
  let drag = null, wheelSteps = 0, lastWheel = 0;
  const observer = new ResizeObserver(()=>{pointer=null;redraw();});
  for (const {canvas} of panes) {
    observer.observe(canvas);
    canvas.addEventListener('pointerdown',e=>{
      if (e.pointerType==='touch' || e.button!==0) return;
      canvas.setPointerCapture(e.pointerId);
      drag = begin(canvas,e);
      canvas.classList.add('panning');
    });
    canvas.addEventListener('pointermove',e=>{
      if (e.pointerType==='touch') return;
      if (drag) pan(drag.start,e.clientX-drag.x,drag.width);
      else { pointer=position(canvas,e); redraw(); }
    });
    canvas.addEventListener('pointerup',e=>{
      if (e.pointerType==='touch') return;
      drag=null;
      canvas.classList.remove('panning');
      pointer=position(canvas,e);
      redraw();
    });
    canvas.addEventListener('lostpointercapture',()=>{
      drag=null;
      canvas.classList.remove('panning');
    });
    canvas.addEventListener('pointerleave',e=>{
      if (e.pointerType!=='touch' && !drag) { pointer=null; redraw(); }
    });
    canvas.addEventListener('wheel',e=>{
      if (e.ctrlKey || !e.deltaY || drag) return;
      e.preventDefault();
      pointer=position(canvas,e);
      const delta = e.deltaY * (e.deltaMode===1 ? 16 : e.deltaMode===2 ? 500 : 1);
      if (e.timeStamp-lastWheel>200 || Math.sign(delta)!==Math.sign(wheelSteps)) wheelSteps=0;
      lastWheel=e.timeStamp;
      wheelSteps+=view.size*(Math.exp(clamp(delta*.002,-.32,.32))-1);
      const move=Math.trunc(wheelSteps);
      wheelSteps-=move;
      if (move) zoom(view.size+move,view.start+pointer.fx*view.size,pointer.fx);
    },{passive:false});
  }

  // Delay capture until a horizontal gesture is clear so vertical page scroll still works.
  let touch=null;
  const distance = (a,b)=>Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY);
  const middle = (a,b)=>({clientX:(a.clientX+b.clientX)/2,clientY:(a.clientY+b.clientY)/2});
  stack.addEventListener('touchstart',e=>{
    const canvas = touch?.canvas ?? e.target;
    if (canvas.tagName!=='CANVAS') return;
    const [a,b] = e.touches;
    if (b) {
      if (e.cancelable) e.preventDefault();
      const fx=position(canvas,middle(a,b)).fx;
      touch={canvas,mode:'pinch',distance:Math.max(1,distance(a,b)),size:view.size,anchor:view.start+fx*view.size};
      pointer=null;
      redraw();
    } else touch={...begin(canvas,a),mode:'tap'};
  },{passive:false});
  stack.addEventListener('touchmove',e=>{
    if (!touch) return;
    const [a,b]=e.touches;
    if (touch.mode==='pinch') {
      if (e.cancelable) e.preventDefault();
      if (b) zoom(touch.size*touch.distance/Math.max(1,distance(a,b)),touch.anchor,position(touch.canvas,middle(a,b)).fx);
      return;
    }
    const dx=a.clientX-touch.x, dy=a.clientY-touch.y;
    if (touch.mode==='tap') {
      if (Math.hypot(dx,dy)<6) return;
      if (Math.abs(dy)>Math.abs(dx)) { touch=null;return; }
      touch.mode='pan';
    }
    if (e.cancelable) e.preventDefault();
    pan(touch.start,dx,touch.width);
  },{passive:false});
  stack.addEventListener('touchend',e=>{
    if (!touch || e.touches.length) return;
    const end = e.changedTouches[0];
    if (touch.mode==='tap' && Math.abs(end.clientX-touch.x)>=6) {
      touch.mode='pan';
      pan(touch.start,end.clientX-touch.x,touch.width);
    }
    pointer=touch.mode==='tap'?position(touch.canvas,end):null;
    touch=null;
    redraw();
  });
  stack.addEventListener('touchcancel',()=>{ touch=null;pointer=null;redraw(); });
  stack.addEventListener('keydown',e=>{
    if (e.target!==stack) return;
    if (e.key==='ArrowLeft'||e.key==='ArrowRight') {
      const i=pointer ? Math.min(view.size-1,Math.floor(pointer.fx*view.size)) : view.size-1;
      const next=clamp(view.start+i+(e.key==='ArrowLeft'?-1:1),0,days.length-1);
      view.start=clamp(view.start,next-view.size+1,next);
      pointer={fx:(next-view.start+.5)/view.size};
    } else if (['+','=','-'].includes(e.key)) {
      const fx=pointer?.fx??1;
      zoom(view.size*(e.key==='-'?1.2:.8),view.start+fx*view.size,fx);
    } else return;
    e.preventDefault();redraw();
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
  renderOverview(fx, markets, institutional, otc);
  const days = tradingDays(prices.rows, institutional.rows, margin.rows, today, calendar);
  technical(byId('main-technical'), days, false);
  technical(byId('margin-technical'), days, true);
  renderMarginTable(days, today);
  renderInstitutional('institutional', institutional, today, calendar);
  renderInstitutional('otc-institutional', otc, today, calendar);
}

if (typeof document !== 'undefined') init();
