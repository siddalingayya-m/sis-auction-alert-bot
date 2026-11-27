/*
 * Tests for the SIS & Auction Alert Bot core.
 * Browser: open tests/run.html. Node: `node tests/tests.js`.
 */
(function (root) {
  const isNode = typeof module !== 'undefined' && module.exports;
  const B = isNode ? require('../src/bot.js') : root.SISBot;
  const S = B.DEFAULT_SETTINGS;

  const results = [];
  function eq(name, actual, expected) {
    const ok = JSON.stringify(actual) === JSON.stringify(expected);
    results.push({ name, ok, actual, expected });
  }
  const pct = (v) => B.readPercent(v);

  /* Reading percentages by field type */
  eq('reads plain points', pct('45.67'), { value: 45.67, bound: null });
  eq('reads with % sign', pct('45%'), { value: 45, bound: null });
  eq('blank is missing', pct(''), null);
  eq('-- is missing', pct('--'), null);
  eq('text is missing', pct('abc'), null);
  eq('"< 10%" keeps the bound', pct('< 10%'), { value: 10, bound: '<' });
  eq('small points value stays small (0.45 = 0.45%)', pct('0.45'), { value: 0.45, bound: null });
  eq('fraction field: 0.45 → 45%', B.readPercent('0.45', 'fraction').value, 45);
  eq('fraction field: "45%" stays 45%', B.readPercent('45%', 'fraction').value, 45);

  /* Budget pace boundaries */
  const pace = (spend, budget) => B.labelPace(spend, budget).label;
  eq('pace exact budget', pace(100, 100), 'On Pace');
  eq('pace +10% is On Pace', pace(110, 100), 'On Pace');
  eq('pace -10% is On Pace', pace(90, 100), 'On Pace');
  eq('pace +10.5% Running Hot', pace(110.5, 100), 'Running Hot');
  eq('pace +25% Running Hot', pace(125, 100), 'Running Hot');
  eq('pace +25.1% Overheating', pace(125.1, 100), 'Overheating');
  eq('pace -10.5% Running Cold', pace(89.5, 100), 'Running Cold');
  eq('pace -25% Running Cold', pace(75, 100), 'Running Cold');
  eq('pace -26% Stalled', pace(74, 100), 'Stalled');
  eq('pace zero spend Stalled', pace(0, 100), 'Stalled');
  eq('pace no budget', pace(50, null), 'No Budget');
  eq('pace zero budget', pace(50, 0), 'No Budget');

  /* Top IS (higher better) */
  const top = (v) => B.labelHigherBetter(pct(v), S.topIs).label;
  eq('Top IS 50 Top Spot', top('50'), 'Top Spot');
  eq('Top IS 49.99 In the Race', top('49.99'), 'In the Race');
  eq('Top IS 20 In the Race', top('20'), 'In the Race');
  eq('Top IS 19.99 Buried', top('19.99'), 'Buried');
  eq('Top IS "< 20%" Buried', top('< 20%'), 'Buried');
  eq('Top IS blank No Signal', top(''), 'No Signal');

  /* Lost IS rank (lower better) */
  const rank = (v) => B.labelLowerBetter(pct(v), S.lostRank).label;
  eq('Rank lost 19.99 Solid', rank('19.99'), 'Rank Solid');
  eq('Rank lost 20 Slipping', rank('20'), 'Rank Slipping');
  eq('Rank lost 50 Slipping', rank('50'), 'Rank Slipping');
  eq('Rank lost 50.01 Outranked', rank('50.01'), 'Outranked');
  eq('Rank lost -- No Signal', rank('--'), 'No Signal');

  /* Lost IS budget (lower better) */
  const bud = (v) => B.labelLowerBetter(pct(v), S.lostBudget).label;
  eq('Budget lost 9.99 Fully Funded', bud('9.99'), 'Fully Funded');
  eq('Budget lost 10 Squeeze', bud('10'), 'Budget Squeeze');
  eq('Budget lost 30 Squeeze', bud('30'), 'Budget Squeeze');
  eq('Budget lost 30.01 Capped', bud('30.01'), 'Budget Capped');
  eq('Budget lost "< 10%" Fully Funded', bud('< 10%'), 'Fully Funded');
  eq('Budget lost blank No Signal', bud(''), 'No Signal');

  /* Verdict */
  eq('all green → winning', B.verdictFor(['good', 'good', 'good', 'good']), 'winning');
  eq('one yellow → winning', B.verdictFor(['watch', 'good', 'good', 'good']), 'winning');
  eq('two yellows → holding', B.verdictFor(['watch', 'watch', 'good', 'good']), 'holding');
  eq('one yellow + one missing → holding', B.verdictFor(['watch', 'missing', 'good', 'good']), 'holding');
  eq('one missing only → winning', B.verdictFor(['good', 'missing', 'good', 'good']), 'winning');
  eq('any red → losing', B.verdictFor(['good', 'good', 'act', 'good']), 'losing');
  eq('red beats yellows → losing', B.verdictFor(['watch', 'watch', 'watch', 'act']), 'losing');

  /* Hints */
  const mk = (pace, top, rnk, bdg) => ({
    pace: { level: pace[0], direction: pace[1] || null }, topIs: { level: top }, lostRank: { level: rnk }, lostBudget: { level: bdg },
  });
  eq('hint: rank red', B.hintFor(mk(['good'], 'act', 'act', 'good')), S.hints.rank);
  eq('hint: budget red beats rank yellow', B.hintFor(mk(['good'], 'watch', 'good', 'act')), S.hints.budget);
  eq('hint: stalled', B.hintFor(mk(['act', 'cold'], 'good', 'good', 'good')), S.hints.cold);
  eq('hint: overheating', B.hintFor(mk(['act', 'hot'], 'good', 'good', 'good')), S.hints.hot);
  eq('hint: missing only', B.hintFor(mk(['good'], 'good', 'good', 'missing')), S.hints.missing);
  eq('hint: rank and budget equally bad → combined', B.hintFor(mk(['good'], 'watch', 'watch', 'watch')), S.hints.rankAndBudget);
  eq('hint: rank worse than budget → rank only', B.hintFor(mk(['good'], 'act', 'good', 'watch')), S.hints.rank);
  eq('hint: missing Top IS does not hide rank', B.hintFor(mk(['good'], 'missing', 'act', 'good')), S.hints.rank);

  /* Lakh formatting */
  eq('lakh 0', B.formatLakh(0), '0');
  eq('lakh 999', B.formatLakh(999), '999');
  eq('lakh 1000', B.formatLakh(1000), '1,000');
  eq('lakh 124500', B.formatLakh(124500), '1,24,500');
  eq('lakh 4800000', B.formatLakh(4800000), '48,00,000');
  eq('lakh 123456789', B.formatLakh(123456789), '12,34,56,789');
  eq('lakh rounds 1999.6', B.formatLakh(1999.6), '2,000');
  eq('lakh negative', B.formatLakh(-124500), '-1,24,500');

  /* Dates */
  eq('date format', B.formatDate('2026-10-14'), 'Wed 14 Oct 2026');
  eq('add days across month', B.addDays('2026-11-01', -1), '2026-10-31');

  /* Day building + message */
  const dims = [
    { campaign_id: 'C01', campaign_name: 'Google_Brand_P1_C01', sub_channel: 'Google Brand' },
    { campaign_id: 'C05', campaign_name: 'Google_Generic_P1_C05', sub_channel: 'Google Generic' },
    { campaign_id: 'C14', campaign_name: 'Google_YouTube_C14', sub_channel: 'Google YouTube' },
  ];
  const row = (date, id, budget, spend, imp, top, rnk, bdg) => ({
    date, campaign_id: id, daily_budget: String(budget), spend: String(spend), impressions: String(imp),
    clicks: '10', search_is: '50', top_is: String(top), lost_is_rank: String(rnk), lost_is_budget: String(bdg),
  });
  const isRows = [
    row('2026-10-14', 'C01', 10000, 9800, 1000, 70, 10, 3),
    row('2026-10-14', 'C05', 36000, 38420, 2000, 18, 61, 4),
    row('2026-10-14', 'C14', 5000, 5000, 900, 50, 10, 3), // YouTube: must be dropped
    row('2026-10-15', 'C01', 10000, 0, 0, '', '', ''),     // no impressions: must be dropped
  ];
  // Live budget for C05 differs from the IS file: live budget must win.
  const budgetRows = [{ date: '2026-10-14', campaign_id: 'C05', budget_level: 'campaign', daily_budget: '30000' }];
  const idx = B.indexData({ isRows, budgetRows, campaignRows: dims });
  const day = B.buildDay(idx, '2026-10-14');
  eq('Search only, YouTube dropped', day.campaigns.map((c) => c.id), ['C05', 'C01']);
  eq('uses live budget', day.campaigns[0].budget, 30000);
  eq('C05 over 28% → Overheating', day.campaigns[0].pace.label, 'Overheating');
  eq('C05 verdict losing', day.campaigns[0].verdict, 'losing');
  eq('C01 verdict winning', day.campaigns[1].verdict, 'winning');
  eq('account total budget', day.totals.budget, 40000);

  const empty = B.buildDay(idx, '2026-10-15');
  eq('empty day message', B.renderMessage(empty),
    '🔭 SIS & Auction Alert · Thu 15 Oct 2026 · no active Search campaigns yesterday.');

  const msg = B.renderMessage(day, { relative: 'yesterday' });
  eq('message title', msg.split('\n')[0], '🔭 SIS & Auction Alert · Wed 14 Oct 2026 (yesterday)');
  eq('message has losing section before winning', msg.indexOf('LOSING') < msg.indexOf('WINNING'), true);
  eq('message lakh money', msg.includes('₹38,420 of ₹30,000'), true);

  /* Rounding never contradicts the label */
  const edgeIdx = B.indexData({ isRows: [row('2026-10-14', 'C05', 100, 100, 100, 19.6, 49.7, '')], campaignRows: dims });
  const edgeMsg = B.renderMessage(B.buildDay(edgeIdx, '2026-10-14'));
  eq('19.6 Top IS shows 19.6% Buried', edgeMsg.includes('Top IS 19.6% Buried'), true);
  eq('49.7 rank lost shows 50% Slipping', edgeMsg.includes('Rank lost 50% Rank Slipping'), true);
  eq('missing shows -- No Signal on card', edgeMsg.includes('Budget lost -- No Signal'), true);
  const winIdx = B.indexData({ isRows: [row('2026-10-14', 'C01', 100, 100, 100, 70, 5, '')], campaignRows: dims });
  eq('winner line names the missing metric',
    B.renderMessage(B.buildDay(winIdx, '2026-10-14')).includes('Rank Solid · Budget lost: No Signal'), true);

  /* Filter */
  const S2 = JSON.parse(JSON.stringify(S));
  S2.filter.exclude = ['brand'];
  eq('exclude filter drops Brand', B.buildDay(idx, '2026-10-14', S2).campaigns.map((c) => c.id), ['C05']);

  /* Splitting */
  const blocks = ['TITLE LINE'];
  for (let i = 0; i < 40; i++) blocks.push(`Campaign_${i} · ` + 'x'.repeat(80) + '\n   second line ' + 'y'.repeat(60));
  const parts = B.splitMessage(blocks, 2000);
  eq('split: more than one part', parts.length > 1, true);
  eq('split: every part under 2000', parts.every((p) => p.length <= 2000), true);
  eq('split: no card cut in half', parts.join('\n').split('second line').length - 1, 40);
  eq('split: part 2 has a title', parts[1].startsWith('🔭 SIS & Auction Alert · part 2/'), true);
  eq('split: short message stays one part', B.splitMessage(['a', 'b'], 2000).length, 1);
  const huge = B.splitMessage(['z'.repeat(5000)], 2000);
  eq('split: one huge line is trimmed under limit', huge.every((p) => p.length <= 2000), true);

  /* Demo helpers */
  const Dm = isNode ? require('../src/demo.js') : root.SISDemo;
  eq('demo day: same date last year', Dm.demoDateFor('2026-11-26', '2024-11-01', '2026-10-31'), '2025-11-26');
  eq('demo day: inside range stays', Dm.demoDateFor('2026-10-15', '2024-11-01', '2026-10-31'), '2026-10-15');
  eq('demo day: 29 Feb falls back to 28 Feb', Dm.demoDateFor('2028-02-29', '2024-11-01', '2026-10-31'), '2026-02-28');
  eq('India date rolls over at 18:30 UTC', Dm.todayInIndia(new Date('2026-11-26T18:45:00Z')), '2026-11-27');
  let feed = { posts: [] };
  for (let i = 0; i < 35; i++) feed = Dm.addToFeed(feed, { postedAt: 't' + i });
  eq('feed keeps 30, newest first', [feed.posts.length, feed.posts[0].postedAt], [30, 't34']);
  eq('feed survives a broken file', Dm.addToFeed(null, { postedAt: 'x' }).posts.length, 1);

  /* Webhook payloads */
  eq('Discord payload', B.webhookPayload('https://discord.com/api/webhooks/1/abc', '**Hi**').content, '**Hi**');
  eq('Discord blocks @mentions', B.webhookPayload('https://discord.com/api/webhooks/1/abc', 'x').allowed_mentions, { parse: [] });
  eq('Slack payload uses *bold*', B.webhookPayload('https://hooks.slack.com/services/T/B/x', '**Hi**'), { text: '*Hi*' });

  const passed = results.filter((r) => r.ok).length;
  const summary = { passed, failed: results.length - passed, total: results.length, failures: results.filter((r) => !r.ok) };
  if (isNode) {
    for (const f of summary.failures) console.log('FAIL', f.name, 'got', JSON.stringify(f.actual), 'expected', JSON.stringify(f.expected));
    console.log(`${passed}/${results.length} tests passed`);
    if (summary.failed) process.exit(1);
  } else root.SIS_TEST_RESULTS = summary;
})(typeof globalThis !== 'undefined' ? globalThis : this);
