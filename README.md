<img src="logo/replique.svg" width="112" alt="Logo de Réplique">

# Réplique — prototype 0.8

> Code public sous [licence MIT](LICENSE). Ce que Réplique fait de ton son : [CONFIDENTIALITE.md](CONFIDENTIALITE.md).

Une extension pour **Chrome, Edge et Firefox** qui met des sous-titres **français ou anglais**, calés sur la voix, sur n'importe quelle vidéo regardée dans le navigateur. La vision du produit est dans [VISION.md](VISION.md) : la relire avant tout changement. L'étude de faisabilité (comment font Netflix et Disney+, ce qui est possible ou non) est dans [docs/etude-faisabilite.html](docs/etude-faisabilite.html).

## Ce que fait le prototype

**Rien à faire** : dès qu'une vidéo joue avec le son, l'extension s'allume toute seule et reconnaît la langue du film (anglais ou français). On choisit seulement la langue des sous-titres. Elle ne s'allume pas sur les aperçus muets, et plus jamais sur un site où on l'a éteinte.

| Source du texte | Comment | À l'heure ? |
|---|---|---|
| **Un fichier** `.srt` ou `.vtt` | choisi dans le panneau, ou glissé directement sur la vidéo ; **mal calé, il se recale tout seul sur la voix** | oui, à la milliseconde ; recalé au centième, ou à la main au dixième de seconde |
| **L'IA écoute, gratuit** | la reconnaissance vocale de Chrome écoute le son de la vidéo (même en sourdine) ; traduction intégrée de Chrome ; **ponctuation** : majuscule et « ? » aux questions tout de suite, puis la vraie ponctuation de GPT-OSS (Groq) si une clé est enregistrée | le texte arrive juste après la voix, et défile ligne par ligne |
| **L'IA écoute, précis** | la **pré-écoute** lit le son que le lecteur a déjà chargé (MP4 fragmenté **ou WebM, celui de YouTube**), Whisper (Groq) l'écrit avec la ponctuation, GPT-OSS (Groq) le traduit | **oui** : le texte est prêt 20 à 35 s avant la réplique |

**Avec une clé Groq, le mode précis s'allume tout seul**, sur tous les sites (« Gratuit » reste à un clic, et ce choix-là tient).

En mode précis, tant que rien n'est prêt (démarrage, saut dans la vidéo, Réplique allumée en cours de route), **Whisper écoute aussi le son joué** et prend le relais : le son est coupé aux pauses de la voix (de 3 à 8 s) et chaque phrase s'affiche quelques secondes après avoir été dite, juste et ponctuée, dans l'ordre. Pareil sur un lecteur qu'on ne peut pas lire d'avance, dans Chrome comme dans Firefox (qui n'avait aucun relais), et à toutes les vitesses de lecture. Une musique tenue n'est pas envoyée (« Musique ») ; **les paroles priment** : un morceau part chez Whisper dès qu'une tranche de 1,5 s ressemble à une voix, même sur une musique de fond. Le relais laisse toujours passer la pré-écoute qu'il couvre : il ne demande rien tant qu'elle a une demande chez Groq, n'utilise que 10 des 18 transcriptions par minute, et saute son tour au-delà. À la limite du jour de Groq, la reconnaissance du navigateur prend le relais jusqu'à l'heure de reprise. La langue du film n'est imposée à Whisper qu'une fois confirmée par plusieurs extraits : une intro musicale « entendue » dans une autre langue ne fait plus rien traduire.

### La petite fenêtre (image dans l'image)

Quand la vidéo passe dans la petite fenêtre, les sous-titres y vont aussi : dans une bande sous l'image (ils ne cachent jamais l'image), en grand, et ils grandissent avec la fenêtre. Pause et lecture de la petite fenêtre restent celles du vrai lecteur, et les images continuent d'arriver quand on passe à un autre onglet (Chrome garde la page active tant que sa vidéo est dans la petite fenêtre : ~22 images par seconde mesurées). Chrome et Edge : par le bouton du lecteur ou celui de Chrome. Réplique éteinte, désactivée ou relancée pendant ce temps : la vraie vidéo reprend sa place dans la petite fenêtre, sans la bande (0.8.5). **Firefox** (0.8.3, 0.8.4) : sa petite fenêtre affiche elle-même les sous-titres de Réplique, même quand on regarde un autre onglet, posés en bas de l'image (taille réglable dans le menu de la petite fenêtre) : Réplique les lui donne par une piste de sous-titres de la vidéo, transparente sur la page, et, sur YouTube, par le conteneur de sous-titres du lecteur, caché. Pas de bande sous l'image comme dans Chrome : Firefox 162 bêta (Developer Edition) **plante** parfois en ouvrant la petite fenêtre, même sans Réplique (mesuré le 1er déc. dans les tests sans affichage : 7 fois sur 18 sans aucune écoute, 11 sur 18 avec une écoute ouverte ; processus principal, signature `nsGlobalWindowOuter::QueryInterface`, rapports transmis à Mozilla)  : pas de copie de la vidéo dans Firefox, et Réplique coupe ses écoutes juste avant une petite fenêtre demandée par le lecteur du site (YouTube, par exemple), puis les reprend dès qu'elle est ouverte (1,5 s après) : la petite fenêtre reçoit aussi les sous-titres de l'écoute en direct.

### Une nouvelle version ? Le panneau le dit

Quand une version plus récente est publiée, une ligne apparaît en haut du panneau (« Réplique 0.8.11 est disponible · Mettre à jour ») et mène à sa page sur GitHub (le paquet pour Chrome, le `.xpi` pour Firefox). La page des versions est publique et se lit sans ta session GitHub. Vérifié une fois par jour au plus. **Dans Firefox**, la ligne ne paraît que si Firefox peut installer la version : elle lit la liste des mises à jour (`updates.json`), jointe à une version seulement avec le `.xpi` signé par Mozilla (7 déc. : la 0.8.13 était sur GitHub pendant que Mozilla la relisait à la main) ; installé depuis la boutique de Mozilla, rien n'est annoncé (Mozilla s'en charge).

