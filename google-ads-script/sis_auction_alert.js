/*
 * SIS & Auction Alert — Google Ads Script (built file, do not edit by hand).
 * Paste into Google Ads → Tools → Bulk actions → Scripts, set WEBHOOK_URL in CONFIG, schedule daily.
 * Source: src/settings.js + src/bot.js + src/ads_script_main.js
 */

/*
 * SIS & Auction Alert Bot — settings.
 * Every threshold, label, emoji and hint lives here. Change values here only.
 * Percentages are in percentage points (45 = 45%).
 */
(function (root) {
  const SETTINGS = {
    title: 'SIS & Auction Alert',
    titleEmoji: '🔭',

    // Traffic-light levels. "missing" counts like a yellow in the verdict.
    level: { good: '🟢', watch: '🟡', act: '🔴', missing: '⚪' },

    // Budget pace = spend ÷ budget. Deviation in % from 100.
    pace: {
      onPaceBand: 10,   // within ±10% (inclusive) → On Pace
      watchBand: 25,    // 10–25% off (inclusive) → Running Hot / Running Cold
      labels: {
        onPace: 'On Pace',
        hot: 'Running Hot',
        cold: 'Running Cold',
        overheating: 'Overheating',
        stalled: 'Stalled',
        missing: 'No Budget',
      },
    },

    // Search Top IS: higher is better.
    topIs: { good: 50, act: 20, labels: { good: 'Top Spot', watch: 'In the Race', act: 'Buried', missing: 'No Signal' } },
    // Lost IS (rank): lower is better.
    lostRank: { good: 20, act: 50, labels: { good: 'Rank Solid', watch: 'Rank Slipping', act: 'Outranked', missing: 'No Signal' } },
    // Lost IS (budget): lower is better.
    lostBudget: { good: 10, act: 30, labels: { good: 'Fully Funded', watch: 'Budget Squeeze', act: 'Budget Capped', missing: 'No Signal' } },

    verdicts: {
      losing:  { emoji: '🚨', name: 'Losing the Auction',  header: 'LOSING THE AUCTION',  short: 'losing' },
      holding: { emoji: '⚔️', name: 'Holding Ground',      header: 'HOLDING GROUND',      short: 'holding' },
      winning: { emoji: '🥇', name: 'Winning the Auction', header: 'WINNING THE AUCTION', short: 'winning' },
    },

    // One-line "what to look at" hints, keyed by problem type.
    hints: {
      rank: 'Rank is the problem: check bids, ad relevance and landing page.',
      budget: 'Budget is the limit: raise the budget or move money from weaker campaigns.',
      rankAndBudget: 'Losing on rank and budget: fix bids and relevance first, then add budget.',
      hot: 'Spend ran past budget: check the daily cap and whether the extra spend is paying off.',
      cold: 'Spend is lagging: check delivery limits (bids, targeting, ad approvals, schedule).',
      missing: 'Some numbers are missing: open the campaign report and confirm the data.',
    },
    hintEmoji: '👉',

    // Day-over-day arrows: compare yesterday to the average of the 7 days before it.
    arrows: {
      lookbackDays: 7, minMovePoints: 5, up: '▲', down: '▼',
      legend: '▲▼ = change in points vs the 7-day average',
    },

    // Campaign filter (case-insensitive name words). Empty = no filter.
    filter: { include: [], exclude: [] },
    // Only these sub-channels count as Search campaigns.
    searchSubChannels: ['Google Brand', 'Google Generic', 'Google Competitor'],

    // Posting.
    maxMessageLength: 2000, // Discord limit
    retryDelayMs: 5000,

    emptyDay: 'no active Search campaigns yesterday.',
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = SETTINGS;
  else root.SIS_SETTINGS = SETTINGS;
})(typeof globalThis !== 'undefined' ? globalThis : this);

/*
 * SIS & Auction Alert Bot — core logic.
 * Pure functions: no network, no files. Runs in the browser (demo feed) and in Node (daily post).
 */
(function (root) {
  const DEFAULT_SETTINGS =
    typeof module !== 'undefined' && module.exports ? require('./settings.js') : root.SIS_SETTINGS;

  /* ---------- Reading values ---------- */

  // Small CSV reader for the tidy dataset (no quoted commas in these files).
  function parseCsv(text) {
    const lines = text.replace(/\r/g, '').split('\n').filter((l) => l.trim() !== '');
    if (lines.length === 0) return [];
    const head = lines[0].split(',').map((h) => h.trim());
    return lines.slice(1).map((line) => {
      const cells = line.split(',');
      const row = {};
      head.forEach((h, i) => (row[h] = (cells[i] ?? '').trim()));
      return row;
    });
  }

  /*
   * Read a percentage by FIELD TYPE, never by its size.
   * scale 'points'   → 45.6 means 45.6%  (the CSV dataset)
   * scale 'fraction' → 0.456 means 45.6% (Google Ads reports)
   * Handles blanks, "--", "45.6%", "< 10%", "> 90%". Returns { value, bound } or null.
   */
  function readPercent(raw, scale = 'points') {
    if (raw === null || raw === undefined) return null;
    if (typeof raw === 'number') {
      if (!Number.isFinite(raw)) return null;
      return { value: scale === 'fraction' ? raw * 100 : raw, bound: null };
    }
    let s = String(raw).trim();
    if (s === '' || /^-+$/.test(s) || /^n\/?a$/i.test(s)) return null;
    let bound = null;
    if (s[0] === '<' || s[0] === '>') {
      bound = s[0];
      s = s.slice(1).trim();
    }
    const hasPercentSign = s.endsWith('%');
    s = s.replace('%', '').trim();
    if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
    let value = parseFloat(s);
    if (scale === 'fraction' && !hasPercentSign) value *= 100;
    return { value, bound };
  }

  function readNumber(raw) {
    if (raw === null || raw === undefined) return null;
    if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
    const s = String(raw).replace(/[₹,\s]/g, '');
    if (s === '' || !/^-?\d+(\.\d+)?$/.test(s)) return null;
    return parseFloat(s);
  }

  // "< 10" sits just under 10, "> 90" just over 90, for labelling.
  function effective(p) {
    if (!p) return null;
    if (p.bound === '<') return p.value - 0.001;
    if (p.bound === '>') return p.value + 0.001;
    return p.value;
  }

  /* ---------- Labels ---------- */

  function labelPace(spend, budget, S = DEFAULT_SETTINGS) {
    const L = S.pace.labels;
    if (budget === null || budget === undefined || !(budget > 0) || spend === null || spend === undefined) {
      return { level: 'missing', label: L.missing, ratio: null };
    }
    const ratio = spend / budget;
    const dev = Math.round((ratio * 100 - 100) * 100) / 100;
    let level, label;
    if (Math.abs(dev) <= S.pace.onPaceBand) [level, label] = ['good', L.onPace];
    else if (dev > 0) [level, label] = dev <= S.pace.watchBand ? ['watch', L.hot] : ['act', L.overheating];
    else [level, label] = -dev <= S.pace.watchBand ? ['watch', L.cold] : ['act', L.stalled];
    return { level, label, ratio, direction: dev > S.pace.onPaceBand ? 'hot' : dev < -S.pace.onPaceBand ? 'cold' : null };
  }

  // Higher is better (Top IS): ≥ good → good; ≥ act → watch; else act.
  function labelHigherBetter(p, cfg) {
    const v = effective(p);
    if (v === null) return { level: 'missing', label: cfg.labels.missing };
    if (v >= cfg.good) return { level: 'good', label: cfg.labels.good };
    if (v >= cfg.act) return { level: 'watch', label: cfg.labels.watch };
    return { level: 'act', label: cfg.labels.act };
  }

  // Lower is better (Lost IS): < good → good; ≤ act → watch; else act.
  function labelLowerBetter(p, cfg) {
    const v = effective(p);
    if (v === null) return { level: 'missing', label: cfg.labels.missing };
    if (v < cfg.good) return { level: 'good', label: cfg.labels.good };
    if (v <= cfg.act) return { level: 'watch', label: cfg.labels.watch };
    return { level: 'act', label: cfg.labels.act };
  }

  // Any red → losing. Two or more yellows (missing counts as yellow) → holding. Else winning.
  function verdictFor(levels) {
    const reds = levels.filter((l) => l === 'act').length;
    const yellows = levels.filter((l) => l === 'watch' || l === 'missing').length;
    if (reds > 0) return 'losing';
    if (yellows >= 2) return 'holding';
    return 'winning';
  }

  // Pick the single most useful hint: worst level first, then rank → budget → cold → hot → missing.
  function hintFor(c, S = DEFAULT_SETTINGS) {
    const weight = { act: 3, watch: 2, missing: 1, good: 0 };
    // Missing values are handled by the 'missing' hint, so ignore them in the real-problem checks.
    const real = (l) => (l === 'missing' ? 'good' : l);
    const rankLevel = weight[real(c.topIs.level)] >= weight[real(c.lostRank.level)] ? real(c.topIs.level) : real(c.lostRank.level);
    const candidates = [
      { type: 'rank', level: rankLevel },
      { type: 'budget', level: c.lostBudget.level === 'missing' ? 'good' : c.lostBudget.level },
      { type: 'cold', level: c.pace.direction === 'cold' ? c.pace.level : 'good' },
      { type: 'hot', level: c.pace.direction === 'hot' ? c.pace.level : 'good' },
      {
        type: 'missing',
        level: [c.pace, c.topIs, c.lostRank, c.lostBudget].some((m) => m.level === 'missing') ? 'missing' : 'good',
      },
    ];
    let best = null;
    for (const cand of candidates) {
      if (weight[cand.level] > 0 && (!best || weight[cand.level] > weight[best.level])) best = cand;
    }
    if (best && best.type === 'rank' && weight[candidates[1].level] === weight[rankLevel]) return S.hints.rankAndBudget;
    return best ? S.hints[best.type] : null;
  }

  /* ---------- Formatting ---------- */

  // Indian grouping, whole rupees: 124500 → "1,24,500".
  function formatLakh(n) {
    if (n === null || n === undefined || !Number.isFinite(n)) return '--';
    const neg = n < 0;
    const s = String(Math.round(Math.abs(n)));
    let out = s;
    if (s.length > 3) {
      const last3 = s.slice(-3);
      const rest = s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
      out = rest + ',' + last3;
    }
    return (neg ? '-' : '') + out;
  }
  const rupees = (n) => '₹' + formatLakh(n);

  function formatPct(p, decimals = 0) {
    if (!p) return '--';
    const sign = p.bound ? p.bound : '';
    return sign + p.value.toFixed(decimals) + '%';
  }

  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function toUtcDate(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d));
  }
  function formatDate(iso) {
    const d = toUtcDate(iso);
    return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  }
  function addDays(iso, n) {
    const d = toUtcDate(iso);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }

  /* ---------- Building one day ---------- */

  // Index the raw CSV rows once so any day can be built quickly.
  function indexData({ isRows, budgetRows = [], campaignRows = [] }) {
    const byDate = new Map();
    const byCampaignDate = new Map();
    for (const r of isRows) {
      if (!byDate.has(r.date)) byDate.set(r.date, []);
      byDate.get(r.date).push(r);
      byCampaignDate.set(r.campaign_id + '|' + r.date, r);
    }
    const budgets = new Map();
    for (const b of budgetRows) {
      if (b.budget_level && b.budget_level !== 'campaign') continue;
      budgets.set(b.campaign_id + '|' + b.date, readNumber(b.daily_budget));
    }
    const campaigns = new Map(campaignRows.map((c) => [c.campaign_id, c]));
    const dates = [...byDate.keys()].sort();
    return { byDate, byCampaignDate, budgets, campaigns, firstDate: dates[0], lastDate: dates[dates.length - 1] };
  }

  function passesFilter(name, filter) {
    const n = name.toLowerCase();
    if (filter.include.length && !filter.include.some((w) => n.includes(w.toLowerCase()))) return false;
    if (filter.exclude.some((w) => n.includes(w.toLowerCase()))) return false;
    return true;
  }

  // Move vs the average of the previous N days (only when ≥ minMove points).
  function arrowFor(index, campaignId, date, field, today, S) {
    if (!today) return null;
    const vals = [];
    for (let i = 1; i <= S.arrows.lookbackDays; i++) {
      const r = index.byCampaignDate.get(campaignId + '|' + addDays(date, -i));
      const p = r ? readPercent(r[field]) : null;
      if (p) vals.push(p.value);
    }
    if (vals.length === 0) return null;
    const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
    const move = today.value - avg;
    if (Math.abs(move) < S.arrows.minMovePoints) return null;
    return (move > 0 ? S.arrows.up : S.arrows.down) + Math.round(Math.abs(move));
  }

  function buildDay(index, date, S = DEFAULT_SETTINGS) {
    const rows = index.byDate.get(date) || [];
    const campaigns = [];
    for (const r of rows) {
      const dim = index.campaigns.get(r.campaign_id);
      const name = dim ? dim.campaign_name : r.campaign_id;
      if (dim && !S.searchSubChannels.includes(dim.sub_channel)) continue;
      const impressions = readNumber(r.impressions);
      if (!(impressions > 0)) continue;
      if (!passesFilter(name, S.filter)) continue;

      const liveBudget = index.budgets.get(r.campaign_id + '|' + date);
      const budget = liveBudget ?? readNumber(r.daily_budget);
      const spend = readNumber(r.spend) ?? 0;
      const clicks = readNumber(r.clicks) ?? 0;
      const topIsVal = readPercent(r.top_is);
      const lostRankVal = readPercent(r.lost_is_rank);
      const lostBudgetVal = readPercent(r.lost_is_budget);

      const c = {
        id: r.campaign_id,
        name,
        budget,
        spend,
        ctr: impressions > 0 ? (clicks / impressions) * 100 : null,
        pace: labelPace(spend, budget, S),
        topIs: { value: topIsVal, ...labelHigherBetter(topIsVal, S.topIs), arrow: arrowFor(index, r.campaign_id, date, 'top_is', topIsVal, S) },
        lostRank: { value: lostRankVal, ...labelLowerBetter(lostRankVal, S.lostRank), arrow: arrowFor(index, r.campaign_id, date, 'lost_is_rank', lostRankVal, S) },
        lostBudget: { value: lostBudgetVal, ...labelLowerBetter(lostBudgetVal, S.lostBudget), arrow: arrowFor(index, r.campaign_id, date, 'lost_is_budget', lostBudgetVal, S) },
      };
      c.verdict = verdictFor([c.pace.level, c.topIs.level, c.lostRank.level, c.lostBudget.level]);
      c.hint = c.verdict === 'winning' ? null : hintFor(c, S);
      campaigns.push(c);
    }
    campaigns.sort((a, b) => b.spend - a.spend);
    const totalBudget = campaigns.reduce((a, c) => a + (c.budget || 0), 0);
    const totalSpend = campaigns.reduce((a, c) => a + c.spend, 0);
    return {
      date,
      campaigns,
      totals: { budget: totalBudget, spend: totalSpend, pace: labelPace(totalSpend, totalBudget, S) },
    };
  }

  /* ---------- Message ---------- */

  // Returns blocks (strings) that must not be split across messages.
  function renderBlocks(day, opts = {}, S = DEFAULT_SETTINGS) {
    const bold = (t) => (opts.markdown ? `**${t}**` : t);
    const when = formatDate(day.date) + (opts.relative ? ` (${opts.relative})` : '');
    const title = `${S.titleEmoji} ${bold(S.title)} · ${when}`;
    if (day.campaigns.length === 0) {
      return [`${S.titleEmoji} ${bold(S.title)} · ${when} · ${S.emptyDay}`];
    }

    const V = S.verdicts;
    const count = (k) => day.campaigns.filter((c) => c.verdict === k).length;
    const t = day.totals;
    const pctUsed = t.pace.ratio === null ? '--' : Math.round(t.pace.ratio * 100) + '%';
    const blocks = [
      [
        title,
        `Account: Budget ${rupees(t.budget)} · Spent ${rupees(t.spend)} (${pctUsed} · ${t.pace.label})`,
        `${V.losing.emoji} ${count('losing')} ${V.losing.short} · ${V.holding.emoji} ${count('holding')} ${V.holding.short} · ${V.winning.emoji} ${count('winning')} ${V.winning.short}`,
      ].join('\n'),
    ];

    // 0 decimals, unless rounding would move the number across a band edge (19.6 → "20%" but Buried).
    const shown = (m, labelFn, cfg) => {
      if (!m.value) return formatPct(m.value);
      const rounded = { value: Math.round(m.value.value), bound: m.value.bound };
      return labelFn(rounded, cfg).label === m.label ? formatPct(m.value, 0) : formatPct(m.value, 1);
    };
    const metric = (label, m, labelFn, cfg) =>
      [label, shown(m, labelFn, cfg), m.arrow, m.label].filter(Boolean).join(' ');
    const shortLabel = (name, m) => (m.level === 'missing' ? `${name}: ${m.label}` : m.label);

    for (const key of ['losing', 'holding', 'winning']) {
      const group = day.campaigns.filter((c) => c.verdict === key);
      if (group.length === 0) continue;
      const header = `${V[key].emoji} ${bold(V[key].header)}`;
      group.forEach((c, i) => {
        let card;
        if (key === 'winning') {
          const parts = [c.name, rupees(c.spend), shortLabel('Top IS', c.topIs),
            shortLabel('Rank lost', c.lostRank), shortLabel('Budget lost', c.lostBudget)];
          if (c.pace.level !== 'good') parts.push(c.pace.label);
          card = parts.join(' · ');
        } else {
          const ctr = c.ctr === null ? null : `CTR ${c.ctr.toFixed(1)}%`;
          const budgetPart = c.budget > 0 ? `${rupees(c.spend)} of ${rupees(c.budget)}` : rupees(c.spend);
          const line1 = [c.name, budgetPart, c.pace.label, ctr].filter(Boolean).join(' · ');
          const line2 = '   ' + [
            metric('Top IS', c.topIs, labelHigherBetter, S.topIs),
            metric('Rank lost', c.lostRank, labelLowerBetter, S.lostRank),
            metric('Budget lost', c.lostBudget, labelLowerBetter, S.lostBudget),
          ].join(' · ');
          card = [line1, line2];
          if (c.hint) card.push(`   ${S.hintEmoji} ${c.hint}`);
          card = card.join('\n');
        }
        blocks.push((i === 0 ? '\n' + header + '\n' : '') + card);
      });
    }
    const anyArrow = day.campaigns.some(
      (c) => c.verdict !== 'winning' && (c.topIs.arrow || c.lostRank.arrow || c.lostBudget.arrow));
    if (anyArrow) blocks.push('\n' + S.arrows.legend);
    return blocks;
  }

  function renderMessage(day, opts = {}, S = DEFAULT_SETTINGS) {
    return renderBlocks(day, opts, S).join('\n');
  }

  // Pack blocks into messages under the limit; later parts get a short "part n/N" title.
  function splitMessage(blocks, limit = DEFAULT_SETTINGS.maxMessageLength, S = DEFAULT_SETTINGS) {
    const reserve = 40; // room for the "part n/N" line
    const max = limit - reserve;
    const units = [];
    for (const b of blocks) {
      if (b.length <= max) units.push(b);
      else {
        // A single block that is too long: fall back to line-by-line.
        let cur = '';
        for (const line of b.split('\n')) {
          const piece = line.length > max ? line.slice(0, max - 1) + '…' : line;
          if (cur && cur.length + 1 + piece.length > max) {
            units.push(cur);
            cur = piece;
          } else cur = cur ? cur + '\n' + piece : piece;
        }
        if (cur) units.push(cur);
      }
    }
    const chunks = [];
    let cur = '';
    for (const u of units) {
      if (cur && cur.length + 1 + u.length > max) {
        chunks.push(cur);
        cur = u.replace(/^\n/, '');
      } else cur = cur ? cur + '\n' + u : u;
    }
    if (cur) chunks.push(cur);
    if (chunks.length === 1) return chunks;
    return chunks.map((c, i) => (i === 0 ? c : `${S.titleEmoji} ${S.title} · part ${i + 1}/${chunks.length}\n${c}`));
  }

  // Body for a chat webhook: Slack wants {text} with *bold*; Discord wants {content} with **bold**.
  function webhookPayload(url, content) {
    if (/hooks\.slack\.com/.test(url)) return { text: content.replace(/\*\*(.+?)\*\*/g, '*$1*') };
    return { content, allowed_mentions: { parse: [] } };
  }

  const api = {
    webhookPayload, parseCsv, readPercent, readNumber, labelPace, labelHigherBetter, labelLowerBetter, verdictFor, hintFor,
    formatLakh, formatPct, formatDate, addDays, indexData, buildDay, renderBlocks, renderMessage, splitMessage,
    DEFAULT_SETTINGS,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SISBot = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);

/*
 * Google Ads Script entry point (runs inside a Google Ads account, scheduled daily).
 * The build step puts settings.js and bot.js above this file to make one paste-ready script.
 */

var CONFIG = {
  // Paste your own Discord or Slack webhook here, inside your own account only. Never commit a real one.
  WEBHOOK_URL: 'PASTE_YOUR_WEBHOOK_URL_HERE',
  // Optional name filters, e.g. INCLUDE: ['Generic'], EXCLUDE: ['Test'].
  INCLUDE: [],
  EXCLUDE: [],
};

// Turn Google Ads report rows (shares are fractions, money in micros) into the bot's row shape
// (shares in percentage points, money in rupees). Kept pure so it can be tested without an account.
function adsRowsToIsRows(apiRows) {
  var B = globalThis.SISBot;
  var points = function (v) {
    var p = B.readPercent(v, 'fraction');
    return p ? String(Math.round(p.value * 100) / 100) : '';
  };
  var rupees = function (micros) {
    var n = B.readNumber(micros);
    return n === null ? '' : String(n / 1e6);
  };
  return apiRows.map(function (r) {
    var m = r.metrics || {};
    return {
      date: r.segments.date,
      campaign_id: String(r.campaign.id),
      campaign_name: r.campaign.name,
      daily_budget: rupees(r.campaignBudget && r.campaignBudget.amountMicros),
      spend: rupees(m.costMicros),
      impressions: String(m.impressions || 0),
      clicks: String(m.clicks || 0),
      search_is: points(m.searchImpressionShare),
      top_is: points(m.searchTopImpressionShare),
      lost_is_rank: points(m.searchRankLostImpressionShare),
      lost_is_budget: points(m.searchBudgetLostImpressionShare),
    };
  });
}

function main() {
  var B = globalThis.SISBot;
  var S = globalThis.SIS_SETTINGS;
  S.filter.include = CONFIG.INCLUDE;
  S.filter.exclude = CONFIG.EXCLUDE;

  var tz = AdsApp.currentAccount().getTimeZone();
  var yesterday = Utilities.formatDate(new Date(Date.now() - 24 * 3600 * 1000), tz, 'yyyy-MM-dd');
  var from = B.addDays(yesterday, -S.arrows.lookbackDays);

  // One date source: every number comes from this one report.
  var query =
    'SELECT segments.date, campaign.id, campaign.name, campaign_budget.amount_micros, ' +
    'metrics.cost_micros, metrics.impressions, metrics.clicks, metrics.search_impression_share, ' +
    'metrics.search_top_impression_share, metrics.search_rank_lost_impression_share, ' +
    'metrics.search_budget_lost_impression_share ' +
    'FROM campaign ' +
    "WHERE campaign.advertising_channel_type = 'SEARCH' AND campaign.status = 'ENABLED' " +
    "AND segments.date BETWEEN '" + from + "' AND '" + yesterday + "'";

  var apiRows = [];
  var it = AdsApp.search(query);
  while (it.hasNext()) apiRows.push(it.next());

  var isRows = adsRowsToIsRows(apiRows);
  var campaignRows = isRows.map(function (r) {
    return { campaign_id: r.campaign_id, campaign_name: r.campaign_name, sub_channel: 'Google Search' };
  });
  S.searchSubChannels = ['Google Search'];
  var index = B.indexData({ isRows: isRows, campaignRows: campaignRows });
  var day = B.buildDay(index, yesterday, S);
  var parts = B.splitMessage(B.renderBlocks(day, { markdown: true, relative: 'yesterday' }, S), S.maxMessageLength, S);

  parts.forEach(function (p) { Logger.log(p); });
  if (!/^https:\/\//.test(CONFIG.WEBHOOK_URL)) {
    Logger.log('No webhook set: message logged only.');
    return;
  }
  parts.forEach(function (p, i) {
    if (!postWithRetry(CONFIG.WEBHOOK_URL, B.webhookPayload(CONFIG.WEBHOOK_URL, p), S.retryDelayMs)) {
      throw new Error('SIS & Auction Alert: post failed after one retry (part ' + (i + 1) + ' of ' + parts.length + ').');
    }
  });
}

function postWithRetry(url, payload, delayMs) {
  for (var attempt = 1; attempt <= 2; attempt++) {
    var res = UrlFetchApp.fetch(url, {
      method: 'post', contentType: 'application/json', payload: JSON.stringify(payload), muteHttpExceptions: true,
    });
    var code = res.getResponseCode();
    if (code >= 200 && code < 300) return true;
    Logger.log('Post attempt ' + attempt + ' failed: HTTP ' + code);
    if (attempt === 1) Utilities.sleep(delayMs);
  }
  return false;
}
