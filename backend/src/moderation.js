// Content check for player listings, through OpenAI's moderation endpoint (free to use).
// The name, ticker and description go in as text and the re-encoded icon as an image, in one call.
//
// Fails closed: with no OPENAI_API_KEY, or if OpenAI can't be reached, listing is refused with
// a 503 instead of letting unchecked pictures through.
import { config } from './config.js';

export class ModerationError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

// Resolves to { flagged, categories: ['sexual', ...] }. Throws ModerationError (503) if it can't check.
export async function moderate({ text, jpeg }, { apiKey = config.openaiApiKey, fetchFn = fetch } = {}) {
  if (!apiKey) {
    throw new ModerationError('Listing new memes is switched off until the server has an OPENAI_API_KEY for moderation', 503);
  }
  let res;
  try {
    res = await fetchFn('https://api.openai.com/v1/moderations', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: config.moderationModel,
        input: [
          { type: 'text', text },
          { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${jpeg.toString('base64')}` } },
        ],
      }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    console.error('Moderation request failed:', err.message);
    throw new ModerationError("The content check couldn't be reached. Try again in a minute.", 503);
  }
  if (!res.ok) {
    console.error('Moderation request failed:', res.status, (await res.text().catch(() => '')).slice(0, 300));
    throw new ModerationError("The content check isn't working right now. Try again in a minute.", 503);
  }
  const body = await res.json();
  const result = body?.results?.[0];
  if (!result) throw new ModerationError("The content check isn't working right now. Try again in a minute.", 503);
  return judge(result);
}

// Flagged by OpenAI, or any category at or above our own threshold.
export function judge(result, threshold = config.moderationThreshold) {
  const scores = result.category_scores ?? {};
  const categories = Object.keys(scores).filter((c) => result.categories?.[c] || scores[c] >= threshold);
  return { flagged: !!result.flagged || categories.length > 0, categories };
}