**Firefox se met à jour tout seul** (depuis la 0.8.11) : son paquet lui dit où regarder (`updates.json`, joint à chaque version du dépôt par `npm run signer -- --publier`, avec l'empreinte du fichier signé). Firefox vérifie chaque jour et installe la nouvelle version, **jamais pendant une vidéo qui a ses sous-titres** : elle attend la pause ou que la vidéo se ferme (le panneau dit alors « Réplique 0.8.12 est prête · Relancer » pour la poser tout de suite), puis Réplique se remet en place dans les onglets ouverts et le film retrouve son fichier. Pour chercher tout de suite : `about:addons` → roue dentée → « Rechercher des mises à jour ». Une version d'avant la 0.8.11 ne sait pas où regarder : installer la 0.8.11 à la main, une dernière fois.

**Chrome et Edge** : le raccourci « Mettre à jour Réplique » (`outils/mettre-a-jour.ps1`) télécharge la dernière version avec ta connexion GitHub et la range dans le dossier que le navigateur utilise vraiment (« Chargée depuis ») ; le panneau propose ensuite « Relancer ». Une extension chargée « non empaquetée » ne se met jamais à jour toute seule : c'est la règle de Chrome.

### Musique et chansons, comme YouTube et Netflix

- **Musique seule** : une petite plaque « ♪ Musique ♪ » aux barres cuivrées.
- **Une chanson** (demande du 4 déc.) : les paroles s'affichent en italique entre deux notes cuivrées, « ♪ … ♪ », aussi dans la petite fenêtre, en plein écran, dans le texte complet et en deux langues ; chantées dans une autre langue : « ♪ [en yoruba] ♪ ». Réplique le sait de deux façons : Whisper entoure souvent lui-même de notes les paroles qu'il entend chanter ; et une voix qui chante **tient ses notes** (sa hauteur reste stable un quart de seconde et plus, au vibrato près), alors qu'une voix qui parle glisse d'une hauteur à l'autre (`STP.notesTenues`, méthode YIN, sur l'ordinateur). La mesure porte sur l'extrait entier (8 à 14 s), là où Whisper a entendu des paroles : une mélodie d'instrument entre les phrases d'un dialogue ne compte pas. Réglée le 4 déc. sur 21 vraies vidéos YouTube (conférences, scènes de film, a cappella, clips pop et français, piano, rap) : aucun extrait de parole sur 30 pris pour du chant, 7 extraits chantés sur 10 reconnus (9 sur 10 quand Whisper a mis ses notes). Le rap reste du texte (son débit est celui de la parole).
- **Un dialogue sur une musique** : du texte, comme toujours (les paroles priment). Sur une musique, une phrase n'est gardée que si Whisper l'a dite chantée : une phrase inventée sur une musique ne revient jamais.

### Les deux langues à la fois (pour apprendre)

Dans **Réglages fins**, « Les deux langues à la fois » : au-dessus de la réplique, en plus petit et plus doux, la même phrase dans l'autre langue. Avec la pré-écoute qui traduit, c'est la phrase d'origine (sans traduction de plus) ; avec un fichier, ses répliques sont traduites par lots, un peu en avance de la lecture (la langue du fichier se devine à ses répliques). Traduction par Groq avec la clé, sinon par la traduction intégrée de Chrome ; sinon le panneau le dit. Pas en écoute directe : le texte y défile mot à mot.

### Chaque film se souvient de ses sous-titres

Un fichier déposé, ou trouvé sur OpenSubtitles et calé sur la voix, est retenu pour ce film avec son décalage (celui trouvé par la voix, ou celui réglé à la main, gardé tel quel). En revenant sur le film, même sur un autre site, tout repart sans rien refaire, et sans nouvelle recherche sur OpenSubtitles. Un film se reconnaît à son titre et à la langue des sous-titres, sinon à l'adresse de la page. Le panneau dit « Retrouvé (déjà vu) » et propose « Oublier ce film ».

### Le fichier trouvé tout seul (OpenSubtitles)

