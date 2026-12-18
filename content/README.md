# Écrire le contenu de Tehna English

Ce dossier contient tout le programme. Le format exact est dans `src/content/schema.ts` (zod) et `npm run validate:content` vérifie tout. Un fichier qui ne passe pas la validation n'est pas fini.

## Pour qui

Une personne francophone de France, homme ou femme, qui part de zéro. Elle se décourage vite devant les pavés et l'impression de ne rien comprendre. Elle part **un an à New York** (études et petit boulot) : « I'm spending a year in New York. » Elle ne s'y installe pas : aucune démarche administrative (visa, papiers officiels) dans le contenu.

- La personne ne déménage pas : jamais « I'm moving to New York », « déménager », « s'installer à New York ». Elle passe un an à New York, elle y part pour un an, elle y est pour un an.
- La durée du séjour est toujours d'un an (« for a year », « pendant un an »), jamais deux ans.
- Dans les chapitres 1 à 3 (6 mots maximum), une forme courte : « I'm here for a year. », « A year in New York! ».

Thèmes : New York, voyage, études, travail, sorties, sport, séries, business. Le fil rouge business : la personne travaille chez **Bluebird Studio**, une petite agence web (inventée) qui cherche des clients anglophones (`hello@example.com`).

L'appli connaît le prénom et le genre de la personne (demandés au premier lancement). Le contenu ne nomme jamais une vraie personne.

## Le prénom et le genre : les balises

Le contenu contient des balises que l'appli remplit au chargement.

