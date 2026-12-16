// Lumi Game Studio — gera um jogo Godot 4 (GDScript) a partir de um pedido em português.
// A IA escreve só o main.gd; a cena (main.tscn), project.godot e export_presets.cfg são fixos,
// o que deixa o projeto sempre exportável para Web e APK pelo GitHub Actions.

const SYSTEM_PROMPT = `Você é o Game Studio da Lumi AI. Você escreve jogos 2D completos para Godot 4.3 em GDScript.
Regras OBRIGATÓRIAS:
- Responda SOMENTE com o código do arquivo main.gd, sem markdown, sem crases, sem explicação.
- A primeira linha é: extends Node2D
- Tudo é criado por código em _ready(): nada de cenas extras, imagens, sons ou arquivos externos.
- Desenhe formas com _draw() (draw_circle, draw_rect, draw_line) e chame queue_redraw() em _process.
- Textos: crie nós Label por código (add_child). Use fonte padrão; para tamanho use label.add_theme_font_size_override("font_size", N).
- Tela: use get_viewport_rect().size para o tamanho; o jogo roda em celular na vertical e no navegador.
- Controles: toque/arraste (InputEventScreenTouch e InputEventScreenDrag) E mouse/teclado (InputEventMouseButton, InputEventMouseMotion, setas). Em _input(event).
- Sempre: pontuação na tela, tela de fim de jogo e reiniciar com um toque.
- Textos do jogo em português do Brasil.
- Sintaxe Godot 4: use randf_range, randi_range, Vector2, Color, Rect2, @onready só se necessário, func _process(delta: float) -> void.
- Constantes Godot 4: MOUSE_BUTTON_LEFT, KEY_LEFT, KEY_RIGHT, KEY_SPACE (nunca MouseButton.LEFT nem BUTTON_LEFT).
- NÃO use: yield, export (use @export), onready sem @, KinematicBody2D, rand_range, OS.get_ticks_msec (use Time.get_ticks_msec), connect com strings antigas.
- Código curto e correto (até ~200 linhas). Tipagem simples. Sem classes internas complexas.`;

const MAIN_TSCN = `[gd_scene load_steps=2 format=3]

[ext_resource type="Script" path="res://main.gd" id="1"]

[node name="Main" type="Node2D"]
script = ExtResource("1")
`;

function cleanCode(text) {
  let t = (text || "").trim();
  const fence = t.match(/```(?:gdscript|gd)?\s*\n([\s\S]*?)```/);
  if (fence) t = fence[1].trim();
  const i = t.indexOf("extends Node2D");
  if (i > 0) t = t.slice(i);
  return t.replace(/\r\n/g, "\n") + "\n";
}

async function chat({ baseUrl, apiKey, model, messages, maxTokens = 6000 }) {
  const headers = { "Content-Type": "application/json" };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  const r = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers,
    body: JSON.stringify({ model, messages, temperature: 0.4, max_tokens: maxTokens }),
  });
  const data = await r.json();
  if (!r.ok) throw new Error(`IA respondeu ${r.status}: ${JSON.stringify(data.error || data).slice(0, 300)}`);
  return data.choices?.[0]?.message?.content || "";
}

// pedido: texto do usuário. erroAnterior: mensagem do Godot para a IA corrigir (opcional).
async function generateGodotGame({ pedido, baseUrl, apiKey, model, codigoAnterior, erroAnterior }) {
  const messages = [{ role: "system", content: SYSTEM_PROMPT }];
  if (codigoAnterior && erroAnterior) {
    messages.push({ role: "user", content: `Pedido: ${pedido}` });
    messages.push({ role: "assistant", content: codigoAnterior });
    messages.push({ role: "user", content: `O Godot 4.3 deu este erro ao carregar o script. Corrija e devolva o main.gd inteiro:\n${erroAnterior}` });
  } else if (codigoAnterior) {
    messages.push({ role: "user", content: `Este é o main.gd atual:\n${codigoAnterior}\n\nAltere conforme o pedido e devolva o main.gd inteiro: ${pedido}` });
  } else {
    messages.push({ role: "user", content: `Crie este jogo: ${pedido}` });
  }
  const code = cleanCode(await chat({ baseUrl, apiKey, model, messages }));
  return { "main.gd": code, "main.tscn": MAIN_TSCN };
}

export { generateGodotGame, SYSTEM_PROMPT, MAIN_TSCN };
