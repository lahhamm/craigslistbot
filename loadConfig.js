const fs = require('fs');
const path = require('path');

function loadConfig() {
  const configPath = path.join(__dirname, 'config.json');
  const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));

  if (process.env.NOTIFY_EMAIL) {
    config.notifyEmail = process.env.NOTIFY_EMAIL;
  }

  return config;
}

module.exports = { loadConfig };
