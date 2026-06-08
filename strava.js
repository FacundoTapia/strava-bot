const axios = require("axios");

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

module.exports = { getAccessToken, getRecentRuns };