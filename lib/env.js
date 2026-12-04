import fs from 'node:fs';

export function loadEnv(file) {
  const out = {};
  let text = '';
  try {
    if (!fs.existsSync(file)) return out;
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return out;
  }
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 0) continue;
    const key = line.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

function put(obj, key, val, cast = String) {
  if (obj == null) return;
  if (val === undefined || val === null || val === '') return;
  obj[key] = cast(val);
}

const bool = (v) => /^(1|true|yes|on)$/i.test(String(v).trim());
const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};

export function applyEnv(settings, env = process.env) {
  const s = JSON.parse(JSON.stringify(settings || {}));

  put(s.llm, 'provider', env.LLM_PROVIDER);
  put(s.llm, 'baseUrl', env.LLM_BASE_URL || env.DEEPSEEK_BASE_URL);
  put(s.llm, 'apiKey', env.LLM_API_KEY || env.DEEPSEEK_API_KEY);
  put(s.llm, 'model', env.LLM_MODEL);
  if (env.LLM_ENABLED) s.llm.enabled = bool(env.LLM_ENABLED);

  put(s.image, 'provider', env.IMAGE_PROVIDER);
  put(s.image, 'baseUrl', env.IMAGE_BASE_URL);
  put(s.image, 'apiKey', env.IMAGE_API_KEY);
  put(s.image, 'model', env.IMAGE_MODEL);
  put(s.image, 'size', env.IMAGE_SIZE);
  if (env.IMAGE_ENABLED) s.image.enabled = bool(env.IMAGE_ENABLED);

  put(s.video, 'provider', env.VIDEO_PROVIDER);
  put(s.video, 'baseUrl', env.VIDEO_BASE_URL);
  put(s.video, 'apiKey', env.VIDEO_API_KEY || env.LIBTV_ACCESS_KEY);
  put(s.video, 'secretKey', env.VIDEO_SECRET_KEY || env.LIBTV_SECRET_KEY);
  put(s.video, 'token', env.LIBTV_TOKEN);
  put(s.video, 'webid', env.LIBTV_WEBID);
  put(s.video, 'model', env.VIDEO_MODEL);
  put(s.video, 'size', env.VIDEO_SIZE);
  put(s.video, 'aspectRatio', env.VIDEO_ASPECT_RATIO);
  put(s.video, 'seconds', env.VIDEO_SECONDS, num);
  if (env.VIDEO_ENABLED) s.video.enabled = bool(env.VIDEO_ENABLED);

  s.video.fallback = s.video.fallback || {};
  if (env.VIDEO_FALLBACK_ENABLED) s.video.fallback.enabled = bool(env.VIDEO_FALLBACK_ENABLED);
  put(s.video.fallback, 'provider', env.VIDEO_FALLBACK_PROVIDER);
  put(s.video.fallback, 'baseUrl', env.VIDEO_FALLBACK_BASE_URL);
  put(s.video.fallback, 'apiKey', env.VIDEO_FALLBACK_API_KEY);
  put(s.video.fallback, 'model', env.VIDEO_FALLBACK_MODEL);

  put(s.tts, 'provider', env.TTS_PROVIDER);
  put(s.tts, 'baseUrl', env.TTS_BASE_URL);
  put(s.tts, 'apiKey', env.TTS_API_KEY);
  put(s.tts, 'model', env.TTS_MODEL);
  put(s.tts, 'voice', env.TTS_VOICE);
  put(s.tts, 'format', env.TTS_FORMAT);
  put(s.tts, 'speed', env.TTS_SPEED, num);
  if (env.TTS_ENABLED) s.tts.enabled = bool(env.TTS_ENABLED);

  put(s, 'ffmpegPath', env.FFMPEG_PATH);
  put(s, 'ffprobePath', env.FFPROBE_PATH);
  put(s, 'fontFile', env.FONT_FILE);
  put(s, 'outputDir', env.OUTPUT_DIR);

  return s;
}
