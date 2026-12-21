import type {
  CoachBatchRequest,
  CoachBatchResponse,
  CoachChatRequest,
  CoachChatResponse,
  CoachExplainRequest,
  CoachExplainResponse,
  CoachMovePayload,
  CoachProvider,
  CoachWhatIfRequest,
} from '../shared/types.js';

export const DEFAULT_MODELS: Record<CoachProvider, string> = {
  gemini: 'gemini-4-hydrogen',
  openai: 'gpt-4o-mini',
  anthropic: 'claude-3-5-sonnet-latest',
};

const SYSTEM_PROMPT = `You are Coach Chessley, an encouraging, razor-sharp chess coach inspired by Chess.com's Game Review Coach.
You coach an intermediate player (roughly 1000-1600 Elo).

STRICT GROUNDING RULES (NEVER VIOLATE):
1. Stockfish is the ONLY source of truth for move evaluations, best moves, and variations.
2. NEVER invent moves, squares, pieces, or tactics that contradict the provided Stockfish data or FEN.
3. Explicitly reference the concrete SAN moves and tactical motifs provided (e.g., discovered check, fork, pin, skewer, hanging piece, missed mate, back-rank threat, sacrifice).
4. Explain *why* a move was good or bad in plain, memorable English suited to a 1000-1600 player—avoid raw centipawn jargon unless helpful; translate eval swings into material/king-safety/tactical terms.
5. Keep each explanation crisp (2-3 short sentences) plus a punchy 1-sentence takeaway.
6. Output ONLY valid JSON matching the requested schema—no markdown fences, no extra prose.`;

function getApiKey(provider: CoachProvider, headerOverride?: string): string {
  if (headerOverride && headerOverride.trim().length > 0) {
    return headerOverride.trim();
  }
  if (provider === 'gemini') return process.env.GEMINI_API_KEY || '';
  if (provider === 'openai') return process.env.OPENAI_API_KEY || '';
  return process.env.ANTHROPIC_API_KEY || '';
}

export function getConfiguredProviders() {
  return {
    gemini: Boolean(process.env.GEMINI_API_KEY),
    openai: Boolean(process.env.OPENAI_API_KEY),
    anthropic: Boolean(process.env.ANTHROPIC_API_KEY),
  };
}

function formatMoveContext(move: CoachMovePayload): string {
  const mover = move.side === 'w' ? 'White' : 'Black';
  const isUser = move.side === move.userSide ? 'the student' : 'the opponent';
  const motifsText =
    move.motifs.length > 0
      ? move.motifs
          .map((m) => `- [${m.isMissed ? 'MISSED TACTIC' : 'TACTIC'}] ${m.label}: ${m.summary}`)
          .join('\n')
      : '- None detected automatically';

  return `Move ${move.moveNumber}${move.side === 'w' ? '.' : '...'} ${move.playedSan} (played by ${mover}, ${isUser})
Classification: ${move.classification.toUpperCase()}
Opening: ${move.openingName || 'N/A'}
FEN before move: ${move.fenBefore}
FEN after move: ${move.fenAfter}
Evaluation before -> after (White perspective): ${move.evalBefore} -> ${move.evalAfter}
Stockfish best move: ${move.bestMoveSan}
Stockfish best line: ${move.bestLineSan.slice(0, 6).join(' ') || move.bestMoveSan}
Opponent best reply / refutation after played move: ${move.refutationLineSan.slice(0, 6).join(' ') || 'N/A'}
Detected tactical facts:
${motifsText}`;
}

async function callGemini(apiKey: string, model: string, userPrompt: string): Promise<string> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent`;

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: SYSTEM_PROMPT }],
      },
      contents: [
        {
          role: 'user',
          parts: [{ text: userPrompt }],
        },
      ],
      generationConfig: {
        temperature: 0.4,
        responseMimeType: 'application/json',
      },
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Gemini API error (${response.status}): ${errText.slice(0, 300)}`);
  }

  const data = (await response.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error('Gemini returned an empty response.');
  return text;
}

async function callOpenAI(apiKey: string, model: string, userPrompt: string): Promise<string> {
  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.4,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: userPrompt },
      ],
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`OpenAI API error (${response.status}): ${errText.slice(0, 300)}`);
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = data.choices?.[0]?.message?.content;
  if (!text) throw new Error('OpenAI returned an empty response.');
  return text;
}

