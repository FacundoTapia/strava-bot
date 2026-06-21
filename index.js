require("dotenv").config();
const { Telegraf } = require("telegraf");
const { connectDB, RegistroDiario } = require("./db");
const { getPlanSemanal, ajustarEntrenamiento, chatWithCoach, registrarCheckinEnHistorial } = require("./coach");
const http = require("http");
const cron = require("node-cron");

// Telegram tiene límite de 4096 caracteres por mensaje
// Esta función divide el texto en partes y las manda de a una
async function sendLongMessage(ctx, text) {
  const MAX = 4000;
  if (text.length <= MAX) {
    await ctx.reply(text);
    return;
  }
  // Divide por párrafos para no cortar en el medio de una oración
  const partes = [];
  let actual = "";
  for (const parrafo of text.split("\n")) {
    if ((actual + parrafo).length > MAX) {
      partes.push(actual);
      actual = "";
    }
    actual += parrafo + "\n";
  }
  if (actual) partes.push(actual);

  for (const parte of partes) {
    await ctx.reply(parte);
  }
}

const bot = new Telegraf(process.env.TELEGRAM_TOKEN);
const MY_CHAT_ID = process.env.MY_CHAT_ID;

// Estado temporal del check-in (en memoria, alcanaza para esto)
const checkinState = {};

// ── SEGURIDAD ──────────────────────────────────────────────────
bot.use((ctx, next) => {
  if (ctx.from.id.toString() !== MY_CHAT_ID) return;
  return next();
});

// ── COMANDOS ───────────────────────────────────────────────────

bot.start(async (ctx) => {
  await ctx.reply(
    "¡Hola! 🏃‍♂️ Soy tu coach de running.\n\n" +
    "Comandos disponibles:\n" +
    "/plan — Ver el plan de esta semana\n" +
    "/hoy — Check-in diario y ajuste del entrenamiento\n" +
    "/nuevoPlan — Generar un plan nuevo (borra el actual)\n\n" +
    "O escribime cualquier pregunta sobre tu entrenamiento."
  );
});

// Ver o generar el plan semanal
bot.command("plan", async (ctx) => {
  await ctx.reply("📋 Consultando tu plan...");
  try {
    const { plan, esNuevo } = await getPlanSemanal();
    const header = esNuevo
      ? "✅ Generé tu plan para esta semana:\n\n"
      : "📋 Tu plan de esta semana:\n\n";
    await sendLongMessage(ctx, header + plan);
  } catch (error) {
    await ctx.reply("Hubo un error al obtener el plan. Intentá de nuevo.");
    console.error(error);
  }
});

// Forzar un plan nuevo
bot.command("nuevoPlan", async (ctx) => {
  const { Plan } = require("./db");
  const semana = (() => {
    const now = new Date();
    const start = new Date(now.getFullYear(), 0, 1);
    const week = Math.ceil(((now - start) / 86400000 + start.getDay() + 1) / 7);
    return `${now.getFullYear()}-W${week}`;
  })();
  await Plan.deleteOne({ semana });
  await ctx.reply("🗑️ Plan anterior borrado. Generando uno nuevo...");
  try {
    const { plan } = await getPlanSemanal();
    await sendLongMessage(ctx, "✅ Nuevo plan generado:\n\n" + plan);
  } catch (error) {
    await ctx.reply("Error al generar el plan.");
    console.error(error);
  }
});

// Función que arranca el flujo del check-in
// La usamos tanto en /hoy como en el cron automático
async function iniciarCheckin() {
  checkinState[MY_CHAT_ID] = { paso: "sueno" };
  await bot.telegram.sendMessage(
    MY_CHAT_ID,
    "☀️ ¡Buenos días! Check-in de hoy:\n\n" +
    "¿Cuántas horas dormiste? (escribí el número, ej: 6.5)"
  );
}

bot.command("hoy", async (ctx) => {
  await iniciarCheckin();
});

