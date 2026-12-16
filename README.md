# Lumi AI — Servidor (backend)

Servidor gratuito e sem dependências (Node.js 18+) que liga o app Lumi AI a um modelo de IA.
A chave de API fica SÓ aqui, nunca no app Android.

## O que já funciona
- `GET  /api/health` — status do servidor e dos módulos.
- `POST /api/chat` — conversa com memória de contexto (últimas 20 mensagens). Corpo: `{"messages":[{"role":"user","content":"Oi"}]}`
- `POST /api/app-builder` — gera um app completo em um arquivo HTML. Corpo: `{"prompt":"um app de lista de tarefas"}` (opcional `previousHtml` para editar).

## Ainda não implementado (responde 501, sem fingir)
Voz (`/api/transcribe`, `/api/tts`), análise de imagem (`/api/vision`), geração de imagem (`/api/image`), Game Studio e Agent.
Game Studio/Unity Agent dependem de um computador com Unity ou Godot instalado e conectado — não roda só no celular.

## Como colocar no ar (grátis)
1. Crie uma chave gratuita num provedor compatível com OpenAI (ex.: OpenRouter com modelos `:free`, Groq, Google Gemini) — confira o limite gratuito e a idade mínima nos termos de cada um.
   Ou rode um modelo open-source no seu PC com Ollama (`AI_BASE_URL=http://localhost:11434/v1`, sem chave).
2. Suba esta pasta para um repositório no GitHub.
3. Num serviço de hospedagem com plano gratuito para Node.js, crie um "Web Service" a partir do repositório.
   - Comando de início: `npm start`
   - Variáveis de ambiente: copie as de `.env.example` e preencha `AI_API_KEY`, `AI_MODEL_CHAT`, `AI_MODEL_CODE`.
4. Abra `https://SEU-SERVIDOR/api/health` — deve aparecer `"configured": true`.
5. No app Lumi AI: Configurações → "URL do servidor Lumi" → cole o endereço → Testar conexão.

## Rodar no PC
```
cp .env.example .env   # e preencha
npm start
```

Limite por IP (`RATE_LIMIT_PER_MIN`) protege a cota gratuita. Se o provedor responder 429, o app avisa que o limite gratuito foi atingido.
