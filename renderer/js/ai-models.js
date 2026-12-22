import { t, liveWords } from './i18n.js'

export const MODELS = liveWords(() => ({
  asr: [
    {
      id: 'WHISPER_BASE_Q8_0',
      label: t('Standard'),
      size: 82e6,
      note: t('Fast, and good for most calls'),
      tongues: t('About 100 languages'),
      license: 'MIT License',
      default: true
    },
    {
      id: 'WHISPER_SMALL_Q8_0',
      label: t('Accurate'),
      size: 264e6,
      note: t('Fewer mistakes, a little slower'),
      tongues: t('About 100 languages'),
      license: 'MIT License'
    },
    {
      id: 'PARAKEET_TDT_0_6B_V3_Q8_0',
      name: 'Parakeet TDT 0.6B v3',
      label: t('Sharp'),
      size: 750e6,
      sidecar: 461e6,
      memory: 1.4e9,
      note: t('Fast, for European languages'),
      tongues: t('25 European languages'),
      tonguesFull: t(
        '25 European languages, among them English, Portuguese, Spanish, French, German, Italian, Dutch, Polish, Russian and Ukrainian. Not Turkish, Japanese, Chinese, Korean, Hindi or Arabic.'
      ),
      languages: ['en', 'pt', 'es', 'fr', 'de', 'it', 'nl', 'pl', 'ru', 'uk'],
      license: 'CC BY 4.0'
    },
    {
      id: 'WHISPER_LARGE_V3_TURBO',
      name: 'Whisper large-v3 Turbo',
      label: t('Best'),
      size: 1.62e9,
      memory: 2.5e9,
      note: t('Fewest mistakes, for a strong computer'),
      tongues: t('About 100 languages'),
      license: 'MIT License'
    }
  ],
  llm: [
    {
      id: 'LLAMA_3_2_1B_INST_Q4_0',
      name: 'Llama 3.2 1B',
      label: t('Lightest'),
      size: 773e6,
      memory: 1.5e9,
      note: t('Faster, lighter notes, for a computer short on memory'),
      license: 'Llama 3.2 Community License',
      builtWith: 'Built with Llama',
      terms: 'llama'
    },
    {
      id: 'QWEN3_1_7B_INST_Q4',
      name: 'Qwen3 1.7B',
      label: t('Fast'),
      size: 1.06e9,
      memory: 2.5e9,
      note: t('Quicker minutes than the larger models'),
      license: 'Apache License 2.0',
      default: true
    },
    {
      id: 'QWEN3_4B_INST_Q4_K_M',
      name: 'Qwen3 4B',
      label: t('Better'),
      size: 2.5e9,
      memory: 4e9,
      note: t('Sharper minutes: owners and dates right more often'),
      license: 'Apache License 2.0'
    },
    {
      id: 'QWEN3_8B_INST_Q4_K_M',
      name: 'Qwen3 8B',
      label: t('Best'),
      size: 5.03e9,
      memory: 6.5e9,
      note: t('The best minutes and answers, written more slowly'),
      license: 'Apache License 2.0'
    }
  ],
  ocr: [
    {
      id: 'OCR_DOCTR_RECOGNIZER',
      name: 'docTR',
      label: t('Standard'),
      size: 12550784,
      note: t('Reads the words on screens you share and on pictures in your rooms'),
      license: 'Apache License 2.0',
      default: true
    }
  ]
}))

export const KEYS = { asr: 'asrModel', llm: 'llmModel', ocr: 'ocrModel' }

export const ROOM = {
  model: 'PARAKEET_TDT_0_6B_V3_Q8_0',
  diarizer: 'PARAKEET_NEMOTRON_3_DIARIZATION_Q8_0',
  diarizerSize: 107e6,
  memory: 1.8e9
}

export function knows(model, language) {
  if (!model?.languages || !language || language === 'auto') return true
  return model.languages.includes(language)
}

export const VAD_SIZE = 885098

export function sizeOf(model) {
  const mac = window.bridge?.platform === 'darwin'
  const whisper = !!model && model.id?.startsWith('WHISPER_')
  return (model?.size || 0) + (mac ? model?.sidecar || 0 : 0) + (whisper ? VAD_SIZE : 0)
}

const FIT_VERDICTS = ['fits', 'tight', 'too-large', 'unknown']

export function fitsOf(value) {
  const out = {}
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return out
  for (const [id, fit] of Object.entries(value).slice(0, 32)) {
    if (!fit || typeof fit !== 'object' || !FIT_VERDICTS.includes(fit.verdict)) continue
    const need = bytesOf(fit.need)
    const needs =
      need !== null && (fit.needs === 'least' || fit.needs === 'about') ? fit.needs : null
    out[id] = {
      verdict: fit.verdict,
      need: needs ? need : null,
      needs,
      free: bytesOf(fit.free),
      beside:
        fit.verdict === 'tight' && ['asr', 'llm', 'embed'].includes(fit.beside) ? fit.beside : null,
      counted: fit.counted === 'coreml' && fit.verdict !== 'unknown' ? 'coreml' : null,
      why: fit.why === 'encoder' && fit.verdict === 'unknown' ? 'encoder' : null
    }
  }
  return out
}

function bytesOf(value) {
  return Number.isFinite(value) && value >= 0 ? value : null
}

export function tooBig(model, memory) {
  if (!model?.memory || !Number.isFinite(memory) || memory <= 0) return false
  return model.memory > memory / 2
}

export const LANGUAGES = liveWords(() => [
  { id: 'auto', label: t('Detect automatically') },
  { id: 'en', label: 'English' },
  { id: 'pt', label: 'Português' },
  { id: 'es', label: 'Español' },
  { id: 'fr', label: 'Français' },
  { id: 'de', label: 'Deutsch' },
  { id: 'it', label: 'Italiano' },
  { id: 'nl', label: 'Nederlands' },
  { id: 'pl', label: 'Polski' },
  { id: 'ru', label: 'Русский' },
  { id: 'uk', label: 'Українська' },
  { id: 'tr', label: 'Türkçe' },
  { id: 'ja', label: '日本語' },
  { id: 'zh', label: '中文' },
  { id: 'ko', label: '한국어' },
  { id: 'hi', label: 'हिन्दी' },
  { id: 'ar', label: 'العربية' }
])

export const CAPTION_LANGUAGES = LANGUAGES.filter((language) => language.id !== 'auto')

export function countsOf(message) {
  const done = message?.done
  const total = message?.total
  if (!Number.isInteger(done) || !Number.isInteger(total)) return null
  if (total < 1 || done < 0 || done > total) return null
  return { done, total }
}

export function kindStatus(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return {}
  return Array.isArray(value.downloaded) ? value : { ...value, downloaded: [] }
}

export function int16ToBase64(samples) {
  const bytes = new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength)
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    text += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000))
  }
  return window.btoa(text)
}

// which model a job keeps busy
export const BUSY_OF = {
  transcribe: 'asr',
  translate: 'nmt',
  minutes: 'llm',
  detect: 'llm',
  'my-notes-expand': 'llm',
  catchup: 'llm',
  'catchup-prime': 'llm',
  'translate-message': 'nmt',
  live: 'llm',
  chapters: 'llm',
  ask: 'llm',
  prepare: 'llm',
  missed: 'llm',
  'follow-up': 'llm',
  'checkin-draft': 'llm',
  'week-summary': 'llm',
  board: 'llm'
}
