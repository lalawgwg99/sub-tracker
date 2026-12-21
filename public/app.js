/* 繳費管家 — 前端 v2（2026-12-10，第一期）
 * 三個分頁：今天／清單／新增。月曆、統計、取消指南、Gmail 掃描收進清單頁摺疊。
 * D7 柔和生活 C：暖灰底、細線、紅色只給逾期／3 天內；圖標只用線性 SVG。
 */
(function () {
  'use strict';
  var L = window.SubLogic;

  var state = { subs: [], calY: 0, calM: 0, editingId: null, type: 'subscription' };

  var FLOATING_NAMES = ['水費', '電費', '瓦斯費', '手機費', '中華電信', '遠傳電信', '台灣大哥大'];

  /* ---- 取消指南：原有 7 家＋AI 訂閱文字路徑（§5） ---- */
  var GUIDE = [
    { name: 'Netflix', steps: ['開啟 Netflix 網頁版並登入', '右上角頭像 →「帳戶」', '「會員資格與帳單」→「取消會員資格」', '按指示確認，帳單週期結束前仍可觀看'] },
    { name: 'Spotify', steps: ['到 spotify.com/account 登入', '「變更方案」→ 捲到最下「取消 Premium」', '按指示確認即可'] },
    { name: 'YouTube Premium', steps: ['YouTube App → 右下「你」→ 右上齒輪', '「購買內容與會員資格」→ 點 Premium 方案', '「停用」→ 選擇原因確認'] },
    { name: 'iCloud+', steps: ['iPhone「設定」→ 點最上方 Apple ID', '「訂閱項目」→ 選擇 iCloud+', '「取消訂閱」確認（經 App Store 訂閱者皆在此取消）'] },
    { name: 'Google One', steps: ['Google One App → 左上選單 →「設定」', '「取消會員資格」→ 按指示確認', '注意：經由 Google Play 訂閱者改在 Play 商店「付款與訂閱」取消'] },
    { name: 'Disney+', steps: ['到 disneyplus.com 登入 →「帳戶」', '訂閱方案下點「取消訂閱」', '經 Apple / Google 訂閱者：請到該平台的訂閱管理取消'] },
    { name: 'KKBOX', steps: ['KKBOX App →「設定」→「方案管理」', '「取消自動續訂」→ 確認', '經電信帳單代收者：需到電信商 App 取消小額付費項目'] },
    { name: 'ChatGPT', steps: ['到 chatgpt.com 登入', '左下角頭像 →「設定」', '「訂閱」→「取消訂閱」', '取消後用到本期結束，仍可繼續用 Plus 到到期日'] },
    { name: 'Claude', steps: ['到 claude.com 登入', '左下角頭像 →「設定」', '「帳單」→「取消訂閱」確認'] },
    { name: 'Gemini', steps: ['到 Google 帳戶「付款與訂閱」', '找到 Gemini Advanced →「管理訂閱」', '「取消訂閱」確認（經 Google One 訂閱者改在 Google One 取消）'] }
  ];

  /* ---- 官方連結（§12：10 個網址照規劃書寫，不加分潤參數；開站前逐一點開確認） ---- */
  var OFFICIAL_LINKS = [
    { keys: ['netflix'], url: 'https://www.netflix.com/', label: 'Netflix 官網' },
    { keys: ['spotify'], url: 'https://www.spotify.com/tw/premium/', label: 'Spotify 官網' },
    { keys: ['youtube'], url: 'https://www.youtube.com/paid_memberships', label: 'YouTube 會員管理' },
    { keys: ['disney'], url: 'https://www.disneyplus.com/', label: 'Disney+ 官網' },
    { keys: ['icloud'], url: 'https://support.apple.com/zh-tw/108047', label: 'Apple 支援：iCloud+ 方案' },
    { keys: ['google one'], url: 'https://one.google.com/', label: 'Google One 官網' },
    { keys: ['kkbox'], url: 'https://www.kkbox.com/tw/tc/', label: 'KKBOX 官網' },
    { keys: ['chatgpt', 'openai'], url: 'https://chatgpt.com/pricing', label: 'ChatGPT 方案頁' },
    { keys: ['apple music'], url: 'https://music.apple.com/tw/new', label: 'Apple Music 官網' },
    { keys: ['microsoft 365', 'microsoft365'], url: 'https://www.microsoft.com/zh-tw/microsoft-365/buy/compare-all-microsoft-365-products', label: 'Microsoft 365 方案頁' },
    { keys: ['costco', '好市多'], url: 'https://www.costco.com.tw/', label: '好市多官網' }
  ];
  var APPLE_SUBS_URL = 'https://apps.apple.com/account/subscriptions';
  var GOOGLE_PLAY_SUBS_URL = 'https://play.google.com/store/account/subscriptions';
  var ETAX_URL = 'https://www.etax.nat.gov.tw';

  function officialLink(sub) {
    var name = String(sub.name || '').toLowerCase();
    for (var i = 0; i < OFFICIAL_LINKS.length; i++) {
      var e = OFFICIAL_LINKS[i];
      for (var j = 0; j < e.keys.length; j++) {
        if (name.indexOf(e.keys[j]) !== -1) return e;
      }
    }
    if (sub.type === 'tax') return { url: ETAX_URL, label: '財政部稅務入口網' };
    if (sub.source === 'apple' || /apple|app store/.test(name)) return { url: APPLE_SUBS_URL, label: 'Apple 訂閱管理' };
    if (/google play|play 商店/.test(name)) return { url: GOOGLE_PLAY_SUBS_URL, label: 'Google Play 訂閱管理' };
    return null;
  }

  function guideFor(sub) {
    var name = String(sub.name || '').toLowerCase();
    for (var i = 0; i < GUIDE.length; i++) {
      if (name.indexOf(GUIDE[i].name.toLowerCase()) !== -1) return GUIDE[i];
    }
    return null;
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function $(id) { return document.getElementById(id); }

  function moneyOf(sub) {
    var a = Number(sub.amount || 0);
    if (!a && (sub.type === 'bill' || sub.type === 'tax' || sub.type === 'credit_card')) return '依帳單';
    return sub.currency === 'USD' ? 'US$' + a : 'NT$' + Math.round(a).toLocaleString('en-US');
  }
  // 列上的金額：分期取當期、其餘取 amount；留空的帳單類顯示「依帳單」
  function amtText(sub) {
    var amt = L.dueAmount(sub);
    if (!amt && (sub.type === 'bill' || sub.type === 'tax' || sub.type === 'credit_card')) return '依帳單';
    return sub.currency === 'USD' ? 'US$' + amt : twd(amt);
  }

  function twd(n) { return 'NT$' + Math.round(n).toLocaleString('en-US'); }

  function cycleLabel(c) {
    return { weekly: '每週', monthly: '每月', bimonthly: '每 2 個月', quarterly: '每季', halfyear: '每半年', yearly: '每年', custom: '自訂' }[c] || '每月';
  }

  function typeLabel(t) {
    return { subscription: '訂閱', credit_card: '信用卡', bill: '生活帳單', loan_insurance: '貸款保險', tax: '年度稅費' }[t] || '訂閱';
  }

  function statusLabel(s) {
    return { trial: '試用中', active: '使用中', paused: '已暫停', cancelled: '已取消' }[s] || '未知狀態';
  }

  function sourceTag(sub) {
    return (sub.source && sub.source !== 'manual')
      ? ' <span class="tag">· ' + esc(sourceLabel(sub.source)) + '</span>' : '';
  }

  function sourceLabel(s) {
    return { gmail: 'Gmail', invoice: '發票', pdf: 'PDF', manual: '手動', apple: 'Apple 收據' }[s] || (s ? s : '手動');
  }

  // 舊資料缺欄位時的預設值（與後端 normalizeSub 一致）
  function normSub(s) {
    s.type = ['subscription', 'credit_card', 'bill', 'loan_insurance', 'tax'].indexOf(s.type) !== -1 ? s.type : 'subscription';
    s.payment_mode = (s.payment_mode === 'manual' || s.payment_mode === 'auto_min') ? s.payment_mode : 'auto';
    if (!s.remind_days) {
      s.remind_days = s.type === 'loan_insurance' ? '14,7,3' : s.type === 'tax' ? '30,14,7' : '7,3,1,0';
    }
    return s;
  }

  /* ---- 資料（v3：先確認登入身份；未登入不畫任何清單） ---- */
  async function load() {
    try {
      var me = await fetch('api/account/me');
      var mj = await me.json().catch(function () { return {}; });
      if (me.ok && mj.email) {
        state.meEmail = mj.email; state.loggedIn = true;
        $('loginLine').textContent = '已登入：' + mj.email;
      } else {
        state.meEmail = null; state.loggedIn = false;
        $('loginLine').textContent = '尚未登入：登入後才能看你的清單。';
      }
    } catch (e) {
      state.loggedIn = false;
      $('loginLine').textContent = '尚未登入：登入後才能看你的清單。';
    }
    try {
      var r = await fetch('api/subs');
      if (r.status === 401) { state.subs = []; state.loadError = false; renderAll(); return; }
      if (!r.ok) throw new Error('HTTP ' + r.status);
      var j = await r.json();
      state.subs = (j.subs || []).map(normSub);
      state.loadError = false;
    } catch (e) {
      state.loadError = true;
    }
    renderAll();
    claimRefAndLoadInvite();
  }

  /* ---- 分享解鎖：認領邀請＋邀請連結 ---- */
  var inviteLink = '';
  async function claimRefAndLoadInvite() {
    if (!state.loggedIn) return;
    try {
      var ref = localStorage.getItem('refCode');
      if (ref) {
        await fetch('api/account/referral', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: ref }) });
        localStorage.removeItem('refCode');
      }
    } catch (e) { /* 認領失敗不擋使用 */ }
    try {
      var r = await fetch('api/account/referral');
      var j = await r.json();
      if (!j.ok) return;
      inviteLink = location.origin + '/?ref=' + j.code;
      var capText = j.cap === null ? '不限筆數' : '目前上限 ' + j.cap + ' 筆';
      var nextText = j.tier >= 2 ? '已全部解鎖，謝謝你分享。'
        : j.tier === 1 ? '已邀 ' + j.invited + ' 人，再邀 ' + (3 - j.invited) + ' 人就不限筆數。'
        : '已邀 ' + j.invited + ' 人，邀 1 人變 40 筆、邀 3 人不限筆數。';
      $('inviteStatus').textContent = capText + '。' + nextText;
      $('inviteChev').textContent = j.tier >= 2 ? '已全部解鎖' : '已邀 ' + j.invited + ' 人';
    } catch (e) { /* 忽略 */ }
  }
  document.addEventListener('DOMContentLoaded', function () {
    $('emptyScan').addEventListener('click', function () {
      switchView('view-list');
      var f = $('foldScan'); f.open = true; f.scrollIntoView({ behavior: 'smooth' });
    });
    $('emptyAdd').addEventListener('click', function () { switchView('view-form'); });
    document.querySelectorAll('.kind-row').forEach(function (b) {
      b.addEventListener('click', function () { switchView('view-form'); setType(b.dataset.kind); });
    });
    var copyBtn = $('inviteCopy'), shareBtn = $('inviteShare');
    if (copyBtn) copyBtn.addEventListener('click', async function () {
      if (!inviteLink) { alert('邀請連結載入中，請稍後再試'); return; }
      try { await navigator.clipboard.writeText(inviteLink); copyBtn.textContent = '已複製'; setTimeout(function () { copyBtn.textContent = '複製邀請連結'; }, 2000); }
      catch (e) { prompt('複製這個連結傳給朋友：', inviteLink); }
    });
    if (shareBtn) shareBtn.addEventListener('click', async function () {
      if (!inviteLink) { alert('邀請連結載入中，請稍後再試'); return; }
      var text = '我用繳費管家管每個月自動扣的錢，到期前會提醒。免費的，你也試試：';
      if (navigator.share) { try { await navigator.share({ title: '繳費管家', text: text, url: inviteLink }); } catch (e) {} }
      else { try { await navigator.clipboard.writeText(text + inviteLink); alert('已複製分享文字，貼給朋友就好'); } catch (e) { prompt('複製這段傳給朋友：', text + inviteLink); } }
    });
  });

  /* ---- 分頁切換 ---- */
  function switchView(id) {
    document.querySelectorAll('section.view').forEach(function (s) { s.classList.remove('show'); });
    $(id).classList.add('show');
    document.querySelectorAll('nav.tabbar button').forEach(function (b) {
      b.classList.toggle('on', b.dataset.view === id);
    });
    if (id === 'view-form') {
      // 從清單點「編輯」進來才保留編輯模式；自己按「新增」分頁一律是新增
      if (state.justOpenedEdit) state.justOpenedEdit = false;
      else resetForm();
    }
    window.scrollTo(0, 0);
  }

  document.querySelectorAll('nav.tabbar button').forEach(function (b) {
    b.addEventListener('click', function () { switchView(b.dataset.view); });
  });

  /* ---- 月份工具 ---- */
  function monthRange(y, m) {
    var p = L.pad;
    return {
      start: y + '-' + p(m) + '-01',
      end: y + '-' + p(m) + '-' + new Date(y, m, 0).getDate()
    };
  }

  /* ---- 首頁 ---- */
  function nextDueHint(live, today) {
    var best = null;
    live.forEach(function (x) {
      var nd = L.nextDueDate(x, today);
      if (nd && nd > L.addDaysStr(today, 7) && (!best || nd < best.date)) best = { name: x.name, date: nd };
    });
    return best ? '<div class="small" style="margin-top:6px">下一筆：' + esc(best.name) + '，' +
      best.date.slice(5).replace('-', '/') + '</div>' : '';
  }

  function whenText(daysLeft) {
    if (daysLeft < 0) return { text: '逾期 ' + (-daysLeft) + ' 天', red: true };
    if (daysLeft === 0) return { text: '今天', red: true };
    if (daysLeft <= 3) return { text: daysLeft + ' 天後', red: true };
    return { text: daysLeft + ' 天後', red: false };
  }

  function dueRowHtml(x) {
    var s = x.sub;
    var w = whenText(x.daysLeft);
    var amtStr = (x.amount != null && x.amount > 0) ? twd(L.toTWD(x.amount, s.currency)) : amtText(s);
    var meta = x.date + '・' + typeLabel(s.type);
    if (L.isInstallment(s)) meta += '・' + esc(L.installmentText(s));
    else if (s.type === 'credit_card' && s.min_payment) meta += '・最低應繳 ' + twd(s.min_payment) + '，只繳最低會生利息';
    var action = '';
    if (s.payment_mode === 'manual') {
      action = (x.paid != null ? x.paid : L.isPaidThisPeriod(s, L.todayStr()))
        ? '<div class="r-action" style="color:var(--ok)">已繳</div>'
        : '<div class="r-action"><button class="text-btn" data-act="pay" data-id="' + s.id + '">去繳費</button></div>';
    } else {
      action = '<div class="r-action muted" style="font-weight:400">等扣款</div>';
    }
    return '<li class="row">' +
      '<div class="r-left"><div class="r-name">' + esc(s.name) + sourceTag(s) + '</div>' +
      '<div class="r-meta">' + meta + '</div></div>' +
      '<div class="r-right"><div class="r-amount' + (w.red ? ' red' : '') + '">' + amtStr + '</div>' +
      '<div class="r-when' + (w.red ? ' red' : '') + '">' + w.text + '</div>' + action + '</div></li>';
  }

  function renderHome() {
    var isEmpty = state.loggedIn && !state.loadError && state.subs.length === 0;
    $('emptyHome').style.display = isEmpty ? '' : 'none';
    $('homeMain').style.display = isEmpty ? 'none' : '';
    var today = L.todayStr();
    $('todayLabel').textContent = today;
    var t = today.split('-');
    var y = +t[0], m = +t[1];
    var live = state.subs.filter(L.isLive);
    var due = L.getDue(state.subs, today);
    // 月摘要走 logic.js 唯一實作：已繳/預繳不算待繳、卡上項目不重複計、逾期逐期金額
    var ms = L.monthSummary(state.subs, y, m, today);
    var monthTotal = ms.total, monthPast = ms.past, overdueSum = ms.overdue, monthDue = ms.due;
    if (!state.loggedIn || state.loadError) {
      $('statTotal').textContent = '—';
      $('statPaidLine').textContent = state.loadError ? '資料載入失敗' : '登入後顯示你的待繳總額';
      $('statYearLine').textContent = '';
      $('homeBanner').innerHTML = '';
      var dl0 = $('dueList');
      dl0.innerHTML = state.loadError
        ? '<li class="empty">資料載入失敗，可能是網路或伺服器問題。<br>' +
          '<button class="text-btn" id="retryLoad" style="margin-top:10px;font-size:15px">重新載入</button></li>'
        : '<li class="empty">尚未登入，登入後才能看你的清單。</li>';
      if (state.loadError) $('retryLoad').addEventListener('click', load);
      return;
    }
    $('statTotal').textContent = twd(monthDue);
    $('statPaidLine').innerHTML = '本月總額 <b>' + twd(monthTotal) + '</b> · 已到期 <b>' + twd(monthPast) + '</b>' +
      (overdueSum > 0 ? ' · <span class="red">逾期未繳 ' + twd(overdueSum) + '</span>' : '');
    // 一年預估：年繳取原價，其餘月平均 ×12，分期取剩餘總額；信用卡不計避免重複
    var noCard = live.filter(function (x) { return x.type !== 'credit_card'; });
    var floatingCount = live.filter(function (x) {
      return !L.dueAmount(x) && (x.type === 'bill' || x.type === 'tax' || x.type === 'credit_card');
    }).length;
    $('statYearLine').innerHTML = '一年預估支出 <b>' + twd(L.annualTotal(noCard)) + '</b> <span class="muted">（以目前項目年化）</span>' +
      (floatingCount ? '<br><span class="muted">另有 ' + floatingCount + ' 筆依帳單，金額未計入總額</span>' : '');
    var banner = '';
    var parts = [];
    due.trialEnding.forEach(function (x) { parts.push(esc(x.sub.name) + ' 試用剩 ' + x.daysLeft + ' 天'); });
    due.overdue.forEach(function (x) { parts.push(esc(x.sub.name) + ' 逾期 ' + (-x.daysLeft) + ' 天'); });
    if (parts.length) {
      banner = '<span class="red">' + parts.join('；') + '</span>';
    } else if (due.dueSoon.length) {
      var nx = due.dueSoon[0];
      var weekSum = 0, weekFloat = 0;
      due.dueSoon.forEach(function (x) { var a = x.amount > 0 ? x.amount : L.dueAmount(x.sub); if (a > 0) weekSum += a; else weekFloat++; });
      banner = '這週要準備 <b>' + twd(weekSum) + '</b>' + (weekFloat ? '（另有 ' + weekFloat + ' 筆依帳單）' : '') +
        '，共 ' + due.dueSoon.length + ' 筆。最近一筆：' + esc(nx.sub.name) +
        '（' + nx.date.slice(5).replace('-', '/') + '）';
    } else if (state.subs.length) {
      banner = '近期沒有即將扣款的項目';
    }
    $('homeBanner').innerHTML = banner;

    var dl = $('dueList');
    if (state.loadError) {
      dl.innerHTML = '<li class="empty">資料載入失敗，可能是網路或伺服器問題。<br>' +
        '<button class="text-btn" id="retryLoad" style="margin-top:10px;font-size:15px">重新載入</button></li>';
      $('retryLoad').addEventListener('click', load);
    } else if (!state.subs.length && state.loggedIn) {
      dl.innerHTML = '<li class="empty">還沒有任何項目，先把每月會扣錢的東西放進來，之後到期前我會提醒你。<br>' +
        '<button class="text-btn" id="addFirst" style="margin-top:10px;font-size:15px">新增第一筆</button>' +
        '<button class="text-btn" id="scanFirst" style="margin-top:10px;font-size:15px">掃描 Gmail 收據</button></li>';
      $('addFirst').addEventListener('click', function () { switchView('view-form'); });
      $('scanFirst').addEventListener('click', function () {
        switchView('view-list');
        var f = $('foldScan'); f.open = true; f.scrollIntoView({ behavior: 'smooth' });
      });
    } else if (!due.dueSoon.length) {
      dl.innerHTML = '<li class="empty">' +
        '<svg width="48" height="48" viewBox="0 0 48 48" fill="none" stroke="var(--muted)" stroke-width="1.5" stroke-linecap="round"><circle cx="24" cy="24" r="20"/><path d="M16 24l5 5 11-11"/></svg>' +
        '7 天內沒有要繳的' + nextDueHint(live, today) + '</li>';
    } else {
      dl.innerHTML = due.dueSoon.map(dueRowHtml).join('');
    }
    bindRowActions(dl);
  }

  function bindRowActions(root) {
    root.querySelectorAll('[data-act="pay"]').forEach(function (b) {
      b.addEventListener('click', function () { markPaid(+b.dataset.id, true); });
    });
  }

  async function markPaid(id, paid) {
    var sub = state.subs.filter(function (x) { return x.id === id; })[0];
    var body;
    if (sub && L.isInstallment(sub) && sub.payment_mode === 'manual') {
      // 手動分期打勾＝結轉一期：欄位遞增並清打勾，下一期到期再打勾才會繼續前進
      var cur = Number(sub.paid_installments || 0);
      body = paid
        ? { paid_installments: cur + 1, is_paid: 0, paid_at: null }
        : { paid_installments: Math.max(0, cur - 1), is_paid: 0, paid_at: null };
    } else {
      body = paid
        ? { is_paid: 1, paid_at: L.todayStr() }
        : { is_paid: 0, paid_at: null };
    }
    try {
      var r = await fetch('api/subs/' + id, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
    } catch (e) {
      alert('更新失敗，請檢查網路後再試一次');
      return;
    }
    await load();
  }

  /* ---- 清單 ---- */
  function overdueDate(s, today) {
    // 手動繳、最近一期已過、未打勾＝逾期（與首頁 getDue 同口徑）
    if (s.payment_mode !== 'manual' || s.status === 'paused' || s.status === 'cancelled') return null;
    var ld = L.lastDueDate(s, today);
    return (ld && ld < today && !L.isPaidThisPeriod(s, today)) ? ld : null;
  }
  function nextDueSortKey(s, today) {
    var od = overdueDate(s, today);
    if (od) return od;
    var d = L.nextDueDate(s, today);
    return d || '9999-99-99';
  }

  function renderList() {
    var today = L.todayStr();
    var live = [], hist = [];
    state.subs.forEach(function (s) {
      (s.status === 'cancelled' ? hist : live).push(s);
    });
    live.sort(function (a, b) {
      var da = nextDueSortKey(a, today), db = nextDueSortKey(b, today);
      return da < db ? -1 : da > db ? 1 : 0;
    });

    function detailBody(s) {
      var lines = [];
      var nd = L.nextDueDate(s, today);
      lines.push('<div class="d-line"><span class="d-label">類型／週期：</span>' + typeLabel(s.type) + '・' + cycleLabel(s.cycle) +
        (s.cycle === 'custom' ? '(' + esc(s.cycle_days) + '天)' : '') + '・' + statusLabel(s.status) + '</div>');
      lines.push('<div class="d-line"><span class="d-label">金額：</span>' + moneyOf(s) +
        (FLOATING_NAMES.indexOf(s.name) !== -1 ? '（上期金額，只當參考）' : '') + '</div>');
      if (nd && s.status !== 'cancelled' && s.status !== 'paused') lines.push('<div class="d-line"><span class="d-label">下次繳費：</span>' + esc(nd) + '</div>');
      if (L.isInstallment(s)) {
        lines.push('<div class="d-line">' + esc(L.installmentText(s)) + '</div>');
        if (s.interest_rate !== null && s.interest_rate !== undefined && s.interest_rate !== '') {
          lines.push('<div class="d-line"><span class="d-label">年利率：</span>' + esc(s.interest_rate) + '%（' +
            (s.interest_included === 'with_interest' ? '每期含本金＋利息' : s.interest_included === 'principal_only' ? '每期只有本金' : '未註明') + '）</div>');
        }
      }
      if (s.type === 'credit_card') {
        var cc = [];
        if (s.statement_day) cc.push('結帳日 ' + esc(s.statement_day) + ' 日');
        if (s.due_day) cc.push('繳款截止日 ' + esc(s.due_day) + ' 日');
        if (s.card_last4) cc.push('末四碼 ' + esc(s.card_last4));
        cc.push(s.payment_mode === 'manual' ? '手動繳費' : s.payment_mode === 'auto_min' ? '自動扣（最低）' : '自動扣（全額）');
        if (cc.length) lines.push('<div class="d-line">' + cc.join('・') + '</div>');
        if (s.min_payment) lines.push('<div class="d-line"><span class="d-label">最低應繳：</span>' + twd(s.min_payment) + ' <span class="red">只繳最低會生利息</span></div>');
      }
      if (s.category) lines.push('<div class="d-line"><span class="d-label">分類：</span>' + esc(s.category) + '</div>');
      if (s.pay_method) lines.push('<div class="d-line"><span class="d-label">付款方式：</span>' + esc(s.pay_method) + '</div>');
      if (s.note) lines.push('<div class="d-line"><span class="d-label">備註：</span>' + esc(s.note) + '</div>');
      var link = officialLink(s);
      if (link) {
        lines.push('<div class="d-line"><a class="official-link" href="' + link.url + '" target="_blank" rel="noopener">去官網查</a> <span class="small">（' + esc(link.label) + '，開新分頁對金額、日期）</span></div>');
      }
      var g = guideFor(s);
      if (g) {
        lines.push('<div class="d-line" style="margin-top:12px"><strong>怎麼取消？</strong><ol>' +
          g.steps.map(function (st) { return '<li>' + esc(st) + '</li>'; }).join('') + '</ol></div>');
      }
      return lines.join('');
    }

    function rowDetail(s) {
      var cancelled = s.status === 'cancelled';
      var nd = cancelled ? null : L.nextDueDate(s, today);
      var d = nd ? L.daysUntil(nd, today) : 0;
      var od = cancelled ? null : overdueDate(s, today);
      var w = cancelled ? { text: '已取消', red: false }
        : s.status === 'paused' ? { text: '已暫停', red: false }
        : od ? { text: '逾期 ' + (-L.daysUntil(od, today)) + ' 天', red: true }
        : nd ? whenText(d) : { text: '', red: false };
      var amtStr = amtText(s);
      var isPaid = L.isPaidThisPeriod(s, today);
      return '<details class="row-detail" id="row-' + s.id + '">' +
        '<summary><div class="r-left"><div class="r-name">' + esc(s.name) +
        sourceTag(s) + '</div>' +
        '<div class="r-meta">' + typeLabel(s.type) +
        (s.category ? '・' + esc(s.category) : '') + '・' + cycleLabel(s.cycle) +
        '・<span class="nowrap">' + (s.payment_mode === 'manual' ? '手動繳' : s.payment_mode === 'auto_min' ? '自動扣（最低）' : '自動扣') + '</span>' +
        (s.status === 'paused' ? '・已暫停' : '') +
        (L.isInstallment(s) ? '・' + esc(L.installmentText(s)) : '') + '</div></div>' +
        '<div class="r-right"><div class="r-amount' + (w.red ? ' red' : '') + '">' + amtStr + '</div>' +
        '<div class="r-when' + (w.red ? ' red' : '') + '">' + w.text + '</div></div></summary>' +
        '<div class="detail-body">' + detailBody(s) +
        '<div class="btnrow">' +
        (s.payment_mode === 'manual' && !cancelled
          ? (isPaid
            ? '<button class="text-btn" data-act="unpay" data-id="' + s.id + '">取消已繳</button>'
            : '<button class="text-btn" data-act="pay" data-id="' + s.id + '">已繳，打勾</button>')
          : '') +
        '<button class="text-btn" data-act="edit" data-id="' + s.id + '">編輯</button>' +
        (cancelled
          ? '<button class="text-btn" data-act="restore" data-id="' + s.id + '">恢復</button>'
          : '<button class="text-btn" data-act="cancel" data-id="' + s.id + '">取消訂閱</button>') +
        '<button class="text-btn danger" data-act="del" data-id="' + s.id + '">刪除</button>' +
        '</div></div></details>';
    }

    $('subList').innerHTML = (!state.loggedIn || state.loadError)
      ? '<div class="empty">' + (state.loadError ? '資料載入失敗，請回首頁重新載入' : '尚未登入，登入後才能看你的清單') + '</div>'
      : live.length
        ? live.map(rowDetail).join('')
        : hist.length
          ? '<div class="empty">目前沒有使用中的項目<br>按下方「新增」開始記錄</div>'
          : '<div class="empty">還沒有任何項目<br>按下方「新增」開始記錄</div>';

    var hw = $('histWrap');
    if (hist.length) {
      hw.style.display = 'block';
      $('histSummary').textContent = '（' + hist.length + '）';
      $('histList').innerHTML = hist.map(rowDetail).join('');
    } else {
      hw.style.display = 'none';
    }

    document.querySelectorAll('#view-list [data-act]').forEach(function (b) {
      b.addEventListener('click', function () { onCardAct(b.dataset.act, +b.dataset.id); });
    });
  }

  async function onCardAct(act, id) {
    if (act === 'edit') { openEdit(id); return; }
    if (act === 'pay') { await markPaid(id, true); return; }
    if (act === 'unpay') { await markPaid(id, false); return; }
    if (act === 'cancel') {
      if (!confirm('確定取消這筆？紀錄會保留，方便查看累計花費。')) return;
      await fetch('api/subs/' + id, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'cancelled' }) });
    } else if (act === 'restore') {
      await fetch('api/subs/' + id, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'active' }) });
    } else if (act === 'del') {
      if (!confirm('確定永久刪除？累計花費紀錄也會消失，建議用「取消訂閱」保留。')) return;
      await fetch('api/subs/' + id, { method: 'DELETE' });
    }
    await load();
  }

  /* ---- 表單（2026-12-11 Gemini 審查後改版：3 套模板） ----
   * 五種東西資料結構不同，硬塞一張線性表單靠「專區」補特例會打架
   * （信用卡自動扣問兩次、分類插在名稱與金額之間打斷鍵盤節奏）。
   * 拆成 A 訂閱／帳單／貸險（固定扣款型）、B 信用卡、C 稅費，
   * 首屏只留核心欄位，其餘收「更多設定」摺疊，儲存鈕固定底部。
   * 分期是「項目」不是「卡」，歸貸險的「分期付款」分類，卡只是扣款工具。
   * 分類跟著類型走（2026-12-10 榮德訂），沒有「未分類」逃生口；
   * 舊資料帶著不在表裡的分類，編輯時原樣保留、不硬改。 */
  var CATS_BY_TYPE = {
    subscription: ['影音', '音樂', 'AI／軟體', '雲端', '遊戲', '閱讀／課程', '購物會員', '健身／生活', '其他'],
    bill: ['水電瓦斯', '電信／網路', '房租／管理費', '交通／停車', '勞健保／國保', '學費／托育', '其他'],
    loan_insurance: ['房貸', '車貸', '信貸', '學貸', '分期付款', '保險', '其他']
  };
  var TYPE_HINTS = {
    subscription: 'Netflix、Spotify、健身房月費這種每月自動扣的',
    credit_card: '一張卡一筆，提醒落在繳款截止日',
    bill: '水電、電信、管理費這種帳單',
    loan_insurance: '房貸、保險、分期付款這種固定要繳的',
    tax: '牌照稅、房屋稅這種一年一次的'
  };
  /* 名稱自動帶入：只帶分類與週期，金額一律自己填（價格會漲，帶舊價會誤導） */
  var NAME_SUGGEST = {
    'Netflix': ['影音', 'monthly'], 'Disney+': ['影音', 'monthly'],
    'YouTube Premium': ['影音', 'monthly'], 'Spotify': ['音樂', 'monthly'],
    'KKBOX': ['音樂', 'monthly'], 'Apple Music': ['音樂', 'monthly'],
    'iCloud+': ['雲端', 'monthly'], 'Google One': ['雲端', 'monthly'],
    'ChatGPT': ['AI／軟體', 'monthly'], 'Claude': ['AI／軟體', 'monthly'],
    'Microsoft 365': ['AI／軟體', 'yearly'], 'Notion': ['AI／軟體', 'monthly'],
    'Canva': ['AI／軟體', 'monthly'], 'Xbox Game Pass': ['遊戲', 'monthly'],
    'Nintendo Switch Online': ['遊戲', 'yearly'], '好市多': ['購物會員', 'yearly'],
    '健身工廠': ['健身／生活', 'monthly'], 'World Gym': ['健身／生活', 'monthly']
  };
  /* 五大稅法定截止日（月／日）：點稅目自動帶下一個截止日，照稅單可再改 */
  var TAX_DUE = { '牌照稅': [4, 30], '房屋稅': [5, 31], '所得稅': [5, 31], '燃料費': [7, 31], '地價稅': [11, 30] };
  var TAX_KINDS = ['牌照稅', '房屋稅', '所得稅', '燃料費', '地價稅', '其他'];

  function segValue(segId) {
    var b = document.querySelector('#' + segId + ' button.on');
    return b ? b.dataset.v : '';
  }
  function setSeg(segId, v) {
    document.querySelectorAll('#' + segId + ' button').forEach(function (b) {
      b.classList.toggle('on', b.dataset.v === v);
    });
  }
  function bindSeg(segId, onChange) {
    document.querySelectorAll('#' + segId + ' button').forEach(function (b) {
      b.addEventListener('click', function () { setSeg(segId, b.dataset.v); if (onChange) onChange(b.dataset.v); });
    });
  }

  function rebuildCategories(t, keep) {
    var sel = $('a_category');
    var cats = CATS_BY_TYPE[t] || ['其他'];
    // 只有編輯舊資料時才傳 keep 原樣保留；切類型/新增一律重置為該類型第一個，
    // 不能把上一類型的分類帶進新類型（分類跟著類型走）
    var keepVal = keep || '';
    if (keepVal && cats.indexOf(keepVal) === -1) cats = cats.concat([keepVal]);
    if (!keepVal || cats.indexOf(keepVal) === -1) keepVal = cats[0];
    sel.innerHTML = cats.map(function (c) {
      return '<option value="' + esc(c) + '"' + (c === keepVal ? ' selected' : '') + '>' + esc(c) + '</option>';
    }).join('');
  }

  function isInstallmentMode() {
    return $('f_type').value === 'loan_insurance' && $('a_category').value === '分期付款';
  }
  function syncTemplateA() {
    var t = $('f_type').value;
    var inst = isInstallmentMode();
    $('a_inst').style.display = inst ? 'block' : 'none';
    $('a_amount_row').style.display = inst ? 'none' : '';
    $('a_cycle_row').style.display = inst ? 'none' : '';
    $('a_trial_wrap').style.display = t === 'subscription' ? 'flex' : 'none';
    $('a_pay_method_wrap').style.display = segValue('a_pay_seg') === 'auto' ? '' : 'none';
    var bill = t === 'bill';
    $('a_amount_label').textContent = bill ? '金額（可留空）' : '金額 *';
    $('a_amount').placeholder = bill ? '金額浮動可留空' : '例：300';
    $('a_name').placeholder = t === 'bill' ? '例：電費' : t === 'loan_insurance' ? '例：房貸' : '例：Netflix';
    updateAmountHint();
    updateCycleHint();
    updateDateLabel();
  }
  function updateDateLabel() {
    $('a_date_label').textContent = ($('f_type').value === 'subscription' && $('a_trial').checked) ? '試用到期日 *' : '下次扣款日 *';
  }
  function updateCycleHint() {
    var c = $('a_cycle').value;
    $('a_cycle_days_wrap').style.display = c === 'custom' ? 'block' : 'none';
    $('a_cycle_hint').style.display = (c === 'yearly' || c === 'halfyear') ? 'block' : 'none';
  }
  function updateAmountHint() {
    var hint = $('a_amount_hint');
    var floating = FLOATING_NAMES.indexOf($('a_name').value.trim()) !== -1;
    var amt = parseFloat($('a_amount').value) || 0;
    if (floating) {
      hint.style.display = 'block';
      hint.textContent = '金額每期會變，填上期金額只當參考，或留空。提醒只講繳費期間快到了，叫你去看帳單。';
    } else if ($('a_currency').value === 'USD' && amt > 0) {
      hint.style.display = 'block';
      hint.textContent = '約 NT$' + Math.round(amt * L.USD_RATE).toLocaleString('en-US') + '，含海外刷卡手續費 1.5% 約 NT$' + Math.round(amt * L.USD_RATE * 1.015).toLocaleString('en-US') + '（匯率 1:32 估算，實際依銀行入帳）';
    } else {
      hint.style.display = 'none';
      hint.textContent = '';
    }
  }

  function setType(t, keepCategory) {
    state.type = t;
    $('f_type').value = t;
    document.querySelectorAll('#typeSeg button').forEach(function (b) {
      b.classList.toggle('on', b.dataset.type === t);
    });
    $('typeHint').textContent = TYPE_HINTS[t] || '';
    $('tplA').style.display = (t === 'credit_card' || t === 'tax') ? 'none' : 'block';
    $('tplB').style.display = t === 'credit_card' ? 'block' : 'none';
    $('tplC').style.display = t === 'tax' ? 'block' : 'none';
    if (t !== 'subscription') $('a_trial').checked = false;
    if (CATS_BY_TYPE[t]) {
      rebuildCategories(t, keepCategory);
      syncTemplateA();
    }
  }
  document.querySelectorAll('#typeSeg button').forEach(function (b) {
    b.addEventListener('click', function () { setType(b.dataset.type); });
  });

  /* 模板 A 事件 */
  $('a_name').addEventListener('input', function () {
    updateAmountHint();
    if ($('f_type').value !== 'subscription') return;
    var hit = NAME_SUGGEST[$('a_name').value.trim()];
    if (hit) {
      if (CATS_BY_TYPE.subscription.indexOf(hit[0]) !== -1) $('a_category').value = hit[0];
      $('a_cycle').value = hit[1];
      updateCycleHint();
    }
  });
  $('a_amount').addEventListener('input', updateAmountHint);
  $('a_currency').addEventListener('change', updateAmountHint);
  $('a_cycle').addEventListener('change', updateCycleHint);
  $('a_trial').addEventListener('change', updateDateLabel);
  $('a_category').addEventListener('change', syncTemplateA);
  bindSeg('a_pay_seg', syncTemplateA);
  ['a_total_amount', 'a_total_installments'].forEach(function (id) {
    $(id).addEventListener('input', autoInstallmentAmount);
  });
  $('a_installment_amount').addEventListener('input', function () {
    // 手改過每期金額就保留（清掉則回到自動算）
    state.instAmtManual = $('a_installment_amount').value !== '';
    if (!state.instAmtManual) autoInstallmentAmount();
  });
  function autoInstallmentAmount() {
    if (state.instAmtManual) return;
    var total = +$('a_total_amount').value || 0;
    var n = parseInt($('a_total_installments').value, 10) || 0;
    $('a_installment_amount').value = (total > 0 && n > 0) ? Math.floor(total / n) : '';
  }

  /* 模板 B 事件：結帳→繳款跨月預覽，讓人確認系統懂跨月 */
  function updateCcHint() {
    var sd = parseInt($('b_statement_day').value, 10);
    var dd = parseInt($('b_due_day').value, 10);
    var hint = $('b_cc_hint');
    if (sd >= 1 && sd <= 31 && dd >= 1 && dd <= 31) {
      var today = L.todayStr();
      var due = L.creditCardDueOnOrAfter(dd, today);
      var stmt = L.creditCardDueOnOrAfter(sd, L.addDaysStr(due, -45));
      while (L.creditCardDueOnOrAfter(sd, L.addDaysStr(stmt, 1)) < due) {
        stmt = L.creditCardDueOnOrAfter(sd, L.addDaysStr(stmt, 1));
      }
      hint.textContent = '下次預計 ' + stmt.slice(5).replace('-', '/') + ' 結帳 → ' +
        due.slice(5).replace('-', '/') + ' 繳款截止，提醒落在截止日。';
    } else {
      hint.textContent = '提醒落在繳款截止日，不是結帳日。';
    }
  }
  $('b_statement_day').addEventListener('input', updateCcHint);
  $('b_due_day').addEventListener('input', updateCcHint);
  bindSeg('b_pay_seg', function (v) {
    $('b_pay_hint').textContent = v === 'auto'
      ? '扣款日前會提醒你確認帳戶餘額夠不夠。'
      : v === 'auto_min'
        ? '只繳最低會生利息，扣款日前一樣提醒你確認餘額。'
        : '截止日前提醒你去繳，繳完在清單打勾就不再催。';
  });
  $('b_min_payment').addEventListener('input', function () {
    $('b_min_warn').style.display = (+$('b_min_payment').value > 0) ? 'block' : 'none';
  });

  /* 模板 C 事件：點稅目帶名稱與法定截止日 */
  function nextTaxDue(kind) {
    var md = TAX_DUE[kind];
    if (!md) return '';
    var today = L.todayStr();
    var y = +today.slice(0, 4);
    var cand = y + '-' + L.pad(md[0]) + '-' + L.pad(md[1]);
    if (cand < today) cand = (y + 1) + '-' + L.pad(md[0]) + '-' + L.pad(md[1]);
    return cand;
  }
  function setTaxKind(kind, fill) {
    setSeg('c_tax_seg', kind);
    if (!fill) return;
    var name = $('c_name').value.trim();
    if (!name || TAX_KINDS.indexOf(name) !== -1) $('c_name').value = kind === '其他' ? '' : kind;
    var due = nextTaxDue(kind);
    // 切「其他」清掉上一稅目的法定截止日，避免殘留日期被存進去
    $('c_date').value = due || '';
  }
  bindSeg('c_tax_seg', function (v) { setTaxKind(v, true); });
  bindSeg('c_pay_seg');

  function fillSuggestLists() {
    $('nameSuggest').innerHTML = Object.keys(NAME_SUGGEST).map(function (n) {
      return '<option value="' + esc(n) + '">';
    }).join('');
    var cards = state.subs.filter(function (s) { return s.type === 'credit_card' && s.status !== 'cancelled'; });
    $('cardSuggest').innerHTML = cards.map(function (s) {
      return '<option value="' + esc(s.name) + '">';
    }).join('');
  }

  function resetForm() {
    state.editingId = null;
    $('formTitle').textContent = '新增';
    $('f_id').value = '';
    $('statusRow').style.display = 'none';
    $('f_status').value = 'active';
    /* A */
    ['a_name', 'a_amount', 'a_pay_method', 'a_note', 'a_total_amount', 'a_total_installments',
     'a_installment_amount', 'a_first_installment_date', 'a_interest_rate'].forEach(function (id) { $(id).value = ''; });
    $('a_currency').value = 'TWD';
    $('a_cycle').value = 'monthly';
    $('a_cycle_days').value = 30;
    $('a_date').value = L.todayStr();
    $('a_trial').checked = false;
    $('a_interest_included').value = '';
    setSeg('a_pay_seg', 'auto');
    state.instAmtManual = false;
    $('a_fold').open = false;
    /* B */
    ['b_name', 'b_statement_day', 'b_due_day', 'b_amount', 'b_min_payment', 'b_card_last4', 'b_note']
      .forEach(function (id) { $(id).value = ''; });
    setSeg('b_pay_seg', 'auto');
    $('b_pay_hint').textContent = '扣款日前會提醒你確認帳戶餘額夠不夠。';
    $('b_min_warn').style.display = 'none';
    $('b_fold').open = false;
    updateCcHint();
    /* C */
    ['c_name', 'c_amount', 'c_note'].forEach(function (id) { $(id).value = ''; });
    setSeg('c_pay_seg', 'manual');
    $('c_fold').open = false;
    setTaxKind('牌照稅', true);
    fillSuggestLists();
    setType('subscription');
  }

  function openEdit(id) {
    var s = state.subs.find(function (x) { return x.id === id; });
    if (!s) return;
    resetForm();
    state.editingId = id;
    $('formTitle').textContent = '編輯';
    $('f_id').value = s.id;
    $('statusRow').style.display = 'block';
    $('f_status').value = s.status === 'paused' ? 'paused' : 'active';
    var type = s.type || 'subscription';
    /* 舊版分期掛在信用卡底下：編輯時搬到貸險「分期付款」，存檔即完成遷移 */
    if (L.isInstallment(s)) type = 'loan_insurance';
    if (type === 'credit_card') {
      setType('credit_card');
      $('b_name').value = s.name || '';
      $('b_statement_day').value = s.statement_day || '';
      $('b_due_day').value = s.due_day || '';
      setSeg('b_pay_seg', s.payment_mode === 'manual' ? 'manual' : s.payment_mode === 'auto_min' ? 'auto_min' : 'auto');
      $('b_amount').value = s.amount || '';
      $('b_min_payment').value = (s.min_payment === null || s.min_payment === undefined) ? '' : s.min_payment;
      $('b_card_last4').value = s.card_last4 || '';
      $('b_note').value = s.note || '';
      $('b_min_warn').style.display = s.min_payment ? 'block' : 'none';
      $('b_fold').open = !!(s.amount || s.min_payment || s.card_last4 || s.note);
      updateCcHint();
    } else if (type === 'tax') {
      setType('tax');
      var kind = TAX_KINDS.indexOf(s.category) !== -1 ? s.category : '其他';
      setTaxKind(kind, false);
      $('c_name').value = s.name || '';
      $('c_date').value = s.first_billing || '';
      $('c_amount').value = s.amount || '';
      setSeg('c_pay_seg', s.payment_mode === 'auto' ? 'auto' : 'manual');
      $('c_note').value = s.note || '';
      $('c_fold').open = !!s.note;
    } else {
      setType(type, L.isInstallment(s) ? '分期付款' : (s.category || ''));
      $('a_name').value = s.name || '';
      $('a_amount').value = s.amount || '';
      $('a_currency').value = s.currency || 'TWD';
      $('a_cycle').value = s.cycle || 'monthly';
      $('a_cycle_days').value = s.cycle_days || 30;
      $('a_date').value = (s.status === 'trial' && s.trial_end) ? s.trial_end : (s.first_billing || L.todayStr());
      $('a_trial').checked = s.status === 'trial';
      setSeg('a_pay_seg', s.payment_mode === 'manual' ? 'manual' : 'auto');
      $('a_pay_method').value = s.pay_method || '';
      if (s.category && !L.isInstallment(s)) $('a_category').value = s.category;
      $('a_note').value = s.note || '';
      $('a_fold').open = !!s.note;
      if (L.isInstallment(s)) {
        $('a_total_amount').value = s.total_amount || '';
        $('a_total_installments').value = s.total_installments || '';
        $('a_installment_amount').value = s.installment_amount || '';
        state.instAmtManual = !!s.installment_amount &&
          Number(s.installment_amount) !== Math.floor((Number(s.total_amount) || 0) / (Number(s.total_installments) || 1));
        $('a_first_installment_date').value = s.first_installment_date || '';
        $('a_interest_rate').value = (s.interest_rate === null || s.interest_rate === undefined) ? '' : s.interest_rate;
        $('a_interest_included').value = s.interest_included || '';
      }
      syncTemplateA();
    }
    state.justOpenedEdit = true;
    switchView('view-form');
  }

  var AMOUNT_MAX = 1000000000; // 10 億：超過幾乎都是多打 0
  function checkAmount(id, label) {
    var raw = $(id).value;
    if (raw === '') return true;
    var v = parseFloat(raw);
    if (isNaN(v) || v < 0) { alert(label + '不能是負數'); return false; }
    if (v > AMOUNT_MAX) { alert(label + '太大了，請確認是不是多打了 0'); return false; }
    return true;
  }

  $('formSave').addEventListener('click', async function () {
    var saveBtn = $('formSave');
    if (saveBtn.disabled) return;
    if (!state.loggedIn) { alert('請先登入再儲存'); return; }
    var type = $('f_type').value;
    var editing = !!state.editingId;
    var body = { type: type, currency: 'TWD', cycle: 'monthly', cycle_days: 30, category: '', pay_method: '', note: '' };
    if (type === 'credit_card') {
      body.name = $('b_name').value.trim();
      body.payment_mode = segValue('b_pay_seg') || 'auto';
      body.amount = parseFloat($('b_amount').value) || 0;
      var prev = editing ? state.subs.find(function (x) { return x.id === state.editingId; }) : null;
      body.first_billing = (prev && prev.first_billing) ? prev.first_billing : L.todayStr();
      body.statement_day = parseInt($('b_statement_day').value, 10) || null;
      body.due_day = parseInt($('b_due_day').value, 10) || null;
      body.min_payment = $('b_min_payment').value === '' ? null : parseFloat($('b_min_payment').value);
      body.auto_pay = body.payment_mode === 'manual' ? 0 : 1;
      body.card_last4 = $('b_card_last4').value.trim();
      body.note = $('b_note').value.trim();
      if (!body.name) { alert('請填銀行與卡名'); return; }
      if (!body.due_day || body.due_day < 1 || body.due_day > 31) { alert('請填每月幾日繳款截止'); return; }
      if (body.statement_day !== null && (body.statement_day < 1 || body.statement_day > 31)) { alert('結帳日請填 1 到 31'); return; }
      if (!checkAmount('b_amount', '本期應繳金額') || !checkAmount('b_min_payment', '最低應繳')) return;
    } else if (type === 'tax') {
      body.name = $('c_name').value.trim();
      body.category = segValue('c_tax_seg') || '其他';
      body.payment_mode = segValue('c_pay_seg') || 'manual';
      body.amount = parseFloat($('c_amount').value) || 0;
      body.cycle = 'yearly';
      body.first_billing = $('c_date').value;
      body.note = $('c_note').value.trim();
      if (!body.name) { alert('請填名稱'); return; }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(body.first_billing)) { alert('請填繳納截止日'); return; }
      if (!checkAmount('c_amount', '稅單金額')) return;
    } else {
      var inst = isInstallmentMode();
      body.name = $('a_name').value.trim();
      body.category = $('a_category').value;
      body.payment_mode = segValue('a_pay_seg') || 'auto';
      body.pay_method = body.payment_mode === 'auto' ? $('a_pay_method').value.trim() : '';
      body.note = $('a_note').value.trim();
      if (!body.name) { alert('請填寫名稱'); return; }
      if (inst) {
        body.total_amount = parseFloat($('a_total_amount').value) || null;
        body.total_installments = parseInt($('a_total_installments').value, 10) || null;
        body.installment_amount = $('a_installment_amount').value === '' ? null : parseFloat($('a_installment_amount').value);
        body.first_installment_date = $('a_first_installment_date').value || null;
        body.interest_rate = $('a_interest_rate').value === '' ? null : parseFloat($('a_interest_rate').value);
        body.interest_included = $('a_interest_included').value || '';
        if (!body.total_amount || !body.total_installments || !body.first_installment_date) {
          alert('分期請填總金額、總期數、第一期日'); return;
        }
        if (!checkAmount('a_total_amount', '分期總金額') ||
            !checkAmount('a_installment_amount', '每期金額') ||
            !checkAmount('a_interest_rate', '年利率')) return;
        if (body.total_installments < 1 || body.total_installments > 360) {
          alert('總期數請填 1 到 360'); return;
        }
        body.amount = body.installment_amount || Math.floor(body.total_amount / body.total_installments);
        // 尾期 = 總額 − 每期×(期數−1)，不能 ≤0（每期填太高會算出負數尾期）
        if (body.total_amount - body.amount * (body.total_installments - 1) <= 0) {
          alert('每期金額太高，最後一期會變成負數，請調低每期金額'); return;
        }
        body.cycle = 'monthly';
        body.first_billing = body.first_installment_date;
        if (!editing) body.paid_installments = 0;
      } else {
        body.amount = parseFloat($('a_amount').value) || 0;
        body.currency = $('a_currency').value;
        body.cycle = $('a_cycle').value;
        body.cycle_days = parseInt($('a_cycle_days').value, 10) || 30;
        body.first_billing = $('a_date').value;
        if (!checkAmount('a_amount', '金額')) return;
        if (type !== 'bill' && $('a_amount').value === '') { alert('請填金額'); return; }
        if (body.cycle === 'custom' && (body.cycle_days < 1 || body.cycle_days > 3650)) {
          alert('自訂天數請填 1 到 3650'); return;
        }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(body.first_billing)) {
          alert($('a_trial').checked ? '請填試用到期日' : '請填下次扣款日'); return;
        }
      }
    }
    /* 狀態：試用開關優先；已暫停只在編輯時出現 */
    if (type === 'subscription' && $('a_trial').checked) {
      body.status = 'trial';
      body.trial_end = $('a_date').value;
    } else {
      body.status = editing ? $('f_status').value : 'active';
      body.trial_end = null;
    }
    /* 年繳／半年繳提前 14 天提醒（好市多、保險年繳才來得及決定）；
       其餘送空字串，後端依類型給預設（貸險 14,7,3、稅 30,14,7、其他 7,3,1,0） */
    body.remind_days = ((type === 'subscription' || type === 'bill') &&
      (body.cycle === 'yearly' || body.cycle === 'halfyear')) ? '14,7,3,1,0' : '';
    var url = 'api/subs' + (state.editingId ? '/' + state.editingId : '');
    var method = state.editingId ? 'PUT' : 'POST';
    saveBtn.disabled = true;
    saveBtn.textContent = '儲存中…';
    try {
      var r = await fetch(url, { method: method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      var j = await r.json();
      if (!j.ok) {
        alert('儲存失敗：' + (j.error || '未知錯誤'));
        if (String(j.error || '').indexOf('分享') >= 0) {
          switchView('view-list');
          var fi = $('foldInvite'); if (fi) { fi.open = true; fi.scrollIntoView({ behavior: 'smooth' }); }
        }
        return;
      }
    } catch (e) {
      alert('儲存失敗：網路或伺服器問題，請再試一次');
      return;
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = '儲存';
    }
    resetForm();
    await load();
    switchView('view-list');
  });

  /* ---- 月曆 ---- */
  function renderCal() {
    var today = L.todayStr();
    if (!state.calY) {
      var t = today.split('-');
      state.calY = +t[0]; state.calM = +t[1];
    }
    var y = state.calY, m = state.calM;
    $('calTitle').textContent = y + ' 年 ' + m + ' 月';

    var firstDow = new Date(y, m - 1, 1).getDay();
    var daysIn = new Date(y, m, 0).getDate();
    var r = monthRange(y, m);

    var byDay = {};
    state.subs.filter(L.isLive).forEach(function (s) {
      var occDates = {};
      L.occurrencesInMonth(s, y, m, today).forEach(function (o) {
        occDates[o.date] = true;
        (byDay[o.date] = byDay[o.date] || []).push({ name: s.name, manual: s.payment_mode === 'manual', amount: L.toTWD(o.amount, s.currency) });
      });
      // 試用建檔時 first_billing＝trial_end，同日已有發生就不要再加一筆
      if (s.status === 'trial' && s.trial_end && s.trial_end >= r.start && s.trial_end <= r.end && !occDates[s.trial_end]) {
        (byDay[s.trial_end] = byDay[s.trial_end] || []).push({ name: s.name + '(試用到期)', manual: false, amount: L.toTWD(L.dueAmount(s), s.currency) });
      }
    });

    var html = ['日', '一', '二', '三', '四', '五', '六'].map(function (d) {
      return '<div class="dow">' + d + '</div>';
    }).join('');
    for (var i = 0; i < firstDow; i++) html += '<div class="day"></div>';
    for (var day = 1; day <= daysIn; day++) {
      var ds = y + '-' + L.pad(m) + '-' + L.pad(day);
      var items = byDay[ds] || [];
      var isToday = ds === today;
      html += '<div class="day' + (isToday ? ' today' : '') + '" data-date="' + ds + '" role="button" tabindex="0" aria-label="' + ds + (items.length ? '，' + items.length + ' 筆' : '') + '"><span class="num">' + day + '</span>' +
        items.slice(0, 4).map(function (it) { return '<div class="dot' + (it.manual ? ' manual' : '') + '" title="' + esc(it.name) + '"></div>'; }).join('') +
        (items.length > 4 ? '<div class="dot-more">+' + (items.length - 4) + '</div>' : '') +
        '</div>';
    }
    $('calGrid').innerHTML = html;
    $('calDayList').innerHTML = '';
    document.querySelectorAll('#calGrid .day[data-date]').forEach(function (cell) {
      cell.addEventListener('click', function () {
        var ds = cell.dataset.date;
        var items = byDay[ds] || [];
        $('calDayList').innerHTML = '<strong style="color:var(--ink)">' + ds.slice(5).replace('-', '/') + '</strong>' +
          (items.length
            ? items.map(function (it) {
                return '<div>' + esc(it.name) + '・' + (it.amount ? twd(it.amount) : '依帳單') + '・' + (it.manual ? '手動繳' : '自動扣') + '</div>';
              }).join('')
            : '<div>這天沒有要繳的</div>');
      });
    });
  }
  $('calPrev').addEventListener('click', function () {
    state.calM--; if (state.calM < 1) { state.calM = 12; state.calY--; } renderCal();
  });
  $('calNext').addEventListener('click', function () {
    state.calM++; if (state.calM > 12) { state.calM = 1; state.calY++; } renderCal();
  });

  /* ---- 統計 ---- */
  function renderStats() {
    var today = L.todayStr();
    var t = today.split('-');
    var y = +t[0], m = +t[1];
    var nm = m === 12 ? 1 : m + 1, ny = m === 12 ? y + 1 : y;
    var live = state.subs.filter(L.isLive);
    if (!state.loggedIn || state.loadError) {
      $('statNextMonth').textContent = '—';
      $('statYearTotal').textContent = '—';
      $('catBars').innerHTML = '<div class="muted">尚無資料</div>';
      $('catBarsYear').innerHTML = '<div class="muted">尚無資料</div>';
      return;
    }
    var nextSum = L.sumOccurrences(state.subs, ny, nm, null, L.todayStr());
    $('statNextMonth').textContent = twd(nextSum);

    var cats = {};
    live.filter(function (s) { return s.type !== 'credit_card'; }).forEach(function (s) {
      var c = s.category || '其他';
      cats[c] = (cats[c] || 0) + L.toTWD(L.monthlyAvg(s), s.currency);
    });
    var entries = Object.keys(cats).map(function (k) { return [k, cats[k]]; })
      .filter(function (e) { return e[1] > 0; })
      .sort(function (a, b) { return b[1] - a[1]; });
    var monthCatTotal = entries.reduce(function (a, e) { return a + e[1]; }, 0);
    $('statJudge').innerHTML = entries.length
      ? '下個月要準備 <b>' + twd(nextSum) + '</b>。每月固定支出裡，<b>' + esc(entries[0][0]) + '</b> 佔最多（' +
        Math.round(entries[0][1] / monthCatTotal * 100) + '%，' + twd(entries[0][1]) + '/月）——想省錢先看這一類。'
      : '';
    var cb = $('catBars');
    if (!entries.length) {
      cb.innerHTML = '<div class="muted">尚無資料</div>';
    } else {
      var max = entries[0][1] || 1;
      cb.innerHTML = entries.map(function (e) {
        var pct = Math.max(4, Math.round(e[1] / max * 100));
        return '<div class="bar"><div class="blabel"><span>' + esc(e[0]) + '</span><span>' + twd(e[1]) + '/月</span></div>' +
          '<div class="track"><div class="fill" style="width:' + pct + '%"></div></div></div>';
      }).join('');
    }

    // 年度 breakdown：信用卡不計（本期應繳不是固定支出，且會跟卡上訂閱重複）
    var noCard = live.filter(function (s) { return s.type !== 'credit_card'; });
    var yearCats = L.annualByCategory(noCard);
    var yearEntries = Object.keys(yearCats).map(function (k) { return [k, yearCats[k]]; })
      .filter(function (e) { return e[1] > 0; })
      .sort(function (a, b) { return b[1] - a[1]; });
    var yearTotal = L.annualTotal(noCard);
    $('statYearTotal').innerHTML = twd(yearTotal) + (yearTotal > 0 ? ' <span class="muted">（平均每月 ' + twd(Math.round(yearTotal / 12)) + '）</span>' : '');
    var yb = $('catBarsYear');
    if (!yearEntries.length) {
      yb.innerHTML = '<div class="muted">尚無資料</div>';
    } else {
      var ymax = yearEntries[0][1] || 1;
      yb.innerHTML = yearEntries.map(function (e) {
        var pct = Math.max(4, Math.round(e[1] / ymax * 100));
        return '<div class="bar"><div class="blabel"><span>' + esc(e[0]) + '</span><span>' + twd(e[1]) + '/年</span></div>' +
          '<div class="track"><div class="fill" style="width:' + pct + '%"></div></div></div>';
      }).join('');
    }
  }

  /* ---- 取消指南 ---- */
  function renderGuide() {
    $('guideBody').innerHTML =
      '<div class="muted">各平台取消路徑（2026 年整理，介面可能微調）：</div>' +
      GUIDE.map(function (g) {
        return '<h4>' + esc(g.name) + '</h4><ol>' +
          g.steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>';
      }).join('') +
      '<div class="foot-note">小提醒：取消後記得回來看有沒有收到取消確認信；遇到取消不了、一直被挽留的，可以向消保處申訴。</div>';
  }

  /* ---- Gmail 掃描（沿用舊流程，僅收進清單頁摺疊） ---- */
  var gmail = { connected: false, email: null, oauthConfigured: false, candidates: [] };

  function confLabel(c) {
    return { high: '高信心', medium: '中信心', low: '低信心' }[c] || '';
  }

  async function refreshGmailStatus() {
    try {
      var r = await fetch('api/gmail/status');
      var j = await r.json();
      gmail.connected = !!j.connected;
      gmail.email = j.email || null;
      gmail.oauthConfigured = !!j.oauth_configured;
      $('gmailStatus').innerHTML = j.connected
        ? '已連接：' + esc(j.email || '') + '（唯讀授權）'
        : (j.oauthConfigured
          ? '尚未連接 Gmail。授權為唯讀（gmail.readonly），只讀收據信。'
          : '尚未設定 Google OAuth 憑證（等憑證建好、寫入環境變數後才能連接）。');
      $('gmailConnect').style.display = j.connected ? 'none' : '';
      $('gmailDisconnect').style.display = j.connected ? '' : 'none';
      $('gmailScan').disabled = !j.connected;
    } catch (e) {
      $('gmailStatus').textContent = '狀態讀取失敗，請稍後再試。';
    }
  }

  $('gmailConnect').addEventListener('click', function () {
    if (!gmail.oauthConfigured) {
      alert('Google OAuth 憑證尚未設定，請等憑證建好後再連接。');
      return;
    }
    location.href = 'api/gmail/auth';
  });

  $('gmailDisconnect').addEventListener('click', async function () {
    if (!confirm('確定中斷 Gmail 連接？已儲存的授權會刪除，已匯入的訂閱不受影響。')) return;
    var dr = await fetch('api/gmail/disconnect', { method: 'POST' });
    var dj = await dr.json().catch(function () { return {}; });
    if (dj && dj.ok && dj.revoked === false) {
      alert('已刪除本站儲存的授權，但 Google 端撤銷未成功，建議到 Google 帳戶的第三方存取頁手動移除。');
    }
    gmail.candidates = [];
    $('candCard').style.display = 'none';
    $('unparsedCard').style.display = 'none';
    $('scanSummary').textContent = '';
    await refreshGmailStatus();
  });

  function renderCandidates(list) {
    gmail.candidates = list || [];
    var card = $('candCard');
    if (!gmail.candidates.length) { card.style.display = 'none'; return; }
    card.style.display = 'block';
    $('candList').innerHTML = gmail.candidates.map(function (c, i) {
      var f = c.flags || {};
      var off = f.alreadyActive;
      var badges = '<span class="tag">' + confLabel(c.confidence) + '</span>';
      if (c.kind === 'trial_ending') badges += ' <span class="tag">試用到期信</span>';
      if (c.kind === 'price_change') badges += ' <span class="tag">價格異動信</span>';
      if (f.cancelledButCharged) badges += ' <span class="tag dup">已取消仍扣款</span>';
      if (f.priceChanged) badges += ' <span class="tag">金額異動</span>';
      var flagLine = '';
      if (f.alreadyActive) flagLine = '<div class="cflag">已有使用中的同名訂閱，不重複匯入。</div>';
      if (f.cancelledButCharged) flagLine += '<div class="cflag">這筆訂閱已取消，但信箱又收到扣款信，請確認是否真的還在扣款。</div>';
      if (f.priceChanged) flagLine += '<div class="cflag">現有金額 ' + moneyOf({ amount: f.existingAmount, currency: c.currency }) + '，與本次信件金額不同（可能漲價）。</div>';
      return '<label class="cand' + (off ? ' off' : '') + '">' +
        '<input type="checkbox" data-cand="' + i + '"' + (off ? ' disabled' : ' checked') + '>' +
        '<div><div class="cname">' + esc(c.name) + ' ' + badges + '</div>' +
        '<div class="cmeta">' + (c.amount ? moneyOf(c) : '金額待填') + '・' + cycleLabel(c.cycle) + '・首次扣款 ' + esc(c.first_billing || '') +
        (c.status === 'trial' ? '・試用到期 ' + esc(c.trial_end || '') : '') + '</div>' +
        '<div class="cmeta">信件：' + esc((c.evidence && c.evidence.subject) || '') + '（' + esc((c.evidence && c.evidence.date) || '') + '）</div>' +
        flagLine + '</div></label>';
    }).join('');
  }

  $('gmailScan').addEventListener('click', async function () {
    var btn = $('gmailScan');
    btn.disabled = true;
    btn.textContent = '掃描中…';
    $('scanSummary').textContent = '正在讀取過去 12 個月的收據信…';
    $('importResult').textContent = '';
    try {
      var r = await fetch('api/gmail/scan', { method: 'POST' });
      var j = await r.json();
      if (!j.ok) {
        $('scanSummary').textContent = '掃描失敗：' + (j.message || j.error);
        renderCandidates([]);
        return;
      }
      $('scanSummary').textContent = '掃了 ' + j.scanned + ' 封收據信，辨識出 ' + j.matched + ' 筆' +
        (j.dupCount ? '（重複收據 ' + j.dupCount + ' 封已合併）' : '') + '。';
      renderCandidates(j.candidates || []);
      var up = $('unparsedCard');
      if (j.unparsedCount) {
        up.style.display = 'block';
        $('unparsedList').innerHTML = '<div style="padding:4px 0">另有 ' + j.unparsedCount + ' 封信無法辨識為訂閱收據，未列入候選。</div>';
      } else {
        up.style.display = 'none';
      }
    } catch (e) {
      $('scanSummary').textContent = '掃描失敗，請稍後再試。';
    } finally {
      btn.disabled = false;
      btn.textContent = '開始掃描';
    }
  });

  $('gmailImport').addEventListener('click', async function () {
    var items = [];
    document.querySelectorAll('#candList [data-cand]').forEach(function (cb) {
      if (cb.checked && !cb.disabled) items.push(gmail.candidates[+cb.dataset.cand]);
    });
    if (!items.length) { alert('請先勾選要匯入的項目'); return; }
    var btn = $('gmailImport');
    btn.disabled = true;
    btn.textContent = '匯入中…';
    try {
      var r = await fetch('api/gmail/import', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: items })
      });
      var j = await r.json();
      if (!j.ok) { $('importResult').textContent = '匯入失敗：' + (j.error || '未知錯誤'); return; }
      var msg = '匯入 ' + j.imported.length + ' 筆';
      if (j.skipped.length) {
        msg += '；跳過 ' + j.skipped.length + ' 筆（' +
          j.skipped.map(function (s) { return s.name + '：' + s.reason; }).join('、') + '）';
      }
      $('importResult').textContent = msg + '。';
      await load();
      renderCandidates([]);
      $('scanSummary').textContent = '';
    } catch (e) {
      $('importResult').textContent = '匯入失敗，請稍後再試。';
    } finally {
      btn.disabled = false;
      btn.textContent = '確認匯入已勾選';
    }
  });

  /* ---- 匯出與行事曆（第二批） ---- */
  function downloadFile(filename, content, mime) {
    var blob = new Blob([content], { type: mime });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function csvCell(v) {
    var s = String(v == null ? '' : v);
    // 防 CSV 公式注入：開頭空白/控制字元（含 \r）後面接 =+-@ 也要擋，Excel 會先修剪再判斷
    var probe = s.replace(/^[\s\u0000-\u0020]+/, '');
    if (/^[=+\-@]/.test(probe)) s = "'" + s;
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function payModeLabel(s) {
    return s.payment_mode === 'manual' ? '手動繳費'
      : s.payment_mode === 'auto_min' ? '自動扣（最低）' : '自動扣款';
  }

  // 匯出 CSV：欄位 名稱、類型、金額、幣別、週期、下次扣款日、狀態、來源；
  // 前端直接從已載入的清單產生檔案下載，不經後端；BOM 讓 Excel 直接認繁中
  function exportCSV() {
    if (!state.subs.length) { alert('還沒有資料可匯出'); return; }
    var today = L.todayStr();
    var head = ['名稱', '類型', '分類', '金額', '幣別', '週期', '繳費方式', '付款方式',
      '下次扣款/截止日', '試用到期日', '分期總額', '總期數', '已繳期數', '每期金額',
      '結帳日', '繳款截止日', '最低應繳', '卡號末四碼', '狀態', '來源', '備註'];
    var lines = [head.map(csvCell).join(',')];
    state.subs.forEach(function (s) {
      var nd = L.nextDueDate(s, today) || '';
      lines.push([s.name, typeLabel(s.type), s.category || '', s.amount, s.currency,
        cycleLabel(s.cycle) + (s.cycle === 'custom' ? '(' + s.cycle_days + '天)' : ''),
        payModeLabel(s), s.pay_method || '', nd, s.trial_end || '',
        s.total_amount == null ? '' : s.total_amount,
        s.total_installments == null ? '' : s.total_installments,
        s.paid_installments == null ? '' : s.paid_installments,
        s.installment_amount == null ? '' : s.installment_amount,
        s.statement_day == null ? '' : s.statement_day,
        s.due_day == null ? '' : s.due_day,
        s.min_payment == null ? '' : s.min_payment,
        s.card_last4 || '', statusLabel(s.status), sourceLabel(s.source), s.note || ''
      ].map(csvCell).join(','));
    });
    downloadFile('subscriptions.csv', '\uFEFF' + lines.join('\r\n'), 'text/csv;charset=utf-8');
  }

  function exportJSON() {
    if (!state.subs.length) { alert('還沒有資料可匯出'); return; }
    var today = L.todayStr();
    var rows = state.subs.map(function (s) {
      return {
        name: s.name, type: s.type, category: s.category || '', amount: s.amount,
        currency: s.currency, cycle: s.cycle, cycleDays: s.cycle_days || null,
        paymentMode: s.payment_mode, payMethod: s.pay_method || '',
        nextDue: L.nextDueDate(s, today) || null, trialEnd: s.trial_end || null,
        totalAmount: s.total_amount == null ? null : s.total_amount,
        totalInstallments: s.total_installments == null ? null : s.total_installments,
        paidInstallments: s.paid_installments == null ? null : s.paid_installments,
        installmentAmount: s.installment_amount == null ? null : s.installment_amount,
        statementDay: s.statement_day == null ? null : s.statement_day,
        dueDay: s.due_day == null ? null : s.due_day,
        minPayment: s.min_payment == null ? null : s.min_payment,
        cardLast4: s.card_last4 || '',
        status: s.status, source: s.source || 'manual', note: s.note || ''
      };
    });
    downloadFile('subscriptions.json', JSON.stringify(rows, null, 2), 'application/json;charset=utf-8');
  }

  // 行事曆訂閱連結：webcal:// 開頭，iPhone、Google、Outlook 都能訂；不存任何行事曆帳號密碼
  // v3：行事曆 App 送不出 Access JWT，有權杖就帶 ?token=（權杖存在本機 localStorage）
  function calendarUrl() {
    var token = null;
    try { token = localStorage.getItem('feedToken'); } catch (e) { /* ignore */ }
    return 'webcal://' + location.host + '/api/calendar.ics' + (token ? '?token=' + encodeURIComponent(token) : '');
  }

  // 行事曆訂閱權杖：建立（只顯示一次）／撤銷
  async function refreshFeedTokenStatus() {
    try {
      var r = await fetch('api/account/feed-token');
      var j = await r.json();
      $('feedTokenRevokeBtn').style.display = (r.ok && j.has_token) ? '' : 'none';
    } catch (e) { /* ignore */ }
  }

  $('feedTokenBtn').addEventListener('click', async function () {
    var out = $('feedTokenOut');
    out.textContent = '建立中…';
    try {
      var r = await fetch('api/account/feed-token', { method: 'POST' });
      var j = await r.json();
      if (!j.ok) { out.textContent = '建立失敗：' + (j.error || '未知錯誤'); return; }
      try { localStorage.setItem('feedToken', j.token); } catch (e) { /* ignore */ }
      out.innerHTML = '專用密碼已存到這支手機（只顯示一次）：<br><code style="word-break:break-all">' + esc(j.token) + '</code>' +
        '<br><button class="text-btn" id="feedTokenCopy" style="font-size:15px">複製專用密碼</button>' +
        '<div>再按「訂閱行事曆」，連結會自動帶上。</div>';
      $('feedTokenCopy').addEventListener('click', async function () {
        try { await navigator.clipboard.writeText(j.token); this.textContent = '已複製'; }
        catch (e) { this.textContent = '複製失敗，請長按上面那串手動複製'; }
      });
      refreshFeedTokenStatus();
    } catch (e) {
      out.textContent = '建立失敗，請稍後再試。';
    }
  });

  $('feedTokenRevokeBtn').addEventListener('click', async function () {
    if (!confirm('確定要撤銷行事曆專用密碼嗎？已訂閱的行事曆會抓不到資料。')) return;
    try {
      await fetch('api/account/feed-token', { method: 'DELETE' });
      try { localStorage.removeItem('feedToken'); } catch (e) { /* ignore */ }
      $('feedTokenOut').textContent = '專用密碼已撤銷。';
      refreshFeedTokenStatus();
    } catch (e) {
      $('feedTokenOut').textContent = '撤銷失敗，請稍後再試。';
    }
  });

  $('calWebcalBtn').addEventListener('click', function () {
    location.href = calendarUrl();
  });

  $('calDownloadBtn').addEventListener('click', async function () {
    try {
      var r = await fetch('api/calendar.ics');
      if (!r.ok) throw new Error('HTTP ' + r.status);
      var text = await r.text();
      downloadFile('subscriptions.ics', text, 'text/calendar;charset=utf-8');
    } catch (e) {
      // 後端未備妥時直接開連結下載（瀏覽器會用 Content-Disposition 存檔）
      location.href = 'api/calendar.ics';
    }
  });

  $('exportCsvBtn').addEventListener('click', exportCSV);
  $('exportJsonBtn').addEventListener('click', exportJSON);

  /* ---- 一鍵刪除全部資料（§4） ---- */
  $('deleteAllBtn').addEventListener('click', async function () {
    if (!confirm('確定要刪除全部資料嗎？所有訂閱、價格紀錄、掃描候選跟 Gmail 授權都會刪掉，不留備份。')) return;
    if (!confirm('真的確定？刪掉就回不來了。')) return;
    var btn = $('deleteAllBtn');
    btn.disabled = true;
    btn.textContent = '刪除中…';
    try {
      var r = await fetch('api/account/delete-all', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: 'DELETE_ALL' })
      });
      var j = await r.json().catch(function () { return {}; });
      if (!r.ok || !j.ok) { alert('刪除失敗：' + (j.message || j.error || ('HTTP ' + r.status))); return; }
      try { localStorage.removeItem('feedToken'); } catch (e) { /* ignore */ }
      $('feedTokenOut').textContent = '';
      refreshFeedTokenStatus();
      await load();
      alert('全部資料已刪除。');
    } catch (e) {
      alert('刪除失敗，請稍後再試。');
    } finally {
      btn.disabled = false;
      btn.textContent = '刪除我的全部資料';
    }
  });

  /* ---- 總渲染 ---- */
  function renderAll() {
    renderHome();
    renderList();
    renderCal();
    renderStats();
    renderGuide();
  }

  // 初始載入
  load();
  refreshGmailStatus();
  refreshFeedTokenStatus();
  if (location.hash === '#scan') {
    switchView('view-list');
    var fold = $('foldScan');
    if (fold) fold.open = true;
  }
})();
