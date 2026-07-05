const Anthropic = require('@anthropic-ai/sdk');

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

const MODEL = process.env.DRAFT_MODEL || 'claude-haiku-4-5-20251001';

const SYSTEM_PROMPT = [
  'You write short, direct cold pitch emails.',
  'No em dashes. No hedging or filler.',
  'One clear offer with a price.',
  "End with the sender's name.",
].join(' ');

function buildUserPrompt({ title, description, myServices, myName }) {
  return `Here's a Craigslist listing:
Title: ${title}
Description: ${description}

My services: ${myServices}
Write a pitch email offering to do this job. Include subject line. Sign as ${myName}.`;
}

function parseDraft(rawText) {
  const lines = rawText.split('\n');
  let subject = '';
  let bodyStartIndex = 0;

  for (let i = 0; i < lines.length; i++) {
    // Strip leading markdown emphasis (**, *, _) before matching, since models
    // sometimes bold the subject line (e.g. "**Subject: ...**").
    const stripped = lines[i].trim().replace(/^[*_]+|[*_]+$/g, '');
    const match = stripped.match(/^subject:\s*(.*)$/i);
    if (match) {
      subject = match[1].trim();
      bodyStartIndex = i + 1;
      break;
    }
  }

  const body = lines
    .slice(bodyStartIndex)
    .join('\n')
    .trim();

  return {
    subject: subject || 'Re: your Craigslist listing',
    body: body || rawText.trim(),
  };
}

async function draftPitchEmail(listing, config) {
  const userPrompt = buildUserPrompt({
    title: listing.title,
    description: listing.description,
    myServices: config.myServices,
    myName: config.myName,
  });

  const call = () =>
    anthropic.messages.create({
      model: MODEL,
      max_tokens: 600,
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: userPrompt }],
    });

  let response;
  try {
    response = await call();
  } catch (err) {
    console.error(`[draft] first attempt failed for "${listing.title}": ${err.message}. Retrying once...`);
    try {
      response = await call();
    } catch (err2) {
      console.error(`[draft] retry failed for "${listing.title}": ${err2.message}. Skipping.`);
      return null;
    }
  }

  const rawText = response.content
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join('\n');

  return parseDraft(rawText);
}

module.exports = { draftPitchEmail };
