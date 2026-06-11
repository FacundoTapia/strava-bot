const { GoogleGenAI } = require("@google/genai");
const fs = require("fs");
const { Plan } = require("./db");
const { getAccessToken, getRecentRuns } = require("./strava");

const genai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

// Devuelve el número de semana del año para identificar el plan
function getSemanaActual() {
  const now = new Date();
  const start = new Date(now.getFullYear(), 0, 1);
  const week = Math.ceil(((now - start) / 86400000 + start.getDay() + 1) / 7);
  return `${now.getFullYear()}-W${week}`;
}

async function getContexto() {
  const perfil = JSON.parse(fs.readFileSync("perfil.json", "utf8"));
  const accessToken = await getAccessToken();
  const runs = await getRecentRuns(accessToken);
  return { perfil, runs };
}

async function gemini(prompt) {
  const result = await genai.models.generateContent({
    model: "gemini-2.5-flash",
    contents: prompt,
  });
  return result.text;
}

// Genera o recupera el plan de la semana actual
async function getPlanSemanal() {
  const semana = getSemanaActual();

  // Si ya existe un plan para esta semana, lo devuelve sin llamar a Gemini
  const planExistente = await Plan.findOne({ semana });
  if (planExistente) {
    return { plan: planExistente.contenido, esNuevo: false };
  }

  // Si no existe, lo genera
  const { perfil, runs } = await getContexto();
  const prompt = `
Actuá como el entrenador personal de running de ${perfil.nombre}.
Se prepara para la Media Maratón de Buenos Aires en agosto.

PERFIL:
${JSON.stringify(perfil, null, 2)}

HISTORIAL DE CARRERAS:
${JSON.stringify(runs, null, 2)}

Generá un plan de entrenamiento para los próximos 7 días.
Basate en sus datos reales. Sé específico con distancias y ritmos.
Usá lenguaje argentino, hablale de vos.
El plan debe tener un entrenamiento por día, indicando si es descanso, rodaje suave, fartlek, tirada larga, etc.
Formato: un párrafo de diagnóstico breve, luego los 7 días claramente separados.
`;

  const contenido = await gemini(prompt);
  await Plan.create({ semana, contenido });
  return { plan: contenido, esNuevo: true };
}

// Analiza el check-in diario y ajusta el entrenamiento si hace falta
async function ajustarEntrenamiento(planSemanal, checkin) {
  const hoy = new Date().toLocaleDateString("es-AR", { weekday: "long" });

  // Evaluamos las horas de sueño para dar contexto al coach
  let calidadSueno;
  if (checkin.horas_sueno >= 8) calidadSueno = "excelente";
  else if (checkin.horas_sueno >= 7) calidadSueno = "buena";
  else if (checkin.horas_sueno >= 6) calidadSueno = "regular";
  else calidadSueno = "insuficiente";

  const prompt = `
Sos un entrenador de running. Tu atleta tiene este plan semanal:

${planSemanal}

Hoy es ${hoy}. El atleta reporta:
- Horas de sueño: ${checkin.horas_sueno}hs (calidad: ${calidadSueno})
- Estrés: ${checkin.estres}
- Molestias físicas: ${checkin.molestias}

Analizá cómo está y decidí:
1. Si puede hacer el entrenamiento planificado para hoy tal cual
2. Si conviene modificarlo (bajar intensidad, acortar distancia)
3. Si conviene descansar directamente

Con menos de 6hs de sueño o estrés alto, bajá la intensidad o sugerí descanso.
Con 6-7hs y estrés medio, podés mantener el plan pero con menor exigencia.
Con 7hs o más y estrés bajo, el plan original está bien.

Respondé con:
- Una evaluación corta de su estado (2 líneas)
- El entrenamiento ajustado para HOY solamente
- Una frase motivadora

Usá lenguaje argentino, hablale de vos.
`;

  return await gemini(prompt);
}

// Conversación libre manteniendo el contexto del plan
const conversationHistory = [];

async function chatWithCoach(userMessage) {
  const { perfil, runs } = await getContexto();
  const { plan } = await getPlanSemanal();

  const systemContext = `
Sos el entrenador personal de running de ${perfil.nombre}.
Se prepara para la Media Maratón de Buenos Aires en agosto.

PERFIL:
${JSON.stringify(perfil, null, 2)}

PLAN SEMANAL ACTUAL (NO lo cambiés salvo que el atleta lo pida explícitamente):
${plan}

HISTORIAL DE CARRERAS:
${JSON.stringify(runs, null, 2)}

Respondé en español argentino, directo y motivador.
`;

  conversationHistory.push({ role: "user", content: userMessage });

  const fullPrompt = `
${systemContext}

CONVERSACIÓN:
${conversationHistory
  .map((m) => `${m.role === "user" ? "Atleta" : "Coach"}: ${m.content}`)
  .join("\n")}

Respondé como Coach.
`;

  const response = await gemini(fullPrompt);
  conversationHistory.push({ role: "assistant", content: response });
  return response;
}

module.exports = { getPlanSemanal, ajustarEntrenamiento, chatWithCoach };