// ── MENSAJES DE TEXTO ──────────────────────────────────────────
bot.on("text", async (ctx) => {
  const msg = ctx.message.text;
  const estado = checkinState[MY_CHAT_ID];

  // Si hay un check-in en curso, procesamos las respuestas del flujo
if (estado) {
  if (estado.paso === "sueno") {
    const horas = parseFloat(msg);
    if (isNaN(horas) || horas < 0 || horas > 24) {
      await ctx.reply("Escribí solo el número de horas, ej: 6.5");
      return;
    }
    estado.horas_sueno = horas;
    estado.paso = "estres";
    await ctx.reply("¿Cómo estás de estrés hoy?\n\n1️⃣ Bajo\n2️⃣ Medio\n3️⃣ Alto");
    return;
  }

  if (estado.paso === "estres") {
    const opciones = { "1": "bajo", "2": "medio", "3": "alto" };
    estado.estres = opciones[msg] || msg;
    estado.paso = "molestias";
    await ctx.reply("¿Tenés alguna molestia física? (dolor muscular, rodilla, etc.)\nSi no tenés nada, escribí 'No'");
    return;
  }

if (estado.paso === "molestias") {
  estado.molestias = msg;
  delete checkinState[MY_CHAT_ID];

  await ctx.reply("⏳ Analizando tu estado y ajustando el entrenamiento...");

  try {
    const { plan } = await getPlanSemanal();
    const ajuste = await ajustarEntrenamiento(plan, estado);

    const hoy = new Date().toISOString().split("T")[0];
    await RegistroDiario.create({
      fecha: hoy,
      horas_sueno: estado.horas_sueno,
      estres: estado.estres,
      molestias: estado.molestias,
      entrenamientoAjustado: ajuste,
    });

    // Le avisamos al chat libre que ya se hizo el check-in de hoy
    registrarCheckinEnHistorial(estado, ajuste);

    await sendLongMessage(ctx, "💬 Tu entrenamiento de hoy:\n\n" + ajuste);
  } catch (error) {
    if (error.message === "STRAVA_FETCH_FAILED" || error.message === "STRAVA_AUTH_FAILED") {
      await ctx.reply("Che, no me pude conectar a tu Strava. Fijate si venció el Token o las credenciales en Render.");
    } else {
      await ctx.reply("Error al procesar el check-in.");
      console.error(error);
    }
  }
  return;
}
}

  // Conversación libre
  await ctx.reply("⏳ Consultando tus datos...");
  try {
    const respuesta = await chatWithCoach(msg);
    await sendLongMessage(ctx, respuesta);
  } catch (error) {
    if (error.status === 503) {
      await ctx.reply("⚠️ Gemini está saturado ahora. Esperá un minuto y volvé a intentarlo.");
    } else {
      await ctx.reply("Algo falló. Revisá los logs.");
      console.error(error);
    }
  }
});

// ── ARRANQUE ───────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;

http.createServer((req, res) => {
  res.writeHead(200, { "Content-Type": "text/plain" });
  res.end("ok");
}).listen(PORT, async () => {
  console.log(`🌐 Servidor HTTP escuchando en puerto ${PORT}`);
  await connectDB();
  bot.launch();
  console.log("🤖 Bot de running activo.");
});

// Cron: todos los días a las 11:00 UTC (8:00 AM Argentina)
cron.schedule("0 11 * * *", async () => {
  console.log("⏰ Enviando check-in automático...");
  try {
    await bot.telegram.sendMessage(
      MY_CHAT_ID,
      "☀️ ¡Buenos días! Check-in de hoy:\n\n" +
      "¿Cuántas horas dormiste? (escribí el número, ej: 6.5)"
    );
    checkinState[MY_CHAT_ID] = { paso: "sueno" };
  } catch (error) {
    console.error("Error enviando check-in automático:", error);
  }
});

process.once("SIGINT", () => bot.stop("SIGINT"));
process.once("SIGTERM", () => bot.stop("SIGTERM"));