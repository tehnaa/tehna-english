// Model files the app downloads once into userData/models/<repo>/<path>, then serves through
// models://local/. Revisions are pinned: the files (and their sizes) can never change under us.
// Sizes come from the Hugging Face API (October 2026), SHA-256 of the large files too (December 2026):
// a file is only kept once its size and its hash match.

export type PackId =
  | 'kokoro-fp32'
  | 'whisper-base-q8'
  | 'whisper-base-gpu'
  | 'whisper-small-gpu'
  | 'opus-en-fr'
  | 'opus-fr-en'

export type ModelFile = { path: string; size: number; sha256?: string }
export type ModelPack = { id: PackId; label: string; repo: string; revision: string; files: ModelFile[] }

const KOKORO = 'onnx-community/Kokoro-82M-v1.0-ONNX'
const KOKORO_REV = '1939ad2a8e416c0acfeecc08a694d14ef25f2231'
const KOKORO_TEXT: ModelFile[] = [
  { path: 'config.json', size: 44 },
  { path: 'tokenizer.json', size: 3497 },
  { path: 'tokenizer_config.json', size: 113 },
]

const whisperText = (config: number, generation: number, tokenizerConfig: number): ModelFile[] => [
  { path: 'config.json', size: config },
  { path: 'generation_config.json', size: generation },
  { path: 'preprocessor_config.json', size: 339 },
  { path: 'tokenizer.json', size: 2480466 },
  { path: 'tokenizer_config.json', size: tokenizerConfig },
]
const WHISPER_BASE = 'onnx-community/whisper-base'
const WHISPER_BASE_REV = '1846881b6b3a3024392c1eea3ad983695bc23925'

const opusFiles = (encoder: string, decoder: string): ModelFile[] => [
  { path: 'config.json', size: 1411 },
  { path: 'generation_config.json', size: 293 },
  { path: 'tokenizer.json', size: 5637839 },
  { path: 'tokenizer_config.json', size: 280 },
  { path: 'onnx/encoder_model_quantized.onnx', size: 50090398, sha256: encoder },
  { path: 'onnx/decoder_model_merged_quantized.onnx', size: 57381512, sha256: decoder },
]

export const PACKS: Record<PackId, ModelPack> = {
  'kokoro-fp32': {
    id: 'kokoro-fp32',
    label: 'La voix',
    repo: KOKORO,
    revision: KOKORO_REV,
    files: [...KOKORO_TEXT, { path: 'onnx/model.onnx', size: 325532232, sha256: '8fbea51ea711f2af382e88c833d9e288c6dc82ce5e98421ea61c058ce21a34cb' }],
  },
  'whisper-base-q8': {
    id: 'whisper-base-q8',
    label: 'L’écoute',
    repo: WHISPER_BASE,
    revision: WHISPER_BASE_REV,
    files: [
      ...whisperText(2243, 3832, 282682),
      { path: 'onnx/encoder_model_quantized.onnx', size: 23201314, sha256: '5862993336bf33acd23736071aae2b32261d3b1b2f37780194460d4ef974dd46' },
      { path: 'onnx/decoder_model_merged_quantized.onnx', size: 53693315, sha256: 'fa3ef9902734ce5ae6f9ef2bdb2ba9a6c4b5785b09f4f420ce036573dc9d090b' },
    ],
  },
  'whisper-base-gpu': {
    id: 'whisper-base-gpu',
    label: 'L’écoute',
    repo: WHISPER_BASE,
    revision: WHISPER_BASE_REV,
    files: [
      ...whisperText(2243, 3832, 282682),
      { path: 'onnx/encoder_model.onnx', size: 82468078, sha256: 'a9f3b752833b49e880dec91ee5b6d936112be7c3ea07c221024ba493439f46fe' },
      { path: 'onnx/decoder_model_merged_q4.onnx', size: 123602419, sha256: '09f83b71ceedc97dab1d90b914715dc532a646a147abda11d83c64867b7c319c' },
    ],
  },
  'whisper-small-gpu': {
    id: 'whisper-small-gpu',
    label: 'L’écoute',
    repo: 'onnx-community/whisper-small',
    revision: '36050c46d777d46dc4b5f43f6d90574fc38f8732',
    files: [
      ...whisperText(2227, 3893, 282683),
      { path: 'onnx/encoder_model.onnx', size: 352825870, sha256: 'b37cd6625dc36f9178ec7539a1876b9680ea26a910097e092be39dc766320c7b' },
      { path: 'onnx/decoder_model_merged_q4.onnx', size: 233149327, sha256: '795c61b344576719c2b249cc9911c78b4cc552c8c6a5407be21a3380a0791b13' },
    ],
  },
  'opus-en-fr': {
    id: 'opus-en-fr',
    label: 'La traduction',
    repo: 'Xenova/opus-mt-en-fr',
    revision: '28726206f80896b90035bd99cccd5cc1e151f916',
    files: opusFiles(
      '0a81bdba62f53223740a8c6c6f58e716eba8ea1f92dfa569caf27ed5e3b6a0f7',
      '333b244bce16023df04541c8cf9fd60aec9b0569da393c4b831d561897b0bda8',
    ),
  },
  'opus-fr-en': {
    id: 'opus-fr-en',
    label: 'La traduction',
    repo: 'Xenova/opus-mt-fr-en',
    revision: '6b166a182780e118c997879d0ad5be4b53671644',
    files: opusFiles(
      'e727cb26ac6bf816394c49671af69c9ae5798868fed1e40849872415dffc1772',
      '73bc7ac8e29c42e6f212ebcc29a2991d3646a04aabb642c0036aa54b40e4e1a9',
    ),
  },
}

export const PACK_IDS = Object.keys(PACKS) as PackId[]

export const packBytes = (id: PackId) => PACKS[id].files.reduce((sum, file) => sum + file.size, 0)

export const fileUrl = (pack: ModelPack, file: ModelFile) =>
  `https://huggingface.co/${pack.repo}/resolve/${pack.revision}/${file.path}`

/** Approximate download sizes of the Ollama models we may pull (ollama.com, October 2026). */
export const OLLAMA_SIZES: Record<string, number> = {
  'qwen3:1.7b': 1.4e9,
  'qwen3:4b': 2.5e9,
  'qwen3:8b': 5.2e9,
}
