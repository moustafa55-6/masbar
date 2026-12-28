// Any OpenAI-compatible chat endpoint: Groq (free tier), a local Ollama server, and others.
export const GROQ_URL = "https://api.groq.com/openai/v1";

class ApiError extends Error {
  constructor(message, fatal = false) { super(message); this.fatal = fatal; }
}

export function chatTarget({ baseUrl = GROQ_URL, apiKey = "", model, fetchImpl = (...a) => fetch(...a), sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const headers = { "Content-Type": "application/json", ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) };
  return {
    name: model,
    async reply(system, user) {
      for (let attempt = 0; ; attempt++) {
        const res = await fetchImpl(`${baseUrl}/chat/completions`, {
          method: "POST", headers,
          body: JSON.stringify({ model, temperature: 0.2, max_tokens: 1500, ...(/gpt-oss/.test(model) ? { reasoning_effort: "low" } : {}), messages: [{ role: "system", content: system }, { role: "user", content: user }] }),
        });
        if (res.ok) {
          const data = await res.json();
          const text = data.choices?.[0]?.message?.content;
          if (!text) throw new ApiError("empty answer from the model");
          return text;
        }
        // free tiers limit requests per minute: wait and try again
        if (res.status === 429 && attempt < 5) {
          await sleep(Math.min(30, Number(res.headers.get("retry-after")) || 2 ** attempt * 2) * 1000);
          continue;
        }
        if (res.status === 401 || res.status === 403) throw new ApiError("The API key was refused.", true);
        if (res.status === 404) throw new ApiError(`Model "${model}" was not found.`, true);
        throw new ApiError(res.status === 429 ? "Rate limit reached." : `The API answered ${res.status}.`);
      }
    },
  };
}

export async function listModels({ baseUrl = GROQ_URL, apiKey, fetchImpl = (...a) => fetch(...a) }) {
  const res = await fetchImpl(`${baseUrl}/models`, { headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {} });
  if (!res.ok) throw new ApiError(res.status === 401 ? "The API key was refused." : `The API answered ${res.status}.`, true);
  return (await res.json()).data.map((m) => m.id).filter((id) => !/whisper|tts|guard|orpheus|compound/i.test(id)).sort();
}
