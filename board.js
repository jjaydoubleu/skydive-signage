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

const STATUSES = {
  pending:   { label: 'PENDING',       cls: 'pending'   },
  open:      { label: 'CHECK IN OPEN', cls: 'open'      },
  cancelled: { label: 'CANCELLED',     cls: 'cancelled' },
};

// ---- State (in memory; resets to PENDING each new NZ day) ----
let state = { date: nzDate(), status: {} };

function nzDate() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
}
function freshDay() {
  const today = nzDate();
  if (state.date !== today) state = { date: today, status: {} };
}
function getStatus(time) {
  freshDay();
  return state.status[time] || 'pending';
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

// ---- TV display ----
router.get('/board', (req, res) => {
  const rowH = (86 / TRIP_TIMES.length).toFixed(2);
  const fTime = (rowH * 0.74).toFixed(2), fStatus = (rowH * 0.6).toFixed(2), fAp = (rowH * 0.5).toFixed(2);
  const uH = (req.query.rotate || process.env.BOARD_ROTATE || '').toLowerCase().match(/^c?cw$/) ? 'vw' : 'vh';
  const rows = TRIP_TIMES.map((t, i) => {
    const s = STATUSES[getStatus(t)];
    return `<tr class="r${i % 2}" style="height:${rowH}${uH}">
      <td class="time">${label12(t).replace(' ','<span class="ap">')}</span></td>
      <td class="status ${s.cls}">${s.label}</td></tr>`;
  }).join('');

  // Rotation for a physically rotated TV: /board?rotate=cw or ?rotate=ccw (or set BOARD_ROTATE env). ?rotate=off disables.
  const q = String(req.query.rotate || process.env.BOARD_ROTATE || '').toLowerCase();
  const rot = (q === 'cw' || q === 'ccw') ? q : '';
  const swapUnits = c => c.replace(/(\d*\.?\d+)(vw|vh)/g, (m, n, u) => n + (u === 'vw' ? 'vh' : 'vw'));
  const boardCssRaw = `table{border-collapse:collapse;border-spacing:0}
.frame{width:100%;height:100%;table-layout:fixed}
.boardcell{width:72%;vertical-align:top}
.side{width:28%;vertical-align:top;background:#f2f2ee;color:#0a2342;padding:3vh 2.6vw;border-left:.8vw solid #ffc72c}

.head{width:100%;height:9vh;background:#0a2342}
.head td{vertical-align:middle;padding:0 2.4vw}
.title{font-size:3vh;white-space:nowrap;font-weight:bold;color:#ffc72c}
.date{font-size:2vh;white-space:nowrap;color:#cdd8e6;padding-top:.4vh}
.clock{text-align:right;font-size:3.6vh;font-weight:bold;color:#fff;white-space:nowrap}

.cols{width:100%;height:3.4vh;background:#06172c;color:#9fb3c8;font-size:1.9vh;font-weight:bold}
.cols td{padding:0 2.4vw;vertical-align:middle}

.rows{width:100%;table-layout:fixed;height:86vh}
.rows .time{width:42%;padding-left:2.4vw;font-size:${fTime}vh;font-weight:bold;color:#ffc72c;white-space:nowrap}
.rows .status{width:58%;text-align:center;font-size:${fStatus}vh;font-weight:bold;white-space:nowrap}
.clock .ap{font-size:2.3vh;color:#e6b21f;padding-left:.6vh}
.rows .ap{font-size:${fAp}vh;color:#e6b21f;padding-left:.6vh}
.r0 .time{background:#0d2d54}
.r1 .time{background:#0a2342}
.pending{background:#ffc72c;color:#0a2342}
.open{background:#1fa74a;color:#fff}
.cancelled{background:#d62828;color:#fff}
.rows tr{border-bottom:.3vh solid #06172c}

.msg-en{font-size:3.2vw;font-weight:bold;line-height:1.3}
.msg-zh{font-size:3.2vw;line-height:1.45;color:#a4590a;margin-top:1.6vh;font-weight:bold}
.divider{height:.6vh;background:#0a2342;margin:5vh 0}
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
<meta http-equiv="refresh" content="10">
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
  <table class="head"><tr>
    <td><div class="title">TODAY'S TRIPS</div><div class="date">${nzDateLong()}</div></td>
    <td class="clock">${nzClock().replace(' ','<span class="ap">')}</span></td>
  </tr></table>
  <table class="cols"><tr><td style="width:42%">TRIP TIME</td><td style="text-align:center">STATUS</td></tr></table>
  <table class="rows">${rows}</table>
</td>
<td class="side">
  <div class="msg-en">Please fill up the online check in forms that were sent to your email</div>
  <div class="msg-zh">请填写已发送至您电子邮箱的在线登记表格</div>
  <div class="divider"></div>
  <div class="msg-en">If your trip has been cancelled, please speak with our staff to reschedule or process your refund</div>
  <div class="msg-zh">如果您的行程已被取消，请与我们的工作人员联系，以重新安排行程或办理退款</div>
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
  const pin = process.env.BOARD_PIN ? `<input type="hidden" name="pin" value="${req.query.pin}">` : '';
  const btn = (time, key, current) =>
    `<button name="status" value="${key}" class="b ${STATUSES[key].cls}${current === key ? ' on' : ''}">${STATUSES[key].label}</button>`;

  const rows = TRIP_TIMES.map(t => {
    const cur = getStatus(t);
    return `<form method="post" action="/board/set" class="row">${pin}
      <input type="hidden" name="time" value="${t}">
      <div class="t">${label12(t)}</div>
      ${Object.keys(STATUSES).map(k => btn(t, k, cur)).join('')}</form>`;
  }).join('');

  const all = `<form method="post" action="/board/set" class="row all">${pin}
    <input type="hidden" name="time" value="all">
    <div class="t">ALL TRIPS</div>
    ${Object.keys(STATUSES).map(k => btn('all', k, null)).join('')}</form>`;

  res.send(`<!DOCTYPE html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Trip Board Controller</title>
<style>
body{font-family:Arial,sans-serif;background:#eef1f5;margin:0;padding:20px;color:#0a2342}
h1{margin:0 0 4px}a{color:#0a2342}
.row{display:flex;gap:8px;align-items:center;background:#fff;padding:8px 12px;margin:8px 0;border-radius:8px}
.row.all{background:#dfe6ee;margin-bottom:20px}
.t{width:110px;font-weight:bold;font-size:18px}
.b{flex:1;padding:14px 6px;font-size:15px;font-weight:bold;border:3px solid transparent;border-radius:6px;cursor:pointer;opacity:.45}
.b.on{opacity:1;border-color:#0a2342}
.pending{background:#ffc72c;color:#0a2342}.open{background:#1fa74a;color:#fff}.cancelled{background:#d62828;color:#fff}
</style></head><body>
<h1>Trip Board Controller</h1>
<p>Changes show on the TV within 10 seconds. Everything resets to PENDING each new day. <a href="/board" target="_blank">Open TV view</a></p>
${all}${rows}
</body></html>`);
});

router.post('/board/set', express.urlencoded({ extended: false }), (req, res) => {
  if (!pinOk(req)) return res.status(401).send('PIN required');
  const { time, status } = req.body;
  if (STATUSES[status]) {
    freshDay();
    if (time === 'all') TRIP_TIMES.forEach(t => (state.status[t] = status));
    else if (TRIP_TIMES.includes(time)) state.status[time] = status;
  }
  const pinQ = process.env.BOARD_PIN ? `?pin=${encodeURIComponent(req.body.pin || '')}` : '';
  res.redirect('/board/control' + pinQ);
});

module.exports = router;
