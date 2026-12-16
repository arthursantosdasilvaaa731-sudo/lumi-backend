// =====================================================================
// Lumi AI — Servidor (backend)
// Função: receber pedidos do app e repassar ao modelo de IA, guardando a
// chave de API AQUI no servidor (nunca no app Android).
// Sem dependências externas: só Node.js 18+.
// =====================================================================
import http from "node:http";
import fs from "node:fs";

// --- Carrega .env simples (se existir) ---
if (fs.existsSync(".env")) {
  for (const line of fs.readFileSync(".env", "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}

const CFG = {
  baseUrl: (process.env.AI_BASE_URL || "https://api.groq.com/openai/v1").replace(/\/$/, ""),
  apiKey: process.env.AI_API_KEY || "",
  modelChat: process.env.AI_MODEL_CHAT || "openai/gpt-oss-120b",
  modelCode: process.env.AI_MODEL_CODE || process.env.AI_MODEL_CHAT || "openai/gpt-oss-120b",
  port: Number(process.env.PORT || 3000),
  ratePerMin: Number(process.env.RATE_LIMIT_PER_MIN || 20),
  // Pesquisa na web (opcional, grátis): Tavily, plano Free = 1.000 créditos/mês, sem cartão.
  tavilyKey: process.env.TAVILY_API_KEY || "",
  modelRouter: process.env.AI_MODEL_ROUTER || "openai/gpt-oss-20b",
};

const configured = () =>
  Boolean(CFG.baseUrl && CFG.modelChat && (CFG.apiKey || CFG.baseUrl.includes("localhost")));

// --- Limite por IP (protege a cota gratuita) ---
const hits = new Map();
function allowed(ip) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter((t) => now - t < 60_000);
  arr.push(now);
  hits.set(ip, arr);
  return arr.length <= CFG.ratePerMin;
}

// --- Utilidades HTTP ---
function send(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  });
  res.end(JSON.stringify(data));
}
function readBody(req, limit = 2_000_000) {
  return new Promise((resolve, reject) => {
    let size = 0, chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) { reject(new Error("Corpo muito grande")); req.destroy(); }
      else chunks.push(c);
    });
    req.on("end", () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString() || "{}")); }
      catch { reject(new Error("JSON inválido")); }
    });
  });
}

// --- Chamada ao modelo (API compatível com OpenAI) ---
async function callModel(model, messages, maxTokens = 2048) {
  const r = await fetch(CFG.baseUrl + "/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(CFG.apiKey ? { Authorization: "Bearer " + CFG.apiKey } : {}),
    },
    body: JSON.stringify({ model, messages, max_tokens: maxTokens, temperature: 0.7 }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = (data.error && (data.error.message || data.error)) || r.statusText;
    const err = new Error(String(msg));
    err.status = r.status;          // 429 = limite gratuito atingido
    throw err;
  }
  return (data.choices && data.choices[0] && data.choices[0].message.content) || "";
}

const SYSTEM_CHAT =
  "Você é a Lumi AI, assistente gratuita, amigável e precisa. Responda em português do Brasil. " +
  "Se não souber algo, diga que não sabe. Nunca finja ter executado ações.";

const SYSTEM_APP =
  "Você é o Lumi App Builder. Gere UM ÚNICO arquivo HTML completo e funcional (HTML+CSS+JS inline, " +
  "sem bibliotecas externas, sem localStorage), otimizado para celular Android, com textos em português do Brasil. " +
  "Responda SOMENTE com o código HTML, começando em <!DOCTYPE html>, sem explicações.";

function extractHtml(text) {
  const fence = text.match(/```(?:html)?\s*([\s\S]*?)```/i);
  const html = fence ? fence[1] : text;
  const i = html.toLowerCase().indexOf("<!doctype");
  return (i >= 0 ? html.slice(i) : html).trim();
}


// --- Pesquisa na web (Tavily) ---
const hojeBR = () => new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "full", timeStyle: "short" });

// Pergunta a um modelo pequeno se a mensagem precisa de internet. Devolve a busca ou "".
async function precisaPesquisar(texto) {
  if (!CFG.tavilyKey || !texto || texto.includes("Instrução interna da Lumi")) return "";
  try {
    const out = await callModel(CFG.modelRouter, [
      { role: "system", content: "Hoje é " + hojeBR() + ". Você é um roteador. Responda BUSCAR quando a mensagem pergunta sobre: notícias, preços, placares, clima, lançamentos, ou QUALQUER app, IA, site, empresa, produto, jogo ou pessoa pelo nome (\"conhece X?\", \"o que é X?\", \"quem é X?\"), ou algo recente. Responda NAO para conversa, cumprimentos, contas, código, data/hora e pedidos de criar algo. Formato exato: NAO  ou  BUSCAR: <termos da pesquisa>" },
      { role: "user", content: texto.slice(0, 1000) },
    ], 400);
    const m = out.trim().match(/^BUSCAR:\s*(.+)/i);
    return m ? m[1].slice(0, 200) : "";
  } catch { return ""; }
}

