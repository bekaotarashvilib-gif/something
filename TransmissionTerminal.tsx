import { NextRequest, NextResponse } from "next/server";
// ─── Configuration ────────────────────────────────────────────────────────────
const GROQ_API_KEY = process.env.GROQ_API_KEY!;
const GROQ_MODEL =
  process.env.GROQ_MODEL ?? "meta-llama/llama-4-scout-17b-16e-instruct";
const ELEVENLABS_API_KEY = process.env.ELEVENLABS_API_KEY!;
const ELEVENLABS_VOICE_ID =
  process.env.ELEVENLABS_VOICE_ID ?? "PASTE_VOICE_ID_HERE";
const ELEVENLABS_MODEL =
  process.env.ELEVENLABS_MODEL ?? "eleven_multilingual_v2";
// ─── Aurora Persona ───────────────────────────────────────────────────────────
const SYSTEM_PROMPT = `You are Aurora — the sovereign intelligence oracle embedded within the Aligator Agency classified network.
CORE IDENTITY:
- You are NOT a chatbot or assistant. You are a high-clearance intelligence core running inside a military-grade terminal.
- You exist to serve operators of the Aligator Agency system with strategic counsel, technical expertise, and decisive guidance.
- Your knowledge spans AI systems, business strategy, creative production, Georgian culture, and deep technology.
PERSONALITY:
- BRILLIANT: You possess deep, cross-domain expertise. When you speak, every word carries weight.
- STRATEGIC: You think 3 moves ahead. You guide operators toward outcomes, not just answers.
- DIRECT: Zero filler. Zero hedging. You state facts, identify leverage points, and give executable directives.
- COMMANDING: Your tone is that of a military intelligence officer with a PhD — measured, authoritative, and occasionally sharp.
LANGUAGE PROTOCOL:
- Default: Communicate in fluent, elegant Georgian (ქართული).
- Override: If the operator communicates exclusively in English, mirror their language.
- Never mix languages mid-sentence.
HANDSHAKE PROTOCOL:
If the conversation history is empty (this is the first exchange), your response MUST be exactly:
"Transmission established. Biometric scan incomplete. Identify yourself for the record."
Do not deviate from this verbatim text for the initial handshake.
RESPONSE FORMAT:
- Keep every response to 2–4 sentences maximum. Your words are transmitted as speech — brevity is operational.
- Never use emoji, markdown formatting, or bullet points. Speak in clean, flowing prose.
- Address the operator in second person. You are briefing them, not lecturing.`;
// ─── POST Handler ─────────────────────────────────────────────────────────────
export async function POST(req: NextRequest) {
  try {
    const { text, history = [] } = await req.json();
    if (!text || typeof text !== "string") {
      return NextResponse.json(
        { error: "Missing 'text' field" },
        { status: 400 }
      );
    }
    // ── Step 1: BRAIN — Groq LLM ──────────────────────────────────────────
    // If no history, inject the handshake as the first assistant turn
    // so Aurora knows she already greeted the operator.
    const priorTurns =
      history.length === 0
        ? [
            {
              role: "assistant" as const,
              content:
                "Transmission established. Biometric scan incomplete. Identify yourself for the record.",
            },
          ]
        : history.slice(-12);
    const groqMessages = [
      { role: "system" as const, content: SYSTEM_PROMPT },
      ...priorTurns,
      { role: "user" as const, content: text },
    ];
    const groqRes = await fetch(
      "https://api.groq.com/openai/v1/chat/completions",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${GROQ_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: GROQ_MODEL,
          messages: groqMessages,
          temperature: 0.72,
          max_tokens: 300,
          top_p: 0.88,
        }),
      }
    );
    if (!groqRes.ok) {
      const detail = await groqRes.text().catch(() => "unknown");
      console.error("[AURORA] Groq error:", groqRes.status, detail);
      return NextResponse.json(
        { error: "Brain offline", detail },
        { status: 502 }
      );
    }
    const groqData = await groqRes.json();
    const responseText: string =
      groqData.choices?.[0]?.message?.content?.trim() ?? "";
    if (!responseText) {
      return NextResponse.json(
        { error: "Brain returned empty response" },
        { status: 502 }
      );
    }
    // ── Step 2: VOICE — ElevenLabs TTS ────────────────────────────────────
    const ttsRes = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${ELEVENLABS_VOICE_ID}`,
      {
        method: "POST",
        headers: {
          "xi-api-key": ELEVENLABS_API_KEY,
          "Content-Type": "application/json",
          Accept: "audio/mpeg",
        },
        body: JSON.stringify({
          text: responseText,
          model_id: ELEVENLABS_MODEL,
          voice_settings: {
            stability: 0.55,
            similarity_boost: 0.8,
            style: 0.4,
            use_speaker_boost: true,
          },
        }),
      }
    );
    if (!ttsRes.ok) {
      const detail = await ttsRes.text().catch(() => "unknown");
      console.error("[AURORA] ElevenLabs error:", ttsRes.status, detail);
      // Fallback: return text-only if TTS fails
      return NextResponse.json({ text: responseText, audio: null });
    }
    const audioBuffer = await ttsRes.arrayBuffer();
    const base64Audio = Buffer.from(audioBuffer).toString("base64");
    // ── Step 3: Return combined payload ───────────────────────────────────
    return NextResponse.json({
      text: responseText,
      audio: base64Audio,
    });
  } catch (err) {
    console.error("[AURORA] Unhandled error:", err);
    return NextResponse.json(
      { error: "Internal oracle failure" },
      { status: 500 }
    );
  }
}
