require('dotenv').config();

const cron = require('node-cron');
const { loadConfig } = require('./loadConfig');
const { pollAllFeeds } = require('./poller');

const config = loadConfig();
const schedule = process.env.POLL_CRON || '*/35 * * * *';

async function runPoll() {
  try {
    await pollAllFeeds(config);
  } catch (err) {
    console.error(`[index] poll run failed: ${err.message}`);
  }
}

runPoll();

cron.schedule(schedule, runPoll);

console.log(`[index] craigslist-monitor running, polling on schedule "${schedule}"`);
