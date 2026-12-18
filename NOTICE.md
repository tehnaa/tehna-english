# Crédits et licences

Tehna English est sous licence [MIT](LICENSE), © 2026 Tehna English contributors. L'appli s'appuie sur les données, les modèles et les bibliothèques ci-dessous. Merci à leurs auteurs.

## Données incluses

| Quoi | Auteurs | Licence | Fichiers |
| --- | --- | --- | --- |
| New General Service List 1.2 | Browne, C., Culligan, B. et Phillips, J. | CC BY-SA 4.0 | `content/sources/NGSL_12_stats.csv` |
| New General Service List-Spoken 1.2 | Browne, C. et Culligan, B. | CC BY-SA 4.0 | `content/sources/NGSL-Spoken_12_stats.csv` |
| Liste de mots tirée de la NGSL (lemmes, rangs, fréquences ; traductions, natures et exemples ajoutés) | Tehna English contributors, d'après la NGSL | CC BY-SA 4.0 | `content/vocab/ngsl.json` |
| CMU Pronouncing Dictionary | Carnegie Mellon University | BSD (paquet npm sous ISC) | dans l'appli |

Source de la NGSL : [newgeneralservicelist.com](https://www.newgeneralservicelist.com). Licence CC BY-SA 4.0 : [creativecommons.org/licenses/by-sa/4.0](https://creativecommons.org/licenses/by-sa/4.0/).

## Modèles

L'installateur contient seulement les voix de Kokoro et Silero VAD. Les autres modèles ne sont ni dans ce dépôt ni dans l'installateur : l'appli les télécharge au premier lancement, depuis Hugging Face et Ollama, et chacun garde sa licence.

| Modèle | Rôle | Auteurs | Licence |
| --- | --- | --- | --- |
| [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M), version [ONNX](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX) | les voix | hexgrad | Apache 2.0 |
| [Whisper](https://huggingface.co/openai/whisper-base) base et small, versions ONNX de onnx-community | l'écoute (reconnaissance de la parole) | OpenAI | Apache 2.0 |
| [Opus-MT](https://huggingface.co/Helsinki-NLP/opus-mt-en-fr) anglais-français et français-anglais, versions ONNX de Xenova | la traduction | Helsinki-NLP | Apache 2.0 |
| [Silero VAD](https://github.com/snakers4/silero-vad) | détecter quand tu parles | Silero Team | MIT |
| [Qwen3](https://huggingface.co/Qwen/Qwen3-8B) 1.7B, 4B ou 8B, par Ollama | le prof IA | Qwen (Alibaba) | Apache 2.0 |
| [Ollama](https://ollama.com) | fait tourner le prof sur ton PC | Ollama | MIT |

## Bibliothèques incluses dans l'appli

- eSpeak NG, compilé en WebAssembly dans le paquet `phonemizer` : il transforme le texte en sons pour les voix. Licence GPL-3.0-or-later, texte complet dans [licenses/GPL-3.0.txt](licenses/GPL-3.0.txt). Sources : [github.com/espeak-ng/espeak-ng](https://github.com/espeak-ng/espeak-ng) et [github.com/xenova/phonemizer.js](https://github.com/xenova/phonemizer.js).
- Transformers.js (Hugging Face) et kokoro-js : Apache 2.0.
- ONNX Runtime (Microsoft), pour le web et en natif : MIT.
- Electron, React, React Router, Zustand, Zod, Motion, Recharts, ts-fsrs : MIT. Dexie : Apache 2.0. Lucide (icônes) et @ricky0123/vad-web : ISC.
- Polices Inter et Sora : SIL Open Font License 1.1.

La liste complète, avec le texte de chaque licence, est dans [licenses/THIRD-PARTY.txt](licenses/THIRD-PARTY.txt) : 105 paquets, refaite à chaque build par `scripts/third-party.ts`. Les licences d'Electron et de Chromium sont installées à côté de l'appli (`LICENSE.electron.txt`, `LICENSES.chromium.html`).

## Podcasts

Les podcasts (All Ears English, Culips, Real English Conversations, VOA, BBC, NPR) viennent de leurs flux publics : l'appli télécharge le début d'un épisode quand tu ouvres l'exercice et le garde sur ton PC. Ils restent la propriété de leurs auteurs. Ni ce dépôt ni l'installateur ne les contiennent.
