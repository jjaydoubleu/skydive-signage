// Trip status board: airport-style TV display + staff controller.
// Mount in your existing Express server:   app.use(require('./board'));
// TV:         /board          (portrait, server-rendered, meta refresh – no JS needed)
// Controller: /board/control  (add ?pin=XXXX if you set the BOARD_PIN env var)

const express = require('express');
const router = express.Router();

const TZ = 'Pacific/Auckland';

// ---- EDIT THIS: first trip, last trip and gap in minutes ----
const FIRST = '06:00', LAST = '17:00', STEP_MIN = 30;
const TRIP_TIMES = (() => {
  const toMin = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
  const out = [];
  for (let m = toMin(FIRST); m <= toMin(LAST); m += STEP_MIN) {
    out.push(String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'));
  }
  return out;
})();

// Wording of the small note shown under the status on the TV
const SPACE_LABELS = { limited: 'LIMITED SPACES', full: 'FULLY BOOKED' };

const STATUSES = {
  pending:   { label: 'PENDING',       cls: 'pending'   },
  open:      { label: 'CHECK IN OPEN', cls: 'open'      },
  cancelled: { label: 'CANCELLED',     cls: 'cancelled' },
};

// A trip set to CHECK IN OPEN automatically shows DEPARTED this many minutes after its scheduled time.
const DEPART_AFTER_MIN = 20;
const DEPARTED = { label: 'DEPARTED', cls: 'departed' };
const WEATHER = { sunny: 'Sunny', windy: 'Windy', cloudy: 'Cloudy', rainy: 'Rainy' };
const WX_EMOJI = { sunny: '\u2600\uFE0F', windy: '\uD83D\uDCA8', cloudy: '\u2601\uFE0F', rainy: '\uD83C\uDF27\uFE0F' };

// ---- State (in memory; resets to PENDING each new NZ day) ----
const DEFAULT_LAST_SHOWN = '13:00'; // trips after this are hidden from the TV until ticked in the controller
let state = { date: nzDate(), status: {}, shown: {}, spaces: {}, weather: '' };

function nzDate() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
}
function freshDay() {
  const today = nzDate();
  if (state.date !== today) state = { date: today, status: {}, shown: {}, spaces: {}, weather: '' };
}
function getStatus(time) {
  freshDay();
  return state.status[time] || 'pending';
}
function nzNowMin() {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date());
  return Number(parts.find(p => p.type === 'hour').value) * 60 + Number(parts.find(p => p.type === 'minute').value);
}
// What the TV shows: only a trip set to CHECK IN OPEN can flip to DEPARTED (Pending/Cancelled never do).
function effectiveStatus(t) {
  const st = getStatus(t);
  if (st === 'open') {
    const [h, m] = t.split(':').map(Number);
    if (nzNowMin() >= h * 60 + m + DEPART_AFTER_MIN) return 'departed';
  }
  return st;
}
function isShown(t) {
  freshDay();
  return t in state.shown ? state.shown[t] : t <= DEFAULT_LAST_SHOWN;
}
function label12(t) {
  const [h, m] = t.split(':').map(Number);
  const ap = h >= 12 ? 'PM' : 'AM';
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${ap}`;
}
function nzClock() {
  return new Date().toLocaleTimeString('en-NZ', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hour12: true }).toUpperCase();
}
function nzDateLong() {
  return new Date().toLocaleDateString('en-NZ', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' });
}

// ---- Weather animation (pure CSS, header background only; disable with ?anim=off or BOARD_ANIM=off) ----
const pre = (p, v) => `-webkit-${p}:${v};${p}:${v}`;
const kf = (name, frames) => ['@-webkit-keyframes ', '@keyframes ']
  .map((a, i) => `${a}${name}{${frames.replace(/T:/g, i === 0 ? '-webkit-transform:' : 'transform:')}}`).join('\n');
const anim = (name, dur, delay) => pre('animation', `${name} ${dur}s linear ${delay}s infinite`);
// Negative delay derived from the clock, so the animation carries on from the same point after each page refresh.
const phase = (dur, seed) => (-(((Date.now() / 1000) + seed) % dur)).toFixed(2);

const FX_CSS = [
  kf('drift', '0%{T:translateX(-40%)}100%{T:translateX(100%)}'),
  kf('gust', '0%{T:translateX(-45%)}100%{T:translateX(105%)}'),
  kf('fall', '0%{T:translateY(-120%) rotate(8deg)}100%{T:translateY(560%) rotate(8deg)}'),
  kf('spin', '0%{T:rotate(0deg)}100%{T:rotate(360deg)}'),
  kf('pulse', '0%{opacity:.55}50%{opacity:.9}100%{opacity:.55}'),
  '.hdr{position:relative;height:11.4vh;overflow:hidden;background:#0a2342}',
  '.fx{position:absolute;left:0;top:0;width:100%;height:100%;overflow:hidden}',
  '.trk{position:absolute;left:0;width:100%;height:1px}',
  '.cl{position:absolute;left:0;top:0;background:rgba(255,255,255,.14);border-radius:5vh}',
  '.cl:before,.cl:after{content:"";position:absolute;background:rgba(255,255,255,.14);border-radius:50%}',
  '.cl:before{left:18%;top:-55%;width:44%;height:130%}',
  '.cl:after{left:50%;top:-35%;width:34%;height:100%}',
  '.cl.dark,.cl.dark:before,.cl.dark:after{background:rgba(140,155,178,.4)}',
  '.c1{width:17vh;height:4.2vh}.c2{width:12vh;height:3vh}.c3{width:22vh;height:5vh}',
  '.drop{position:absolute;top:0;width:.16vh;height:2.2vh;background:rgba(170,210,255,.65);border-radius:0 0 .1vh .1vh}',
  '.gust{position:absolute;left:0;height:.34vh;border-radius:.3vh;background:rgba(255,255,255,.25)}',
  '.g1{width:9vh}.g2{width:15vh}.g3{width:22vh}',
  '.sun{position:absolute;right:5%;top:7.4vh;width:4.4vh;height:4.4vh}',
  '.disc{position:absolute;left:0;top:0;width:100%;height:100%;border-radius:50%;background:#ffc72c;box-shadow:0 0 2vh .6vh rgba(255,199,44,.55);' + pre('animation', 'pulse 4s ease-in-out infinite') + '}',
  '.rays{position:absolute;left:-60%;top:-60%;width:220%;height:220%;' + pre('animation', 'spin 40s linear infinite') + '}',
  '.rays i{position:absolute;left:0;top:0;width:100%;height:100%}',
  '.rays b{position:absolute;left:50%;top:6%;width:.4vh;height:15%;margin-left:-.2vh;border-radius:.3vh;background:rgba(255,199,44,.8)}',
].join('\n');

function fxMarkup(kind) {
  const trk = (top, dur, seed, inner, name) =>
    `<div class="trk" style="top:${top}%;${anim(name || 'drift', dur, phase(dur, seed))}">${inner}</div>`;
  if (kind === 'sunny') {
    const rays = Array.from({ length: 12 }, (_, i) => `<i style="${pre('transform', `rotate(${i * 30}deg)`)}"><b></b></i>`).join('');
    return `<div class="sun"><div class="rays">${rays}</div><div class="disc"></div></div>`;
  }
  if (kind === 'cloudy') {
    return trk(8, 80, 0, '<div class="cl c3"></div>') + trk(52, 55, 20, '<div class="cl c1"></div>')
         + trk(30, 65, 40, '<div class="cl c2"></div>') + trk(64, 95, 60, '<div class="cl c3"></div>');
  }
  if (kind === 'rainy') {
    let out = trk(-4, 90, 0, '<div class="cl dark c3"></div>') + trk(4, 70, 35, '<div class="cl dark c1"></div>');
    for (let i = 0; i < 18; i++) {
      const left = ((i * 5.4) + ((i * 37) % 5)).toFixed(1), dur = (0.85 + ((i * 7) % 5) * 0.1).toFixed(2);
      out += `<i class="drop" style="left:${left}%;${anim('fall', dur, phase(Number(dur), i * 0.13))}"></i>`;
    }
    return out;
  }
  if (kind === 'windy') {
    let out = '';
    for (let i = 0; i < 9; i++) {
      const dur = (2.4 + ((i * 5) % 7) * 0.35).toFixed(2), top = 8 + i * 10;
      out += trk(top, Number(dur), i * 0.7, `<i class="gust g${(i % 3) + 1}"></i>`, 'gust');
    }
    return out;
  }
  return '';
}

// ---- TV display ----
router.get('/board', (req, res) => {
  const visible = TRIP_TIMES.filter(isShown);
  const n = Math.max(visible.length, 1);
  // Height budget for the trip rows, in % of screen height. Kept well under 86 so a TV that hides a strip
  // of the screen (browser bar / overscan) can't cut off the last row. Tune with ?h=74 or BOARD_ROWS_VH env.
  const rowsVh = Math.min(Math.max(parseFloat(req.query.h || process.env.BOARD_ROWS_VH) || 76, 50), 86);
  const rowHn = Math.min(rowsVh / n, 8.6);
  const rowH = rowHn.toFixed(2), tableH = (rowHn * n).toFixed(2);
  const hasNote = visible.some(t => state.spaces[t] !== undefined && !['cancelled', 'departed'].includes(effectiveStatus(t)));
  const fTime = Math.min(rowHn * 0.74, 4.2).toFixed(2);
  const fStatus = Math.min(rowHn * (hasNote ? 0.36 : 0.6), 2.5).toFixed(2);
  const fSub = Math.min(rowHn * 0.22, 1.5).toFixed(2);
  const fAp = Math.min(rowHn * 0.5, 2.3).toFixed(2);
  const noteFor = (t, key) => {
    const v = state.spaces[t];
    if (v === undefined || key === 'cancelled' || key === 'departed') return '';
    if (v === 'limited') return `(${SPACE_LABELS.limited})`;
    if (v === 'full' || v <= 0) return `(${SPACE_LABELS.full})`;
    return `(${v} ${v === 1 ? 'SPACE' : 'SPACES'} LEFT)`;
  };
  const uH = (req.query.rotate || process.env.BOARD_ROTATE || '').toLowerCase().match(/^c?cw$/) ? 'vw' : 'vh';
  const rows = !visible.length
    ? `<tr style="height:${rowH}${uH}"><td colspan="2" style="text-align:center;font-size:3${uH};color:#9fb3c8;font-weight:bold">NO TRIPS SCHEDULED</td></tr>`
    : visible.map((t, i) => {
    const key = effectiveStatus(t);
    const s = key === 'departed' ? DEPARTED : STATUSES[key];
    return `<tr class="r${i % 2}" style="height:${rowH}${uH}">
      <td class="time">${label12(t).replace(' ','<span class="ap">')}</span></td>
      <td class="status ${s.cls}"><div class="st-main">${s.label}</div>${noteFor(t, key) ? `<div class="st-sub">${noteFor(t, key)}</div>` : ''}</td></tr>`;
  }).join('');

  const wxHtml = state.weather ? `<div class="wx">Weather conditions today &ndash; <b>${WEATHER[state.weather]}</b></div>` : '';

  const animOff = String(req.query.anim || process.env.BOARD_ANIM || '').toLowerCase() === 'off';
  const fxHtml = animOff || !state.weather ? '' : fxMarkup(state.weather);

  // Rotation for a physically rotated TV: /board?rotate=cw or ?rotate=ccw (or set BOARD_ROTATE env). ?rotate=off disables.
  const q = String(req.query.rotate || process.env.BOARD_ROTATE || '').toLowerCase();
  const rot = (q === 'cw' || q === 'ccw') ? q : '';
  const swapUnits = c => c.replace(/(\d*\.?\d+)(vw|vh)/g, (m, n, u) => n + (u === 'vw' ? 'vh' : 'vw'));
  const boardCssRaw = `table{border-collapse:collapse;border-spacing:0}
.frame{width:100%;height:100%;table-layout:fixed}
.boardcell{width:72%;vertical-align:top}
.side{width:28%;vertical-align:top;background:#f2f2ee;color:#0a2342;padding:3vh 2.6vw;border-left:.8vw solid #ffc72c}

.head{width:100%;height:11.4vh;position:relative;z-index:1}
${FX_CSS}
.headrow{height:8.4vh}
.wxr{height:3vh}
.wxrow{vertical-align:top;padding-top:0}
.wx{font-size:2vh;color:#cdd8e6;white-space:nowrap}
.wx b{color:#ffc72c}
.head td{vertical-align:middle;padding:0 2.4vw}
.title{font-size:3vh;white-space:nowrap;font-weight:bold;color:#ffc72c}
.date{font-size:2vh;white-space:nowrap;color:#cdd8e6;padding-top:.4vh}
.clock{text-align:right;font-size:3.6vh;font-weight:bold;color:#fff;white-space:nowrap}

.cols{width:100%;height:3.4vh;background:#06172c;color:#9fb3c8;font-size:1.9vh;font-weight:bold}
.cols td{padding:0 2.4vw;vertical-align:middle}

.rows{width:100%;table-layout:fixed;height:${tableH}vh}
.rows .time{width:42%;padding-left:2.4vw;font-size:${fTime}vh;font-weight:bold;color:#ffc72c;white-space:nowrap}
.rows .status{width:58%;text-align:center;font-size:${fStatus}vh;font-weight:bold;white-space:nowrap}
.clock .ap{font-size:2.3vh;color:#e6b21f;padding-left:.6vh}
.rows .ap{font-size:${fAp}vh;color:#e6b21f;padding-left:.6vh}
.r0 .time{background:#0d2d54}
.r1 .time{background:#0a2342}
.st-main{line-height:1.05;white-space:nowrap}
.st-sub{font-size:${fSub}vh;line-height:1.1;margin-top:.2vh;white-space:nowrap}
.pending{background:#ffc72c;color:#0a2342}
.open{background:#1fa74a;color:#fff}
.cancelled{background:#d62828;color:#fff}
.departed{background:#4a5d78;color:#fff}
.rows tr{border-bottom:.3vh solid #06172c}

.msg-en{font-size:2.8vw;font-weight:bold;line-height:1.3}
.msg-zh{font-size:2.8vw;line-height:1.45;color:#a4590a;margin-top:1.2vh;font-weight:bold}
.divider{height:.6vh;background:#0a2342;margin:2.6vh 0}
.wc{height:4.2vh;width:6.72vh;display:block;margin-bottom:1vh}
`;
  const boardCss = rot ? swapUnits(boardCssRaw) : boardCssRaw;
  const stageCss = rot === 'cw'
    ? '#stage{position:absolute;top:0;left:0;width:100vh;height:100vw;-webkit-transform-origin:0 0;transform-origin:0 0;-webkit-transform:translateX(100vw) rotate(90deg);transform:translateX(100vw) rotate(90deg)}'
    : rot === 'ccw'
    ? '#stage{position:absolute;top:0;left:0;width:100vh;height:100vw;-webkit-transform-origin:0 0;transform-origin:0 0;-webkit-transform:translateY(100vh) rotate(-90deg);transform:translateY(100vh) rotate(-90deg)}'
    : '#stage{position:absolute;top:0;left:0;width:100vw;height:100vh}';
  res.set('Cache-Control', 'no-store');
  res.send(`<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="refresh" content="30">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Trip Status</title>
<style>
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:100%;height:100%;overflow:hidden;background:#0a2342;color:#fff;
  font-family:Arial,Helvetica,"Noto Sans SC","Microsoft YaHei","PingFang SC",sans-serif}
${boardCss}
${stageCss}
</style></head><body>
<div id="stage">
<table class="frame"><tr>
<td class="boardcell">
  <div class="hdr"><div class="fx">${fxHtml}</div>
  <table class="head"><tr class="headrow">
    <td><div class="title">TODAY'S TRIPS</div><div class="date">${nzDateLong()}</div></td>
    <td class="clock">${nzClock().replace(' ','<span class="ap">')}</span></td>
  </tr><tr class="wxr"><td colspan="2" class="wxrow">${wxHtml}</td></tr></table></div>
  <table class="cols"><tr><td style="width:42%">TRIP TIME</td><td style="text-align:center">STATUS</td></tr></table>
  <table class="rows">${rows}</table>
</td>
<td class="side">
  <div class="msg-en">Please fill up the online check in forms that were sent to your email</div>
  <div class="msg-zh">请填写已发送至您电子邮箱的在线登记表格</div>
  <div class="divider"></div>
  <div class="msg-en">If your trip has been cancelled, please speak with our staff to reschedule or process your refund</div>
  <div class="msg-zh">如果您的行程已被取消，请与我们的工作人员联系，以重新安排行程或办理退款</div>
  <div class="divider"></div>
  <svg class="wc" viewBox="0 0 64 40" xmlns="http://www.w3.org/2000/svg"><circle cx="13" cy="6" r="5" fill="#0a2342"/><rect x="6" y="13" width="14" height="14" rx="3" fill="#0a2342"/><rect x="8" y="27" width="4" height="13" fill="#0a2342"/><rect x="14" y="27" width="4" height="13" fill="#0a2342"/><rect x="31" y="2" width="2" height="36" fill="#0a2342" opacity=".4"/><circle cx="50" cy="6" r="5" fill="#0a2342"/><polygon points="50,13 60,31 40,31" fill="#0a2342"/><rect x="46" y="31" width="3.5" height="9" fill="#0a2342"/><rect x="51" y="31" width="3.5" height="9" fill="#0a2342"/></svg>
  <div class="msg-en">Nearest toilet is at the AJ Hackett Bungy building on the corner of the road</div>
  <div class="msg-zh">最近的卫生间位于街道尽头的AJ Hackett蹦极建筑内。</div>
</td>
</tr></table>
</div>
</body></html>`);
});

// ---- Controller ----
function pinOk(req) {
  const pin = process.env.BOARD_PIN;
  if (!pin) return true;
  return (req.query.pin || (req.body && req.body.pin)) === pin;
}

router.get('/board/control', (req, res) => {
  if (!pinOk(req)) return res.status(401).send('PIN required: /board/control?pin=XXXX');
  freshDay();
  const pin = process.env.BOARD_PIN ? `<input type="hidden" name="pin" value="${req.query.pin}">` : '';
  const btn = (time, key, current) =>
    `<button name="status" value="${key}" class="b ${STATUSES[key].cls}${current === key ? ' on' : ''}">${STATUSES[key].label}</button>`;

  const rows = TRIP_TIMES.map(t => {
    const cur = getStatus(t), on = isShown(t), id = 't' + t.replace(':', '');
    const sv = state.spaces[t];
    const num = typeof sv === 'number' ? sv : '';
    const sb = (mode, text, active) => `<button name="mode" value="${mode}" class="sb${active ? ' on' : ''}">${text}</button>`;
    return `<div class="row${on ? '' : ' off'}" id="${id}"><div class="line">
      <form method="post" action="/board/show" class="chk">${pin}
        <input type="hidden" name="time" value="${t}"><input type="hidden" name="show" value="0">
        <label><input type="checkbox" name="show" value="1"${on ? ' checked' : ''} onchange="this.form.submit()"> ${label12(t)}</label>
        ${effectiveStatus(t) === 'departed' ? '<div class="depnote">Showing DEPARTED</div>' : ''}
        <noscript><button>Save</button></noscript></form>
      <form method="post" action="/board/set" class="btns">${pin}
        <input type="hidden" name="time" value="${t}">
        ${Object.keys(STATUSES).map(k => btn(t, k, cur)).join('')}</form></div>
      <form method="post" action="/board/spaces" class="sp">${pin}
        <input type="hidden" name="time" value="${t}">
        <span>Spaces:</span>
        <input type="number" name="n" min="0" max="999" placeholder="number" value="${num}">
        ${sb('num', 'Set', typeof sv === 'number' && sv > 0)}
        ${sb('limited', 'Limited', sv === 'limited')}
        ${sb('full', 'Fully booked', sv === 'full' || sv === 0)}
        ${sb('clear', 'Clear', false)}
      </form></div>`;
  }).join('');

  const weather = `<div class="row wxbox"><b>Weather today</b>
    <form method="post" action="/board/weather" class="wxform">${pin}
    ${Object.keys(WEATHER).map(k => `<button name="w" value="${k}" class="wb${state.weather === k ? ' on' : ''}">${WX_EMOJI[k]} ${WEATHER[k]}</button>`).join('')}
    </form><small>Click the selected one again to clear it.</small></div>`;

  const all = `<div class="row all"><div class="line"><div class="chk"><b>ALL SHOWN TRIPS</b></div>
    <form method="post" action="/board/set" class="btns">${pin}
    <input type="hidden" name="time" value="all">
    ${Object.keys(STATUSES).map(k => btn('all', k, null)).join('')}</form></div></div>`;

  res.send(`<!DOCTYPE html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Trip Board Controller</title>
<style>
body{font-family:Arial,sans-serif;background:#eef1f5;margin:0;padding:20px;color:#0a2342}
h1{margin:0 0 4px}a{color:#0a2342}
.row{background:#fff;padding:8px 12px;margin:8px 0;border-radius:8px}
.line{display:flex;gap:8px;align-items:center}
.sp{display:flex;gap:6px;align-items:center;margin:6px 0 2px 178px;font-size:14px}
.sp input[type=number]{width:90px;padding:8px;font-size:15px;border:2px solid #c3ccd8;border-radius:6px}
.sb{padding:8px 12px;font-size:14px;font-weight:bold;border:2px solid #c3ccd8;background:#f4f6f9;color:#0a2342;border-radius:6px;cursor:pointer}
.sb.on{background:#0a2342;color:#fff;border-color:#0a2342}
.row.off .sp{opacity:.35}
.wxbox b{display:block;margin-bottom:8px}
.wxform{display:flex;gap:8px}
.wb{flex:1;padding:14px 6px;font-size:16px;font-weight:bold;border:3px solid #c3ccd8;background:#f4f6f9;color:#0a2342;border-radius:6px;cursor:pointer}
.wb.on{background:#0a2342;color:#fff;border-color:#0a2342}
.wxbox small{display:block;margin-top:6px;color:#5b6b82}
.depnote{font-size:12px;font-weight:bold;color:#8a4b00;margin:-6px 0 4px 26px}
.row.all{background:#dfe6ee;margin-bottom:20px}
.chk{width:170px;font-weight:bold;font-size:18px}
.chk label{cursor:pointer;display:block;padding:10px 0}
.chk input[type=checkbox]{width:20px;height:20px;vertical-align:middle;margin-right:6px}
.btns{flex:1;display:flex;gap:8px}
.row.off .btns{opacity:.35}.row.off .chk{color:#8a97a8}
.b{flex:1;padding:14px 6px;font-size:15px;font-weight:bold;border:3px solid transparent;border-radius:6px;cursor:pointer;opacity:.45}
.b.on{opacity:1;border-color:#0a2342}
.pending{background:#ffc72c;color:#0a2342}.open{background:#1fa74a;color:#fff}.cancelled{background:#d62828;color:#fff}
</style></head><body>
<h1>Trip Board Controller</h1>
<p>Tick the trip times that are running today &ndash; unticked times are hidden from the TV (default: trips up to 1:00 PM). Changes show on the TV within 30 seconds. Add a spaces number, or mark a trip Limited / Fully booked, to show a small note under its status on the TV. A trip set to Check in open automatically shows DEPARTED on the TV 20 minutes after its trip time. Everything resets each new day. <a href="/board" target="_blank">Open TV view</a></p>
${weather}${all}${rows}
</body></html>`);
});

router.post('/board/set', express.urlencoded({ extended: false }), (req, res) => {
  if (!pinOk(req)) return res.status(401).send('PIN required');
  const { time, status } = req.body;
  if (STATUSES[status]) {
    freshDay();
    if (time === 'all') TRIP_TIMES.filter(isShown).forEach(t => (state.status[t] = status));
    else if (TRIP_TIMES.includes(time)) state.status[time] = status;
  }
  const pinQ = process.env.BOARD_PIN ? `?pin=${encodeURIComponent(req.body.pin || '')}` : '';
  res.redirect('/board/control' + pinQ + (TRIP_TIMES.includes(time) ? '#t' + time.replace(':', '') : ''));
});

router.post('/board/show', express.urlencoded({ extended: false }), (req, res) => {
  if (!pinOk(req)) return res.status(401).send('PIN required');
  const { time } = req.body;
  if (TRIP_TIMES.includes(time)) {
    freshDay();
    state.shown[time] = [].concat(req.body.show).includes('1');
  }
  const pinQ = process.env.BOARD_PIN ? `?pin=${encodeURIComponent(req.body.pin || '')}` : '';
  res.redirect('/board/control' + pinQ + (TRIP_TIMES.includes(time) ? '#t' + time.replace(':', '') : ''));
});

router.post('/board/spaces', express.urlencoded({ extended: false }), (req, res) => {
  if (!pinOk(req)) return res.status(401).send('PIN required');
  const { time, mode, n } = req.body;
  if (TRIP_TIMES.includes(time)) {
    freshDay();
    if (mode === 'limited' || mode === 'full') state.spaces[time] = mode;
    else if (mode === 'clear') delete state.spaces[time];
    else if (mode === 'num' && /^\d{1,3}$/.test(String(n || '').trim())) state.spaces[time] = parseInt(n, 10);
  }
  const pinQ = process.env.BOARD_PIN ? `?pin=${encodeURIComponent(req.body.pin || '')}` : '';
  res.redirect('/board/control' + pinQ + (TRIP_TIMES.includes(time) ? '#t' + time.replace(':', '') : ''));
});

router.post('/board/weather', express.urlencoded({ extended: false }), (req, res) => {
  if (!pinOk(req)) return res.status(401).send('PIN required');
  freshDay();
  const w = req.body.w;
  if (WEATHER[w]) state.weather = state.weather === w ? '' : w;
  const pinQ = process.env.BOARD_PIN ? `?pin=${encodeURIComponent(req.body.pin || '')}` : '';
  res.redirect('/board/control' + pinQ);
});

module.exports = router;
