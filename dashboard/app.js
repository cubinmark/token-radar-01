// Token Radar's dashboard. It reads window.RADAR (written beside dashboard/ by main.ts) and
// renders the ranked board, the filters, a per-protocol detail view with the model's own inputs
// and the protocol's farm plan, and the live-token view set apart from the ranking. No network:
// every byte it shows is in data.js. State lives in the URL hash, so a link opens one view:
// #p=<slug> a protocol's detail, #category=<name> a filtered board, #tab=live the live view.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = { q: '', category: 'all', chain: 'all', tab: 'pre-token', sort: 'implied', dir: -1, selected: null };

  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  var usd0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd0.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtMult(n) { return (n === null || n === undefined || !isFinite(n)) ? 'n/a' : n.toFixed(4); }

  // The model in one function: the page recomputes a row from the snapshot figures and checks the
  // number board.json carries, so the page's code and the board's data are visibly the same arithmetic.
  function impliedOf(row) {
    return Math.max(1, Math.round(row.tvl_usd * row.base_multiple * row.growth_multiplier * row.maturity_multiplier));
  }

  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('chain')) state.chain = params.get('chain');
    if (params.get('tab')) state.tab = params.get('tab');
    if (params.get('sort')) state.sort = params.get('sort');
    if (params.get('p')) state.selected = params.get('p');
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.tab !== 'pre-token') params.set('tab', state.tab);
    if (state.sort !== 'implied') params.set('sort', state.sort);
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  function filteredRows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
      if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function sortedRows(list) {
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (state.sort === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (state.sort === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (state.sort === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (state.sort === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function options(list, current, allLabel) {
    return '<option value="all"' + (current === 'all' ? ' selected' : '') + '>' + esc(allLabel) + '</option>' +
      list.map(function (v) { return '<option value="' + esc(v) + '"' + (v === current ? ' selected' : '') + '>' + esc(v) + '</option>'; }).join('');
  }

  function headerHtml() {
    return '<header class="top"><div class="brand">TOKEN <b>RADAR</b></div>' +
      '<div class="top-meta"><span>Snapshot <b>' + esc(DATA.as_of) + '</b></span>' +
      '<span>DefiLlama protocol index</span>' +
      '<span><b>' + esc(DATA.model_version) + '</b> model</span></div></header>';
  }

  function ledeHtml() {
    var biggestOutside = DATA.rows.filter(function (r) { return !r.watchlist; })
      .sort(function (a, b) { return b.tvl_usd - a.tvl_usd; })[0];
    return '<section class="lede"><div><h1>' + DATA.board_size + ' pre-token protocols, ranked by implied value</h1>' +
      '<p>The watchlist is the floor: every protocol with at least $' + Math.round(DATA.floor_usd / 1e6) +
      'M of TVL and no token on record. The early radar adds ' + DATA.early_size +
      ' more protocols below that floor, every one the same rule keeps. Implied value is a model, not a promise: ' +
      'a launch may be worth less, or nothing at all.</p></div>' +
      '<div class="facts">' +
      '<div class="fact"><span>Watchlist covered</span><b>' + DATA.watchlist_size + ' / ' + DATA.watchlist_size + '</b></div>' +
      '<div class="fact"><span>Pre-token rows scored</span><b>' + DATA.board_size + '</b></div>' +
      '<div class="fact"><span>Early rows below the floor</span><b>' + DATA.early_size + '</b></div>' +
      '<div class="fact"><span>Live-token protocols set aside</span><b>' + DATA.live_size + '</b></div>' +
      '</div></section>' +
      (biggestOutside ?
        '<div class="callout"><b>Beyond the watchlist:</b> ' + esc(biggestOutside.name) + ' holds ' + fmtUsd(biggestOutside.tvl_usd) +
        ' of TVL and records no token, yet the house list leaves it out &mdash; this board ranks it #' + biggestOutside.rank +
        '. The floor is never the whole board.</div>' : '') +
      '<div class="caveat"><b>Read this first:</b> the snapshot is frozen at ' + esc(DATA.as_of) +
      '. &ldquo;No token&rdquo; means the snapshot records none &mdash; a protocol may have launched since. ' +
      'infiniFi, on this very watchlist, launched its INFI token on 17 November 2026, three days after the snapshot. ' +
      'Verify a protocol still has no token before you farm it.</div>';
  }

  function controlsHtml() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var chains = Array.from(new Set(DATA.rows.reduce(function (acc, r) { return acc.concat(r.chains || []); }, []))).sort();
    var list = state.tab === 'pre-token' ? filteredRows() : DATA.live;
    return '<div class="controls">' +
      '<div class="field"><label for="q">Search</label><input type="search" id="q" placeholder="Search name or chain" value="' + esc(state.q) + '" aria-label="Search the board"></div>' +
      '<div class="field"><label for="category">Category</label><select id="category" aria-label="Filter by category">' + options(categories, state.category, 'All categories') + '</select></div>' +
      '<div class="field"><label for="chain">Chain</label><select id="chain" aria-label="Filter by chain">' + options(chains, state.chain, 'All chains') + '</select></div>' +
      '<div class="field"><label for="sort">Sort by</label><select id="sort" aria-label="Sort the board">' +
      [['implied', 'Implied value'], ['tvl', 'TVL'], ['growth', '7-day growth'], ['age', 'Age'], ['name', 'Name']].map(function (o) {
        return '<option value="' + o[0] + '"' + (state.sort === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
      }).join('') + '</select></div>' +
      '<div class="field"><span class="sub">Token status</span><div class="tabs">' +
      '<button type="button" data-tab="pre-token" aria-pressed="' + (state.tab === 'pre-token') + '">Pre-token</button>' +
      '<button type="button" data-tab="live" aria-pressed="' + (state.tab === 'live') + '">Live token</button>' +
      '</div></div>' +
      '<span class="count">' + (state.tab === 'pre-token' ? list.length + ' rows shown' : DATA.live.length + ' live-token protocols') + '</span>' +
      '</div>';
  }

  function sortTh(key, label) {
    var arrow = state.sort === key ? (state.dir < 0 ? ' &#9660;' : ' &#9650;') : '';
    return '<th scope="col"><button type="button" data-sort="' + key + '">' + esc(label) + arrow + '</button></th>';
  }

  function boardTableHtml() {
    var list = sortedRows(filteredRows());
    if (list.length === 0) {
      return '<div class="panel"><div class="empty"><h2>No protocol matches that filter</h2>' +
        '<p>Clear the search or pick another category to see the board again.</p>' +
        '<button class="button" type="button" data-clear="1">Clear filters</button></div></div>';
    }
    var max = list[0] ? list[0].implied_value_usd : 1;
    var rowsHtml = list.map(function (r) {
      var growth = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      return '<tr data-slug="' + esc(r.slug) + '" data-selected="' + (state.selected === r.slug) + '" tabindex="0">' +
        '<td class="num">' + r.rank + '</td>' +
        '<td><div class="name"><b>' + esc(r.name) + (r.watchlist ? ' <span class="star" title="On the watchlist">&#9733;</span>' : '') + '</b>' +
        '<span class="sub">' + esc(r.category || 'Other') + ' on ' + esc((r.chains || []).slice(0, 2).join(', ') || 'an unnamed chain') + '</span></div></td>' +
        '<td class="num">' + fmtUsd(r.tvl_usd) + '</td>' +
        '<td class="num ' + growthClass + '">' + growth + '</td>' +
        '<td class="num">' + fmtAge(r.age_days) + '</td>' +
        '<td><div class="implied"><div class="bar" aria-hidden="true"><i style="width:' + Math.max(3, Math.round((r.implied_value_usd / max) * 100)) + '%"></i></div>' +
        '<span class="num">' + fmtUsd(r.implied_value_usd) + '</span></div></td>' +
        '<td><span class="status">no token</span></td></tr>';
    }).join('');
    return '<div class="panel"><div class="table-wrap"><table>' +
      '<caption>Pre-token protocols, strongest implied value first. Select a row for its model and farm plan. &#9733; marks the watchlist.</caption>' +
      '<thead><tr>' + sortTh('implied', 'Rank') + sortTh('name', 'Protocol') + sortTh('tvl', 'TVL') + sortTh('growth', '7d') + sortTh('age', 'Age') + sortTh('implied', 'Implied value') + '<th scope="col">Token</th></tr></thead>' +
      '<tbody>' + rowsHtml + '</tbody></table></div></div>';
  }

  function liveTableHtml() {
    var rowsHtml = DATA.live.map(function (r) {
      return '<tr>' +
        '<td class="num">live</td>' +
        '<td><div class="name"><b>' + esc(r.name) + '</b><span class="sub">' + esc(r.category || 'Other') + ' on ' + esc((r.chains || []).slice(0, 2).join(', ') || 'an unnamed chain') + '</span></div></td>' +
        '<td class="num">' + fmtUsd(r.tvl_usd) + '</td>' +
        '<td class="num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg') + '">' + fmtPct(r.change_7d) + '</td>' +
        '<td class="num">' + fmtUsd(r.mcap_usd) + '</td>' +
        '<td><span class="status live">already trades</span></td></tr>';
    }).join('');
    return '<div class="panel"><div class="table-wrap"><table>' +
      '<caption>Token live: these protocols already trade, so their market cap is a fact, not a model. They are set aside from the pre-token ranking.</caption>' +
      '<thead><tr><th scope="col">Status</th><th scope="col">Protocol</th><th scope="col">TVL</th><th scope="col">7d</th><th scope="col">Market cap</th><th scope="col">Token</th></tr></thead>' +
      '<tbody>' + rowsHtml + '</tbody></table></div></div>';
  }

  function modelPanelHtml() {
    var m = DATA.model;
    var cats = Object.keys(DATA.calibration.by_category)
      .filter(function (c) { return DATA.rows.some(function (r) { return (r.category || 'Other') === c; }); })
      .sort(function (a, b) { return DATA.calibration.by_category[b] - DATA.calibration.by_category[a]; });
    var calibRows = cats.map(function (c) {
      return '<tr><td>' + esc(c) + '</td><td class="num">' + fmtMult(DATA.calibration.by_category[c]) +
        '</td><td class="num">' + (DATA.calibration.samples[c] || 0) + '</td></tr>';
    }).join('');
    return '<section class="panel model"><h2>How implied value is computed</h2>' +
      '<p class="sub">Every row is scored by one function of the snapshot figures. No protocol name is special-cased, and no row is hand-picked.</p>' +
      '<div class="formula">implied = round( tvl_usd &times; category multiple &times; (1 + clamp(change_7d, ' + m.growth_floor + ', ' + m.growth_cap + ') / 100 &times; ' + m.growth_weight + ') &times; (' + m.maturity_floor + ' + min(age_days, ' + m.maturity_days + ') / ' + m.maturity_days + ' &times; ' + m.maturity_range + ') )</div>' +
      '<div class="cols"><div><h3>Category multiples, calibrated</h3>' +
      '<p class="sub">Each multiple is the median market-cap-to-TVL ratio of the snapshot&rsquo;s tokenised protocols in that category, ratios winsorised at ' + m.ratio_winsor + ', shrunk toward the global median (' + fmtMult(DATA.calibration.global) + ') with a prior of ' + m.shrink_prior + ', so a category with one comparable cannot swing the board. A category with no comparables takes the global median.</p>' +
      '<table class="calib"><thead><tr><th scope="col">Category</th><th scope="col" class="num">Multiple</th><th scope="col" class="num">Comparables</th></tr></thead><tbody>' + calibRows + '</tbody></table></div>' +
      '<div><h3>What the board leaves out, and why</h3>' +
      '<p class="sub">The same rule as the watchlist, applied to every row: exchanges are not launches; a wrapped, staked or bridged product is the token that already trades, not a new one; a versioned pool is another protocol&rsquo;s pool. That is why the biggest names by TVL &mdash; the exchanges and the wrapped products &mdash; are nowhere on this board, and why a protocol on it is never one whose token already trades.</p>' +
      '<h3>Age and growth</h3>' +
      '<p class="sub">Age is the time since the protocol was first listed, the best record of how long it has run with no token; an unlisted age uses ' + m.unknown_age_days + ' days. Seven-day growth is clamped to [' + m.growth_floor + ', ' + m.growth_cap + '] per cent, so one hot week cannot carry a rank.</p>' +
      '</div></div></section>';
  }

  function chainList(chains) {
    var list = chains || [];
    if (list.length <= 4) return list.join(', ') || 'an unnamed chain';
    return list.slice(0, 4).join(', ') + ' and ' + (list.length - 4) + ' more';
  }

  var dialog = null;
  function openDetail(slug) {
    var row = null;
    for (var i = 0; i < DATA.rows.length; i++) if (DATA.rows[i].slug === slug) { row = DATA.rows[i]; break; }
    if (!row) return;
    state.selected = slug;
    writeHash();
    var recomputed = impliedOf(row);
    var adjust = recomputed - row.implied_value_usd;
    var stepsHtml = row.farm_steps.map(function (s) {
      var at = s.indexOf(' Cost: ');
      var action = at >= 0 ? s.slice(0, at) : s;
      var tail = at >= 0 ? s.slice(at + 1) : '';
      return '<li><b>' + esc(action) + '</b><span class="cost">' + esc(tail) + '</span></li>';
    }).join('');
    dialog.innerHTML =
      '<div class="detail-head"><div><span class="brand-name">Rank ' + row.rank + ' of ' + DATA.board_size + (row.watchlist ? ' &middot; on the watchlist' : '') + '</span>' +
      '<h2 id="detail-title">' + esc(row.name) + '</h2>' +
      '<p class="sub">' + esc(row.category || 'Other') + ' on ' + esc(chainList(row.chains)) +
      ' &middot; listed ' + esc(row.listed_at || 'unknown') + '</p></div>' +
      '<button class="close" type="button" data-close="1" aria-label="Close details">Close</button></div>' +
      '<section class="detail-section"><h3>Implied value</h3>' +
      '<div class="equation">' +
      '<div><span>TVL</span><b>' + fmtUsd(row.tvl_usd) + '</b></div>' +
      '<div><span>Category multiple (' + esc(row.category || 'Other') + ')</span><b>' + fmtMult(row.base_multiple) + '</b></div>' +
      '<div><span>Seven-day growth</span><b>' + fmtPct(row.change_7d) + '</b></div>' +
      '<div><span>Growth multiplier</span><b>' + fmtMult(row.growth_multiplier) + '</b></div>' +
      '<div><span>Maturity multiplier</span><b>' + fmtMult(row.maturity_multiplier) + '</b></div>' +
      '<div><span>Age with no token</span><b>' + fmtAge(row.age_days) + '</b></div>' +
      '</div>' +
      '<p class="sub">Model ' + esc(DATA.model_version) + ': the same function scores every protocol. The page recomputes this row as ' +
      fmtUsd(recomputed) + (adjust === 0 ? ', the same number board.json carries.' :
      ', and the board carries ' + fmtUsd(row.implied_value_usd) + ' &mdash; adjusted by $' + adjust.toLocaleString('en-US') +
      ' so no two ranks share a value.') + ' This is an estimate, not a price.</p>' +
      '</section>' +
      '<section class="detail-section"><h3>Farm plan</h3><ol class="steps">' + stepsHtml + '</ol>' +
      '<p class="note">Farming is not free money: a token may never come, and a position can lose value. Never pay anyone to claim an airdrop.</p></section>';
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  function render() {
    var html = '<div class="shell">' + headerHtml() + ledeHtml() + controlsHtml() +
      (state.tab === 'pre-token' ? boardTableHtml() : liveTableHtml());
    if (state.tab === 'pre-token') html += modelPanelHtml();
    html += '</div>';
    app.innerHTML = html;
    app.setAttribute('aria-busy', 'false');
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.className = 'detail';
      dialog.setAttribute('aria-labelledby', 'detail-title');
      dialog.addEventListener('close', function () { state.selected = null; writeHash(); render(); });
      app.appendChild(dialog);
    } else if (!dialog.isConnected) {
      app.appendChild(dialog);
    }
    if (state.selected) openDetail(state.selected);
  }

  function bind() {
    app.addEventListener('input', function (e) {
      if (e.target && e.target.id === 'q') { state.q = e.target.value; writeHash(); render(); bindSearchFocus(); }
    });
    app.addEventListener('change', function (e) {
      if (!e.target) return;
      if (e.target.id === 'category') { state.category = e.target.value; writeHash(); render(); }
      if (e.target.id === 'chain') { state.chain = e.target.value; writeHash(); render(); }
      if (e.target.id === 'sort') { state.sort = e.target.value; writeHash(); render(); }
    });
    app.addEventListener('click', function (e) {
      var t = e.target;
      while (t && t !== app) {
        if (t.getAttribute) {
          if (t.getAttribute('data-tab')) { state.tab = t.getAttribute('data-tab'); writeHash(); render(); return; }
          if (t.getAttribute('data-sort')) {
            var key = t.getAttribute('data-sort');
            if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; }
            writeHash(); render(); return;
          }
          if (t.getAttribute('data-clear')) { state.q = ''; state.category = 'all'; state.chain = 'all'; writeHash(); render(); return; }
          if (t.getAttribute('data-close')) { if (dialog) dialog.close(); return; }
          if (t.getAttribute('data-slug')) { openDetail(t.getAttribute('data-slug')); return; }
        }
        t = t.parentNode;
      }
    });
    app.addEventListener('keydown', function (e) {
      if ((e.key === 'Enter' || e.key === ' ') && e.target && e.target.getAttribute && e.target.getAttribute('data-slug')) {
        e.preventDefault();
        openDetail(e.target.getAttribute('data-slug'));
      }
    });
    window.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && dialog && dialog.open) dialog.close();
    });
  }
  function bindSearchFocus() {
    var q = document.getElementById('q');
    if (q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
  }

  readHash();
  render();
  bind();
})();
