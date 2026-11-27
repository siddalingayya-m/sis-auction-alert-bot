/*
 * Demo helpers (pure, no network or files).
 * The dummy data ends on a fixed date, so the daily demo replays the same calendar day
 * from the most recent year in the data.
 */
(function (root) {
  const B = typeof module !== 'undefined' && module.exports ? require('./bot.js') : root.SISBot;

  function isRealDate(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  }

  // 2026-11-26 with data Nov 2024 – Oct 2026 → 2025-11-26. 29 Feb falls back to 28 Feb.
  function demoDateFor(realIso, firstDate, lastDate) {
    const monthDay = realIso.slice(5);
    const lastYear = Number(lastDate.slice(0, 4));
    const firstYear = Number(firstDate.slice(0, 4));
    for (let y = lastYear; y >= firstYear; y--) {
      const cand = `${y}-${monthDay}`;
      if (isRealDate(cand) && cand >= firstDate && cand <= lastDate) return cand;
    }
    if (monthDay === '02-29') return demoDateFor(realIso.slice(0, 5) + '02-28', firstDate, lastDate);
    return lastDate;
  }

  // Today's date in India (the team's time zone), as YYYY-MM-DD.
  function todayInIndia(now = new Date()) {
    return new Date(now.getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
  }

  // Newest first, keep the last `max` entries.
  function addToFeed(feed, entry, max = 30) {
    const posts = Array.isArray(feed && feed.posts) ? feed.posts : [];
    return { updated: entry.postedAt, posts: [entry, ...posts].slice(0, max) };
  }

  const api = { demoDateFor, todayInIndia, addToFeed, isRealDate };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SISDemo = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
