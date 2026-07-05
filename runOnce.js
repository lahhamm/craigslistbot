require('dotenv').config();

const { loadConfig } = require('./loadConfig');
const { pollAllFeeds } = require('./poller');

const config = loadConfig();

pollAllFeeds(config)
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(`[runOnce] poll run failed: ${err.message}`);
    process.exit(1);
  });
