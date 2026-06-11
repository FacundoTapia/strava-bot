const mongoose = require("mongoose");

// Conexión a MongoDB
async function connectDB() {
  await mongoose.connect(process.env.MONGODB_URI);
  console.log("✅ Conectado a MongoDB");
}

// Plan semanal: se genera una vez y persiste
const planSchema = new mongoose.Schema({
  semana: String,        // ej: "2026-W23"
  contenido: String,     // el texto del plan generado por Gemini
  creadoEl: { type: Date, default: Date.now },
});

// Registro diario: guarda el check-in de cada día
const registroDiarioSchema = new mongoose.Schema({
  fecha: String,
  horas_sueno: Number,        // ej: 6.5
  estres: String,             // "bajo" | "medio" | "alto"
  molestias: String,
  entrenamientoAjustado: String,
  creadoEl: { type: Date, default: Date.now },
});

const Plan = mongoose.model("Plan", planSchema);
const RegistroDiario = mongoose.model("RegistroDiario", registroDiarioSchema);

module.exports = { connectDB, Plan, RegistroDiario };