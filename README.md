# Tehna English

## Installer en 3 étapes

1. Télécharge [Tehna.English.Setup.1.0.0.exe](../../releases/latest/download/Tehna.English.Setup.1.0.0.exe).
2. Double-clique dessus. Si Windows avertit (« Windows a protégé votre ordinateur »), clique sur « Informations complémentaires », puis sur « Exécuter quand même ».
3. Dans l'appli, clique sur « Tout installer » et attends que tout soit « Prêt ».

Il faut Windows 10 ou 11 (64 bits), 8 Go de RAM au minimum et de 8,5 à 11,5 Go libres. Les détails sont plus bas.

## Présentation

Une appli Windows pour apprendre l'anglais quand on parle français. Tu pars de zéro et tu avances en 1 000 petites étapes, environ 10 minutes par jour. Elle est gratuite, sans compte et sans publicité, et tout reste sur ton ordinateur : les voix, l'écoute, la traduction et le prof IA tournent sur ton PC.

Tehna English a été fait avec l'aide de l'IA, pour le code comme pour les leçons.

![L'accueil en thème sombre](docs/captures/accueil-sombre.png)

## Ce que tu y trouves

- Un seul chemin de 1 000 étapes en 50 chapitres, du niveau A0 au B1. Chaque étape réussie ajoute 0,1 % et ouvre la suivante.
- Une histoire : tu passes un an à New York, pour un voyage, des études ou du travail. L'anglais est américain.
- Des voix qui lisent chaque phrase, plus lentement si tu veux.
- Le micro : tu réponds à voix haute et l'appli te dit si on te comprend. Tu peux aussi écrire.
- Un prof IA pour discuter en anglais et corriger tes réponses, adapté à ton niveau.
- Des révisions espacées, des astuces, des missions et un examen à la fin de chaque niveau.
- Des podcasts américains en dictée à partir du niveau A2, et des séries en bonus à partir de 62 %.

Au premier lancement, l'appli te demande ton prénom et si tu préfères qu'on te parle au masculin ou au féminin. Les dialogues et les consignes s'adaptent. Tu peux changer les deux dans les Réglages.

## Captures

| Premier lancement | Une étape |
| --- | --- |
| ![Le premier écran : prénom, masculin ou féminin, temps par jour](docs/captures/premier-lancement.png) | ![Une étape de découverte avec des mots transparents](docs/captures/etape.png) |
| **Un dialogue** | **Le chemin** |
| ![Un dialogue avec Jess, où tu réponds en anglais](docs/captures/dialogue.png) | ![Le chemin à 62 %, étape 621](docs/captures/chemin.png) |

## Configuration conseillée

- Windows 10 ou 11, 64 bits.
- 8 Go de RAM au minimum, 16 Go conseillés.
- Une connexion internet pour la première installation. Ensuite, tout marche sans internet, sauf les podcasts.
- De l'espace sur le disque, selon ton PC :

| Ton PC | Prof IA choisi | Espace à prévoir |
| --- | --- | --- |
| 8 à 15 Go de RAM | Qwen3 4B | environ 8,5 Go |
| 16 Go de RAM ou plus, ou une carte graphique avec 8 Go | Qwen3 8B | environ 11,5 Go |

Ce total compte l'appli (0,5 Go), la voix, l'écoute et la traduction (0,6 à 1,2 Go), le prof (2,5 ou 5,2 Go), Ollama (3,6 Go) et les phrases que l'appli garde pour les rejouer (1 Go au plus). Pendant l'installation d'Ollama, il faut 2 Go de plus, libérés à la fin. Si Ollama est déjà installé, compte 3,6 Go de moins. L'appli affiche le chiffre exact avant de télécharger quoi que ce soit.

Tout tourne sur ton PC : plus il est lent, plus l'appli l'est aussi. Sur un PC modeste, la voix met un peu de temps à préparer une phrase qu'elle n'a jamais dite (« La voix se prépare… »), puis la garde pour la suite, et le prof met plus de temps à répondre. Une carte graphique récente accélère la voix et l'écoute.

## Installation en détail

1. Va dans les [Releases](../../releases) et télécharge `Tehna.English.Setup.1.0.0.exe`. Il existe aussi une version portable, sans installation : `Tehna.English.1.0.0.portable.exe`.
2. Lance le fichier téléchargé.
3. L'installateur n'est pas signé, donc Windows affiche « Windows a protégé votre ordinateur ». Clique sur « Informations complémentaires », puis sur « Exécuter quand même ».
4. L'appli s'installe et s'ouvre toute seule. Un raccourci « Tehna English » est créé sur le bureau et dans le menu Démarrer.
5. Réponds aux trois questions (prénom, masculin ou féminin, temps par jour), puis teste ton micro.
6. Sur l'écran des moteurs, clique sur « Tout installer » et garde l'appli ouverte pendant le téléchargement. Si Ollama manque sur ton PC, l'appli propose d'abord « Installer Ollama » (détails plus bas).
7. « Suivant » s'active quand tout est « Prêt ». Ta première étape t'attend.

Pour vérifier qu'un fichier n'a pas été modifié, compare son empreinte avec celle donnée dans la Release. Dans PowerShell, depuis ton dossier Téléchargements :

```powershell
Get-FileHash .\Tehna.English.Setup.1.0.0.exe -Algorithm SHA256
```

## Ce que l'appli installe

Au premier lancement, l'appli télécharge ses moteurs et vérifie l'empreinte de chaque fichier :

- **La voix** : Kokoro, qui lit chaque phrase en anglais.
- **L'écoute** : Whisper, qui comprend ce que tu dis au micro.
- **La traduction** : Opus-MT, de l'anglais vers le français et inversement.
- **Le prof IA** : Qwen3, qui tourne avec [Ollama](https://ollama.com). Le bouton « Installer Ollama » télécharge Ollama depuis son site officiel, vérifie qu'il est bien signé par Ollama, puis l'installe dans ton compte Windows, sans droits administrateur. Une petite fenêtre d'installation s'ouvre : laisse-la finir. Tu peux aussi installer Ollama toi-même.

L'appli teste ensuite ta carte graphique. Si elle déforme la voix ou l'écoute, l'appli passe toute seule par le processeur.

Tes progrès et les moteurs sont dans `%APPDATA%\Tehna English`. Le prof est rangé par Ollama dans son propre dossier. Rien n'est envoyé ailleurs.

## En cas de souci

1. Ouvre les Réglages (la roue en haut à droite), puis la partie « Les moteurs ».
2. Clique sur « Tout marche ? » : l'appli teste la voix, l'écoute, la traduction et le prof, un par un.
3. Clique sur « Copier les infos de mon PC ». Le texte copié décrit ton PC et les moteurs (version, Windows, RAM, carte graphique, méthode et vitesse de la voix). Il ne contient ni ton nom, ni tes fichiers, ni ton e-mail.
4. [Ouvre une issue](../../issues/new), dis ce qui s'est passé et colle le texte.

Quelques réglages qui aident souvent :

- La voix fait du bruit ? Dans « Les moteurs », choisis « Processeur », puis clique sur « Tester la voix ».
- Le prof est lent ? Ferme les autres logiciels lourds. Dans « Les moteurs », tu peux aussi choisir un prof plus petit : il répond plus vite.

## Bon à savoir

- Réglages › Sauvegarde : « Exporter mes progrès » crée un fichier que tu peux réimporter sur un autre PC.
- Les rappels quotidiens et le lancement au démarrage de Windows sont désactivés au départ. Tu peux les activer dans les Réglages.
- Pour désinstaller : Paramètres de Windows › Applications › « Tehna English ». Tes progrès restent dans `%APPDATA%\Tehna English` (supprime ce dossier si tu veux tout effacer). Ollama reste installé : désinstalle-le de la même façon si tu ne t'en sers pas ailleurs.
- La version Mac est à venir.

## Pour les développeurs

Il faut Node 24 et Windows.

```bash
npm ci
node node_modules/electron/install.js
npm run dev
```

- `npm run typecheck`, `npm run lint`, `npm test` : les vérifications.
- `npm run test:e2e` : les tests de l'appli avec Playwright (moteurs simulés).
- `npm run validate:content -- --complete` : vérifie tout le programme dans `content/`.
- `npm run build:win` : l'installateur et la version portable dans `release/`.

Le fonctionnement du code est décrit dans [CLAUDE.md](CLAUDE.md), celui du contenu dans [content/README.md](content/README.md). [QA.md](QA.md) liste ce qu'on vérifie avant chaque installateur.

## Licence et crédits

Le code et le contenu sont sous licence [MIT](LICENSE), sauf la liste de mots NGSL (`content/sources/` et `content/vocab/ngsl.json`), de Browne, Culligan et Phillips ([newgeneralservicelist.com](https://www.newgeneralservicelist.com)), sous licence CC BY-SA 4.0.

Les modèles ne sont pas dans ce dépôt : l'appli les télécharge au premier lancement, et chacun garde sa licence.

| Modèle | Rôle | Licence |
| --- | --- | --- |
| Kokoro-82M (hexgrad) | la voix | Apache 2.0 |
| Whisper (OpenAI) | l'écoute | Apache 2.0 |
| Opus-MT (Helsinki-NLP) | la traduction | Apache 2.0 |
| Qwen3 (Alibaba), avec Ollama | le prof IA | Apache 2.0, Ollama sous MIT |

La voix utilise aussi eSpeak NG (GPL-3.0) pour la prononciation. Tous les crédits sont dans [NOTICE.md](NOTICE.md), et le texte de chaque licence dans [licenses/](licenses/).
