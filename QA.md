# Liste de vérification avant un installateur

À suivre en entier avant chaque `npm run build:win`. Chaque ligne cochée renvoie à sa preuve.

Dernier passage complet : 18 décembre 2026, installateur 1.0.0 (refait après l'étape 9 : voix native sur le processeur, file de la voix, « La voix se prépare… »).

## Le code et le contenu

- [x] `npm run typecheck` et `npm run lint` : aucune erreur.
- [x] `npm test` : 203 tests unitaires verts, dont la traversée des 1 000 étapes jusqu'à 100 %.
- [x] `npm run validate:content -- --complete --public` : « 50 chapitres sur 50 (1000 étapes sur 1 000), 2833 mots, 19 sons, 283 astuces, 77 missions. Aucune erreur. » (aucun mot de la liste locale `scripts/forbidden-words.local.json`, balises bien écrites ; sans ce fichier, le contrôle est sauté et le dit).
- [x] `npm run test:e2e` : fumée, premier lancement (prénom, masculin ou féminin, micro, moteurs), chemin, prof IA avec le faux Ollama, bonus séries, rappel, choix du micro, bouton « Installer Ollama » avec le faux installateur (16 tests).
- [x] Tests lourds avec les vrais modèles (`TEHNA_E2E_ENGINES=1`) : moteurs depuis des données neuves (trois voix, écoute, micro « Hello, my name is Alex. », traduction, prof `qwen3:8b`, tout hors ligne), prononciation sur de vrais enregistrements, vrais accents (podcasts). Repassés après l'étape 8, sur le code puis sur l'appli installée avec des données vides (modèles retéléchargés, empreintes vérifiées). Repassés après l'étape 9 sur le code puis sur l'appli installée, avec les modèles déjà téléchargés (un échec isolé au premier passage sur l'appli installée, jamais reproduit en deux relances).

## Prénom, genre et contenu universel

- [x] Premier écran : « Suivant » grisé tant que le prénom et le genre manquent ; aucun genre coché au départ ; « Salut Alex ! » ; les deux réponses se changent dans les Réglages (`phase1.test.ts`).
- [x] Les balises `{name}` et `{masculin|féminin}` sont remplies au chargement ; un prénom n'est jamais lu comme une balise (`tests/unit/learner.test.ts`).
- [x] Le prénom est accepté quoi que la reconnaissance entende (`tests/unit/text.test.ts`).
- [x] Les textes de l'interface qui s'accordent avec la personne suivent son genre (relecture du 17 décembre 2026 : « Coup de pouce », consigne du chapitre 03, astuce 230).

## Les moteurs et la carte graphique

- [x] Au premier lancement, « Suivant » reste grisé tant que la voix, l'écoute, la traduction et le prof ne sont pas « Prêt » et que la carte n'est pas testée (`ollama-install.test.ts`, hors mode test : le prof prêt ne suffit pas).
- [x] Une leçon ou une révision attend ses modèles (écran « Encore un instant ») puis s'ouvre seule (`engines.test.ts`).
- [x] Empreinte SHA-256 des gros modèles : un fichier abîmé est supprimé et retéléchargé (`tests/unit/download.test.ts`) ; les empreintes du manifeste correspondent aux fichiers téléchargés.
- [x] Test de la carte : la comparaison refuse bruit, son étouffé, sifflement, silence et valeurs cassées (`tests/unit/voice-check.test.ts`) ; sur la carte saine du PC de dev, écart 0,1 dB pour un seuil de 2 dB, écoute 100 % des mots.
- [x] Carte qui déforme (`TEHNA_FAKE_GPU_NOISE=1`) : voix et écoute passent sur le processeur, Kokoro q8 et Whisper base q8 se téléchargent, « Tout marche ? » au vert sur le processeur (`engines.test.ts`, sur l'appli installée).
- [x] Réglages : « Carte graphique ou processeur », « Tester la voix », « Copier les infos de mon PC » (sans nom, chemin ni e-mail : `tests/unit/engines.test.ts`).
- [x] Voix sur le processeur par le moteur natif (`onnxruntime-node`, Kokoro fp32) : 0,24 × la durée de la phrase sur le PC de dev, contre 1,3 avant (q8 en WASM) ; le test lourd vérifie « moteur natif » et une vitesse sous 1 dans « Copier le rapport », sur l'appli installée aussi.
- [x] File de la voix : clic d'abord, jamais deux fois la même phrase, ancien clic annulé, préparation d'un écran quitté arrêtée, pause pendant que le prof corrige (`tests/unit/voice-queue.test.ts`).
- [ ] La voix native sur un portable modeste (Ryzen 5 5500U du testeur) : à lire dans « Copier les infos de mon PC ».
- [ ] Le test de la carte sur un vrai PC touché par le bug (carte Intel Iris Xe ou UHD, AMD RDNA3). À faire avec un testeur.

## Le prof (Ollama, obligatoire)

- [x] Ollama démarre caché (`ollama app.exe --hide --fast-startup`) : vérifié sur le PC de dev, aucune fenêtre ; sans ces options, la fenêtre « Ollama » s'ouvre. Après l'installateur d'Ollama, sa fenêtre est fermée et Ollama relancé caché (`tests/unit/ollama-install.test.ts`).
- [x] « Installer Ollama » : téléchargement, vérification de la signature « Ollama Inc. », installation, démarrage, puis modèle du prof jusqu'à « Prêt » (faux installateur, `ollama-install.test.ts`).
- [x] Un fichier non signé par Ollama est supprimé sans être lancé (`tests/unit/ollama-install.test.ts`) ; la vraie signature d'Ollama est acceptée.
- [ ] Le vrai bouton sur un compte Windows sans Ollama : 2 Go téléchargés, installation, fenêtre d'Ollama refermée, prof « Prêt », « Tout marche ? » au vert. À faire à la main.

## L'installateur

- [x] `npm run build:win` : `release/Tehna English Setup 1.0.0.exe` (146 Mo) et `release/Tehna English 1.0.0 portable.exe` (131 Mo). Le moteur natif de la voix est hors de l'asar (`app.asar.unpacked/node_modules/onnxruntime-node`), Windows x64 seulement, sans DirectML.
- [x] L'appli empaquetée passe toute la suite e2e (`TEHNA_E2E_EXE=release/win-unpacked/Tehna English.exe`) : 16 tests (fumée et asar, premier lancement, chemin, prof, séries, rappel, micro, « Installer Ollama »). L'appli installée passe aussi les 3 tests lourds des moteurs depuis des données vides.
- [x] Installation silencieuse (`Setup /S`, code 0) : dossier `%LOCALAPPDATA%\Programs\tehna-english`, données dans `%APPDATA%\Tehna English`, raccourcis et ligne de désinstallation « Tehna English ». La fenêtre « Tehna English » s'ouvre en 1 s. Réinstallée par-dessus avec l'installateur final : ouverte, elle ne s'inscrit pas au démarrage de Windows (rien dans `HKCU…Run`).
- Pour lancer l'appli à la main depuis un terminal de VS Code : retirer d'abord `ELECTRON_RUN_AS_NODE` (sinon elle tourne comme Node et quitte aussitôt).
- [x] Rappels quotidiens et lancement au démarrage de Windows désactivés par défaut, activables dans les Réglages (`tests/unit/shared.test.ts`).
- [x] Sauvegarde : exporter puis réimporter redonne les mêmes progrès (`tests/unit/backup.test.ts`).
- [x] Thème sombre et grande taille de texte : contraste AA (`tests/unit/contrast.test.ts`).

## Avant la publication (étape 7)

- [x] La liste des mots refusés sort du dépôt (`scripts/forbidden-words.local.json`, ignoré par git) ; une recherche sur tous les fichiers du dépôt ne trouve aucun de ces mots hors du dictionnaire NGSL (seuls faux positifs : la fonction sinus dans le code), ni e-mail, ni numéro de téléphone, ni nom de compte Windows (refait après l'étape 9).
- [x] Historique git refait en un seul commit.
- [x] LICENSE MIT (`content/vocab/ngsl.json` reste sous CC BY-SA 4.0), README en français avec captures (`docs/captures/`).
- [x] Étape 10 (18 décembre 2026) : README complet (configuration conseillée, espace réel par classe de PC, installation pas à pas, ce que l'appli installe, en cas de souci, crédits) ; `NOTICE.md` ; `licenses/THIRD-PARTY.txt` refait à chaque build (105 paquets) et `licenses/GPL-3.0.txt` pour eSpeak NG ; les trois installés à côté de l'appli avec `LICENSE` ; crédits de l'appli corrigés (Whisper, Opus-MT et Dexie sous Apache 2.0, eSpeak NG ajouté) ; captures sans métadonnées ni info perso ; `.env` ignoré ; aucun fichier `.local`, `.cache`, `release`, `out`, clé ou `.env` dans git.
- [x] Installateur final : suite e2e sur l'appli empaquetée (16 tests), installation silencieuse (code 0, licences présentes), 3 tests lourds sur l'appli installée.