- `{name}` : le prénom. « Hi, I'm {name}. », « {name} lives in Brooklyn. »
- `{masculin|féminin}` : les mots qui s'accordent avec la personne. « Tu es {prêt|prête} ? », « Dis : je suis {étudiant|étudiante}. », « {He|She} is from France. », « {his|her} phone ». Les deux formes sont des mots simples, sans accolade ni barre.
- Jamais d'élision devant `{name}` : le prénom peut commencer par une consonne. Pas « d'{name} » ni « qu'{name} » mais « de {name} », « que {name} », ou une phrase tournée autrement. Le validateur refuse l'élision.
- Accorde chaque mot qui parle de la personne, en français comme en anglais : adjectifs et participes (« tu es {arrivé|arrivée} », « {Enchanté|Enchantée} » quand c'est la personne qui le dit), pronoms (« {il|elle} », « {he|she} », « {him|her} »). Ce qui parle d'un personnage garde son genre à lui (Jess est une femme, Marc un homme).
- Une réponse acceptée peut contenir des balises (`accepted_en` : « I'm {name}. »). L'appli accepte le prénom quoi que la reconnaissance vocale ait entendu.
- Dans `dialogue.speakers`, la personne s'écrit exactement `{ "name": "{name}", "persona_id": "learner", "voice": "{am_puck|af_nicole}" }` et ses répliques ont `"speaker": "{name}"`.

## Règles de qualité

- Anglais américain d'aujourd'hui, naturel, comme on le parle à New York. Orthographe américaine (color, center, neighbor, check, traveled, apartment). Mots américains (restroom, subway, cell phone, check pour l'addition, line pour la file, downtown, deli, bodega, sidewalk). Prix en dollars américains (« It's $4.50. », en français « 4,50 $ »). Numéros de téléphone new-yorkais fictifs : 212-555-0147, 646-555-…, 917-555-… (toujours 555).
- Lieux réels possibles : Manhattan, Brooklyn, Queens, Central Park, Times Square, le métro (subway, MetroCard), JFK et LaGuardia, Grand Central. Pas de marque réelle mise en scène.
- Phrases anglaises très courtes au début : **6 mots maximum par phrase dans les chapitres 1 à 3, 8 mots maximum jusqu'au chapitre 6.** Ça vaut pour TOUT l'anglais d'un chapitre (dialogue, exercices, dictée, lecture, vocaux, jeu de rôle). Les contractions comptent pour un mot (I'm = 1).
- Le français : français de France courant, naturel, simple, tutoiement, jamais de jargon de grammaire. Phrases courtes. Un peu d'humour, jamais moqueur. Les erreurs sont normales.
- Aucun texte protégé : pas de paroles de chansons, pas de répliques de séries ou de films. Tout est original.
- La difficulté monte très doucement. Au début : peu de mots nouveaux, beaucoup de répétition, des réponses courtes à dire.

## Les personnages

| `persona_id` | Nom affiché | Qui | Voix |
|---|---|---|---|
| `learner` | `{name}` | la personne qui apprend | `{am_puck\|af_nicole}` |
| `jess` | Jess | étudiante à New York, curieuse et drôle | `af_heart` |
| `marc` | Marc | barista dans un café de Brooklyn | `am_michael` |
| `davis` | Officer Davis | policier à New York, sérieux et poli (indique le chemin, aide après un vol ou une perte) | `am_fenrir` |
| `priya` | Priya | camarade de classe venue de Chicago | `af_bella` |
| `thompson` | Mr. Thompson | propriétaire britannique de l'appartement du séjour | `bm_fable` |
| `sarah` | Sarah | cliente américaine de Bluebird Studio (bougies faites main, Boston) | `af_sarah` |
| `oliver` | Oliver | étudiant anglais en échange | `bm_george` |
| `mike` | Coach Mike | le coach | `am_echo` |

Les voix sont obligatoires dans `dialogue.speakers`. Deux personnages d'un même dialogue n'ont jamais la même voix.

## Un chapitre (`chapters/NN.json`, NN = 01 à 50)

Les 20 étapes du chapitre puisent dans ces champs. Les nombres sont exacts (sauf indication) :

| Champ | Contenu | Étape |
|---|---|---|
| `dialogue` | 2 ou 3 personnages ; 4 à 6 répliques en A0, 6 à 12 ensuite ; chaque réplique `en` + `fr` | 1, 4 |
| `discovery_questions` | 6 questions sur le dialogue (`true_false_audio`, `mcq_audio_meaning` avec `question_fr`) | 1 |
| `listening_questions` | 10 questions sur le dialogue, surtout `true_false_audio` | 4 |
| `chunks` | 10 phrases toutes faites utiles (`en`, `fr`, `note_fr` facultatif) | 2, 3 |
| `chunk_exercises` | 20 exercices sur ces chunks (`mcq_audio_meaning`, `mcq_fr_to_en`, `say_it`, `match_pairs`, `repeat_sentence`) | 2, 3 |
| `pattern` | la structure du chapitre : `title_fr`, `explain_fr` (2 phrases simples), `examples` (3 ou plus) | 5 |
| `pattern_exercises` | 24 exercices sur la structure (`order_words`, `cloze_audio`, `mcq_fr_to_en`, `say_it`, `fix_the_mistake`) | 5, 6 |
| `sound` | `contrast_id` (un id de `banks/sounds.json`), `tip_fr`, `words` (5+ mots du chapitre avec ce son), `sentences` (3+) | 7, 8 |
| `real_speech` | 4 à 6 formes naturelles : `careful` (« What are you going to do? »), `natural` (« Whatcha gonna do? »), `tip_fr` | 9 |
| `situations` | 12 situations : `prompt_fr` (« Quelqu'un te dit Thanks! Tu réponds quoi ? »), `accepted_en` (plusieurs réponses justes) | 11 |
| `dictation` | 12 phrases anglaises à écrire, avec des petits mots (to, for, and, can) | 12 |
| `voice_notes` | 3 vocaux de 10 à 30 secondes d'un personnage, `text_en`, `text_fr`, `expected_keywords` (mots qu'une bonne réponse contient) | 13 |
| `reading` | un petit texte (`kind` : message, menu, sign, announcement, story, email, article), `text_en`, `text_fr`, 8 `questions` | 14 |
| `roleplay` | `persona_id`, `scenario_en`, `tutor_goal_en`, `learner_goal_fr`, `success_criteria` (2 à 5, en anglais, vérifiables), `guided_script` (3 à 8 tours), `fallback_script` (3 à 8 tours) | 15, 16 |
| `pitfalls` | 4 à 6 erreurs typiques des francophones : `wrong`, `right`, `explain_fr` | 17 |
| `pitfall_exercises` | 12 exercices (`fix_the_mistake`, `false_friend`, `mcq_fr_to_en`) | 17 |
| `retell` | `prompt_fr`, `durations_s` (3 durées décroissantes, ex. [90, 60, 45]), `sentences` (OBLIGATOIRE en A0/A1 : 3 à 6 phrases de plus en plus longues à répéter) | 19 |
| `boss` | 30 exercices, chacun avec `part` : `listening`, `speaking`, `words` ou `structures` (au moins 5 de chaque) | 20 |
| `vocab` | les lemmes NGSL enseignés dans ce chapitre (présents dans `vocab/ngsl.json` et dans les textes du chapitre). En réécrivant un chapitre, on peut ajouter un lemme, jamais en retirer : un mot retiré n'est souvent enseigné nulle part ailleurs | SRS |
| `culture_fr` | facultatif : une note courte sur les États-Unis ou New York | |
| `tip_ids`, `mission_ids` | laisser `[]` : un script les relie aux banques | |

Il y a deux fois plus d'exercices qu'une étape n'en pose : un nouvel essai pose d'autres questions.

### Les types d'exercices

```json
{ "type": "mcq_audio_meaning", "audio_en": "Nice to meet you.", "choices_fr": ["Enchanté.", "À plus tard.", "Merci beaucoup."], "answer": 0 }
{ "type": "mcq_audio_meaning", "audio_en": "It's four fifty.", "question_fr": "Combien ça coûte ?", "choices_fr": ["4,50 $", "5,40 $", "14,50 $"], "answer": 0 }
{ "type": "mcq_fr_to_en", "prompt_fr": "Je viens de France.", "choices_en": ["I'm from France.", "I go to France.", "I am France."], "answer": 0 }
{ "type": "type_what_you_hear", "audio_en": "I'm from Paris." }
{ "type": "say_it", "prompt_fr": "Dis : je suis {étudiant|étudiante}.", "accepted_en": ["I'm a student.", "I am a student."] }
{ "type": "order_words", "prompt_fr": "Je pars à New York.", "answer_en": "I'm going to New York." }
{ "type": "cloze_audio", "audio_en": "I'm from France.", "gap": "from", "choices_en": ["from", "to", "in"] }
{ "type": "true_false_audio", "statement_en": "{name} is from France.", "statement_fr": "{name} vient de France.", "answer": true }
{ "type": "match_pairs", "pairs": [{ "en": "Hi", "fr": "Salut" }, { "en": "Thanks", "fr": "Merci" }, { "en": "Bye", "fr": "Au revoir" }] }
{ "type": "minimal_pair", "contrast_id": "th-s", "heard": "think", "other": "sink" }
{ "type": "situation_response", "situation_fr": "Quelqu'un te dit Thank you! Tu réponds quoi ?", "accepted_en": ["You're welcome.", "No problem.", "No worries."] }
{ "type": "false_friend", "word_en": "actually", "choices_fr": ["en fait", "actuellement", "activement"], "answer": 0, "explain_fr": "Actually veut dire « en fait ». Actuellement se dit currently." }
{ "type": "fix_the_mistake", "wrong_en": "I am agree.", "choices_en": ["I agree.", "I am agreed.", "I do agree me."], "answer": 0, "explain_fr": "Agree est un verbe : pas de am devant." }
{ "type": "repeat_sentence", "text_en": "Nice to meet you.", "text_fr": "{Enchanté|Enchantée}." }
{ "type": "retell", "prompt_fr": "Présente-toi.", "durations_s": [60, 45, 30] }
```

- `answer` = l'index du bon choix (0 = le premier). Varie la position de la bonne réponse : pas toujours 0.
- Les mauvais choix doivent être plausibles mais clairement faux, jamais piégeux pour rien.
- `accepted_en` : mets toutes les façons naturelles de dire la même chose (avec et sans contraction, variantes courantes).
- `cloze_audio` : `gap` est écrit exactement comme dans `audio_en` et fait partie de `choices_en`.
- `order_words` : 2 à 14 mots ; l'appli mélange les mots elle-même.
- `situation_response`, `say_it`, `repeat_sentence` font PARLER la personne : il en faut beaucoup, même en A0.

### Le jeu de rôle

- `guided_script` (étape 15) : à chaque tour, le personnage dit `tutor_en` (+ `tutor_fr`), la personne doit dire `learner_en` (affiché avec `learner_fr`), `accepted_en` liste les variantes acceptées.
- `fallback_script` (étape 16 sans prof IA) : le personnage parle, la personne trouve sa réponse avec juste un indice `hint_fr`, `accepted_en` liste les bonnes réponses.
- `scenario_en`, `tutor_goal_en` et `success_criteria` sont lus par le prof IA (en anglais). Exemple de critère : "{name} ordered a drink with a size".

## Les banques

- `banks/sounds.json` : les sons difficiles. Ids obligatoires avec au moins 15 paires : `ih-iy`, `th-s`, `th-t`, `dh-d`, `h`, `uh-uw`, `ae-uh`, `ae-e`, `v-w`, `ed`, `can-cant`. Autres ids (8 paires ou plus) : `schwa`, `r-l`, `s-endings`, `ng`, `stress`, `intonation`, `flap-t`, `tricky-words`.
- `banks/false-friends.json` (40+), `banks/transparent-words.json` (300+), `banks/real-speech.json` (60+).
- `tips.json` (200+), `missions.json` (60+, toutes faisables de partout : `when` vaut `any`), `exams/a0.json`… (60+ exercices chacun, avec `part`).
- `vocab/ngsl.json` : NGSL-Spoken 1.2 en entier puis NGSL 1.2 par fréquence (sources dans `sources/`, licence CC BY-SA 4.0).

## Identifiants

Les `id` des astuces et des missions décrivent le sujet et finissent par un numéro (`tip-subway-181`). Les `tip_ids` et `mission_ids` des chapitres sont recalculés par `node scripts/link-content.ts` à partir du champ `chapters` : ne pas les modifier à la main.

## Vérifier

- `node scripts/validate-content.ts --complete --only=chapters/NN.json` : aucune erreur pour ce fichier.
- `node scripts/validate-content.ts --complete --public --only=chapters/NN.json` : aucun mot de la liste locale `scripts/forbidden-words.local.json` (fichier hors de git, contrôle sauté s'il manque).