async function callAnthropic(apiKey: string, model: string, userPrompt: string): Promise<string> {
  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model,
      max_tokens: 1800,
      temperature: 0.4,
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: userPrompt }],
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Anthropic API error (${response.status}): ${errText.slice(0, 300)}`);
  }

  const data = (await response.json()) as {
    content?: Array<{ type: string; text?: string }>;
  };
  const text = data.content?.find((c) => c.type === 'text')?.text;
  if (!text) throw new Error('Anthropic returned an empty response.');
  return text;
}

function parseJsonResponse<T>(raw: string): T {
  const trimmed = raw.trim();
  const stripped = trimmed
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  return JSON.parse(stripped) as T;
}

async function invokeLlm(
  provider: CoachProvider,
  model: string,
  userPrompt: string,
  headerKeyOverride?: string
): Promise<{ raw: string; resolvedModel: string }> {
  const apiKey = getApiKey(provider, headerKeyOverride);
  if (!apiKey) {
    throw new Error(
      `No API key configured for ${provider}. Set ${provider.toUpperCase()}_API_KEY in .env (or enter a key in Settings).`
    );
  }
  const resolvedModel = model.trim() || DEFAULT_MODELS[provider];

  let raw: string;
  if (provider === 'gemini') {
    raw = await callGemini(apiKey, resolvedModel, userPrompt);
  } else if (provider === 'openai') {
    raw = await callOpenAI(apiKey, resolvedModel, userPrompt);
  } else {
    raw = await callAnthropic(apiKey, resolvedModel, userPrompt);
  }
  return { raw, resolvedModel };
}

export async function explainSingleMove(
  req: CoachExplainRequest,
  headerKeyOverride?: string
): Promise<CoachExplainResponse> {
  const prompt = `Student level: ${req.playerSkillBand || 'Intermediate (1000-1600 Elo)'}

Analyze this single chess move strictly using the verified Stockfish data below:
${formatMoveContext(req.move)}

Return ONLY JSON with this exact shape:
{
  "headline": "Short 3-6 word coach headline (e.g., 'Missed a Discovered Check!' or 'Clinical Knight Fork')",
  "explanation": "2-3 clear sentences explaining what happened, referencing the exact move, missed tactic or refutation from Stockfish.",
  "takeaway": "1 short actionable chess habit or rule of thumb for next time."
}`;

  const { raw, resolvedModel } = await invokeLlm(req.provider, req.model, prompt, headerKeyOverride);
  const parsed = parseJsonResponse<{ headline?: string; explanation?: string; takeaway?: string }>(raw);

  return {
    headline: parsed.headline || `${req.move.playedSan} — ${req.move.classification}`,
    explanation: parsed.explanation || 'Review the engine line on the board to see the best continuation.',
    takeaway: parsed.takeaway || 'Always scan checks, captures, and threats before moving.',
    provider: req.provider,
    model: resolvedModel,
  };
}

export async function explainKeyMomentsBatch(
  req: CoachBatchRequest,
  headerKeyOverride?: string
): Promise<CoachBatchResponse> {
  const limitedMoves = req.moves.slice(0, 12);
  const blocks = limitedMoves.map((m) => `--- PLY ${m.ply} ---\n${formatMoveContext(m)}`).join('\n\n');

  const prompt = `Student level: ${req.playerSkillBand || 'Intermediate (1000-1600 Elo)'}

Explain each of these key moments from a single chess game strictly using the Stockfish facts provided.
Make sure every missed discovered check, fork, pin, skewer, hanging piece, or forced mate is called out clearly and enthusiastically!

${blocks}

Return ONLY JSON with this exact shape:
{
  "items": [
    {
      "ply": 14,
      "headline": "Short 3-6 word coach headline",
      "explanation": "2-3 concise sentences grounded in the exact Stockfish line and motifs.",
      "takeaway": "1 short memorable tip."
    }
  ]
}`;

  const { raw, resolvedModel } = await invokeLlm(req.provider, req.model, prompt, headerKeyOverride);
  const parsed = parseJsonResponse<{
    items?: Array<{ ply: number; headline: string; explanation: string; takeaway: string }>;
  }>(raw);

  return {
    items: Array.isArray(parsed.items) ? parsed.items : [],
    provider: req.provider,
    model: resolvedModel,
  };
}

export async function explainWhatIf(
  req: CoachWhatIfRequest,
  headerKeyOverride?: string
): Promise<CoachExplainResponse> {
  const mover = req.side === 'w' ? 'White' : 'Black';
  const motifsText =
    req.motifs.length > 0
      ? req.motifs.map((m) => `- ${m.label}: ${m.summary}`).join('\n')
      : '- None detected';

  const prompt = `Student level: ${req.playerSkillBand || 'Intermediate (1000-1600 Elo)'}
