export type AiLikelihoodTier = 'low' | 'possible' | 'likely' | 'very-likely';

export interface AiContentAssessment {
  score: number;
  tier: AiLikelihoodTier;
  tierLabel: string;
  shortLabel: string;
  reasons: string[];
  blockedByChannel: boolean;
}

interface SignalRule {
  pattern: RegExp;
  weight: number;
  reason: string;
}

const STRONG_TITLE_AI_RULES: SignalRule[] = [
  {
    pattern: /\b(ai[\s-]generated|made\s+with\s+ai|created\s+with\s+ai|generated\s+with\s+ai|100%\s+ai)\b/i,
    weight: 55,
    reason: 'Explicit AI-generated label',
  },
  {
    pattern: /\b(sora|runway\s*gen[\s-]*\d*|kling\s*ai|pika\s*labs|luma\s*dream\s*machine|heygen|elevenlabs|suno\s*ai|udio\s*ai|veo\s*[23]|midjourney)\b/i,
    weight: 52,
    reason: 'Generative AI tool tag',
  },
  {
    pattern: /\b(ai\s+(short\s+film|movie\s+trailer|trailer|animation|cartoon|music\s+video|cover|voice|slop|story|stories|history|documentary))\b/i,
    weight: 48,
    reason: 'AI media format',
  },
  {
    pattern: /\b(text[\s-]to[\s-]video|synthetic\s+media|voice\s+clon(e|ing)|deepfake|faceless\s+(youtube|channel))\b/i,
    weight: 46,
    reason: 'Synthetic generation cue',
  },
  {
    pattern: /\b(what\s+if\b.*\bmade\s+by\s+ai|reimagined\s+(by|with)\s+ai|rendered\s+by\s+ai|ai\s+version)\b/i,
    weight: 44,
    reason: 'AI reimagining prompt',
  },
];

const SECONDARY_TITLE_AI_RULES: SignalRule[] = [
  {
    pattern: /\b(chatgpt|gpt[\s-]*[45o]|midjourney|stable\s+diffusion|flux\s+ai|comfyui|prompt\s+engineering)\b/i,
    weight: 22,
    reason: 'AI tooling keyword',
  },
  {
    pattern: /\b(unreal\s+engine\s+5\s+ai|ai\s+voiceover|tts\s+story|reddit\s+stories\s+bot)\b/i,
    weight: 26,
    reason: 'Automated narration pattern',
  },
  {
    pattern: /(?:^|\s)(#ai\b|#aishorts\b|#aigenerated\b|#sora\b|#midjourney\b|#aivideo\b)/i,
    weight: 34,
    reason: 'AI hashtag',
  },
];

const CHANNEL_AI_RULES: SignalRule[] = [
  {
    pattern: /(?:^|[\s|._-])(ai|a\.i\.)(?:$|[\s|._-])/i,
    weight: 42,
    reason: 'AI channel identifier',
  },
  {
    pattern: /\b(ai\s*(shorts|stories|tales|history|music|hub|lab|studio|visions|cinema|dreams|slop|chronicles|universe|explained))\b/i,
    weight: 46,
    reason: 'AI-focused channel name',
  },
  {
    pattern: /\b(synth(etic)?|neural|gen[\s-]*ai|auto[\s-]*shorts|prompt|sora)\b/i,
    weight: 28,
    reason: 'Synthetic channel keyword',
  },
];

const HUMAN_COUNTER_SIGNALS: RegExp[] = [
  /\b(podcast|full\s+interview|livestream|live\s+session|acoustic|unboxing|vlog|behind\s+the\s+scenes|field\s+recording)\b/i,
];

export function normalizeChannelKey(channel?: string): string {
  return (channel || '').trim().toLowerCase().replace(/^@/, '');
}

export function assessAiContentLikelihood(input: {
  title?: string;
  channelTitle?: string;
  url?: string;
  descriptionSnippet?: string;
  hiddenChannels?: string[];
}): AiContentAssessment {
  const title = (input.title || '').trim();
  const channel = (input.channelTitle || '').trim();
  const desc = (input.descriptionSnippet || '').trim();
  const url = (input.url || '').trim();

  const hiddenSet = new Set((input.hiddenChannels || []).map(normalizeChannelKey).filter(Boolean));
  const normChannel = normalizeChannelKey(channel);
  const blockedByChannel = Boolean(normChannel && hiddenSet.has(normChannel));

  let score = 4; // low baseline probability
  const reasons: string[] = [];

  if (blockedByChannel) {
    score = Math.max(score, 90);
    reasons.push('Hidden channel list match');
  }

  const textBody = `${title} ${desc}`;
  for (const rule of STRONG_TITLE_AI_RULES) {
    if (rule.pattern.test(textBody)) {
      score += rule.weight;
      if (!reasons.includes(rule.reason)) reasons.push(rule.reason);
    }
  }

  for (const rule of SECONDARY_TITLE_AI_RULES) {
    if (rule.pattern.test(textBody)) {
      score += rule.weight;
      if (!reasons.includes(rule.reason)) reasons.push(rule.reason);
    }
  }

  if (channel) {
    for (const rule of CHANNEL_AI_RULES) {
      if (rule.pattern.test(channel)) {
        score += rule.weight;
        if (!reasons.includes(rule.reason)) reasons.push(rule.reason);
      }
    }
  }

  if (url && /(\/ai-shorts|civitai\.com|suno\.com|udio\.com|runwayml\.com)/i.test(url)) {
    score += 36;
    reasons.push('AI media domain');
  }

  // Soft counterbalance only when no strong explicit label matched
  if (score < 45 && HUMAN_COUNTER_SIGNALS.some((re) => re.test(textBody))) {
    score = Math.max(2, score - 8);
  }

  const clamped = Math.max(2, Math.min(99, Math.round(score)));

  let tier: AiLikelihoodTier = 'low';
  let tierLabel = 'Low AI';
  if (clamped >= 70) {
    tier = 'very-likely';
    tierLabel = 'High AI';
  } else if (clamped >= 45) {
    tier = 'likely';
    tierLabel = 'Likely AI';
  } else if (clamped >= 20) {
    tier = 'possible';
    tierLabel = 'Possible AI';
  }

  if (reasons.length === 0) {
    reasons.push('No generative markers');
  }

  return {
    score: clamped,
    tier,
    tierLabel,
    shortLabel: `AI ${clamped}% · ${tierLabel}`,
    reasons,
    blockedByChannel,
  };
}

export function shouldHideAiItem(
  assessment: AiContentAssessment,
  hideAiContent: boolean,
  threshold = 45
): boolean {
  if (!hideAiContent) return false;
  return assessment.blockedByChannel || assessment.score >= threshold;
}
