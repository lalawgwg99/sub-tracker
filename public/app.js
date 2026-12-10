/* 訂閱管家 — 前端 v2（2026-12-10，第一期）
 * 三個分頁：今天／清單／新增。月曆、統計、取消指南、Gmail 掃描收進清單頁摺疊。
 * D7 柔和生活 C：暖灰底、細線、紅色只給逾期／3 天內；圖標只用線性 SVG。
 */
(function () {
  'use strict';
  var L = window.SubLogic;

  var state = { subs: [], calY: 0, calM: 0, editingId: null, type: 'subscription' };

  /* ---- 預設快速帶入（§14 第一版 17 個；第二批擴到 61 個） ----
   * 價格鐵律：只寫已核實的價。核實來源：規劃書 §12／§14 寫過的（Netflix 390、
   * Spotify 149、YouTube Premium 199、iCloud+ 90、Google One 100GB 65、Disney+ 270、
   * KKBOX 149、好市多金星 1,500／黑鑽 3,000），其餘為 2026-12-10 搜尋核實的台灣官網價
   * （Apple Music 165、Apple TV+ 250、Apple One 個人 390／家庭 490、Apple Arcade 220、
   * iCloud+ 50GB 30、HBO Max 標準 220、Prime Video 169、愛奇藝 240、friDay 影音 199、
   * KKTV 149、MyVideo 250、CATCHPLAY+ 199、ChatGPT Plus 690、ChatGPT Go 270、
   * Claude Pro US$20、Google AI Pro 650、Canva Pro 450、Notion Plus US$12、
   * Gamma Plus 年繳 US$108、Microsoft 365 個人版年繳 3,090、Xbox Game Pass Ultimate 449／
   * Essential 259、PC Game Pass 339、PS Plus 基本年繳 2,068、NSO 年繳 599／擴充包 1,279）。
   * 沒核實的（Dropbox、Adobe CC、Figma、Zoom、LINE MUSIC、Amazon Prime、健身房、電信、
   * Duolingo、NordVPN、1Password）不編價格，金額留空、標「金額自填」，使用者照帳單填。
   * 絕不拿 subtracker.io 的美元價當台幣價。 */
  var PRESETS = [
    { name: 'Netflix', amount: 390, currency: 'TWD', type: 'subscription', cycle: 'monthly', category: '影音' },
    { name: 'Spotify', amount: 149, currency: 'TWD', type: 'subscription', cycle: 'monthly', category: '音樂' },
    { name: 'YouTube Premium', amount: 199, currency: 'TWD', type: 'subscription', cycle: 'monthly', category: '影音' },
    { name: 'iCloud+', amount: 90, currency: 'TWD', type: 'subscription', cycle: 'monthly', category: '雲端' },
    { name: 'Google One 100GB', amount: 65, currency: 'TWD', type: 'subscription', cycle: 'monthly', category: '雲端' },
    { name: 'Disney+', amount: 270, currency: 'TWD', type: 'subscription', cycle: 'monthly', category: '影音' },
    { name: 'KKBOX', amount: 149, currency: 'TWD', type: 'subscription', cycle: 'monthly', category: '音樂' },
    { name: 'Apple Music', amount: 165, currency: 'TWD', type: 'subscription', cycle: 'monthly', category: '音樂' },
    { name: 'Apple TV+', amount: 250, currency: 'TWD', type: 'subscription', cycle: 'monthly', category: '影音' },
    { name: 'Apple One 個人', amount: 390, currency: 'TWD', type: 'subscription', cycle: 'monthly', category: '影音' },
    { name: 'Apple One 家庭', amount: 490, currency: 'TWD', type: 'subscription', cycle: 'monthly', category: '影音' },
    { name: 'Apple Arcade', amount: 220, currency: 'TWD', type: 'subscription', cycle: 'monthly', category: '遊戲' },
    { name: 'iCloud+ 50GB', amount: 30, currency: 'TWD', type: 'subscription', cycle: 'monthly', category: '雲端' },
    { name: 'HBO Max 標準', amount: 220, currency: 'TWD', type: 'subscription', cycle: 'monthly', category: '影音' },
    { name: 'Prime Video', amount: 169, currency: 'TWD', type: 'subscription', cycle: 'monthly', category: '影音' },
    { name: '愛奇藝', amount: 240, currency: 'TWD', type: 'subscription', cycle: 'monthly', category: '影音' },
    { name: 'friDay 影音', amount: 199, currency: 'TWD', type: 'subscription', cycle: 'monthly', category: '影音' },
    { name: 'KKTV', amount: 149, currency: 'TWD', type: 'subscription', cycle: 'monthly', category: '影音' },
    { name: 'MyVideo', amount: 250, currency: 'TWD', type: 'subscription', cycle: 'monthly', category: '影音' },
    { name: 'CATCHPLAY+', amount: 199, currency: 'TWD', type: 'subscription', cycle: 'monthly', category: '影音' },
    { name: 'LINE MUSIC', type: 'subscription', cycle: 'monthly', category: '音樂' },
    { name: 'ChatGPT Plus', amount: 690, currency: 'TWD', type: 'subscription', cycle: 'monthly', category: '工具' },
    { name: 'ChatGPT Go', amount: 270, currency: 'TWD', type: 'subscription', cycle: 'monthly', category: '工具' },
    { name: 'Claude Pro', amount: 20, currency: 'USD', type: 'subscription', cycle: 'monthly', category: '工具' },
    { name: 'Google AI Pro', amount: 650, currency: 'TWD', type: 'subscription', cycle: 'monthly', category: '工具' },
    { name: 'Canva Pro', amount: 450, currency: 'TWD', type: 'subscription', cycle: 'monthly', category: '工具' },
    { name: 'Notion Plus', amount: 12, currency: 'USD', type: 'subscription', cycle: 'monthly', category: '工具' },
    { name: 'Gamma Plus', amount: 108, currency: 'USD', type: 'subscription', cycle: 'yearly', category: '工具' },
    { name: 'Microsoft 365 個人版', amount: 3090, currency: 'TWD', type: 'subscription', cycle: 'yearly', category: '工具' },
    { name: 'Adobe CC', type: 'subscription', cycle: 'monthly', category: '工具' },
    { name: 'Figma', type: 'subscription', cycle: 'monthly', category: '工具' },
    { name: 'Zoom', type: 'subscription', cycle: 'monthly', category: '工具' },
    { name: 'Dropbox', type: 'subscription', cycle: 'monthly', category: '雲端' },
    { name: 'Google One 2TB', type: 'subscription', cycle: 'monthly', category: '雲端' },
    { name: 'Xbox Game Pass Ultimate', amount: 449, currency: 'TWD', type: 'subscription', cycle: 'monthly', category: '遊戲' },
    { name: 'Xbox Game Pass Essential', amount: 259, currency: 'TWD', type: 'subscription', cycle: 'monthly', category: '遊戲' },
    { name: 'PC Game Pass', amount: 339, currency: 'TWD', type: 'subscription', cycle: 'monthly', category: '遊戲' },
    { name: 'PS Plus 基本', amount: 2068, currency: 'TWD', type: 'subscription', cycle: 'yearly', category: '遊戲' },
    { name: 'Nintendo Switch Online', amount: 599, currency: 'TWD', type: 'subscription', cycle: 'yearly', category: '遊戲' },
    { name: 'Nintendo Switch Online＋擴充包', amount: 1279, currency: 'TWD', type: 'subscription', cycle: 'yearly', category: '遊戲' },
    { name: '好市多金星', amount: 1500, currency: 'TWD', type: 'subscription', cycle: 'yearly', category: '購物會員' },
    { name: '好市多黑鑽', amount: 3000, currency: 'TWD', type: 'subscription', cycle: 'yearly', category: '購物會員' },
    { name: 'Amazon Prime', type: 'subscription', cycle: 'yearly', category: '購物會員' },
    { name: '健身工廠', type: 'bill', payment_mode: 'auto', cycle: 'monthly', category: '健身' },
    { name: 'World Gym', type: 'bill', payment_mode: 'auto', cycle: 'monthly', category: '健身' },
    { name: '中華電信', type: 'bill', payment_mode: 'manual', cycle: 'monthly', category: '其他', floating: true },
    { name: '遠傳電信', type: 'bill', payment_mode: 'manual', cycle: 'monthly', category: '其他', floating: true },
    { name: '台灣大哥大', type: 'bill', payment_mode: 'manual', cycle: 'monthly', category: '其他', floating: true },
    { name: 'Duolingo', type: 'subscription', cycle: 'monthly', category: '教育' },
    { name: 'NordVPN', type: 'subscription', cycle: 'monthly', category: '工具' },
    { name: '1Password', type: 'subscription', cycle: 'monthly', category: '工具' },
    { name: '房租', type: 'bill', payment_mode: 'manual', cycle: 'monthly', category: '住' },
    { name: '管理費', type: 'bill', payment_mode: 'manual', cycle: 'monthly', category: '住' },
    { name: '水費', type: 'bill', payment_mode: 'manual', cycle: 'bimonthly', category: '其他', floating: true },
    { name: '電費', type: 'bill', payment_mode: 'manual', cycle: 'bimonthly', category: '其他', floating: true },
    { name: '瓦斯費', type: 'bill', payment_mode: 'manual', cycle: 'monthly', category: '其他', floating: true },
    { name: '手機費', type: 'bill', payment_mode: 'manual', cycle: 'monthly', category: '其他', floating: true },
    { name: '寬頻', type: 'bill', payment_mode: 'auto', cycle: 'monthly', category: '其他' },
    { name: '健身房月繳', type: 'bill', payment_mode: 'auto', cycle: 'monthly', category: '健身' },
    { name: '托育費', type: 'bill', payment_mode: 'manual', cycle: 'monthly', category: '教育' },
    { name: '才藝班月繳', type: 'bill', payment_mode: 'manual', cycle: 'monthly', category: '教育' }
  ];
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
    { keys: ['spotify'], url: 'https://www.spotify.com/us/premium/', label: 'Spotify 官網' },
    { keys: ['youtube'], url: 'https://www.youtube.com/paid_memberships', label: 'YouTube 會員管理' },
    { keys: ['disney'], url: 'https://www.disneyplus.com/', label: 'Disney+ 官網' },
    { keys: ['icloud'], url: 'https://support.apple.com/en-us/108047', label: 'Apple 支援：iCloud+ 方案' },
    { keys: ['google one'], url: 'https://one.google.com/', label: 'Google One 官網' },
    { keys: ['kkbox'], url: 'https://www.kkbox.com/tw/en/', label: 'KKBOX 官網' },
    { keys: ['chatgpt', 'openai'], url: 'https://chatgpt.com/pricing', label: 'ChatGPT 方案頁' },
    { keys: ['apple music'], url: 'https://music.apple.com/', label: 'Apple Music 官網' },
    { keys: ['microsoft 365', 'microsoft365'], url: 'https://www.microsoft.com/en-us/microsoft-365/buy/compare-all-microsoft-365-products', label: 'Microsoft 365 方案頁' },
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
    return sub.currency === 'USD' ? 'US$' + a : 'NT$' + Math.round(a).toLocaleString('en-US');
  }

  function twd(n) { return 'NT$' + Math.round(n).toLocaleString('en-US'); }

  function cycleLabel(c) {
    return { weekly: '每週', monthly: '每月', bimonthly: '每 2 個月', quarterly: '每季', halfyear: '每半年', yearly: '每年', custom: '自訂' }[c] || '每月';
  }

  function typeLabel(t) {
    return { subscription: '訂閱', credit_card: '信用卡', bill: '生活帳單', loan_insurance: '貸款保險', tax: '年度稅費' }[t] || '訂閱';
  }

  function statusLabel(s) {
    return { trial: '試用中', active: '使用中', paused: '已暫停', cancelled: '已取消' }[s] || s;
  }

  function sourceLabel(s) {
    return { gmail: 'Gmail', invoice: '發票', pdf: 'PDF', manual: '手動', apple: 'Apple 收據' }[s] || (s ? s : '手動');
  }

  // 舊資料缺欄位時的預設值（與後端 normalizeSub 一致）
  function normSub(s) {
    s.type = ['subscription', 'credit_card', 'bill', 'loan_insurance', 'tax'].indexOf(s.type) !== -1 ? s.type : 'subscription';
    s.payment_mode = s.payment_mode === 'manual' ? 'manual' : 'auto';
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
        $('loginLine').textContent = '尚未登入：請用 Cloudflare Access 登入後再使用（未登入看不到任何清單）。';
      }
    } catch (e) {
      state.loggedIn = false;
      $('loginLine').textContent = '尚未登入：請用 Cloudflare Access 登入後再使用。';
    }
    try {
      var r = await fetch('api/subs');
      if (r.status === 401) { state.subs = []; renderAll(); return; }
      var j = await r.json();
      state.subs = (j.subs || []).map(normSub);
    } catch (e) {
      state.subs = [];
    }
    renderAll();
  }

  /* ---- 分頁切換 ---- */
  function switchView(id) {
    document.querySelectorAll('section.view').forEach(function (s) { s.classList.remove('show'); });
    $(id).classList.add('show');
    document.querySelectorAll('nav.tabbar button').forEach(function (b) {
      b.classList.toggle('on', b.dataset.view === id);
    });
    if (id === 'view-form' && !state.editingId) resetForm();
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

  // 某筆在指定月份的繳費發生（日期＋金額，轉 TWD 前為原幣金額）
  function occurrencesInMonth(sub, y, m) {
    var r = monthRange(y, m), out = [];
    if (L.isInstallment(sub)) {
      var s = L.installmentSummary(sub);
      if (!s.done && s.nextDate >= r.start && s.nextDate <= r.end) {
        out.push({ date: s.nextDate, amount: L.dueAmount(sub) });
      }
      return out;
    }
    if (sub.type === 'credit_card' && sub.due_day) {
      var d = L.creditCardDueOnOrAfter(sub.due_day, r.start);
      if (d <= r.end) out.push({ date: d, amount: L.dueAmount(sub) });
      return out;
    }
    var n = 0, guard = 0;
    while (guard < 2000) {
      var d2 = L.billingAt(sub, n);
      if (d2 > r.end) break;
      if (d2 >= r.start) out.push({ date: d2, amount: Number(sub.amount || 0) });
      n++; guard++;
    }
    return out;
  }

  function sumOccurrences(subs, y, m, upTo) {
    var total = 0;
    subs.forEach(function (s) {
      occurrencesInMonth(s, y, m).forEach(function (o) {
        if (!upTo || o.date <= upTo) total += L.toTWD(o.amount, s.currency);
      });
    });
    return total;
  }

  /* ---- 首頁 ---- */
  function whenText(daysLeft) {
    if (daysLeft < 0) return { text: '逾期 ' + (-daysLeft) + ' 天', red: true };
    if (daysLeft === 0) return { text: '今天', red: true };
    if (daysLeft <= 3) return { text: daysLeft + ' 天後', red: true };
    return { text: daysLeft + ' 天後', red: false };
  }

  function dueRowHtml(x) {
    var s = x.sub;
    var w = whenText(x.daysLeft);
    var amt = L.dueAmount(s);
    var amtStr = s.currency === 'USD' ? 'US$' + amt : twd(amt);
    var meta = x.date + '・' + typeLabel(s.type);
    if (L.isInstallment(s)) meta += '・' + esc(L.installmentText(s));
    else if (s.type === 'credit_card' && s.min_payment) meta += '・最低應繳 ' + twd(s.min_payment) + '，只繳最低會生利息';
    var action = '';
    if (s.payment_mode === 'manual') {
      action = L.isPaidThisPeriod(s, L.todayStr())
        ? '<div class="r-action" style="color:var(--ok)">已繳</div>'
        : '<div class="r-action"><button class="text-btn" data-act="pay" data-id="' + s.id + '">去繳費</button></div>';
    } else {
      action = '<div class="r-action muted" style="font-weight:400">等扣款</div>';
    }
    return '<li class="row">' +
      '<div class="r-left"><div class="r-name">' + esc(s.name) + ' <span class="tag">· ' + esc(sourceLabel(s.source)) + '</span></div>' +
      '<div class="r-meta">' + meta + '</div></div>' +
      '<div class="r-right"><div class="r-amount' + (w.red ? ' red' : '') + '">' + amtStr + '</div>' +
      '<div class="r-when' + (w.red ? ' red' : '') + '">' + w.text + '</div>' + action + '</div></li>';
  }

  function renderHome() {
    var today = L.todayStr();
    $('todayLabel').textContent = today;
    var t = today.split('-');
    var y = +t[0], m = +t[1];
    var live = state.subs.filter(L.isLive);
    var monthTotal = sumOccurrences(live, y, m);
    var monthPaid = sumOccurrences(live, y, m, today);
    var monthDue = monthTotal - monthPaid;
    $('statTotal').textContent = twd(monthDue);
    $('statPaidLine').innerHTML = '本月總額 <b>' + twd(monthTotal) + '</b> · 已扣 <b>' + twd(monthPaid) + '</b>';
    // 第二批：今年預估總支出＝年繳取原價，其餘每月平均 ×12（見 logic.js annualTotal）；分期取剩餘總額
    $('statYearLine').innerHTML = '今年預估總支出 <b>' + twd(L.annualTotal(live)) + '</b> <span class="muted">（年繳取原價，其餘月平均 ×12）</span>';

    var due = L.getDue(state.subs, today);
    var banner = '';
    var parts = [];
    due.trialEnding.forEach(function (x) { parts.push(esc(x.sub.name) + ' 試用剩 ' + x.daysLeft + ' 天'); });
    due.overdue.forEach(function (x) { parts.push(esc(x.sub.name) + ' 逾期 ' + (-x.daysLeft) + ' 天'); });
    if (parts.length) {
      banner = '<span class="red">' + parts.join('；') + '</span>';
    } else if (state.subs.length) {
      banner = '近期沒有即將扣款的項目';
    }
    $('homeBanner').innerHTML = banner;

    var dl = $('dueList');
    if (!due.dueSoon.length) {
      dl.innerHTML = '<li class="empty">' +
        '<svg width="48" height="48" viewBox="0 0 48 48" fill="none" stroke="var(--muted)" stroke-width="1.5" stroke-linecap="round"><circle cx="24" cy="24" r="20"/><path d="M16 24l5 5 11-11"/></svg>' +
        '今天沒有要繳的</li>';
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
    var body = paid
      ? { is_paid: 1, paid_at: L.todayStr() }
      : { is_paid: 0, paid_at: null };
    await fetch('api/subs/' + id, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    await load();
  }

  /* ---- 清單 ---- */
  function nextDueSortKey(s, today) {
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
        (s.cycle === 'custom' ? '(' + s.cycle_days + '天)' : '') + '・' + statusLabel(s.status) + '</div>');
      lines.push('<div class="d-line"><span class="d-label">金額：</span>' + moneyOf(s) +
        (FLOATING_NAMES.indexOf(s.name) !== -1 ? '（上期金額，只當參考）' : '') + '</div>');
      if (nd) lines.push('<div class="d-line"><span class="d-label">下次繳費：</span>' + nd + '</div>');
      if (L.isInstallment(s)) {
        lines.push('<div class="d-line">' + esc(L.installmentText(s)) + '</div>');
        if (s.interest_rate !== null && s.interest_rate !== undefined && s.interest_rate !== '') {
          lines.push('<div class="d-line"><span class="d-label">年利率：</span>' + s.interest_rate + '%（' +
            (s.interest_included === 'with_interest' ? '每期含本金＋利息' : s.interest_included === 'principal_only' ? '每期只有本金' : '未註明') + '）</div>');
        }
      }
      if (s.type === 'credit_card') {
        var cc = [];
        if (s.statement_day) cc.push('結帳日 ' + s.statement_day + ' 日');
        if (s.due_day) cc.push('繳款截止日 ' + s.due_day + ' 日');
        if (s.card_last4) cc.push('末四碼 ' + esc(s.card_last4));
        if (s.auto_pay) cc.push('已設自動扣繳');
        if (cc.length) lines.push('<div class="d-line">' + cc.join('・') + '</div>');
        if (s.min_payment) lines.push('<div class="d-line"><span class="d-label">最低應繳：</span>' + twd(s.min_payment) + ' <span class="red">只繳最低會生利息</span></div>');
      }
      if (s.category) lines.push('<div class="d-line"><span class="d-label">分類：</span>' + esc(s.category) + '</div>');
      if (s.pay_method) lines.push('<div class="d-line"><span class="d-label">付款方式：</span>' + esc(s.pay_method) + '</div>');
      if (s.note) lines.push('<div class="d-line"><span class="d-label">備註：</span>' + esc(s.note) + '</div>');
      var link = officialLink(s);
      if (link) {
        lines.push('<div class="d-line"><a href="' + link.url + '" target="_blank" rel="noopener">去官網查</a> <span class="small">（' + esc(link.label) + '，開新分頁對金額、日期）</span></div>');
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
      var w = nd ? whenText(d) : { text: '已取消', red: false };
      var amt = L.dueAmount(s);
      var amtStr = s.currency === 'USD' ? 'US$' + amt : twd(amt);
      var isPaid = L.isPaidThisPeriod(s, today);
      return '<details class="row-detail" id="row-' + s.id + '">' +
        '<summary><div class="r-left"><div class="r-name">' + esc(s.name) +
        ' <span class="tag">· ' + esc(sourceLabel(s.source)) + '</span></div>' +
        '<div class="r-meta">' + typeLabel(s.type) + '・' + cycleLabel(s.cycle) +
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

    $('subList').innerHTML = live.length
      ? live.map(rowDetail).join('')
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

  /* ---- 表單 ---- */
  function setType(t) {
    state.type = t;
    $('f_type').value = t;
    document.querySelectorAll('#typeSeg button').forEach(function (b) {
      b.classList.toggle('on', b.dataset.type === t);
    });
    $('ccSection').style.display = t === 'credit_card' ? 'block' : 'none';
    var isTax = t === 'tax';
    $('taxSection').style.display = isTax ? 'block' : 'none';
    $('taxHint').style.display = isTax ? 'block' : 'none';
    $('firstBillingLabel').textContent = isTax ? '最後繳款日 *' : '首次扣款日 *';
    if (isTax) {
      $('f_payment_mode').value = 'manual';
      $('f_cycle').value = 'yearly';
    }
    updateAmountHint();
  }
  document.querySelectorAll('#typeSeg button').forEach(function (b) {
    b.addEventListener('click', function () { setType(b.dataset.type); });
  });

  function updateAmountHint() {
    var name = $('f_name').value.trim();
    var floating = FLOATING_NAMES.indexOf(name) !== -1;
    $('amountLabel').textContent = floating ? '上期金額 *' : '金額 *';
    var hint = $('amountHint');
    if (floating) {
      hint.style.display = 'block';
      hint.textContent = '金額每期會變，這裡填上期金額，只當參考，不要當成每月固定金額。提醒只講繳費期間快到了，叫你去看帳單。';
    } else {
      hint.style.display = 'none';
      hint.textContent = '';
    }
  }
  $('f_name').addEventListener('input', updateAmountHint);
  $('f_min_payment').addEventListener('input', function () {
    $('minPayWarn').style.display = ($('f_min_payment').value && +$('f_min_payment').value > 0) ? 'block' : 'none';
  });
  $('f_installment').addEventListener('change', function () {
    $('instSection').style.display = $('f_installment').checked ? 'block' : 'none';
    autoInstallmentAmount();
  });
  ['f_total_amount', 'f_total_installments'].forEach(function (id) {
    $(id).addEventListener('input', autoInstallmentAmount);
  });
  function autoInstallmentAmount() {
    var total = +$('f_total_amount').value || 0;
    var n = parseInt($('f_total_installments').value, 10) || 0;
    if (total > 0 && n > 0 && !$('f_installment_amount').value) {
      $('f_installment_amount').value = Math.floor(total / n);
    }
  }

  function resetForm() {
    state.editingId = null;
    $('formTitle').textContent = '新增';
    ['f_id', 'f_name', 'f_amount', 'f_pay_method', 'f_note', 'f_tax_amount', 'f_min_payment', 'f_card_last4', 'f_total_amount', 'f_installment_amount', 'f_interest_rate'].forEach(function (id) { $(id).value = ''; });
    $('f_currency').value = 'TWD';
    $('f_cycle').value = 'monthly';
    $('f_cycle_days').value = 30;
    $('f_first_billing').value = L.todayStr();
    $('f_status').value = 'active';
    $('f_trial_end').value = '';
    $('f_category').value = '';
    $('f_payment_mode').value = 'auto';
    $('f_tax_year').value = new Date().getFullYear();
    $('f_statement_day').value = '';
    $('f_due_day').value = '';
    $('f_auto_pay').checked = false;
    $('f_installment').checked = false;
    $('f_total_installments').value = '';
    $('f_first_installment_date').value = '';
    $('f_interest_included').value = '';
    $('minPayWarn').style.display = 'none';
    $('instSection').style.display = 'none';
    setType('subscription');
    toggleFormParts();
  }

  function toggleFormParts() {
    $('cycleDaysWrap').style.display = $('f_cycle').value === 'custom' ? 'block' : 'none';
    $('trialEndWrap').style.display = $('f_status').value === 'trial' ? 'block' : 'none';
  }
  $('f_cycle').addEventListener('change', toggleFormParts);
  $('f_status').addEventListener('change', toggleFormParts);

  var PRESET_CATS = ['影音', '音樂', '遊戲', '雲端', '工具', '購物會員', '健身', '教育', '住', '其他'];
  $('presetChips').innerHTML = PRESET_CATS.map(function (cat) {
    var items = PRESETS.map(function (p, i) { return { p: p, i: i }; })
      .filter(function (x) { return (x.p.category || '其他') === cat; });
    if (!items.length) return '';
    return '<div class="preset-group"><p class="preset-cat">' + cat + '</p><div class="chips">' +
      items.map(function (x) {
        return '<button type="button" data-preset="' + x.i + '">' + esc(x.p.name) +
          (x.p.amount ? ' ' + x.p.amount : ' 金額自填') + '</button>';
      }).join('') + '</div></div>';
  }).join('');
  document.querySelectorAll('#presetChips [data-preset]').forEach(function (b) {
    b.addEventListener('click', function () {
      var p = PRESETS[+b.dataset.preset];
      setType(p.type || 'subscription');
      $('f_name').value = p.name;
      $('f_amount').value = p.amount || '';
      $('f_currency').value = p.currency || 'TWD';
      $('f_cycle').value = p.cycle || 'monthly';
      $('f_category').value = p.category || '';
      $('f_payment_mode').value = p.payment_mode || 'auto';
      if (!$('f_first_billing').value) $('f_first_billing').value = L.todayStr();
      updateAmountHint();
      if (!p.amount) {
        var hint = $('amountHint');
        hint.style.display = 'block';
        hint.textContent = '此服務價格未核實，請照你的帳單填金額，不要用別人的價格表硬套。';
      }
      toggleFormParts();
    });
  });

  function openEdit(id) {
    var s = state.subs.find(function (x) { return x.id === id; });
    if (!s) return;
    state.editingId = id;
    $('formTitle').textContent = '編輯';
    $('f_id').value = s.id;
    setType(s.type || 'subscription');
    $('f_name').value = s.name || '';
    $('f_amount').value = s.amount || 0;
    $('f_currency').value = s.currency || 'TWD';
    $('f_cycle').value = s.cycle || 'monthly';
    $('f_cycle_days').value = s.cycle_days || 30;
    $('f_first_billing').value = s.first_billing || L.todayStr();
    $('f_status').value = ['trial', 'active', 'paused'].includes(s.status) ? s.status : 'active';
    $('f_trial_end').value = s.trial_end || '';
    $('f_category').value = s.category || '';
    $('f_payment_mode').value = s.payment_mode || 'auto';
    $('f_pay_method').value = s.pay_method || '';
    $('f_note').value = s.note || '';
    if (s.type === 'tax') {
      $('f_tax_year').value = s.first_billing ? +s.first_billing.slice(0, 4) : new Date().getFullYear();
      $('f_tax_amount').value = s.amount || 0;
    }
    if (s.type === 'credit_card') {
      $('f_statement_day').value = s.statement_day || '';
      $('f_due_day').value = s.due_day || '';
      $('f_min_payment').value = (s.min_payment === null || s.min_payment === undefined) ? '' : s.min_payment;
      $('f_auto_pay').checked = !!s.auto_pay;
      $('f_card_last4').value = s.card_last4 || '';
      if (L.isInstallment(s)) {
        $('f_installment').checked = true;
        $('instSection').style.display = 'block';
        $('f_total_amount').value = s.total_amount || '';
        $('f_total_installments').value = s.total_installments || '';
        $('f_installment_amount').value = s.installment_amount || '';
        $('f_first_installment_date').value = s.first_installment_date || '';
        $('f_interest_rate').value = (s.interest_rate === null || s.interest_rate === undefined) ? '' : s.interest_rate;
        $('f_interest_included').value = s.interest_included || '';
      }
      if (s.min_payment) $('minPayWarn').style.display = 'block';
    }
    updateAmountHint();
    toggleFormParts();
    switchView('view-form');
  }

  $('formSave').addEventListener('click', async function () {
    var type = $('f_type').value;
    var isTax = type === 'tax';
    var isCard = type === 'credit_card';
    var body = {
      name: $('f_name').value.trim(),
      type: type,
      payment_mode: $('f_payment_mode').value,
      currency: $('f_currency').value,
      cycle: isTax ? 'yearly' : $('f_cycle').value,
      cycle_days: parseInt($('f_cycle_days').value, 10) || 30,
      first_billing: $('f_first_billing').value,
      status: $('f_status').value,
      trial_end: $('f_trial_end').value || null,
      category: $('f_category').value,
      pay_method: $('f_pay_method').value.trim(),
      note: $('f_note').value.trim()
    };
    if (isTax) {
      body.amount = parseFloat($('f_tax_amount').value) || 0;
      body.category = '稅費';
    } else {
      body.amount = parseFloat($('f_amount').value) || 0;
    }
    if (isCard) {
      body.statement_day = parseInt($('f_statement_day').value, 10) || null;
      body.due_day = parseInt($('f_due_day').value, 10) || null;
      body.min_payment = $('f_min_payment').value === '' ? null : parseFloat($('f_min_payment').value);
      body.auto_pay = $('f_auto_pay').checked ? 1 : 0;
      body.card_last4 = $('f_card_last4').value.trim();
      if ($('f_installment').checked) {
        body.total_amount = parseFloat($('f_total_amount').value) || null;
        body.total_installments = parseInt($('f_total_installments').value, 10) || null;
        body.installment_amount = $('f_installment_amount').value === '' ? null : parseFloat($('f_installment_amount').value);
        body.first_installment_date = $('f_first_installment_date').value || null;
        body.interest_rate = $('f_interest_rate').value === '' ? null : parseFloat($('f_interest_rate').value);
        body.interest_included = $('f_interest_included').value || '';
        body.paid_installments = 0;
      }
    }
    if (!body.name) { alert('請填寫名稱'); return; }
    if (isTax && !body.amount) { alert('請填稅單金額'); return; }
    if (!isTax && !/^\d{4}-\d{2}-\d{2}$/.test(body.first_billing) && !isCard) { alert('請選擇首次扣款日'); return; }
    if (isTax && !/^\d{4}-\d{2}-\d{2}$/.test(body.first_billing)) { alert('請填最後繳款日'); return; }
    if (isCard && !body.due_day) { alert('信用卡請填每月幾日繳款截止'); return; }
    if (isCard && $('f_installment').checked) {
      if (!body.total_amount || !body.total_installments || !body.first_installment_date) {
        alert('分期請填總金額、總期數、第一期日'); return;
      }
    }
    var url = 'api/subs' + (state.editingId ? '/' + state.editingId : '');
    var method = state.editingId ? 'PUT' : 'POST';
    var r = await fetch(url, { method: method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    var j = await r.json();
    if (!j.ok) { alert('儲存失敗：' + (j.error || '未知錯誤')); return; }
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
      occurrencesInMonth(s, y, m).forEach(function (o) {
        (byDay[o.date] = byDay[o.date] || []).push({ name: s.name, manual: s.payment_mode === 'manual' });
      });
      if (s.status === 'trial' && s.trial_end && s.trial_end >= r.start && s.trial_end <= r.end) {
        (byDay[s.trial_end] = byDay[s.trial_end] || []).push({ name: s.name + '(試用到期)', manual: false });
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
      html += '<div class="day' + (isToday ? ' today' : '') + '"><span class="num">' + day + '</span>' +
        items.map(function (it) { return '<div class="dot' + (it.manual ? ' manual' : '') + '" title="' + esc(it.name) + '"></div>'; }).join('') +
        '</div>';
    }
    $('calGrid').innerHTML = html;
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
    $('statNextMonth').textContent = twd(sumOccurrences(live, ny, nm));

    var cats = {};
    live.forEach(function (s) {
      var c = s.category || '未分類';
      cats[c] = (cats[c] || 0) + L.toTWD(L.monthlyAvg(s), s.currency);
    });
    var entries = Object.keys(cats).map(function (k) { return [k, cats[k]]; })
      .sort(function (a, b) { return b[1] - a[1]; });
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

    // 第二批：年度 breakdown（各分類年總額；加總＝年度總計，與首頁今年預估總支出同一算法）
    var yearCats = L.annualByCategory(live);
    var yearEntries = Object.keys(yearCats).map(function (k) { return [k, yearCats[k]]; })
      .sort(function (a, b) { return b[1] - a[1]; });
    var yearTotal = L.annualTotal(live);
    $('statYearTotal').textContent = twd(yearTotal);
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
      '<div class="foot-note">小提醒：台灣數發部已修法，業者不得預設自動續約扣款，取消流程應與訂閱同等便利（易進易出）。若遇到惡意挽留，可向消保處申訴。</div>';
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
    await fetch('api/gmail/disconnect', { method: 'POST' });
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
        '<div class="cmeta">' + moneyOf(c) + '・' + cycleLabel(c.cycle) + '・首次扣款 ' + esc(c.first_billing || '') +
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
        (j.dupCount ? '（同月重複 ' + j.dupCount + ' 封已合併）' : '') + '。';
      renderCandidates(j.candidates || []);
      var up = $('unparsedCard');
      if (j.unparsed && j.unparsed.length) {
        up.style.display = 'block';
        $('unparsedList').innerHTML = j.unparsed.map(function (u) {
          return '<div style="padding:4px 0">・' + esc(u.subject || '(無主旨)') + '（' + esc(u.date || '') + '）</div>';
        }).join('');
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
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  // 匯出 CSV：欄位 名稱、類型、金額、幣別、週期、下次扣款日、狀態、來源；
  // 前端直接從已載入的清單產生檔案下載，不經後端；BOM 讓 Excel 直接認繁中
  function exportCSV() {
    var today = L.todayStr();
    var head = ['名稱', '類型', '金額', '幣別', '週期', '下次扣款日', '狀態', '來源'];
    var lines = [head.map(csvCell).join(',')];
    state.subs.forEach(function (s) {
      var nd = L.nextDueDate(s, today) || '';
      lines.push([s.name, typeLabel(s.type), s.amount, s.currency, cycleLabel(s.cycle), nd, statusLabel(s.status), sourceLabel(s.source)].map(csvCell).join(','));
    });
    downloadFile('subscriptions.csv', '\uFEFF' + lines.join('\r\n'), 'text/csv;charset=utf-8');
  }

  function exportJSON() {
    var today = L.todayStr();
    var rows = state.subs.map(function (s) {
      return {
        name: s.name, type: s.type, amount: s.amount, currency: s.currency,
        cycle: s.cycle, nextDue: L.nextDueDate(s, today) || null,
        status: s.status, source: s.source || 'manual'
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
      out.textContent = '權杖已存到這支手機（只顯示一次）：' + j.token + ' — 請再按一次「訂閱行事曆」，連結會自動帶上權杖。';
      refreshFeedTokenStatus();
    } catch (e) {
      out.textContent = '建立失敗，請稍後再試。';
    }
  });

  $('feedTokenRevokeBtn').addEventListener('click', async function () {
    if (!confirm('確定要撤銷行事曆訂閱權杖嗎？已訂閱的行事曆會抓不到資料。')) return;
    try {
      await fetch('api/account/feed-token', { method: 'DELETE' });
      try { localStorage.removeItem('feedToken'); } catch (e) { /* ignore */ }
      $('feedTokenOut').textContent = '權杖已撤銷。';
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
      var j = await r.json();
      if (!j.ok) { alert('刪除失敗：' + (j.error || '未知錯誤')); return; }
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
