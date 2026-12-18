/**
 * Adaptador LLM opcional, agnóstico y gobernado por privacidad (ADR-005).
 *
 * - Desactivado por defecto (`AI_LLM_PROVIDER=none`).
 * - Soporta opcionalmente `ollama` (local) u `openai-compatible` (BYO key vía env vars).
 * - Barrera dura de privacidad: bloquea envío a modelos externos sin consentimiento
 *   y autorización explícita, anonimiza atributos sensibles y PII antes de invocar,
 *   valida JSON estricto y degrada limpiamente al motor local ante cualquier fallo.
 */
const cds = require('@sap/cds');
const { getConfig } = require('../monitoring/config');
const { sanitizeSensitiveText } = require('./guardrails');

const LOG = cds.log('llm-adapter');

const VALID_LLM_PROVIDERS = ['none', 'ollama', 'openai-compatible'];
const DEFAULT_OLLAMA_BASE_URL = 'http://127.0.0.1:11434';
const DEFAULT_TIMEOUT_MS = 6000;

const EMAIL_PII_REGEX = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const PHONE_PII_REGEX = /(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{2,4}\)?[\s.-]?)?\d{3,4}[\s.-]?\d{4}\b/g;
const URL_PII_REGEX = /\bhttps?:\/\/[^\s"'<>]+/gi;

const RESPONSIBLE_AI_SYSTEM_RULES =
  'Reglas obligatorias de IA responsable (ADR-005): '
  + 'Responde ÚNICAMENTE con un objeto JSON válido sin markdown ni texto adicional. '
  + 'No evalúes ni inferas edad, género, etnia, estado civil, religión, salud, orientación sexual o afiliación política. '
  + 'No hagas promesas de contratación, garantías de empleo ni predicciones salariales.';

function clampTimeout(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_TIMEOUT_MS;
  return Math.max(500, Math.min(15000, Math.round(n)));
}

function readInternalLlmConfig(override = {}) {
  const cfg = (getConfig && getConfig().llm) || {};
  const rawProvider = String(
    override.provider ?? process.env.AI_LLM_PROVIDER ?? cfg.provider ?? 'none'
  ).trim().toLowerCase();
  const provider = VALID_LLM_PROVIDERS.includes(rawProvider) ? rawProvider : 'none';

  const rawBaseUrl = override.baseUrl ?? process.env.AI_LLM_BASE_URL ?? cfg.baseUrl ?? null;
  const baseUrl = rawBaseUrl ? String(rawBaseUrl).trim().replace(/\/+$/, '') : (
    provider === 'ollama' ? DEFAULT_OLLAMA_BASE_URL : null
  );
  const rawModel = override.model ?? process.env.AI_LLM_MODEL ?? cfg.model ?? null;
  const model = rawModel ? String(rawModel).trim() : null;
  const apiKey = override.apiKey ?? process.env.AI_LLM_API_KEY ?? null;
  const timeoutMs = clampTimeout(override.timeoutMs ?? process.env.AI_LLM_TIMEOUT_MS ?? cfg.timeoutMs);

  return {
    provider,
    baseUrl,
    model,
    apiKey: apiKey ? String(apiKey).trim() : null,
    timeoutMs,
    isExternal: provider === 'openai-compatible'
  };
}

/**
 * Devuelve la configuración activa del adaptador LLM sin exponer secretos.
 */
function getLlmConfig(override = {}) {
  const internal = readInternalLlmConfig(override);
  return {
    provider: internal.provider,
    baseUrl: internal.baseUrl,
    model: internal.model,
    hasApiKey: Boolean(internal.apiKey),
    timeoutMs: internal.timeoutMs,
    isExternal: internal.isExternal
  };
}

/**
 * Sanea atributos sensibles declarados y enmascara PII (correo, teléfono, URL)
 * antes de cualquier envío a un modelo generativo.
 */
function anonymizeForLlm(text) {
  if (text === null || text === undefined) return '';
  const guarded = sanitizeSensitiveText(String(text)).text || '';
  return guarded
    .replace(EMAIL_PII_REGEX, '[EMAIL]')
    .replace(URL_PII_REGEX, '[URL]')
    .replace(PHONE_PII_REGEX, '[PHONE]')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function anonymizePayload(value) {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return anonymizeForLlm(value);
  if (Array.isArray(value)) return value.map((item) => anonymizePayload(item));
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = anonymizePayload(v);
    }
    return out;
  }
  return value;
}

/**
 * Evalúa las compuertas de privacidad y credenciales antes de invocar un LLM.
 */
function checkLlmGovernance({ config, allowExternalLlm = false, hasPrivacyConsent = false } = {}) {
  const cfg = config || readInternalLlmConfig();
  if (!cfg || cfg.provider === 'none') {
    return {
      allowed: false,
      reason: 'AI_LLM_PROVIDER=none (motor local determinista activo).'
    };
  }

  if (cfg.provider === 'openai-compatible') {
    if (allowExternalLlm !== true || hasPrivacyConsent !== true) {
      return {
        allowed: false,
        reason: 'Envío a LLM externo bloqueado por ADR-005 (requiere consentimiento de privacidad y autorización explícita).'
      };
    }
    if (!cfg.baseUrl || !cfg.model || !cfg.apiKey) {
      return {
        allowed: false,
        reason: 'Faltan variables de entorno requeridas para openai-compatible (AI_LLM_BASE_URL, AI_LLM_MODEL, AI_LLM_API_KEY).'
      };
    }
    return { allowed: true, reason: 'LLM externo autorizado con consentimiento informado.' };
  }

  if (cfg.provider === 'ollama') {
    if (!cfg.model) {
      return {
        allowed: false,
        reason: 'Falta AI_LLM_MODEL para el proveedor local ollama.'
      };
    }
    return { allowed: true, reason: 'LLM local ollama habilitado.' };
  }

  return { allowed: false, reason: `Proveedor LLM no soportado: ${cfg.provider}` };
}

