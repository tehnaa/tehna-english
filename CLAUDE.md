# Tehna English : mémo pour Claude

Appli de bureau pour apprendre l'anglais quand on parle français, étape par étape, sans compte ni abonnement. Avancement : `PROGRESS.md`. Au début de chaque session : relire ce fichier, puis `PROGRESS.md`.

## Règles absolues
1. Un seul chemin de 1 000 étapes (50 chapitres de 20). L'étape suivante reste cachée et verrouillée tant que l'étape en cours n'est pas réussie avec sa note minimale. Aucun saut. Chaque réussite ajoute 0,1 %, le pourcentage ne baisse jamais.
2. Tout en français (interface, consignes, corrections). L'anglais n'apparaît que dans ce que la personne apprend.
3. Gratuit : aucune API payante, aucune clé, aucun compte.
4. Local : une fois les modèles téléchargés, tout marche hors ligne (sauf les podcasts). Rien ne quitte l'ordinateur.
5. Aucun module Node natif dans l'appli : JavaScript, TypeScript ou WebAssembly seulement.
6. La personne ne touche jamais au code ni au terminal. Elle ouvre l'appli et clique sur « Continuer ».
7. Honnête : le pourcentage ne monte que sur une vraie réussite.
8. Contenu universel : aucune personne réelle. Le prénom et le genre viennent du premier lancement. Le décor est un séjour aux États-Unis (New York), en anglais américain.

## Méthode
- Une étape est finie quand ses critères sont vérifiés, que le build passe, que les tests sont verts et qu'un commit est fait.
- Trois tentatives au plus sur un problème, puis l'option de secours, notée dans `PROGRESS.md`.
- Vérifier la version (`npm view`) et la doc d'un paquet avant de l'installer.
- Chaque « c'est fini » s'appuie sur une sortie de test, de build ou de vérification.
- Le contenu en volume peut être confié à des sous-agents par lots, puis validé avec `npm run validate:content`. Le code reste ici.

## Stack
- Electron 45, electron-vite 6 (Vite 8), React 19, TypeScript 6 strict, Tailwind 4, Zustand, React Router (hash), Motion, Recharts, lucide-react, @fontsource, Dexie, zod, Vitest, Playwright (`_electron`), electron-builder (NSIS + portable).
- Moteurs : kokoro-js (voix), Whisper via @huggingface/transformers (reconnaissance), vad-web, Ollama local (prof IA, obligatoire au premier lancement), Opus-MT (traduction), ts-fsrs, dictionnaire CMU, YIN maison pour la mélodie (pas pitchfinder, sous GPL).

## Commandes
- `npm run dev` : l'appli en développement. Depuis un terminal VS Code (qui exporte `ELECTRON_RUN_AS_NODE=1`) : `env -u ELECTRON_RUN_AS_NODE npm run dev` en Bash. Machine neuve : `node node_modules/electron/install.js` après `npm install`.
- `npm run typecheck`, `npm run lint`, `npm test` : vérifications.
- `npm run test:e2e` : build puis tests Electron avec Playwright (fumée, premier lancement, chemin, prof IA, séries, rappel).
- Tests lourds avec les vrais modèles : `TEHNA_E2E_ENGINES=1 npx vitest run --config vitest.e2e.config.ts tests/e2e/engines.test.ts` (puis `pronounce-audio`, `podcasts`).
- `node scripts/screenshots.ts` (après `npm run build`) : captures des écrans dans `.cache/screens`.
- `npm run build:win` : installateur NSIS et version portable dans `release/`.
- `npm run icon` : régénère `build/icon.ico` et `build/icon.png`.
- `npm run validate:content` : vérifie tout le contenu ; `-- --complete` exige les 50 chapitres ; `-- --public` refuse aussi les mots de `scripts/forbidden-words.local.json` (liste locale, hors de git). `node scripts/link-content.ts` relie astuces et missions aux chapitres.

## Arborescence
- `electron/` : processus principal (fenêtre, IPC, protocoles `app://`, `models://`, `media://`, logs, téléchargements, Ollama). `electron/shared.ts` garde la logique pure, testable sans Electron.
- `preload/` : le pont `window.tehna`. Le contrat est dans `preload/api.ts`.
- `src/` : `app` (routes, thème, avatars), `features` (path, steps, review, tutor, podcasts, series, progress…), `engines`, `workers`, `data` (Dexie), `content`, `lib` (texte, prononciation, mélodie, sous-titres).
- `content/` : JSON du programme. `scripts/` : outils lancés avec Node. `tests/unit`, `tests/e2e`.

## Conventions
- Imports relatifs avec extension explicite (`./x.ts`, `./X.tsx`) : les scripts tournent directement avec Node 24, sans tsx. Pas d'enum ni de syntaxe TypeScript non effaçable (`erasableSyntaxOnly`). Imports de types avec `import type`.
- Sécurité : contextIsolation, sandbox, pas de nodeIntegration. L'interface ne parle au système que par `window.tehna`.
- COOP, COEP et CORP sur toutes les réponses (dev : `server.headers` de Vite ; prod : protocole `app://`). La CSP est dans `electron/shared.ts`.
- Le réseau passe par le processus principal (modèles, podcasts, Ollama). L'interface ne contacte pas internet.
- Couleurs uniquement par tokens CSS, contraste WCAG AA. Textes : tutoiement, phrases courtes, jamais de pavé.
- Dépendances de l'interface en devDependencies : Vite les intègre au bundle et l'installateur n'embarque aucun node_modules.
- Données : Dexie (IndexedDB). Fichiers lourds dans `userData`, la base ne garde que les chemins.
- Dans les dialogues, le locuteur qui représente la personne a `persona_id: "learner"`.
- `TEHNA_USER_DATA` : dossier de données séparé (tests e2e), pour ne jamais toucher aux vrais progrès. Il désactive aussi l'icône de la zone de notification.
- Mode test : `TEHNA_FAKE_ENGINES=1` (pas de voix, réponses tapées, `data-answer` exposé, Ollama vu comme arrêté) ; `TEHNA_FAKE_LLM=1` ajoute un faux prof (JSON cassé une fois sur quatre) ; `TEHNA_FAKE_OLLAMA_INSTALL=1` part d'un PC sans Ollama et fait semblant d'installer Ollama puis le modèle du prof.
