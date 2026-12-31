// Sementara: cek model Gemini TTS yang bisa dipakai dengan kunci tersimpan.
const { aiConfig } = require('../lib/ai');

const key = (aiConfig().keys || [])[0];
if (!key) {
  console.error('Tidak ada kunci Gemini.');
  process.exit(1);
}

function audioFromInteractions(data) {
  let b64 = '';
  for (const step of data.steps || []) {
    if (step.type !== 'model_output') continue;
    for (const c of step.content || []) if (c.type === 'audio' && c.data) b64 = c.data;
  }
  return b64;
}

function audioFromGenerateContent(data) {
  for (const cand of data.candidates || []) {
    for (const part of cand.content?.parts || []) {
      if (part.inlineData?.data) return part.inlineData.data;
    }
  }
  return '';
}

async function probe(label, url, body, pick) {
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) {
      console.log(`[${label}] HTTP ${res.status}: ${String(data.error?.message || JSON.stringify(data)).slice(0, 220)}`);
      return;
    }
    const b64 = pick(data);
    const buf = Buffer.from(b64 || '', 'base64');
    const head = buf.subarray(0, 4).toString('latin1').replace(/[^ -~]/g, '.');
    console.log(`[${label}] OK, audio ${buf.length} byte, awalan "${head}", kunci data: ${Object.keys(data).join(',')}`);
  } catch (err) {
    console.log(`[${label}] GAGAL: ${err.message}`);
  }
}

const text = 'Halo, ini contoh suara Ruang Tartil.';
const base = 'https://generativelanguage.googleapis.com/v1beta';

(async () => {
  for (const model of ['gemini-3.8-flash-tts', 'gemini-2.5-flash-preview-tts', 'gemini-2.5-pro-preview-tts']) {
    await probe(
      `interactions ${model}`,
      `${base}/interactions`,
      {
        model,
        input: [{ type: 'user_input', content: [{ type: 'text', text }] }],
        response_format: { type: 'audio' },
        generation_config: { speech_config: [{ voice: 'Charon' }] },
      },
      audioFromInteractions
    );
  }
  for (const model of ['gemini-2.5-flash-preview-tts', 'gemini-2.5-pro-preview-tts', 'gemini-3.8-flash-tts']) {
    await probe(
      `generateContent ${model}`,
      `${base}/models/${model}:generateContent`,
      {
        contents: [{ parts: [{ text }] }],
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Charon' } } },
        },
      },
      audioFromGenerateContent
    );
  }
})();
