// netlify/functions/generate.js
// Single Claude API call → 9 sections as JSON
// Rate limited: IP-based + global daily cap

const ipTracker = {};
let dailyCount = 0;
let lastResetDate = new Date().toDateString();

function resetDailyIfNeeded() {
  const today = new Date().toDateString();
  if (today !== lastResetDate) {
    dailyCount = 0;
    lastResetDate = today;
    Object.keys(ipTracker).forEach(k => delete ipTracker[k]);
  }
}

function checkIPLimit(ip) {
  resetDailyIfNeeded();
  if (!ipTracker[ip]) ipTracker[ip] = { count: 0, date: new Date().toDateString() };
  if (ipTracker[ip].date !== new Date().toDateString()) {
    ipTracker[ip] = { count: 0, date: new Date().toDateString() };
  }
  return ipTracker[ip].count < 2;
}

function recordUsage(ip) {
  if (!ipTracker[ip]) ipTracker[ip] = { count: 0, date: new Date().toDateString() };
  ipTracker[ip].count++;
  dailyCount++;
}

exports.handler = async (event) => {
  const headers = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS'
  };

  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers, body: '' };
  }

  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, headers, body: JSON.stringify({ error: 'Method not allowed' }) };
  }

  const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
  const DAILY_CAP = parseInt(process.env.DAILY_CAP || '100', 10);

  if (!ANTHROPIC_API_KEY) {
    return {
      statusCode: 500, headers,
      body: JSON.stringify({ error: 'Service not configured. Please try again later.' })
    };
  }

  // Rate limiting
  resetDailyIfNeeded();
  const clientIP = event.headers['x-forwarded-for']?.split(',')[0]?.trim() || 'unknown';

  if (dailyCount >= DAILY_CAP) {
    return {
      statusCode: 429, headers,
      body: JSON.stringify({
        error: 'capacity',
        message: "We're at capacity today. Leave your email and we'll notify you when it's available again."
      })
    };
  }

  if (!checkIPLimit(clientIP)) {
    return {
      statusCode: 429, headers,
      body: JSON.stringify({
        error: 'limit',
        message: "You've used your 2 free generations for today. Come back tomorrow, or get the full system in the Masterclass."
      })
    };
  }

  // Parse input
  let input;
  try {
    input = JSON.parse(event.body);
  } catch {
    return { statusCode: 400, headers, body: JSON.stringify({ error: 'Invalid request.' }) };
  }

  const { niche, audience, vibe, experience, time, country } = input;

  if (!niche || !audience) {
    return { statusCode: 400, headers, body: JSON.stringify({ error: 'Missing required fields.' }) };
  }

  // Build the prompt
  const systemPrompt = `You are an expert halal digital product strategist. You help Muslims build ethical, faceless online businesses selling PDF guides.

RULES:
- Never use: "guaranteed", "effortlessly", "life-changing", "unstoppable", "six figures", "seven figures"
- Never make income promises or guarantees
- Use "bi'idhnillāh" instead of guarantees
- Tone: warm, practical, specific — like a knowledgeable neighbour, NOT a guru
- Every recommendation must be actionable TODAY, not vague motivation
- All advice must be halal-compliant

CRITICAL: Respond with ONLY a valid JSON object. No markdown fences. No backticks. No preamble. No explanation outside the JSON. Just the raw JSON object starting with { and ending with }.`;

  const userPrompt = `Create a complete halal digital business plan based on these inputs:

NICHE/TOPIC: ${niche}
TARGET AUDIENCE: ${audience}
BRAND VIBE: ${vibe}
EXPERIENCE LEVEL: ${experience}
DAILY TIME AVAILABLE: ${time}
COUNTRY: ${country}

Return a JSON object with exactly these 9 keys. Each value must be a string (use \\n for line breaks within the string):

{
  "niche": "5 specific PDF product ideas for this niche. For each: exact title, one-line description, who buys it, why it sells. End with your #1 recommendation and why. Be specific to the audience — no generic ideas.",

  "avatar": "Detailed buyer avatar: fictional name (culturally appropriate), age, location, family situation, job, daily routine, top 3 frustrations related to this niche, top 3 desires, what they have tried before, the exact sentence they would say to a friend about their problem, where they spend time online, what would make them buy a $27 PDF today.",

  "brand": "5 brand name suggestions (check Instagram handle format — no special chars, under 20 chars). For the top pick: 4-colour palette with HEX codes and usage (background, heading, accent, CTA). One Google Fonts pairing (heading + body). Brand voice: 3 do's, 3 don'ts. 3 Instagram bio variations (max 150 chars each).",

  "offer": "Define the core product: title, subtitle, format (PDF), page count estimate, price ($27), what is inside (7-9 sections with one-line descriptions). What makes this different from generic competitors. One-sentence pitch the buyer would share with a friend.",

  "content": "2-week Instagram content calendar. 10 posts: for each give type (carousel/reel/single), topic, hook (first line), CTA. Mix: 3 educational, 2 story, 2 opinion, 2 offer, 1 engagement. All faceless — no camera needed. Optimised for 2026 algorithm: DM shares > likes, caption keywords > hashtags.",

  "first_steps": "30-day action plan broken into 4 weeks. For each week: 3-4 specific tasks with tool needed and time estimate. Calibrated for ${time} per day. Week 1: setup. Week 2: create product. Week 3: build funnel. Week 4: launch and first sales. Every task must be concrete — 'Open Canva and create X' not 'Work on branding'.",

  "monetisation": "Revenue model: price ($27), realistic monthly sales targets for months 1/3/6/12. Traffic sources ranked by priority for someone in ${country}. Cost breakdown: platform fees (Gumroad ~15%), ad budget suggestions, free channels. Backend products: 3 ideas for future upsells with prices. Affiliate program: commission rate, how to recruit, expected contribution.",

  "tools": "Complete tool stack. For each tool: name, what it does, free or paid, and one-line setup instruction. Must include: AI (ChatGPT/Claude), design (Canva), sales platform (Gumroad), email (Beehiiv), automation (ManyChat), hosting (Netlify), analytics (GA4). Note any tools unavailable in ${country}.",

  "halal_check": "Halal compliance review of this specific business plan. Go through 5 checkpoints: 1) Is the product itself halal? 2) Is the marketing honest? 3) Are there any deceptive elements? 4) Does the pricing reflect real value? 5) Is the overall model aligned with Islamic ethics? For each checkpoint give a clear verdict and brief explanation. End with one du'a for barakah in this business."
}

Make every section specific to this person's niche, audience, and situation. No generic filler. If this person is in ${country}, account for local platform availability and payment methods.`;

  try {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 4096,
        system: systemPrompt,
        messages: [{ role: 'user', content: userPrompt }]
      })
    });

    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      console.error('API error:', response.status, errData);
      return {
        statusCode: 502, headers,
        body: JSON.stringify({
          error: 'api',
          message: 'Our AI is taking a break. Please try again in a moment.'
        })
      };
    }

    const data = await response.json();
    const text = data.content?.[0]?.text || '';

    let parsed;
    try {
      const cleaned = text.replace(/```json\s*/g, '').replace(/```\s*/g, '').trim();
      parsed = JSON.parse(cleaned);
    } catch (parseErr) {
      console.error('JSON parse error:', parseErr.message, 'Raw:', text.substring(0, 200));
      return {
        statusCode: 502, headers,
        body: JSON.stringify({
          error: 'parse',
          message: 'The AI response was unexpected. Please try again.'
        })
      };
    }

    // Verify all 9 keys exist
    const requiredKeys = ['niche', 'avatar', 'brand', 'offer', 'content', 'first_steps', 'monetisation', 'tools', 'halal_check'];
    for (const key of requiredKeys) {
      if (!parsed[key]) parsed[key] = 'This section could not be generated. Please try again.';
    }

    // Record successful usage
    recordUsage(clientIP);

    return {
      statusCode: 200, headers,
      body: JSON.stringify(parsed)
    };

  } catch (err) {
    console.error('Function error:', err);
    return {
      statusCode: 500, headers,
      body: JSON.stringify({
        error: 'server',
        message: 'Something went wrong on our end. Please try again in a moment.'
      })
    };
  }
};