async function pesquisarWeb(query) {
  const r = await fetch("https://api.tavily.com/search", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + CFG.tavilyKey },
    body: JSON.stringify({ query, max_results: 5, search_depth: "basic" }),
  });
  if (!r.ok) return null;
  const d = await r.json().catch(() => null);
  return (d && d.results || []).map((x, i) => `[${i + 1}] ${x.title} (${x.url})\n${String(x.content || "").slice(0, 700)}`).join("\n\n");
}

// --- Rotas ---
const server = http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") return send(res, 204, {});
  const ip = req.headers["x-forwarded-for"]?.split(",")[0] || req.socket.remoteAddress;
  const url = new URL(req.url, "http://x");

  try {
    if (url.pathname === "/api/health") {
      return send(res, 200, {
        ok: true, app: "Lumi AI", configured: configured(),
        modules: { chat: configured(), appBuilder: configured(), pesquisaWeb: Boolean(CFG.tavilyKey), voz: false, imagens: false, gameStudio: false, agent: false },
      });
    }

    if (req.method !== "POST") return send(res, 404, { error: "Rota não encontrada" });
    if (!allowed(ip)) return send(res, 429, { error: "Muitos pedidos. Espere um minuto (protege a cota gratuita)." });
    if (!configured()) return send(res, 503, { error: "Servidor sem modelo de IA configurado. Veja o README." });

    const body = await readBody(req);

    if (url.pathname === "/api/chat") {
      // Memória de contexto: o app envia as últimas mensagens da conversa.
      const history = Array.isArray(body.messages) ? body.messages.slice(-20) : [];
      let sistema = SYSTEM_CHAT + ` Data e hora atuais (horário de Brasília): ${hojeBR()}. Use isso quando perguntarem dia ou hora.`;
      const ultima = [...history].reverse().find((m) => m && m.role === "user");
      const busca = await precisaPesquisar(ultima && String(ultima.content));
      let fontes = [];
      if (busca) {
        const achados = await pesquisarWeb(busca).catch(() => null);
        if (achados) {
          sistema += "\n\nResultados de uma pesquisa na web feita agora (use para responder, cite o site de onde veio; se não responderem, diga isso):\n" + achados;
          fontes = [...achados.matchAll(/\((https?:[^)]+)\)/g)].map((m) => m[1]).slice(0, 3);
        }
      }
      const msgs = [{ role: "system", content: sistema }, ...history
        .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
        .map((m) => ({ role: m.role, content: m.content.slice(0, 8000) }))];
      const reply = await callModel(CFG.modelChat, msgs, 1500);
      return send(res, 200, { reply, pesquisou: Boolean(fontes.length), fontes });
    }

    if (url.pathname === "/api/app-builder") {
      const prompt = String(body.prompt || "").slice(0, 4000);
      if (!prompt) return send(res, 400, { error: "Descreva o app que deseja criar." });
      const msgs = [{ role: "system", content: SYSTEM_APP }];
      if (body.previousHtml && String(body.previousHtml).length > 60000) return send(res, 413, { error: "Esse jogo é grande demais para a cota gratuita (máx. ~60 mil caracteres)." });
      if (body.previousHtml) msgs.push({ role: "assistant", content: String(body.previousHtml).slice(0, 60000) });
      msgs.push({ role: "user", content: prompt });
      const out = await callModel(CFG.modelCode, msgs, 8000);
      const html = extractHtml(out);
      if (!html.toLowerCase().includes("<html")) return send(res, 502, { error: "O modelo não devolveu um HTML válido. Tente de novo ou use outro modelo." });
      return send(res, 200, { html });
    }

    // Rotas futuras — respondem com honestidade que ainda não existem.
    if (["/api/transcribe", "/api/tts", "/api/vision", "/api/image", "/api/game-studio", "/api/agent"].includes(url.pathname)) {
      return send(res, 501, { error: "Função ainda não implementada neste servidor." });
    }

    return send(res, 404, { error: "Rota não encontrada" });
  } catch (e) {
    const status = e.status === 429 ? 429 : e.status === 401 ? 502 : 500;
    const msg = e.status === 429
      ? "Limite gratuito do provedor de IA atingido. Tente mais tarde ou troque de provedor/modelo."
      : e.status === 401 ? "Chave de API inválida no servidor." : e.message;
    return send(res, status, { error: msg });
  }
});

server.listen(CFG.port, () => {
  console.log(`Lumi AI backend na porta ${CFG.port} — modelo configurado: ${configured() ? "sim" : "não"}`);
});