function extractJsonObjectFromText(rawText) {
  if (!rawText) return null;
  let clean = String(rawText).trim();
  const fenced = clean.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced && fenced[1]) {
    clean = fenced[1].trim();
  }
  try {
    return JSON.parse(clean);
  } catch {
    const start = clean.indexOf('{');
    const end = clean.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(clean.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

function buildOpenAiEndpoint(baseUrl) {
  const trimmed = String(baseUrl || '').replace(/\/+$/, '');
  if (trimmed.endsWith('/chat/completions')) return trimmed;
  if (trimmed.endsWith('/v1')) return `${trimmed}/chat/completions`;
  return `${trimmed}/v1/chat/completions`;
}

/**
 * Invoca opcionalmente el LLM configurado para obtener salida JSON validada.
 * Ante bloqueo de privacidad, ausencia de configuración, timeout o fallo de formato,
 * nunca lanza excepción: retorna `{ usedLlm: false, data: null, fallbackReason }`.
 */
async function generateStructuredJson({
  systemPrompt = '',
  userPayload = {},
  validateOutput = null,
  allowExternalLlm = false,
  hasPrivacyConsent = false,
  configOverride = {},
  fetchImpl = null
} = {}) {
  const cfg = readInternalLlmConfig(configOverride);
  const gov = checkLlmGovernance({
    config: cfg,
    allowExternalLlm,
    hasPrivacyConsent
  });

  if (!gov.allowed) {
    return {
      usedLlm: false,
      provider: 'none',
      model: null,
      fallbackReason: gov.reason,
      data: null
    };
  }

  const doFetch = fetchImpl || global.fetch;
  if (typeof doFetch !== 'function') {
    return {
      usedLlm: false,
      provider: 'none',
      model: null,
      fallbackReason: 'Fetch HTTP no disponible en el runtime actual.',
      data: null
    };
  }

  const safePayload = anonymizePayload(userPayload);
  const finalSystem = `${String(systemPrompt || '').trim()}\n\n${RESPONSIBLE_AI_SYSTEM_RULES}`.trim();
  const userMessage = typeof safePayload === 'string' ? safePayload : JSON.stringify(safePayload);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), cfg.timeoutMs);

  try {
    let url;
    let headers = { 'Content-Type': 'application/json' };
    let body;

    if (cfg.provider === 'ollama') {
      url = `${cfg.baseUrl}/api/chat`;
      body = JSON.stringify({
        model: cfg.model,
        stream: false,
        format: 'json',
        messages: [
          { role: 'system', content: finalSystem },
          { role: 'user', content: userMessage }
        ]
      });
    } else {
      url = buildOpenAiEndpoint(cfg.baseUrl);
      headers = {
        ...headers,
        Authorization: `Bearer ${cfg.apiKey}`
      };
      body = JSON.stringify({
        model: cfg.model,
        temperature: 0.2,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: finalSystem },
          { role: 'user', content: userMessage }
        ]
      });
    }

    const res = await doFetch(url, {
      method: 'POST',
      headers,
      body,
      signal: controller.signal
    });

    if (!res || !res.ok) {
      return {
        usedLlm: false,
        provider: 'none',
        model: null,
        fallbackReason: `Respuesta HTTP no exitosa del LLM (${res ? res.status : 'sin respuesta'}).`,
        data: null
      };
    }

    const rawJson = await res.json();
    const contentText = cfg.provider === 'ollama'
      ? (rawJson && rawJson.message && rawJson.message.content)
      : (rawJson && rawJson.choices && rawJson.choices[0] && rawJson.choices[0].message && rawJson.choices[0].message.content);

    const parsed = typeof contentText === 'object' && contentText !== null
      ? contentText
      : extractJsonObjectFromText(contentText);

    if (!parsed || typeof parsed !== 'object') {
      return {
        usedLlm: false,
        provider: 'none',
        model: null,
        fallbackReason: 'Salida LLM inválida (no es un objeto JSON parseable).',
        data: null
      };
    }

    if (typeof validateOutput === 'function') {
      const ok = validateOutput(parsed);
      if (!ok) {
        return {
          usedLlm: false,
          provider: 'none',
          model: null,
          fallbackReason: 'Salida LLM rechazada por validación de esquema.',
          data: null
        };
      }
    }

    return {
      usedLlm: true,
      provider: cfg.provider,
      model: cfg.model,
      fallbackReason: null,
      data: parsed
    };
  } catch (err) {
    const reason = err && err.name === 'AbortError'
      ? `Timeout del adaptador LLM (${cfg.timeoutMs} ms).`
      : `Error invocando LLM opcional: ${err ? err.message : 'desconocido'}`;
    LOG.warn(reason);
    return {
      usedLlm: false,
      provider: 'none',
      model: null,
      fallbackReason: reason,
      data: null
    };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = {
  VALID_LLM_PROVIDERS,
  RESPONSIBLE_AI_SYSTEM_RULES,
  getLlmConfig,
  anonymizeForLlm,
  anonymizePayload,
  checkLlmGovernance,
  generateStructuredJson
};
