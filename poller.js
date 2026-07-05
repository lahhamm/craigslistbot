const cheerio = require('cheerio');
const { hasSeen, markSeen, getFeedHealth, recordFeedFailure, recordFeedSuccess } = require('./db');
const { matchesListing } = require('./filter');
const { isBuyerIntent } = require('./classify');
const { draftPitchEmail } = require('./draft');
const { notifyLead } = require('./notify');

// Real desktop Chrome UA. Craigslist's ?format=rss endpoint 403s unconditionally
// (RSS was discontinued site-wide ~2020), but plain search-page requests with a
// normal browser UA return 200 reliably in testing.
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const MAX_RETRIES = 3;
const RETRY_BASE_DELAY_MS = 3000;
const CONSECUTIVE_FAILURE_THRESHOLD = 3;
const SKIP_COOLDOWN_MS = 2 * 60 * 60 * 1000; // 2 hours
const MIN_INTER_FEED_DELAY_MS = 2000;
const MAX_INTER_FEED_DELAY_MS = 5000;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function randomDelay(minMs, maxMs) {
  return minMs + Math.random() * (maxMs - minMs);
}

async function fetchWithRetry(url) {
  let lastErr;

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      const response = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT },
        redirect: 'follow',
      });

      if (response.status === 403 || !response.ok) {
        lastErr = new Error(`HTTP ${response.status}`);
      } else {
        return await response.text();
      }
    } catch (err) {
      lastErr = err;
    }

    if (attempt < MAX_RETRIES) {
      const backoff = RETRY_BASE_DELAY_MS * attempt + Math.random() * 1000;
      await sleep(backoff);
    }
  }

  throw lastErr;
}

// Craigslist's search-results page is a client-rendered SPA with an empty <main>,
// but it also ships a hidden no-JS fallback (<ol class="cl-static-search-results">)
// that IS present in the raw server-rendered HTML. That fallback only carries
// title, link, price, and (sometimes) location — no post date and no
// description/snippet are present anywhere in this markup, so those two fields
// are always null/empty here rather than guessed.
function parseListings(html) {
  const $ = cheerio.load(html);
  const listings = [];

  $('ol.cl-static-search-results li.cl-static-search-result').each((_, el) => {
    const $el = $(el);
    const $link = $el.find('a').first();

    const link = $link.attr('href') || '';
    if (!link) return;

    const title = $el.find('.title').first().text().trim() || $el.attr('title') || '';
    const location = $el.find('.location').first().text().trim() || null;

    listings.push({
      title,
      link,
      postDate: null, // not available in Craigslist's static results markup
      description: '', // not available in Craigslist's static results markup
      location,
    });
  });

  return listings;
}

function listingIdFor(item) {
  return item.link;
}

async function processFeed(feed, config) {
  const health = getFeedHealth(feed.url);

  if (health.skip_until && new Date(health.skip_until) > new Date()) {
    console.log(
      `[poller] skipping "${feed.label}" — in cooldown until ${health.skip_until} after ${health.consecutive_failures} consecutive failures`
    );
    return { passed: 0, keywordRejected: 0, intentRejected: 0, alreadySeen: 0, totalScraped: 0, skipped: true };
  }

  let html;
  try {
    html = await fetchWithRetry(feed.url);
  } catch (err) {
    const consecutiveFailures = health.consecutive_failures + 1;

    if (consecutiveFailures >= CONSECUTIVE_FAILURE_THRESHOLD) {
      const skipUntil = new Date(Date.now() + SKIP_COOLDOWN_MS).toISOString();
      recordFeedFailure(feed.url, consecutiveFailures, skipUntil);
      console.error(
        `[poller] "${feed.label}" failed ${consecutiveFailures} consecutive cycles (${err.message}). Skipping until ${skipUntil}.`
      );
    } else {
      recordFeedFailure(feed.url, consecutiveFailures, null);
      console.error(
        `[poller] failed to fetch "${feed.label}" after retries: ${err.message} (consecutive failures: ${consecutiveFailures})`
      );
    }

    return { passed: 0, keywordRejected: 0, intentRejected: 0, alreadySeen: 0, totalScraped: 0, skipped: false };
  }

  recordFeedSuccess(feed.url);

  const items = parseListings(html);

  let passed = 0;
  let keywordRejected = 0;
  let intentRejected = 0;
  let alreadySeen = 0;

  if (items.length === 0) {
    console.warn(
      `[poller] "${feed.label}" returned HTTP 200 but 0 parsed listings — page may have changed shape or served a decoy/empty response. Check the selector against a fresh fetch if this persists.`
    );
  }

  for (const item of items) {
    const id = listingIdFor(item);
    if (!id) continue;

    if (hasSeen(id)) {
      alreadySeen++;
      continue;
    }

    const combinedText = `${item.title} ${item.description}`;
    const isMatch = matchesListing(combinedText, config.includeKeywords, config.excludeKeywords);

    markSeen(id);

    if (!isMatch) {
      keywordRejected++;
      continue;
    }

    const listing = { title: item.title, description: item.description, link: item.link };

    const isBuyer = await isBuyerIntent(listing);
    if (!isBuyer) {
      intentRejected++;
      continue;
    }

    passed++;

    const draft = await draftPitchEmail(listing, config);
    if (!draft) continue;

    await notifyLead(listing, draft, config.notifyEmail);
  }

  return { passed, keywordRejected, intentRejected, alreadySeen, totalScraped: items.length, skipped: false };
}

async function pollAllFeeds(config) {
  console.log(`[poller] starting poll run at ${new Date().toISOString()}`);

  for (let i = 0; i < config.feeds.length; i++) {
    const feed = config.feeds[i];

    if (i > 0) {
      await sleep(randomDelay(MIN_INTER_FEED_DELAY_MS, MAX_INTER_FEED_DELAY_MS));
    }

    const { passed, keywordRejected, intentRejected, alreadySeen, totalScraped, skipped } = await processFeed(
      feed,
      config
    );
    if (!skipped) {
      console.log(
        `[poller] feed "${feed.label}": ${totalScraped} scraped, ${alreadySeen} already-seen, ${passed} passed, ${keywordRejected} keyword-rejected, ${intentRejected} seller/spam-rejected`
      );
    }
  }

  console.log(`[poller] poll run complete at ${new Date().toISOString()}`);
}

module.exports = { pollAllFeeds };
