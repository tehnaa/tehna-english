# Avancement de Tehna English

Une appli Windows pour apprendre l'anglais quand on parle français : 1 000 étapes en 50 chapitres, du niveau A0 au B1.

## v1.0 Windows

- [x] Étape 1 : la base. Dépôt git neuf, nom « Tehna English » (`com.tehna.english`), noms internes du code (`window.tehna`, `TEHNA_*`, locuteur `learner`), icône « TE ».
- [x] Étape 2 : prénom et genre. Premier écran (prénom, masculin ou féminin, sans valeur par défaut), Réglages, balises `{name}` et `{masculin|féminin}` remplies au chargement du contenu (`src/content/learner.ts`), voix de la personne selon le genre, prénom accepté quoi que Whisper entende, prof IA (prénom, his/her, accords en français, anglais américain), pas de date de départ, podcasts américains, garde-fou dans `validate:content` (`--public`).
- [x] Étape 3 : échantillon de 3 chapitres (01, 09, 33), page avant/après, relecture validée. Règle ajoutée ensuite : la personne passe un an à New York, elle ne s'y installe pas.
- [x] Étape 4 : tout le contenu (50 chapitres, 5 examens, 283 astuces, 77 missions, banques, exemples du dictionnaire). `validate:content --complete --public` : aucune erreur. 1 880 lemmes enseignés. Astuces et missions reliées par `link-content.ts`.
- [x] Étape 5 : bouton « Installer Ollama » (`electron/ollama-install.ts`, détails plus bas). Testé avec un faux installateur (tests unitaires + e2e) ; le vrai test sur un compte Windows sans Ollama reste à faire à la main.
- [x] Étape 6 : prof obligatoire au premier lancement (« Suivant » bloqué tant que le prof n'est pas prêt), relecture des accords (1 texte d'interface, 2 du contenu), tests lourds verts avec les vrais modèles, `QA.md` réécrite et versionnée, installateur 1.0.0, suite e2e verte sur l'appli empaquetée, installation silencieuse vérifiée (dossier, données, raccourcis, désinstallation).
- [x] Étape 7 (17 décembre 2026) : rappels et lancement au démarrage de Windows désactivés par défaut (à activer dans les Réglages) ; la liste des mots refusés par `--public` sort du dépôt (`scripts/forbidden-words.local.json`, hors de git, contrôle sauté s'il manque) ; LICENSE MIT ; README en français avec captures (`docs/captures/`) ; historique git refait en un seul commit.
- [x] Étape 8 (17 décembre 2026), retours d'un testeur : voix qui font du bruit, « Suivant » cliquable avant la fin des téléchargements, fenêtre d'Ollama au premier plan. Détails plus bas.
- [x] Étape 9 (18 décembre 2026), voix lente sur le processeur (10 à 40 s pour une phrase neuve sur un portable Ryzen 5 5500U) : moteur natif, file de la voix, « La voix se prépare… ». Détails plus bas.
- [x] Étape 10 (18 décembre 2026) : dossier prêt à publier dès le retest validé. README complet, `NOTICE.md` et `licenses/` (installés avec l'appli), crédits corrigés, `PUBLIER.local.md` avec les commandes `gh` dans l'ordre.

## Étape 9 : la voix sur le processeur

Mesures du 18 décembre 2026 sur le PC de dev (Ryzen 5 8400F, 6 cœurs), Kokoro, temps de calcul divisé par la durée de la phrase :

| Méthode | Seule | Ollama qui calcule sur le processeur |
|---|---|---|
| q8, WASM, 4 fils (avant) | 1,3 | 2,2 |
| fp32, WASM, 6 fils | 0,6 | 0,95 |
| fp32, moteur natif (après) | 0,24 | 0,4 |

q8 est deux fois plus lent que fp32 en WASM ; ajouter des fils ne change presque rien. Un dialogue (12 répliques, environ 40 s de son) demandait 52 s de calcul en q8, et la phrase cliquée attendait derrière toute la préparation, parfois fabriquée deux ou trois fois.

1. Moteur natif : `electron/voice-host.ts` fait tourner Kokoro fp32 avec `onnxruntime-node` dans un processus utilitaire (`electron/voice.ts`, relancé tout seul s'il s'arrête). `onnxruntime-node` et `onnxruntime-common` sont dans `dependencies` : hors du bundle, une seule copie, et l'installateur ne garde que les fichiers Windows x64 sans DirectML (`electron-builder.yml`). `sharp`, importé par transformers pour les images, est remplacé par `electron/stubs/sharp.ts`. Si le moteur natif ne démarre pas, la voix passe par le même modèle en WASM. Le pack `kokoro-q8` est retiré : le processeur utilise `kokoro-fp32`, déjà présent sur les PC dont la carte a été testée.
2. File de la voix (`src/engines/voiceQueue.ts`, testée dans `tests/unit/voice-queue.test.ts`) : une phrase à la fois, la phrase cliquée d'abord, jamais deux fois la même ; un nouveau clic retire l'ancien s'il n'a pas commencé et l'ancien ne se joue jamais après ; la préparation d'un écran quitté s'arrête. Leçons : les 3 écrans suivants ; révisions : les 3 exercices suivants (avant, rien).
3. « La voix se prépare… » (`App.tsx`) quand une phrase cliquée tarde plus d'une demi-seconde.
4. Le prof : la préparation à l'avance s'arrête pendant qu'il corrige une réponse écrite (`whileTutorThinks`).
5. « Copier les infos de mon PC » donne la vitesse mesurée de la dernière phrase et son moteur.
6. Modèles plus légers étudiés (Piper, Kitten TTS, Supertonic 3) : écartés, il faudrait refaire les voix des personnages, et le moteur natif suffit.

## Étape 8 : retours du premier testeur

1. Voix qui font du bruit. Cause : un bug d'onnxruntime en WebGPU (issue microsoft/onnxruntime 29807) déforme Kokoro sur certaines cartes (Intel Iris Xe et UHD, AMD RDNA3). La voix garde le rythme de la phrase mais devient un bruit. Le même modèle sur le processeur (WASM) est propre partout.
   - Test de la carte (`src/engines/gpuCheck.ts`) : Kokoro fp32 dit trois phrases sur la carte puis sur le processeur ; `compareVoice` (`src/engines/audio/compare.ts`) compare la part d'énergie de 9 bandes de fréquence et le rythme. Seuil 2 dB : sur de vrais rendus, q8 contre fp32 diffère de 1 dB au plus, un son étouffé ou bruité de 5 à 25 dB ; la carte NVIDIA de dev donne 0,1 dB. Whisper sur la carte doit ensuite comprendre les phrases propres du processeur (60 % des mots au moins).
   - Lancé une fois par carte (le nom de la carte est gardé dans le réglage `gpuCheck`), à l'écran des moteurs puis avant la première leçon. Un moteur déformé passe sur le processeur : voix Kokoro q8 (92 Mo), écoute Whisper base q8, téléchargées aussitôt. Un test qui plante ne bloque jamais.
   - Le cache audio garde la méthode dans sa clé et se vide quand la voix change de méthode : une phrase bruitée n'est jamais rejouée.
   - Réglages › Les moteurs : « Carte graphique ou processeur » (Auto, Carte graphique, Processeur) et « Tester la voix ».
   - Tests : `tests/unit/voice-check.test.ts` ; `TEHNA_FAKE_GPU_NOISE=1` fait croire que la carte déforme tout (test lourd `engines.test.ts`).
2. Téléchargements. « Suivant » attend que voix, écoute, traduction et prof soient « Prêt » et que la carte soit testée. Leçons et révisions passent par `EnginesGate` : tant qu'un modèle manque, l'écran « Encore un instant » le télécharge et ouvre la leçon ensuite. Empreinte SHA-256 des gros fichiers (`manifest.ts`, valeurs de Hugging Face) vérifiée avant de garder un fichier ; un fichier abîmé est supprimé et retéléchargé. Un modèle qui ne se charge pas fait vérifier ses empreintes (`models:verify`). Au démarrage, un modèle manquant se retélécharge tout seul.
3. Ollama démarre caché : `ollama app.exe --hide --fast-startup`, comme la commande d'Ollama elle-même (sans `--fast-startup`, une mise à jour en attente s'installe et affiche son installateur). Son installateur ouvre toujours la fenêtre d'Ollama à la fin, même en silencieux : dès que son serveur répond, l'appli ferme cette fenêtre (`taskkill /t`) et relance Ollama caché (`startHidden`). L'écran prévient qu'elle peut apparaître une seconde.
4. Réglages › « Copier les infos de mon PC » (`src/lib/pcInfo.ts`) : version, Windows, RAM, disque libre, processeur, carte graphique, méthodes de la voix et de l'écoute, résultat du test, prof, Ollama. Aucun nom, chemin ni e-mail (test unitaire). « Copier le rapport » du diagnostic reprend ce texte.
5. Tests e2e `phase1` et `mic-choice` passés en mode test : sans modèles, « Suivant » ne s'ouvre plus.

## Étape 5 : bouton « Installer Ollama »

Écarts avec le plan : l'éditeur vérifié est le nom exact du certificat, « Ollama Inc. » ; le fichier téléchargé porte sa taille dans son nom (`OllamaSetup-<octets>.exe`), pour qu'une nouvelle version ne reprenne jamais les octets d'une ancienne ; l'installateur est supprimé après l'installation ; l'espace annoncé ajoute 5,5 Go quand Ollama manque (installateur 2,1 Go + Ollama installé 3,3 Go, décembre 2026).

But : sur l'écran des moteurs (premier lancement et Réglages), quand Ollama n'est pas installé, un seul bouton fait tout jusqu'à 100 %.

1. Détection : `ollama:status` (`ollama.exe` dans `%LOCALAPPDATA%\Programs\Ollama`, serveur qui répond sur 127.0.0.1:11434).
2. Interface : « Installer Ollama ». Un petit lien « Je préfère l'installer moi-même » garde le chemin manuel en secours.
3. `ollama:install` dans le processus principal :
   - télécharge `https://ollama.com/download/OllamaSetup.exe` (redirige vers la dernière version sur GitHub, environ 2 Go ; taille lue dans l'en-tête) dans `userData/downloads/` avec `downloadFile` (reprise après coupure, 4 essais) et la progression dans une barre ;
   - vérifie la signature Authenticode avec `Get-AuthenticodeSignature` (PowerShell, pas de module natif) : statut « Valid » et éditeur Ollama, sinon le fichier est supprimé et l'appli refuse de le lancer ;
   - lance l'installateur sans question : `OllamaSetup.exe /SP- /SILENT /SUPPRESSMSGBOXES /NOCANCEL /NORESTART` (installation dans le compte de l'utilisateur, sans droits administrateur) et attend la fin (code 0) ;
   - démarre Ollama et attend que le serveur réponde (60 s au plus).
4. Ensuite, le modèle du prof se télécharge tout seul (`pull` avec progression) et le pourcentage global va jusqu'à 100 %.
5. Erreurs : réseau coupé (le téléchargement reprend au prochain clic), signature invalide (refus), installateur en échec (message clair + lien manuel).
6. Tests : tests unitaires des parties pures ; e2e avec un faux installateur (`TEHNA_FAKE_OLLAMA_INSTALL=1`). Le vrai test demande un PC (ou un compte Windows) sans Ollama.
7. Ce bouton ne servira que jusqu'à la v1.1 si le prof IA passe ensuite dans l'appli (node-llama-cpp).

## Décisions de contenu

- Décor : un séjour d'un an aux États-Unis (voyage, études ou travail) à New York, en anglais américain. La personne ne s'y installe pas : pas de démarches administratives.
- L'entreprise du fil rouge s'appelle Bluebird Studio (petite agence web, inventée).
- Le prénom et le genre sont demandés au premier lancement et modifiables dans les Réglages.
- Personnages : Jess (étudiante à New York), Marc (barista à Brooklyn), Officer Davis (policier à New York), Priya (camarade venue de Chicago), Mr. Thompson (propriétaire britannique de l'appartement du séjour), Sarah (cliente de Bluebird Studio), Oliver (étudiant anglais), Coach Mike.

## Règles d'écriture du contenu (balises)

- `{name}` : le prénom. Jamais d'élision devant (« d'{name} », « qu'{name} ») : écrire « de {name} », « que {name} » ou tourner la phrase. Le validateur refuse l'élision.
- `{masculin|féminin}` : « Tu es {prêt|prête} », « {He|She} is from France », « {his|her} ». Sans accolade ni barre dans les mots eux-mêmes.
- Dans les dialogues, la personne est `{ "name": "{name}", "persona_id": "learner", "voice": "{am_puck|af_nicole}" }` et ses répliques ont `"speaker": "{name}"`.

## À reprendre plus tard

- Le vrai bouton « Installer Ollama » sur un compte Windows sans Ollama (dernière ligne non cochée de `QA.md`).
- Le test de la carte sur un vrai PC touché par le bug (carte Intel ou AMD) : seulement simulé sur le PC de dev, dont la carte est saine.
- La vitesse de la voix native sur le portable du testeur (Ryzen 5 5500U) : à lire dans « Copier les infos de mon PC ».
- L'écoute (Whisper base q8 en WASM sur le processeur) au moteur natif, comme la voix, si le testeur la trouve lente.
- Les fichiers de `kokoro-q8` (92 Mo) restent sur les PC qui les avaient téléchargés : rien ne les supprime.
- v1.1 : le prof IA dans l'appli (node-llama-cpp) au lieu d'Ollama. v1.2 : Mac.
- Deux personnages servent aussi de figurants sous un autre rôle (voix et avatar réutilisés) : `davis` joue « Mr. Davis », conseiller bancaire (chapitre 20), et `sarah` joue une infirmière (chapitre 21).
- Limites connues (assumées) : un prénom qui est aussi un mot courant (« Will », « Rose ») est accepté partout comme joker dans les réponses ; un prénom identique à celui d'un personnage (« Sarah ») partage son avatar dans les dialogues.
