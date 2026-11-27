/*
 * Runs the built Google Ads Script against a fake Google Ads account (no real account needed).
 * Node:  node tests/ads_script_test.js
 * jsc:   jsc google-ads-script/sis_auction_alert.js tests/ads_script_test.js
 */
(function (root) {
  const isNode = typeof module !== 'undefined' && module.exports;
  if (isNode) {
    // Load the built file as a plain script (as Google Ads does), without Node's module object.
    const code = require('fs').readFileSync(require('path').join(__dirname, '../google-ads-script/sis_auction_alert.js'), 'utf8');
    new Function('module', 'require', code + '\nglobalThis.main = main; globalThis.adsRowsToIsRows = adsRowsToIsRows; globalThis.CONFIG = CONFIG;')(undefined, undefined);
  }
  const results = [];
  const eq = (name, actual, expected) =>
    results.push({ name, ok: JSON.stringify(actual) === JSON.stringify(expected), actual, expected });
  const log = isNode ? console.log : root.print;

  // A Google Ads report row: shares as fractions, money in micros, missing share = undefined.
  const apiRow = (date, id, name, budget, cost, top, rank, lostBudget) => ({
    segments: { date }, campaign: { id, name }, campaignBudget: { amountMicros: String(budget * 1e6) },
    metrics: { costMicros: String(cost * 1e6), impressions: '1000', clicks: '50', searchImpressionShare: 0.5,
      searchTopImpressionShare: top, searchRankLostImpressionShare: rank, searchBudgetLostImpressionShare: lostBudget },
  });

  const conv = root.adsRowsToIsRows([apiRow('2026-11-26', 123, 'Search_Test', 5000, 5600, 0.0999, 0.62, undefined)])[0];
  eq('fraction 0.0999 → 9.99 points', conv.top_is, '9.99');
  eq('fraction 0.62 → 62 points', conv.lost_is_rank, '62');
  eq('missing share → blank', conv.lost_is_budget, '');
  eq('micros → rupees', [conv.daily_budget, conv.spend], ['5000', '5600']);

  // Fake account services.
  const logged = [], posts = [];
  let failNext = 0;
  root.AdsApp = {
    currentAccount: () => ({ getTimeZone: () => 'Asia/Kolkata' }),
    search: () => {
      const rows = [
        apiRow('2026-11-26', 1, 'Search_Brand', 10000, 9900, 0.7, 0.1, 0.02),
        apiRow('2026-11-26', 2, 'Search_Generic', 8000, 8100, 0.15, 0.6, 0.05),
        apiRow('2026-11-25', 2, 'Search_Generic', 8000, 8000, 0.30, 0.45, 0.05),
      ];
      let i = 0;
      return { hasNext: () => i < rows.length, next: () => rows[i++] };
    },
  };
  root.Utilities = { formatDate: () => '2026-11-26', sleep: () => {} };
  root.Logger = { log: (m) => logged.push(String(m)) };
  root.UrlFetchApp = {
    fetch: (url, opts) => {
      posts.push(JSON.parse(opts.payload));
      const code = failNext-- > 0 ? 500 : 204;
      return { getResponseCode: () => code };
    },
  };

  // 1. No webhook set: logs only.
  root.main();
  eq('no webhook: nothing posted', posts.length, 0);
  eq('no webhook: message logged', logged.some((l) => l.includes('SIS & Auction Alert') && l.includes('(yesterday)')), true);
  eq('losing campaign listed first', logged[0].indexOf('Search_Generic') < logged[0].indexOf('Search_Brand'), true);
  eq('arrow vs earlier day', logged[0].includes('Top IS 15% ▼15 Buried'), true);

  // 2. Webhook set, first attempt fails, retry works.
  root.CONFIG.WEBHOOK_URL = 'https://discord.com/api/webhooks/0/test';
  failNext = 1;
  root.main();
  eq('retry once then succeed', posts.length, 2);

  // 3. Both attempts fail → the run is flagged as failed.
  failNext = 2;
  let threw = false;
  try { root.main(); } catch (e) { threw = /post failed after one retry/.test(e.message); }
  eq('two failures → script run fails', threw, true);

  const passed = results.filter((r) => r.ok).length;
  for (const f of results.filter((r) => !r.ok)) log('FAIL ' + f.name + ' got ' + JSON.stringify(f.actual) + ' expected ' + JSON.stringify(f.expected));
  log(`${passed}/${results.length} Google Ads Script tests passed`);
  if (isNode && passed !== results.length) process.exit(1);
})(typeof globalThis !== 'undefined' ? globalThis : this);