Avec une clé OpenSubtitles gratuite (**Réglages fins**, « Trouver les sous-titres d'un film tout seul »), Réplique cherche le fichier d'un film ou d'un épisode d'après le titre de la page (« Inception (2010) - Regarder en VF », « The Office S02E05 - Netflix »), dans la langue des sous-titres choisie, et le recale sur la voix. Le plus téléchargé d'abord, jamais une traduction automatique ; un fichier qui ne se cale pas sur la voix n'est pas celui du film : il est écarté et le suivant est essayé (trois au plus), puis l'IA prend le relais. Seulement pour une vidéo de plus de 20 minutes. Le compte gratuit d'OpenSubtitles permet quelques téléchargements par jour : le panneau dit quand la limite est atteinte.

### Le recalage automatique d'un fichier

Un `.srt` décalé (ou fait pour 25 images/s sur un film à 23,976) se cale tout seul : l'extension repère les moments où quelqu'un parle et y superpose les répliques du fichier (la méthode d'outils comme ffsubsync). Sans IA, sans Internet, dans toutes les langues, même un fichier traduit. Le son vient de la pré-écoute quand le lecteur en a une (calé avant la première réplique), sinon de la lecture (calé après une vingtaine de secondes). Il ne déplace rien s'il n'est pas sûr de lui, et dès que la personne recale à la main, il lui laisse la main. La pastille dit « Calé sur la voix : −2,4 s ».

### Les raccourcis clavier

| Touches | Action |
|---|---|
| **Alt+Maj+S** | allumer ou éteindre (retenu pour le site, comme l'interrupteur) |
| **Alt+Maj+R** | revoir la dernière réplique (retour juste avant son début) |
| **Alt+Maj+←** / **→** | sous-titres plus tôt / plus tard, d'un dixième de seconde |

Ils se changent sur la page `chrome://extensions/shortcuts` (lien dans les réglages fins du panneau).

### Le style « Signature » (par défaut)

Une identité à soi, aux couleurs cuivre de Verbe, plutôt qu'une copie de Netflix ou de YouTube :
- les deux lignes réunies sur **une seule plaque de verre brun**, au liseré cuivré, en police **Inter** (livrée avec l'extension) ;
- en pré-écoute, **le mot prononcé s'allume en cuivre** et les mots à venir attendent, estompés : on suit la voix d'un coup d'œil (sauf quand le texte est traduit : ses mots ne sont plus ceux de la voix) ;
- en écoute directe, seuls les **mots nouveaux** apparaissent en fondu ; la ponctuation ajoutée après coup ne fait rien clignoter.

Deux autres styles dans **Réglages fins** : **Sur fond** (une plaque par ligne, collées comme sur YouTube) et **Contour** (le blanc contouré classique). Dans tous les cas : deux lignes de 42 caractères au plus (règle de Netflix), taille qui suit la vidéo, texte qui monte au-dessus des commandes du lecteur quand elles sont visibles (pause, souris sur la vidéo). **Place** : **Auto** (0.8.9, le réglage d'origine) : en bas, sauf quand la vidéo a déjà ses sous-titres dessinés dans l'image : Réplique le remarque toute seule et met les siens en haut, pour toute la vidéo ; ou toujours **en bas**, ou toujours **en haut** (retenu pour chaque site). La détection regarde le bas de l'image toutes les 0,7 s, sur l'ordinateur (rien n'est gardé ni envoyé) : une ligne de bords de lettres, centrée, claire sur plus sombre, et au moins 3 lignes différentes en 15 s de vidéo ; ni les 10 premières secondes ni les 30 dernières (cartons d'ouverture, générique). Réglée sur de vraies vidéos YouTube les 2 et 3 déc. : un film nigérian à sous-titres dessinés reconnu (vers 40 s de film ; deux autres, aux répliques plus rares, pas encore dans la minute regardée) ; pas de détection pour deux conférences TED (ni leurs cartons, ni le nom de l'orateur), un journal télévisé (son bandeau) ou de grands titres fixes. L'affichage d'un jeu vidéo centré en bas (Minecraft) est pris pour des sous-titres : ceux de Réplique montent en haut, ce qui évite de le cacher. Une petite pastille en haut à gauche de la vidéo dit ce qui se passe. Le panneau a la même identité cuivre que Verbe, en clair comme en sombre.

## Les paquets à télécharger (sans boutique)

`npm run paquet` fabrique, à partir du même code, deux paquets avec chacun son `LISEZ-MOI.txt` en français :

| Paquet | Pour | Installer |
|---|---|---|
| `dist/replique-0.8.18-chrome-edge.zip` | Chrome, Edge, Brave, Opera, Vivaldi | dézipper, mode développeur, « Charger l'extension non empaquetée » |
| `dist/replique-0.8.18-firefox.xpi` | Firefox 140 et plus | glisser le fichier dans Firefox : il est **signé par Mozilla** (signature gratuite « non listée », sans apparaître sur la boutique). La version signée se télécharge depuis la page des versions du dépôt ; `npm run paquet` refait un .xpi non signé, à faire signer de nouveau à chaque version |

C'est ce qu'on dépose dans le dépôt (par exemple comme pièces jointes d'une version sur GitHub) ou qu'on envoie à quelqu'un. Pas de boutique, par choix.

### Faire signer le paquet Firefox (sans passer par le site de Mozilla)

`npm run signer` fabrique les paquets, envoie le `.xpi` à Mozilla en « non listé » (il n'apparaît sur aucune boutique), attend la signature, télécharge le fichier signé et vérifie qu'il contient exactement notre paquet (signature présente, mêmes fichiers, même manifeste). Le non signé est gardé à côté (`-non-signe.xpi`). `npm run signer -- --publier` l'ajoute en plus à la version GitHub `v<version>`, avec `updates.json` (la liste que Firefox lit chaque jour pour se mettre à jour : la version, l'adresse du `.xpi` signé, son empreinte SHA-256). Le paquet de la fiche publique (`-- --liste`) n'a pas d'adresse de mises à jour : là, c'est Mozilla qui les fait.

Il faut, une seule fois, des clés d'API de Mozilla (https://addons.mozilla.org/developers/addon/api/key/), rangées **hors du dépôt** dans `%USERPROFILE%\.replique\amo.json` : `{ "cle": "user:…", "secret": "…" }` (ou les variables `AMO_JWT_ISSUER` et `AMO_JWT_SECRET`). Elles ne sont jamais affichées ni commitées. Mozilla refuse d'envoyer deux fois le même numéro de version.

### Dans Firefox

Même code, même allure, mêmes raccourcis. Deux différences, dites dans le panneau :
- **écoute gratuite après un téléchargement** : Firefox 162 a une reconnaissance vocale sur l'ordinateur (rien ne part sur Internet), mais chaque langue se télécharge d'abord, et seulement après un clic de la personne. Le panneau propose **« Télécharger le français et l'anglais »** ; ensuite Réplique écoute gratuitement. Tant qu'une langue manque, Réplique ne fait pas semblant d'écouter : elle dit laquelle télécharger. Sans les langues, l'IA écoute avec la clé Groq (pré-écoute) ;
- pas de traduction intégrée (celle de Chrome) : la traduction passe par Groq.

L'extension ne s'y allume donc pas toute seule sans clé ni fichier (elle n'aurait rien à montrer).

## Installer dans Chrome (2 minutes)

1. Ouvre `chrome://extensions` et active **Mode développeur** (en haut à droite).
2. Clique **Charger l'extension non empaquetée** et choisis le dossier `extension` de ce projet (ou le dossier dézippé du paquet).
3. Épingle l'icône : pièce de casse-tête dans la barre de Chrome, puis épingle **Réplique**.
4. Pour le **mode précis** et la **vraie ponctuation** en écoute directe, colle ta clé Groq dans le panneau (la même que dans Verbe).
5. Pour la **traduction gratuite**, clique une fois **Préparer la traduction** dans le panneau (Chrome télécharge son traducteur, ensuite il marche sans Internet).

- **En navigation privée** : `chrome://extensions` → **Détails** de l'extension → **Autoriser en mode navigation privée**.
- **Vidéo déjà ouverte avant l'installation** (ou une mise à jour) : le panneau branche l'extension tout seul. Pour le mode précis, recharge plutôt la page : la pré-écoute ne voit que le son chargé après son arrivée.
- **Après une mise à jour du code** : bouton ↻ de l'extension dans `chrome://extensions`, puis recharger la page de la vidéo (F5).
- **Sur YouTube**, coupe ses propres sous-titres (bouton CC) : sinon deux textes s'affichent l'un sur l'autre.

## Essayer sur un vrai site

1. Ouvre une vidéo (pas Netflix, Disney+ ni Prime Video : leur son est protégé) et lance-la avec le son.
2. Les sous-titres arrivent tout seuls. La pastille sur la vidéo dit « L'IA écoute… » (gratuit) ou « Pré-écoute : 28 s de sous-titres prêtes d'avance » (précis).
3. **Texte complet** (0.8.8) : le lien à droite de « Vidéo trouvée » ouvre, dans le panneau latéral du navigateur (Chrome, Edge) ou sa barre latérale (Firefox), tout le texte de la vidéo : chaque phrase à l'heure où elle est dite, la phrase en cours mise en avant et suivie, un clic sur une phrase y ramène la vidéo, et une recherche (sans accents ni majuscules) filtre les phrases. Fichier, sous-titres de YouTube, pré-écoute, écoute en direct (à l'heure où c'est dit, pas celle de l'affichage) et écoute gratuite (chaque phrase finie, ponctuée).
4. Le panneau (icône) sert à choisir la langue des sous-titres, le moteur, ou à éteindre pour ce site. Le reste est dans **Réglages fins** : langue du film (Auto), décalage, taille, place (Auto, en bas, en haut), style, « S'active tout seul ».
5. Pour un fichier : glisse un `.srt` sur la vidéo.

À vérifier pendant l'essai, parce que les tests automatiques ne le couvrent pas (voir plus bas) :
- le recalage automatique sur un vrai film (musique, bruitages) avec un `.srt` décalé ;
- les raccourcis clavier dans le vrai Chrome (Alt+Maj+R sur une vidéo en cours) ;
- le style Signature et le mot allumé sur de vraies vidéos (lisibilité sur une image claire, rythme) ;
- la vraie ponctuation de GPT-OSS en écoute directe, avec ta vraie clé Groq ;
- l'écoute gratuite dans l'extension, sur une vraie vidéo.

## Ce qui est prouvé

**Dans le vrai Google Chrome** (`npm run preuves`, demande Chrome et Internet) :
- la reconnaissance vocale gratuite de Chrome accepte le son d'une vidéo, sans demander le micro, et **même quand la vidéo est en sourdine** ;
- le son **AAC** chargé en avance par un lecteur de streaming (hls.js) se décode **avant la lecture**, à 0,03 s près de l'heure réelle de chaque réplique ;
- la reconnaissance gratuite écoute aussi une vidéo **dans le cadre d'un autre site** (lecteur intégré), sans permission micro donnée au cadre : mêmes phrases que la page seule (30 novembre) ;
- un film **« MULTI »** (deux pistes de son dans le même fichier) : Chrome joue la première, même si l'autre est marquée « par défaut », et Réplique décode la même ;
- **Video.js** (le lecteur le plus répandu des sites de vidéos, celui du site de séries du 30 novembre) avec un flux **.ts H.264 + AAC**, qu'il convertit lui-même : le son décodé a 36 s d'avance et tombe à 0,007 s des répliques ; avec une **rupture avant chaque morceau** (en-tête collé devant chacun, comme sur ce site) puis un **saut en avant**, le son tombe là où le lecteur fait entendre chaque réplique (à 0,08 s au plus).

**Sur le vrai YouTube** (diagnostic du 24 novembre, Chromium de Playwright) : la pré-écoute lit le son WebM/Opus de YouTube et prépare les sous-titres 20 à 60 s avant la voix.

**Dans le vrai Firefox Developer Edition 162** (`npm run test:firefox`, 23 tests) : le paquet `.xpi` s'installe ; un fichier `.srt` s'affiche au bon moment, style Signature et police Inter ; un fichier en retard se recale tout seul, avant la première réplique (pré-écoute) et pendant la lecture (vidéo simple) ; avec une clé Groq, la pré-écoute prépare les sous-titres avant la voix ; vidéo qu'on ne peut pas lire d'avance : Whisper écoute le son joué, et la vidéo reste audible ; vidéo écoutée par Réplique qui entre dans la petite fenêtre : écoutes coupées juste avant, rien pendant, reprises à la sortie (sans cette protection, le test échoue sur « rien pendant ») ; un plantage de Firefox lui-même (bogue de Firefox 162 bêta, aussi sans Réplique) est reconnu et le test recommence avec un Firefox neuf, 3 essais au plus ; sans clé ni fichier, rien ne s'allume pour rien et le panneau propose la clé ; lecteur intégré d'un autre site : bon site retenu, raccourci transmis jusqu'au cadre ; avec une clé OpenSubtitles, le fichier d'un film est trouvé tout seul et recalé ; **Firefox se met à jour tout seul** (installé pour de bon, version suivante servie comme par GitHub, cherchée comme le fait sa minuterie quotidienne) mais attend la pause d'une vidéo qui a ses sous-titres, puis le film reprend avec son fichier (sans l'attente, ou sans la pose à la pause, le test échoue) ; sans clé ni langues de Firefox, un film déjà vu repart tout seul avec son fichier gardé, un film jamais vu ne démarre rien.

**L'extension elle-même** (`npm test`, 177 tests, Chromium de Playwright avec une fausse API de Groq) :
- s'allume toute seule sur une vidéo qui joue avec le son ; pas sur un aperçu muet (sauf s'il retrouve le son) ; jamais sur un site éteint par la personne, ni quand le réglage général est coupé ; langue du film reconnue d'après le titre ;
- fichier `.srt` au bon moment (à la milliseconde), décalage, texte posé en bas de la vidéo et qui monte au-dessus des commandes ; **commandes dessinées par le lecteur** (barre de lecture, boutons) mesurées : le texte se pose juste au-dessus, même quand elles font plus de 15 % de la hauteur, et redescend quand elles s'effacent ;
- style Signature par défaut : une seule plaque pour les deux lignes, liseré cuivré, police Inter bien chargée par la page ; « Sur fond » aux lignes collées ; « Contour » ;
- plein écran du lecteur et plein écran de la vidéo (piste de sous-titres du navigateur) ;
- lecteur dans un cadre d'un autre site ; réglages rangés sous le site visité ;
- panneau : trouve la vidéo, charge un fichier, garde les choix du site, montre la vraie source, éteint tout ; un état de la page qui arrive pendant l'enregistrement n'efface plus le choix « allumé » (course reproduite exprès : l'ancien panneau échoue, le nouveau passe) ;
- fichier glissé sur la vidéo ;
- **lecteurs « à ombre »** (shadow DOM, comme Internet Archive) : vidéo trouvée même créée après coup, Réplique s'allume à la lecture, fichier affiché au bon moment ;
- **fiabilité face à Groq** : deux appels qui ne répondent jamais sont abandonnés après un délai, puis refaits, et la pré-écoute continue ; la limite du jour est annoncée avec son heure de reprise (pas « 60 s » en boucle), l'écoute gratuite prend le relais, et l'alerte n'est plus effacée par « préparation » ;
- **écoute directe par Whisper** (le relais du mode précis) : sur une vidéo qu'on ne peut pas lire d'avance, les répliques de Whisper s'affichent quelques secondes après la voix (moins de 10 s), dans l'ordre ; morceaux de 1,5 à 8 s, coupés dans les silences (aucun ne finit au milieu d'un mot), dans la langue du film, sous la limite de Groq ; à 2× : des morceaux entiers, pas des miettes, chaque réplique affichée le temps qu'elle est dite ; un saut dans la vidéo efface ce qui était en route ; limite du jour : une ou deux demandes refusées, puis plus rien n'est demandé, et l'heure de reprise est dite ; allumée en cours de lecture, c'est lui qui couvre l'attente ; vidéo en sourdine : il entend quand même ; sous un bruit de fond (plus de vrai silence), coupé quand même aux pauses de la voix ; une musique tenue n'est pas envoyée à Whisper, la plaque « Musique » la remplace ; **paroles dans une pièce qui résonne, sur une nappe d'accords 3 dB sous la voix** : chaque morceau parlé va à Whisper, toutes les répliques s'affichent, jamais « Musique » sur une parole (l'ancienne règle n'en envoyait que 2 sur 9) ; Groq qui répond dans le désordre : affiché quand même dans l'ordre ; langue du film reconnue, imposée une fois confirmée (un morceau sur trois écouté librement), et traduite ; le relais laisse passer la pré-écoute (au-delà de 10 transcriptions dans la minute, il saute son tour) ;
- **petite fenêtre** (image dans l'image) : la copie avec les sous-titres prend la place de la vidéo, bande sous l'image (rien de caché), texte au bon moment, y compris après un saut ; elle suit la vidéo image par image ; pause et lecture de la petite fenêtre sont celles du vrai lecteur, et l'inverse ; fermée, plus rien ne tourne ;
- **plus simple** : la clé Groq enregistrée dans le panneau allume le mode précis ici et sur tous les sites retenus (« Gratuit » choisi ensuite tient) ; une mise à jour le fait une fois pour une clé déjà là ; **nouvelle version** : une ligne qui mène à la page de la version, **sans jamais envoyer la session GitHub** ; page introuvable, rien ; une version plus ancienne, rien ; une seule lecture par jour ; une nouvelle version déjà téléchargée par Firefox, qui attend la fin de la vidéo : « Réplique X est prête · Relancer » ;
- **diagnostic** : « Copier le diagnostic » (réglages fins) donne l'état de Réplique sans texte, nom de fichier, adresse ou titre de page, ni clé, avec un essai réel de Groq (une phrase fixe) qui dit quels modèles répondent ; il se copie même sans vidéo ;
- **modèles de Groq** (le faux Groq répond comme le vrai : un modèle coupé, « decommissioned » ; un inconnu, « not found ») : traduction par GPT-OSS 120B et ponctuation par GPT-OSS 20B, réponse imposée par un schéma strict, raisonnement court et pas renvoyé ; un modèle absent de la liste de Groq n'est essayé qu'en dernier recours ; coupé en cours de route, la liste est relue et le suivant prend, puis directement lui ; limite du jour d'un modèle : le suivant ; tous à leur limite : l'attente la plus courte est dite ; demande refusée : refaite sous la forme simple, gardée ensuite ; une ligne oubliée par le modèle ne décale pas les autres ; Whisper turbo coupé : Whisper large v3 ; l'alerte « Traduction indisponible » s'en va quand la traduction remarche ;
- **lecteur remplacé par le site** (autre épisode, autre lecteur) : l'ancien cadre dit adieu, le panneau et « Copier le diagnostic » visent le nouveau ; un cadre disparu sans prévenir n'est cru ni par le panneau ni par les raccourcis ; la langue du film se devine d'après le titre de l'onglet (« VF »), pas celui du lecteur ;
- **pré-écoute allumée en cours de lecture**, image et son mélangés : pas d'abandon quand le lecteur a déjà tout chargé (l'écoute en direct couvre l'attente), et la pré-écoute prend la suite qu'il charge ; **saut en avant dans la vidéo** : le son de la nouvelle position est rangé à sa place (le décodeur de Chrome datait sa sortie à la suite de l'ancienne) ; **le vrai Video.js 8** : allumée avant ou pendant la lecture, son à part ou mélangé à l'image, chaque sous-titre avec sa voix ; **en-tête collé devant chaque morceau de son** (comme sur un site de séries) : le son est lu, et celui chargé avant l'activation est gardé ; **lecteur en mode « sequence »** (morceaux datés de zéro) : chaque morceau est placé là où le navigateur l'a rangé, pas à l'heure écrite dedans ;
- **deux langues à la fois** : fichier anglais, sa traduction française au-dessus (traduite par lots de 30 au plus), retirée par l'interrupteur, réglage retenu ; pré-écoute traduite : la phrase d'origine au-dessus, sans traduction vers l'anglais ; sans traduction possible, le panneau le dit et la réplique reste ;
- **chaque film se souvient** : fichier déposé et recalé, retrouvé tout seul au retour sur le film (même décalage, bon texte au bon moment) ; un décalage réglé à la main gardé tel quel, sans recalage par-dessus ; un fichier d'OpenSubtitles retenu seulement une fois calé (jamais un candidat écarté), et retrouvé sans nouvelle recherche ; sous-titres passés en anglais : le fichier français laissé de côté ; 40 films au plus ; « Oublier ce film » efface tout ;
- **fichier trouvé tout seul (OpenSubtitles)** : titre de la page nettoyé (« Mon Film (2019) - Regarder en VF »), recherche dans la langue des sous-titres ; le fichier le plus téléchargé mais sans rapport avec le film est écarté par la voix, le suivant est calé à 0,05 s près ; jamais une traduction automatique ; pas de recherche sans clé ni pour une vidéo courte ; limite de téléchargements : un seul essai, dit clairement ; deux démarrages pendant la recherche partagent la même réponse ; sous-titres passés en anglais : nouveau fichier anglais ; la clé se vérifie et s'enregistre dans le panneau ;
- **recalage automatique** : fichier en retard de 2,4 s recalé à 0,05 s près avant même la première réplique (son déjà chargé par le lecteur) ; fichier fait pour 25 images/s sur un film à 23,976 : vitesse et décalage retrouvés ; vidéo simple : recalé pendant la lecture ; recalé ensuite à la main, il ne bouge plus ; fichier sans rapport avec le film : rien n'est déplacé ; panneau ouvert pendant le calage : le décalage trouvé y apparaît, « +0,1 » part de lui ;
- calcul du recalage sur la vraie voix du film : 6 décalages et vitesses retrouvés au centième (mesuré aussi : 0 faux recalage sur 80 fichiers placés au hasard) ;
- raccourcis : revoir la réplique (au début de la réplique en cours, ou de la précédente si elle vient de commencer), plus tôt / plus tard, allumer / éteindre retenu pour le site, jusque dans un lecteur intégré d'un autre site ; le panneau les liste avec leurs touches ;
- interrupteurs du panneau : pastille centrée dans son rail, à 3 px du bord, éteint comme allumé ;
- langue du film : un extrait « entendu » dans une autre langue (musique) ne fait rien traduire ; une intro « entendue » en anglais ne fait pas passer un film français en anglais ; la langue confirmée est ensuite imposée à Whisper ; **épisode en VF dans un lecteur intégré, générique « entendu » en anglais** : l'anglais n'est jamais imposé (le titre de la page compte, et seule une écoute libre vote) ; **langue mal retenue** : un extrait sur trois est écouté librement, la corrige, et tout ce qui avait été préparé est refait ; un titre qui change sur la même vidéo n'efface plus la langue retenue ;
- paquet à télécharger : le ZIP se dézippe avec l'outil de Windows, fichiers intacts, et l'extension dézippée s'installe et affiche des sous-titres ;
- vidéo ouverte avant l'installation ou la mise à jour de l'extension : le panneau la branche lui-même ; page interdite aux extensions (pages de Chrome) : message clair ;
- page aux règles d'écriture strictes, comme YouTube : le texte s'affiche ;
- pré-écoute (son à part, son mélangé à l'image, **son WebM coupé n'importe où comme sur YouTube**) : chaque sous-titre commence **à 0,01 s de la voix** et il est prêt **avant** ; jamais de silence envoyé à Whisper ; extraits de 14 s au plus ; **son qui arrive en continu par petits bouts** (comme sur YouTube) : des extraits de 4 s et plus, jamais des miettes d'une seconde ;
- pré-écoute : le mot prononcé s'allume au bon moment, en avançant, en reculant et avec un décalage ; jamais sur un texte traduit ;
- traduction anglais → français en mode précis, Whisper reconnaissant seul la langue ;
- **traductions par lots** (9 déc.) : avec de l'avance, la pré-écoute garde ses extraits transcrits et les fait traduire ensemble quand le premier arrive à 15 s de l'image (40 lignes au plus par demande). Sur le flux de test de 202 s, 7 demandes au lieu de 15 ; sur 10 minutes du film de 2 h, 15 au lieu de 82 ; chaque réplique reste traduite et prête avant la voix. La mesure d'un film de 2 h comptait une demande par extrait, soit environ 950 traductions par film, pour 1 000 permises par jour chez Groq. Éteindre puis rallumer garde les extraits qui attendaient ; une traduction ratée est redemandée, et la version originale s'affiche seulement si l'image arrive avant ;
- **vidéo suivante dans le même lecteur** (comme YouTube, la même balise `<video>`) : les répliques de la première s'effacent, la seconde est écoutée depuis son début ;
- **sous-titres déjà fournis par YouTube** (0.8.7) : quand le créateur de la vidéo a fait les siens, Réplique les prend (exacts, instantanés, sans IA ni clé), dans la langue choisie ou traduits par YouTube. YouTube ne les donne qu'à son propre lecteur (jeton « pot » ; demandés sans lui, ils arrivent vides) : Réplique fait charger la piste au lecteur, cachée, en garde une copie, puis remet le lecteur comme avant (sous-titres de YouTube éteints s'ils l'étaient, ou la piste d'avant). Les sous-titres automatiques de YouTube ne sont pas pris (Whisper fait mieux). Vérifié sur une reproduction du lecteur : YouTube refuse ses sous-titres à tout navigateur piloté par des tests.
- **passage dans une autre langue** (ni français ni anglais, 0.8.6) : comme Netflix, « [en yoruba] » au lieu de mots inventés, jamais traduit ; rien si Whisper doute (confiance moyenne sous -0,6). Les extraits suivants sont écoutés sans langue imposée jusqu'au retour du français ou de l'anglais (imposer l'anglais y faisait écrire des mots anglais qui n'ont pas été dits).
- **musique sans parole** : les phrases que Whisper invente sur la musique sont écartées (au son : une voix laisse des creux entre ses syllabes, une musique tenue presque aucun ; écartées seulement si ni le son entier ni la bande de la voix, 300 à 3 000 Hz, n'en montrent, tranche par tranche de 1,5 s : **au moindre doute, les paroles gagnent**, demande du 1er déc.) ; à l'écran, une parole passe toujours avant une plage « Musique » qui la chevauche, avec les phrases inventées connues (« Sous-titrage Société Radio-Canada », « Abonnez-vous »…) et les répétitions en boucle ; la musique est indiquée par une petite plaque « Musique » aux barres cuivrées, arrêtées en pause ; un extrait sans voix ne vote pas pour la langue du film ; **chansons** : les notes de Whisper (♪) marquent des paroles chantées et sont retirées du texte (« [Music] » ou des notes seules : de la musique sans parole) ; une voix qui chante tient ses notes, une voix qui parle glisse ; les paroles chantées sont marquées sur tout l'extrait, un dialogue jamais, même sur une mélodie ou avec une mélodie entre ses phrases ; sur une musique, une phrase n'est gardée que si Whisper l'a dite chantée (de proche en proche, à moins de 1,5 s), jamais par la seule mesure ; à l'écran « ♪ … ♪ » en italique, notes cuivrées hors des mots, et dans le texte complet ; dans Firefox, sur la piste de la petite fenêtre ;
- écoute directe (avec une fausse reconnaissance vocale qui dicte des phrases connues) : majuscule, « ? » aux questions, « . » ailleurs ; avec une clé, la ponctuation de GPT-OSS remplace la version rapide à la même place, sans changer un mot, avec l'espace fine du français (« soir ? ») ; une réponse qui change des mots (« neuf heures » → « 21 h ») est refusée ; seuls les mots nouveaux apparaissent en fondu ;
- sans clé Groq : message clair et écoute gratuite à la place ;
- unités : `.srt`/`.vtt`, deux lignes de 42 caractères, défilement ligne par ligne, ponctuation et questions en français et en anglais (« whatever » n'est pas une question), typographie française, heure de chaque mot d'après Whisper, langue devinée d'un titre, phrases inventées par Whisper écartées (« Sous-titres réalisés para la communauté d'Amara.org »), MP4 fragmenté AAC et Opus, WebM par morceaux de 13 octets, son à 16 kHz.

**Les tests attrapent vraiment les erreurs** : des défauts posés exprès dans le code (millièmes ignorés, décalage à l'envers, texte hors du plein écran, silence envoyé à Whisper, traduction sautée, WebM mal recollé, aperçu muet allumé, une plaque par ligne en Signature, mot allumé en retard, ponctuation de Groq ignorée, « ? » détaché de son mot, extraits en miettes, recalage sans affinage, vitesse ignorée, main de la personne écrasée, raccourci à l'envers, pastille décalée, ZIP corrompu, relais Whisper remplacé par le navigateur, morceaux coupés sans pause, vitesse ignorée, saut ignoré, musique envoyée à Whisper, paroles sur une musique de fond prises pour de la musique (ancienne règle, mesure sur tout le morceau sans tranches), « Musique » devant une parole, ordre d'affichage ignoré, langue jamais imposée ou jamais contrôlée, clé sans mode précis, version annoncée sans session ou plus ancienne…) font échouer le bon test (0.8.0 : 20 défauts sur 22 ; 0.8.13, les chansons : 13 sur 13 — notes de Whisper ignorées ou gardées dans le texte, passage jamais chanté, mesure sur tout l'extrait, pas de propagation, mélodie d'instrument « sauvée » sans les notes de Whisper, seuil trop bas, écran sans carte ni notes, texte complet sans notes, marque perdue en direct ou en pré-écoute, piste de Firefox sans notes).

**Pas couvert par les tests automatiques** : la vraie reconnaissance gratuite *dans l'extension* (le Chromium de Playwright n'a pas le service vocal de Google, et Chrome n'accepte plus le chargement d'extension en ligne de commande), la traduction intégrée de Chrome (modèle à télécharger), la vraie API de Groq (aucune clé dans les tests : l'essai de « Copier le diagnostic » la vérifie avec ta clé), le français parlé (pas de voix française de synthèse sur le poste), et le remplacement de la ponctuation après plus de 240 mots d'affilée sans pause ; pour l'écoute directe : une phrase du relais dans un silence que la pré-écoute a déjà entendu, et une réponse de Groq arrivée plus de 12 s en retard (écartée), qu'aucun test ne provoque encore.

## Commandes

```bash
npm install          # Playwright 1.56.1 et hls.js (tests seulement : l'extension n'a aucune dépendance)
npm run medias       # fabrique les vidéos de test (voix de synthèse Windows + ffmpeg) dans tests/medias
npm test             # 177 tests de l'extension (Chromium)
npm run test:firefox # 23 tests dans le vrai Firefox Developer Edition (piloté par WebDriver BiDi)
npm run preuves      # 7 preuves dans le vrai Google Chrome
npm run paquet       # les deux paquets à télécharger : -chrome-edge.zip et -firefox.xpi (avec LISEZ-MOI.txt)
npm run signer       # fait signer le .xpi par Mozilla (clés d'API hors du dépôt) ; -- --publier : l'ajoute à la version GitHub
node outils/attendre-calme.mjs  # attend que le poste soit libre (aucune autre suite de tests, processeur sous 60 %), 13 min au plus : le bouclier le fait avant chaque commande de test
npm run serveur      # serveur de test à la main : http://127.0.0.1:4791/pages/hls.html
```

Le serveur de test doit être fermé avant `npm test` (il démarre le sien).

## Comment c'est fait

```
extension/
  manifest.json      Chrome 135 au minimum
  crochet-page.js    dans la page : garde une copie du son que le lecteur charge en avance (Media Source Extensions)
  contenu.js         les vidéos qui arrivent, les messages du panneau et le départ
  page/              le reste du script de la page, par métier : état commun (etat.js, l'objet P que tous partagent), vidéos, affichage, sous-titres déjà dans l'image, petite fenêtre, traduction, écoutes (gratuite, directe, pré-écoute), recalage, souvenir des films, recherche, démarrage, gestes, diagnostic ; l'ordre est celui du manifeste
  lib/               .srt/.vtt, répliques, heure des mots et défilement, typographie et ponctuation, MP4 fragmenté, WebM en continu, décodage WebCodecs et son à 16 kHz, recalage sur la voix (recalage.js)
  fond.js            appels à Groq (Whisper 18 par minute au plus ; GPT-OSS pour traduire et ponctuer, 25 ponctuations par minute au plus ; pour chaque usage, le premier modèle que Groq propose encore, et le suivant s’il en coupe un), traduction intégrée, état des onglets, raccourcis clavier
  traduction.*       document hors écran pour la traduction intégrée de Chrome
  panneau.*          le panneau qui s'ouvre avec l'icône (identité cuivre de Verbe)
  polices/           Inter (licence OFL), la police de Verbe
tests/
  extension/         tests de l'extension (Chromium) et tests unitaires
  preuves/           preuves dans le vrai Chrome
  pages/             pages de test (lecteur simple, lecteur dans un cadre, hls.js, lecteur façon YouTube)
  serveur.mjs        pages, médias et fausse API de Groq
outils/              fabrication des médias de test, des icônes et du paquet (paquet.mjs)
```

## Vie privée

La politique complète, en mots simples : [CONFIDENTIALITE.md](CONFIDENTIALITE.md).


Aucune vidéo n'est gardée. Les sous-titres de chaque film (le fichier et son décalage) restent dans le navigateur, **sur l'ordinateur seulement**, pour repartir tels quels quand on revient sur le film : 40 films au plus, les plus anciens s'oublient d'abord, et **« Oublier ce film »** dans le panneau les efface. Quand l'IA écoute, le son part ailleurs : vers les serveurs de Google en mode gratuit, vers Groq en mode précis ; avec une clé Groq, les phrases de l'écoute directe partent aussi chez Groq pour être ponctuées ; avec une clé OpenSubtitles, le titre de la vidéo part chez OpenSubtitles pour trouver son fichier (films et épisodes seulement). Une fois par jour au plus, le panneau ouvre la page des versions du dépôt sur GitHub (publique, **sans** ta session GitHub) pour savoir si une nouvelle version existe ; rien d'autre n'y part. Avec « S'active tout seul », c'est le cas pour **chaque vidéo qui joue avec le son**. On peut couper ce réglage dans **Réglages fins**, ou éteindre l'extension pour un site.

## Limites connues

- **Sites protégés** (Netflix, Disney+, Prime Video, Crave) : l'IA ne peut pas écouter leur son ; un fichier `.srt` marche.
- **Pré-écoute** : lecteurs qui chargent du MP4 fragmenté ou du WebM (AAC, Opus, Vorbis), soit la plupart des sites. Sinon, Whisper écoute le son joué (écoute directe).
- **Activée après le chargement**, sur un lecteur qui mélange image et son, la pré-écoute ne voit pas les 30 premières secondes déjà chargées : l'écoute directe les couvre. Les visites suivantes du site, elle les voit.
- **Écoute directe par Whisper** : la phrase s'affiche une fois dite, quelques secondes après la voix (pas avant, comme la pré-écoute), sans mot allumé. Ses morceaux sont plus courts que ceux de la pré-écoute : la limite du jour de Groq arrive plus vite quand on regarde longtemps des vidéos qu'on ne peut pas lire d'avance (le navigateur prend alors le relais jusqu'à l'heure de reprise).
- Les extraits envoyés à Whisper font de 4 à 14 s et sont coupés au moment le plus calme : sans aucun silence, un mot peut être coupé en deux.
- **Écoute directe sans clé** : la ponctuation se limite à la majuscule, au « ? » des questions qui commencent par un mot de question (« est-ce que », « pourquoi », « what »…) et au point. Avec une clé Groq, GPT-OSS remet la vraie ponctuation environ une demi-seconde après la fin de la phrase.
- Le mot allumé n'existe qu'en pré-écoute (Whisper donne l'heure de chaque mot) et sans traduction.
- Testé dans Chromium (tests automatiques), Chrome (preuves) et Firefox Developer Edition 162 (tests automatiques). Edge, Brave, Opera : même paquet que Chrome, pas encore essayés. Pas de Safari. Panneau en français seulement pour l'instant.
- **Firefox** : l'écoute gratuite demande d'abord de télécharger le français et l'anglais depuis le panneau (Firefox 162 et plus ; jamais encore essayée sur un vrai film) ; pas de traduction intégrée (la traduction passe par Groq) ; le recalage pendant la lecture d'une vidéo simple demande Firefox 149 ou plus (avant, seul celui de la pré-écoute marche) ; chaque nouvelle version du .xpi doit être signée par Mozilla (addons.mozilla.org, « On your own ») avant de s'installer dans le Firefox ordinaire.
- **Recalage automatique** : il lui faut une vingtaine de secondes de son avec quelques répliques ; sur une vidéo simple (sans pré-écoute), il se fait pendant la lecture. S'il n'est pas sûr (musique très forte, fichier d'une autre version du film), il ne déplace rien : Alt+Maj+← / → recale à la main.
- **Fichier trouvé tout seul** : seulement avec une clé OpenSubtitles, pour une vidéo de plus de 20 minutes, d'après le titre de la page (un titre très bruité peut tromper la recherche ; un mauvais fichier est écarté par la voix). Quelques téléchargements par jour avec un compte gratuit.
- **Essais sur de vrais sites (27 nov.)**, avec un faux Groq local (ni clé ni son envoyé ailleurs) : YouTube en anglais et en français, pré-écoute captée et décodée, 90 à 100 % des sous-titres prêts avant leur réplique, plein écran ; Internet Archive : vidéo trouvée (lecteur à ombre, corrigé ce jour-là), dans le vrai Firefox. Pas encore : sites de streaming avec pubs ou lecteurs verrouillés, ni la justesse des mots (il faut la vraie clé). Vimeo bloque les navigateurs automatisés.
- Sur aucune boutique, par choix : on installe le paquet en mode développeur (Chrome, Edge) ou le .xpi (Firefox).
