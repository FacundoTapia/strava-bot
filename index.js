require("dotenv").config();
const { Telegraf } = require("telegraf");
const axios = require("axios");
const fs = require("fs");
const { GoogleGenAI } = require("@google/genai");

const genai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const bot = new Telegraf(process.env.TELEGRAM_TOKEN);
const MY_CHAT_ID = process.env.MY_CHAT_ID;

// ── STRAVA ─────────────────────────────────────────────────────

async function getAccessToken() {
  const response = await axios.post("https://www.strava.com/oauth/token", {
    client_id: process.env.STRAVA_CLIENT_ID,
    client_secret: process.env.STRAVA_CLIENT_SECRET,
    refresh_token: process.env.STRAVA_REFRESH_TOKEN,
    grant_type: "refresh_token",
  });
  return response.data.access_token;
}

async function getRecentRuns(accessToken) {
  const response = await axios.get(
    "https://www.strava.com/api/v3/athlete/activities",
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      params: { per_page: 40, page: 1 },
    }
  );

  const runs = response.data.filter((a) => a.type === "Run");

  return runs.map((a) => {
    const speedMps = a.average_speed;
    let ritmoMinKm = "N/A";
    if (speedMps > 0) {
      const pace = 16.6667 / speedMps;
      const minutes = Math.floor(pace);
      const seconds = Math.floor((pace - minutes) * 60)
        .toString()
        .padStart(2, "0");
      ritmoMinKm = `${minutes}:${seconds}`;
    }
    return {
      fecha: a.start_date_local,
      distancia_km: (a.distance / 1000).toFixed(2),
      duracion_minutos: Math.floor(a.moving_time / 60),
      ritmo_medio_min_km: ritmoMinKm,
      frecuencia_cardiaca_media: a.average_heartrate || "No registrada",
      desnivel_positivo: a.total_elevation_gain,
    };
  });
}

// ── GEMINI ─────────────────────────────────────────────────────

// El historial de conversación se guarda en memoria mientras el bot está corriendo
// Esto permite el ida y vuelta real con contexto acumulado
const conversationHistory = [];

async function chatWithCoach(userMessage) {
  // Leemos el perfil y las carreras frescos en cada mensaje
  const perfil = JSON.parse(fs.readFileSync("perfil.json", "utf8"));
  const accessToken = await getAccessToken();
  const runs = await getRecentRuns(accessToken);

  // El system prompt se arma con TODO el contexto: perfil + carreras
  // Esto va al inicio de cada conversación para que Gemini nunca pierda el hilo
  const systemContext = `
Sos el entrenador personal de running de ${perfil.nombre}, un corredor que se prepara 
para la Media Maratón de Buenos Aires en agosto.

PERFIL DEL ATLETA:
${JSON.stringify(perfil, null, 2)}

HISTORIAL DE CARRERAS EN STRAVA (últimas ${runs.length} corridas):
${JSON.stringify(runs, null, 2)}

INSTRUCCIONES:
- Hablale siempre de vos, con lenguaje argentino y expresiones locales
- Basá SIEMPRE tus respuestas en sus datos reales de Strava y su perfil
- Tené en cuenta su carga laboral y de cursada al recomendar entrenamientos
- Sé directo, motivador y concreto
- Si te pregunta algo que no tiene que ver con running, redirigilo amablemente
- Recordá el contexto de mensajes anteriores en la conversación
`;

  // Agregamos el mensaje del usuario al historial
  conversationHistory.push({
    role: "user",
    content: userMessage,
  });

  // Armamos el prompt completo: contexto del sistema + historial de la charla
  const fullPrompt = `
${systemContext}

CONVERSACIÓN HASTA AHORA:
${conversationHistory
  .map((m) => `${m.role === "user" ? "Atleta" : "Coach"}: ${m.content}`)
  .join("\n")}

Respondé como Coach al último mensaje del atleta.
`;

  const result = await genai.models.generateContent({
    model: "gemini-2.5-flash",
    contents: fullPrompt,
  });

  const response = result.text;

  // Guardamos la respuesta del coach en el historial
  conversationHistory.push({
    role: "assistant",
    content: response,
  });

  return response;
}

// ── TELEGRAM BOT ───────────────────────────────────────────────

// Middleware de seguridad: solo responde a tu chat ID
bot.use((ctx, next) => {
  if (ctx.from.id.toString() !== MY_CHAT_ID) {
    console.log(`Mensaje bloqueado de chat ID desconocido: ${ctx.from.id}`);
    return;
  }
  return next();
});

// Comando /start — saludo inicial
bot.start(async (ctx) => {
  const perfil = JSON.parse(fs.readFileSync("perfil.json", "utf8"));
  await ctx.reply(
    `¡Hola ${perfil.nombre}! 🏃‍♂️ Soy tu coach de running.\n\n` +
    `Ya tengo cargado tu perfil y tus carreras de Strava. ` +
    `Preguntame lo que quieras: cómo venís, qué entrenar esta semana, ` +
    `cómo distribuir los días con la cursada... ¡Lo que necesites!`
  );
});

// Comando /resumen — análisis completo sin preguntar nada
bot.command("resumen", async (ctx) => {
  await ctx.reply("📊 Analizando tus carreras, dame un segundo...");
  try {
    const respuesta = await chatWithCoach(
      "Haceme un resumen completo de cómo vengo entrenando y dame un diagnóstico honesto para la 21K."
    );
    await ctx.reply(respuesta);
  } catch (error) {
    if (error.status === 503) {
      await ctx.reply("⚠️ Gemini está saturado ahora. Esperá un minuto y volvé a intentarlo.");
    } else {
      await ctx.reply("Che, algo falló. Revisá la consola para ver el error.");
      console.error(error);
    }
  }
});

// Cualquier mensaje de texto — conversación libre
bot.on("text", async (ctx) => {
  const userMessage = ctx.message.text;
  console.log(`Mensaje recibido: ${userMessage}`);

  // Le avisamos al usuario que estamos procesando
  await ctx.reply("⏳ Consultando tus datos...");

  try {
    const respuesta = await chatWithCoach(userMessage);
    await ctx.reply(respuesta);
  } catch (error) {
    if (error.status === 503) {
      await ctx.reply("⚠️ Gemini está saturado ahora. Esperá un minuto y volvé a intentarlo.");
    } else {
      await ctx.reply("Che, algo falló. Revisá la consola para ver el error.");
      console.error(error);
    }
  }
});

// ── ARRANQUE ───────────────────────────────────────────────────

const http = require("http");
const PORT = process.env.PORT || 3000;

http.createServer((req, res) => {
  res.writeHead(200);
  res.end("Bot activo");
}).listen(PORT, () => {
  console.log(`🌐 Servidor HTTP escuchando en puerto ${PORT}`);
  
  // El bot arranca dentro del callback, garantizando que el puerto
  // ya está abierto antes de que Render lo escanee
  bot.launch();
  console.log("🤖 Bot de running activo. Escribile desde Telegram.");
});

process.once("SIGINT", () => bot.stop("SIGINT"));
process.once("SIGTERM", () => bot.stop("SIGTERM"));

// Apagado limpio con Ctrl+C
process.once("SIGINT", () => bot.stop("SIGINT"));
process.once("SIGTERM", () => bot.stop("SIGTERM"));