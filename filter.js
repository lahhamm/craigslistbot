function matchesListing(text, includeKeywords, excludeKeywords) {
  const lower = text.toLowerCase();

  const excluded = excludeKeywords.some((kw) => lower.includes(kw.toLowerCase()));
  if (excluded) return false;

  const included = includeKeywords.some((kw) => lower.includes(kw.toLowerCase()));
  return included;
}

module.exports = { matchesListing };
