const Anthropic = require('@anthropic-ai/sdk');

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

const MODEL = process.env.DRAFT_MODEL || 'claude-haiku-4-5-20251001';

const SYSTEM_PROMPT = 'You classify Craigslist listings. Answer with exactly one word: "buyer" or "seller".';

function buildUserPrompt({ title, description }) {
  return `Title: ${title}
Description: ${description}

Is this person requesting a service to be built/done for them (buyer), or are they advertising their own service/product/business (seller)? Also answer "seller" for any survey, paid-offer, work-from-home, or gig-mill spam listings that aren't real service requests.`;
}

function parseVerdict(rawText) {
  const normalized = rawText.trim().toLowerCase().replace(/[^a-z]/g, '');
  if (normalized === 'buyer') return 'buyer';
  if (normalized === 'seller') return 'seller';
  return null;
}

// Fails closed: any error, unexpected response, or ambiguous verdict is treated
// as "not a buyer" so the listing never reaches the (more expensive) draft step.
async function isBuyerIntent(listing) {
  const userPrompt = buildUserPrompt({ title: listing.title, description: listing.description });

  const call = () =>
    anthropic.messages.create({
      model: MODEL,
      max_tokens: 10,
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: userPrompt }],
    });

  let response;
  try {
    response = await call();
  } catch (err) {
    console.error(`[classify] first attempt failed for "${listing.title}": ${err.message}. Retrying once...`);
    try {
      response = await call();
    } catch (err2) {
      console.error(`[classify] retry failed for "${listing.title}": ${err2.message}. Skipping (fail closed).`);
      return false;
    }
  }

  const rawText = response.content
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join('');

  const verdict = parseVerdict(rawText);

  if (verdict === null) {
    console.error(
      `[classify] unexpected response for "${listing.title}": "${rawText.trim()}". Skipping (fail closed).`
    );
    return false;
  }

  if (verdict === 'seller') {
    console.log(`[classify] skipping seller/spam listing: "${listing.title}"`);
    return false;
  }

  return true;
}

module.exports = { isBuyerIntent };
