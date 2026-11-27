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
