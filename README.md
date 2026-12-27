# Strava Bot

Bot de Telegram que funciona como coach de running: se conecta a la cuenta de Strava del usuario, analiza sus últimas carreras con inteligencia artificial y le envía un resumen y recomendaciones de entrenamiento.

> **Estado:** proyecto personal de aprendizaje. Funcionó de punta a punta, pero hoy no se mantiene activamente.

## Qué hace

- Se conecta a Strava mediante **OAuth 2.0** y lee las actividades de carrera del usuario.
- Envía un **chequeo diario automático a las 8:00 (hora de Argentina)**.
- Analiza los datos de entrenamiento con **Google Gemini** (`gemini-2.5-flash`) y responde en lenguaje natural.
- Guarda los datos del usuario y sus tokens en **MongoDB Atlas**.
- Divide los mensajes largos para respetar el límite de caracteres de Telegram.

## Tecnologías

| Parte | Herramienta |
|---|---|
| Lenguaje y entorno | Node.js |
| Bot de Telegram | Telegraf |
| Datos de entrenamiento | API de Strava (OAuth 2.0) |
| IA | Google Gemini (`gemini-2.5-flash`) |
| Base de datos | MongoDB Atlas |
| Tareas programadas | node-cron |
| Hosting | Render (plan gratuito) |

## Cómo funciona

1. El usuario inicia el bot en Telegram y autoriza el acceso a su cuenta de Strava.
2. El bot guarda los tokens de acceso en MongoDB y los renueva cuando vencen.
3. Cada mañana, `node-cron` dispara el chequeo: el bot trae las actividades recientes de Strava.
4. Los datos se envían a Gemini en campos separados del prompt (carreras recientes, historial y consulta del usuario), de modo que el modelo distinga qué es cada cosa.
5. La respuesta se envía por Telegram, dividida en partes si es muy larga.

## Problemas que resolví

- **Contexto de la IA:** Gemini no usaba bien los datos de carrera cuando iban mezclados en un solo texto. Separarlos en campos distintos del prompt mejoró las respuestas.
- **Límite de Telegram:** los mensajes largos se rechazaban. Armé una función (`sendLongMessage`) que los divide en partes.
- **Hosting gratuito:** el plan gratuito de Render duerme el servicio por inactividad. Lo resolví con pings periódicos desde cron-job.org.
- **Conexión a MongoDB:** corregí errores de la cadena de conexión.

## Cómo correrlo localmente

Requisitos: Node.js, una cuenta de MongoDB Atlas, un bot creado con [BotFather](https://t.me/BotFather), una aplicación de la [API de Strava](https://developers.strava.com/) y una clave de la API de Gemini.

```bash
git clone https://github.com/FacundoTapia/strava-bot.git
cd strava-bot
npm install
```

Creá un archivo `.env` en la raíz con tus propias credenciales:

<!-- COMPLETAR: reemplazar por los nombres reales de las variables que usa el código -->
```env
TELEGRAM_BOT_TOKEN=
STRAVA_CLIENT_ID=
STRAVA_CLIENT_SECRET=
GEMINI_API_KEY=
MONGODB_URI=
```

Luego:

<!-- COMPLETAR: confirmar el comando de arranque en package.json -->
```bash
npm start
```

> **Importante:** el archivo `.env` no debe subirse al repositorio. Está incluido en `.gitignore`.

## Posibles mejoras

- Pruebas automáticas.
- Gráficos de evolución de ritmo y distancia.
- Planes de entrenamiento personalizados según una carrera objetivo.

## Autor

Facundo Tapia. Proyecto personal para practicar integración de APIs, bases de datos e IA.