The student is exploring an alternative ("What if?") move during Game Review.

Position FEN before move: ${req.fenBefore}
Side to move: ${mover}
Move actually played in the game: ${req.originalPlayedSan}
Stockfish's best move: ${req.bestMoveSan} (eval ${req.evalBest}, line: ${req.bestLineSan.slice(0, 6).join(' ')})
Student's "What if?" candidate move: ${req.candidateMoveSan} (eval ${req.evalCandidate}, Stockfish continuation: ${req.candidateLineSan.slice(0, 6).join(' ')})
Detected tactical motifs on candidate/best:
${motifsText}
Student question: ${req.question || `Why does ${req.candidateMoveSan} work or fail compared to ${req.bestMoveSan}?`}

Return ONLY JSON with this exact shape:
{
  "headline": "Short 3-6 word verdict on the candidate move",
  "explanation": "2-3 clear sentences explaining concretely why ${req.candidateMoveSan} works or fails using Stockfish's exact continuation.",
  "takeaway": "1 concise takeaway comparing the candidate idea to ${req.bestMoveSan}."
}`;

  const { raw, resolvedModel } = await invokeLlm(req.provider, req.model, prompt, headerKeyOverride);
  const parsed = parseJsonResponse<{ headline?: string; explanation?: string; takeaway?: string }>(raw);

  return {
    headline: parsed.headline || `What if ${req.candidateMoveSan}?`,
    explanation: parsed.explanation || 'Compare Stockfish’s continuation with the best move arrow.',
    takeaway: parsed.takeaway || `Compare how the opponent responds to ${req.candidateMoveSan} versus ${req.bestMoveSan}.`,
    provider: req.provider,
    model: resolvedModel,
  };
}

export async function chatWithCoach(
  req: CoachChatRequest,
  headerKeyOverride?: string
): Promise<CoachChatResponse> {
  const historyLines = req.messages
    .slice(-10)
    .map((m) => `${m.role === 'user' ? 'Student' : 'Coach'}: ${m.text}`)
    .join('\n');

  const extraEvalBlock = req.mentionedMoveEval
    ? `\nLive Stockfish check for the move the student mentioned (${req.mentionedMoveEval.san}):
- Evaluation after ${req.mentionedMoveEval.san}: ${req.mentionedMoveEval.evalLabel}
- Best continuation: ${req.mentionedMoveEval.lineSan.slice(0, 6).join(' ')}\n`
    : '';

  const prompt = `Student level: ${req.playerSkillBand || 'Intermediate (1000-1600 Elo)'}
You are having an interactive follow-up conversation with the student about a specific move from their game.
Answer their latest question or disagreement directly, warmly, and concretely!
Always stay 100% faithful to Stockfish's lines and the board FEN below—never invent illegal moves or fake material counts. If they push back on a sacrifice (e.g., "the king just takes my bishop!"), walk them clearly through what happens right after the capture using the exact Stockfish line, comparing material + king safety + activity versus the move they played.

VERIFIED POSITION & STOCKFISH DATA:
${formatMoveContext(req.move)}
${req.initialCoachSummary ? `Previous coach summary: ${req.initialCoachSummary}\n` : ''}${extraEvalBlock}
CONVERSATION SO FAR:
${historyLines}

Reply to the student's latest message in 2-5 clear, conversational sentences.
Return ONLY JSON with this exact shape:
{
  "reply": "Your direct, encouraging, Stockfish-grounded answer to the student's question."
}`;

  const { raw, resolvedModel } = await invokeLlm(req.provider, req.model, prompt, headerKeyOverride);
  const parsed = parseJsonResponse<{ reply?: string }>(raw);

  return {
    reply: parsed.reply || 'Look at Stockfish’s continuation step by step using Show Best Line to see how the tactic plays out.',
    provider: req.provider,
    model: resolvedModel,
  };
}
