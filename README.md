# 🔭 SIS & Auction Alert Bot

**A morning message that tells a search team where it is winning or losing the ad auction, before anyone opens Google Ads.**

> Demo with made-up data. Every campaign, number and name here is invented.
> **Live demo feed:** [sis-auction-alert-bot.vercel.app](https://sis-auction-alert-bot.vercel.app)

## The problem
Paid search teams usually find auction problems late. A campaign hits its budget cap by noon, a competitor outbids you on your best keywords, or a campaign quietly under-spends. Someone spots it days later while digging through reports. By then the qualified leads are gone.

The numbers that warn you early (**Search Impression Share**, share lost to **rank**, share lost to **budget**, and **budget pacing**) are all in Google Ads. But nobody checks them for every campaign every morning.

## What it does
Every morning the bot posts **one message** to the team's chat (Discord or Slack). For each Search campaign it covers yesterday:

- **Budget pace:** spend against the budget that was live that day.
- **Top impression share:** how often the ads showed at the top.
- **Share lost to rank:** visibility lost because bids or ad quality weren't strong enough.
- **Share lost to budget:** visibility lost because the money ran out.

Each metric gets a plain traffic-light label. Each campaign gets one **verdict**, and the message lists problems first:

| Verdict | Rule |
|---|---|
| 🚨 **Losing the Auction** | any red |
| ⚔️ **Holding Ground** | two or more yellows |
| 🥇 **Winning the Auction** | no red, at most one yellow |

Campaigns that are losing or holding get a full card plus a **one-line hint on what to check**. Winners fold into one line. That way the team reads the problems first and the good news last.

### Sample message
```text
🔭 SIS & Auction Alert · Sat 31 Oct 2026 (yesterday)
Account: Budget ₹65,800 · Spent ₹64,065 (97% · On Pace)
🚨 3 losing · ⚔️ 1 holding · 🥇 2 winning

🚨 LOSING THE AUCTION
Google_Generic_P1_C05 · ₹15,001 of ₹15,900 · On Pace · CTR 5.4%
   Top IS 12% Buried · Rank lost 70% ▲9 Outranked · Budget lost 5% ▼7 Fully Funded
   👉 Rank is the problem: check bids, ad relevance and landing page.
...
⚔️ HOLDING GROUND
Google_Generic_P2_C06 · ₹11,092 of ₹10,500 · On Pace · CTR 4.6%
   Top IS 23% In the Race · Rank lost 44% ▼7 Rank Slipping · Budget lost 22% ▲10 Budget Squeeze
   👉 Losing on rank and budget: fix bids and relevance first, then add budget.

🥇 WINNING THE AUCTION
Google_Brand_P1_C01 · ₹11,046 · Top Spot · Rank Solid · Fully Funded
Google_Brand_P2_C02 · ₹7,640 · Top Spot · Rank Solid · Fully Funded

▲▼ = change in points vs the 7-day average
```

### The labels
| Metric | 🟢 Good | 🟡 Watch | 🔴 Act |
|---|---|---|---|
| Budget pace | On Pace (±10%) | Running Hot / Running Cold (10–25% off) | Overheating / Stalled (> 25% off) |
| Top impression share | Top Spot (≥ 50%) | In the Race (20–50%) | Buried (< 20%) |
| Lost to rank | Rank Solid (< 20%) | Rank Slipping (20–50%) | Outranked (> 50%) |
| Lost to budget | Fully Funded (< 10%) | Budget Squeeze (10–30%) | Budget Capped (> 30%) |

Missing data shows as ⚪ **No Signal** (or **No Budget**). It counts like a yellow, so a campaign with gaps can never look like a winner by accident.

## How it works (simple version)
1. **GitHub Actions** runs the bot every morning at 9:00 India time. It's free and needs no server.
2. The bot reads the campaign data, labels each metric, picks a verdict and writes the message.
3. It posts to a Discord channel through a webhook, which is kept as a GitHub secret. If the post fails, it **retries once**. If it fails again, it records an error card and marks the run as failed, so nothing fails silently.
4. A copy of each post goes into a **demo feed** page. On that page you can also **replay any day** in the two years of demo data.

The demo data ends in October 2026, so the daily run replays the same calendar day from the data. For example, 26 Nov 2026 shows 26 Nov 2025.

### Details that make it reliable
- Percentages are read by **what the field is**, not by how big the number looks, so 0.45% is never mistaken for 45%.
- Budget is judged against the budget **live on that day**, not today's budget.
- Only **Search** campaigns with impressions are counted. Include and exclude name filters are optional.
- Long messages split at campaign boundaries to stay under the chat's character limit.
- Indian number format (₹1,24,500). An account total line sits at the top. A short message goes out on days with no active campaigns.
- When rounding would make a number look like it sits in the wrong band, it shows one decimal: "19.7% Buried", not "20% Buried".

## Use it on a real account
`google-ads-script/sis_auction_alert.js` is a single file you can paste into **Google Ads → Tools → Bulk actions → Scripts**. Add your own webhook in `CONFIG` and schedule it daily. It reads yesterday plus the 7 days before it from one report.

> Note: Google Ads reports a campaign's *current* budget, so in the script version pacing uses today's budget. The demo uses each day's actual budget.

## Project layout
| Path | What |
|---|---|
| `src/settings.js` | Every threshold, label, emoji and hint in one place |
| `src/bot.js` | The logic: labels, verdicts, hints, message, splitting |
| `src/run.js` | Daily run: build, post, retry, save to feed |
| `src/demo.js` | Demo helpers (which day to replay, feed list) |
| `src/ads_script_main.js` | Google Ads Script entry point |
| `index.html` | Demo feed page (replay any day plus recent posts) |
| `data/` | Made-up campaign data used by the demo |
| `feed/feed.json` | Recent daily posts (written by the daily run) |
| `tests/` | 103 automated checks (label edges, verdicts, formatting, splitting, retry) |
| `scripts/build.rb` | Refreshes `data/`, the offline preview and the Google Ads Script file |

### Set it up yourself
1. Fork the repo. In your own Discord server, open **Channel settings → Integrations → Webhooks → New webhook** and copy the URL.
2. In GitHub go to **Settings → Secrets and variables → Actions → New secret**. Name it `DISCORD_WEBHOOK_URL` and paste the URL. A Slack webhook URL also works.
3. Open **Actions → Daily SIS & Auction Alert → Run workflow** to test it. You can type a date to replay a specific day.
4. Deploy the repo folder as a static site (for example on Vercel) to get the demo feed page.

Run the tests locally with `node tests/tests.js` and `node tests/ads_script_test.js`.

## Built with Claude
I'm a performance marketer, not a software engineer. I designed this bot (what to measure, the thresholds, the labels, the message layout and the hints), then built and tested it with Claude. It's a rebuild, with made-up data, of an alert my team used every morning.
