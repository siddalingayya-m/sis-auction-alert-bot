#!/usr/bin/env node
/*
 * Daily run (GitHub Actions, Node 18+).
 * 1. Build the alert for the demo day.  2. Post it to Discord (retry once).  3. Save it to feed/feed.json.
 *
 * Environment:
 *   DISCORD_WEBHOOK_URL  Discord (or Slack) webhook, kept as a GitHub secret. If empty, nothing is posted (dry run).
 *   DEMO_DATE            optional YYYY-MM-DD to replay a specific day from the data.
 */
const fs = require('fs');
const path = require('path');
const B = require('./bot.js');
const S = require('./settings.js');
const Demo = require('./demo.js');

const ROOT = path.join(__dirname, '..');
const FEED_FILE = path.join(ROOT, 'feed', 'feed.json');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function loadIndex() {
  const read = (f) => B.parseCsv(fs.readFileSync(path.join(ROOT, 'data', f), 'utf8'));
  return B.indexData({
    isRows: read('campaign_is_daily.csv'),
    budgetRows: read('budgets_daily.csv'),
    campaignRows: read('dim_campaigns.csv'),
  });
}

async function postOnce(url, content) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(B.webhookPayload(url, content)),
  });
  if (res.status === 429) {
    const body = await res.json().catch(() => ({}));
    await sleep(Math.ceil((body.retry_after || 2) * 1000));
    throw new Error('rate limited (429)');
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

// Post every part in order. Each part gets one retry.
async function postAll(url, parts) {
  for (let i = 0; i < parts.length; i++) {
    try {
      await postOnce(url, parts[i]);
    } catch (first) {
      console.log(`Part ${i + 1} failed (${first.message}), retrying once…`);
      await sleep(S.retryDelayMs);
      try {
        await postOnce(url, parts[i]);
      } catch (second) {
        throw new Error(`part ${i + 1} of ${parts.length}: ${second.message}`);
      }
    }
  }
}

function readFeed() {
  try {
    return JSON.parse(fs.readFileSync(FEED_FILE, 'utf8'));
  } catch {
    return { posts: [] };
  }
}

async function main() {
  const index = loadIndex();
  const realYesterday = B.addDays(Demo.todayInIndia(), -1);
  const date = process.env.DEMO_DATE || Demo.demoDateFor(realYesterday, index.firstDate, index.lastDate);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('DEMO_DATE must be YYYY-MM-DD');

  const day = B.buildDay(index, date);
  const parts = B.splitMessage(B.renderBlocks(day, { markdown: true, relative: 'demo replay' }));
  parts.forEach((p, i) => console.log(`\n--- message ${i + 1}/${parts.length} (${p.length} chars) ---\n${p}`));

  const url = (process.env.DISCORD_WEBHOOK_URL || '').trim();
  const entry = { postedAt: new Date().toISOString(), dataDate: date, status: 'sent', parts };
  let failed = false;
  if (!url) {
    entry.status = 'dry-run';
    console.log('\nNo DISCORD_WEBHOOK_URL set: dry run, nothing posted.');
  } else {
    try {
      await postAll(url, parts);
      console.log('\nPosted to Discord.');
    } catch (err) {
      failed = true;
      entry.status = 'failed';
      entry.error = `Post failed after one retry (${err.message}).`;
      console.error('\n' + entry.error);
    }
  }

  fs.mkdirSync(path.dirname(FEED_FILE), { recursive: true });
  fs.writeFileSync(FEED_FILE, JSON.stringify(Demo.addToFeed(readFeed(), entry), null, 2) + '\n');
  if (failed) process.exit(2);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
