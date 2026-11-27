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
