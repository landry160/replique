# Vision — Réplique

> Référence à relire avant tout changement.
> Change rarement : quand un changement contraire à la vision est confirmé, on met ce fichier à jour.

## Prompt fondateur

Dicté le 24 novembre 2026 (transcription vocale, gardée telle quelle) :

> Alors, maintenant, ce que je vais faire, c’est créer, par exemple, une application pour les sous-titres. Les sous-titres, par exemple, lorsque je suis sur un site de streaming, c’est rare d’avoir des sous-titres et souvent ils ne suivent pas directement la vidéo, ce qui me dérange. Ce que je vais faire, c’est lancer une application, ou simplement, parce que souvent, sur beaucoup de sites de streamers, on peut uploader des fichiers de soutien pour pouvoir lire le soutien. Je ne sais pas, je veux que ce soit universel, donc peu importe la vidéo que j’écoute, le film que j’écoute, ça doit toujours fonctionner. Je ne sais pas si c’est possible, parce que je ne connais pas vraiment comment ces sites font ça, mais j’aimerais que tu regardes comment ça fonctionne. Donc, je ne sais pas vraiment comment ça marche, il faudrait que tu me montres ce qui est possible, ce qui ne l’est pas, et ce qui l’est. Prends le temps de réfléchir et de regarder. Je veux que ce soit facile à faire, facile à utiliser, moderne, vraiment simple. Il faut que ce soit universel, pas seulement pour certains films, mais pour tous les films, séries, etc. Je veux que ce soit en anglais et en français. Je ne sais pas comment ça marche, parce que c’est le souvenir d’avis. Il faut décharger, par exemple, un truc pour le soutien, mais je ne sais pas comment. Toi, tu connais mieux. Donc, je te laisse regarder ça, écrire ce qui est possible. Je crois qu’on peut vraiment faire de grandes choses, mais je ne sais pas encore. Regarde ce que font Netflix, Disney, etc. Je sais que ce n’est pas à cause des doublés, mais comment, avec l’IA, je pourrais résoudre ça, parce que les IA nous aident beaucoup. Regarde ça et dis‑moi merci.

(« soutien » = sous-titres, « décharger » = télécharger.)

Puis, après l’étude de faisabilité : « go » (choix par défaut acceptés : extension Chrome d’abord, mode gratuit à l’installation et mode précis en un clic, nom de travail « Sous-titres partout »).

Retours du premier essai sur YouTube, le même jour (dictée, résumée) : la pré-écoute doit marcher aussi sur YouTube, car c’est elle qui donne une bonne ponctuation et un rythme calme ; l’extension doit **s’activer toute seule** dès qu’une vidéo joue, sans clic ; la **langue du film** (anglais ou français) doit se reconnaître toute seule ; en écoute directe, le texte part trop vite et manque de ponctuation ; des sous-titres un peu plus modernes et professionnels, un peu moins gros ; des boutons plus petits dans le panneau.

Deuxième essai, le même jour : « ce n’est pas parti tout seul, pourquoi » (corrigé en 0.2.1 : des réglages de la 0.1 bloquaient le départ automatique), puis « oui c’est bon ».

Troisième retour, le même jour (dictée, résumée) : chaque ligne était une plaque à part, alors que chez Netflix, Disney ou YouTube les lignes sont « suffisamment collées » ; plutôt que copier, **créer un style nouveau, plus moderne, plus beau, professionnel, pour se démarquer** ; **« ajoute mon style… moi c’est vraiment cuivre, c’est ça qui va me démarquer »** (l’identité cuivre de Verbe) ; ne pas oublier **la vraie ponctuation** ; viser le haut de gamme : moderne, fluide, précis, facile ; les prochaines phases (application web, iOS, Android) viendront, mais **« avant, on commence vraiment par les fonctionnalités »**.

Quatrième retour, le même jour (dictée, résumée) : on commence par les fonctionnalités. **Pas de Chrome Web Store** : « c’est plus une application locale que je veux utiliser », un paquet **facile à télécharger, que je mets dans mon dépôt**, « une espèce de plug and play » ; si quelqu’un le veut, il le lui envoie. Une **application Windows** serait bien aussi, plus tard ; **pas d’Android, pas d’iOS, pas d’application web**. Puis, sur une capture du panneau : l’interrupteur était « décalé », et **« trouve un meilleur nom… un vrai nom de produit, pas un nom bizarre »** : le produit s’appelle désormais **Réplique** (au lieu de « Sous-titres partout ») — la réplique, c’est ce que dit l’acteur et ce que le sous-titre affiche, et le nom fait famille avec Verbe.

Cinquième retour, le même soir : « moi j’utilise principalement Firefox… est-ce que je vais pouvoir l’installer dans Firefox, Edge, tous les autres navigateurs ? », puis « go, installe Firefox Developer Edition », et la version Firefox : **un seul code, deux paquets** (le ZIP pour Chrome et Edge, le .xpi pour Firefox).

Sixième retour, le 25 nov. : signer le paquet Firefox chez Mozilla (« non listé »), puis les prochaines fonctionnalités, dans cet ordre : **trouver le .srt tout seul**, se souvenir de chaque film, deux langues à la fois. Pour « se souvenir », accord explicite : le fichier et son décalage gardés dans le navigateur, sur l’ordinateur seulement, avec un bouton « Oublier ce film ».

Septième retour, le 30 nov., après un vrai essai sur un site de séries (épisodes en VF dans un lecteur intégré) et plusieurs versions corrigées dans la journée : « ça marche bien, j’aime beaucoup » ; une plaque **« Musique »** quand il n’y a que de la musique, et plus jamais de phrase inventée sur la musique. Puis, parmi les idées proposées : **« un secours aussi bon que le mode précis »** (quand rien ne peut être préparé d’avance, le relais passe par Whisper : quelques secondes de retard, mais des phrases justes et ponctuées, sur n’importe quel site) et **« plus simple »** : le mode précis tout seul dès que la clé Groq est enregistrée, et le panneau qui dit qu’une nouvelle version existe (« la mise à jour Chrome qui n’avait pas pris aujourd’hui montre que c’est utile »).

Huitième retour, le 1er déc. : « ça marche très bien, je suis vraiment content » ; dans la petite fenêtre (Picture-in-Picture), les sous-titres aussi, gros, sans cacher l’image ; et **« les paroles doivent toujours primer sur la musique »** : sur une musique de fond, des répliques étaient prises pour de la musique et « Musique » s’affichait à leur place.

Neuvième retour, le 1er déc. : « comment cette extension se compare à YouTube, Netflix et aux autres, et que faire pour me démarquer et inciter les gens à me faire confiance ? » Après la comparaison : **go pour le code public** (licence MIT, politique de confidentialité en mots simples) **et pour une fiche publique sur la boutique de Firefox** (addons.mozilla.org, mises à jour automatiques). La boutique de Chrome reste à décider.

Étude de faisabilité du 24 novembre 2026 : [docs/etude-faisabilite.html](docs/etude-faisabilite.html) (copie locale ; la page publiée ce jour-là n'est plus en ligne).

## Intention

Mettre des sous-titres français ou anglais, calés sur la voix, sur n’importe quelle vidéo regardée dans le navigateur : n’importe quel film, n’importe quelle série, n’importe quel site. Un clic, une langue, et c’est tout.

Quand aucun fichier de sous-titres n’existe, l’IA écoute le film et écrit le texte. Quand on a un fichier, il s’affiche à la seconde près et se recale tout seul. Le produit réussit quand on oublie qu’il est là : le texte arrive avec la voix et on n’a rien eu à régler.

## Pour qui

**Le cinéphile bilingue (Landry).** Ordinateur portable sous Windows, Chrome, souvent en plein écran ou branché à la télé. Passe du français à l’anglais selon le film. À l’aise avec l’informatique, mais veut zéro réglage pendant qu’il regarde.
- « Quand un film n’a pas de sous-titres, je clique une fois et j’en ai. »
- « Quand ils sont décalés, ils se recalent sans que je cherche des chiffres. »
- « En plein écran, ils restent là. »

**La personne qui entend mal ou regarde sans le son.** Son bas ou coupé, parfois peu à l’aise avec l’informatique. Veut le texte dans la langue du film, le plus à l’heure possible, en gros caractères, avec un seul interrupteur.
- « Je veux suivre chaque réplique sans demander qu’on monte le son. »

**La personne qui apprend une langue** (depuis la 0.7 : « Les deux langues à la fois »). Veut l’anglais et le français en même temps.
- « Je veux lire la phrase originale et sa traduction ensemble. »

## Ce qui ne doit pas changer

- **Rien à faire.** L’extension s’allume toute seule sur chaque vidéo qui joue avec le son ; on peut l’éteindre pour un site, ou couper ce réglage. La langue du film se reconnaît toute seule ; on ne choisit que celle des sous-titres.
- **La source se choisit seule** : le fichier s’il y en a un — déposé par la personne, ou trouvé tout seul sur OpenSubtitles pour un film ou un épisode (avec sa clé gratuite), recalé sur la voix et écarté s’il ne s’y cale pas — sinon l’IA. Les réglages fins sont rangés un niveau plus loin.
- **Le texte sur l’image**, en plein écran aussi, calé sur l’horloge de la vidéo : pause, retour en arrière, vitesse ; il monte au-dessus des commandes du lecteur quand elles sont visibles.
- **Français et anglais, dans les deux sens.**
- **Un mode gratuit sans clé ni compte** ; avec la clé Groq gratuite (la même que Verbe), **le mode précis s’allume tout seul**, partout (30 nov.) ; « Gratuit » reste à un clic.
- **À l’heure comme Netflix** dès que c’est possible, YouTube compris : la pré-écoute lit le son déjà chargé par le lecteur pour que le texte arrive avec la voix, ponctué.
- **Un relais aussi juste que le mode précis** : quand rien n’est prêt d’avance (lecteur qu’on ne peut pas lire, début, saut, allumage en cours de route), Whisper écoute le son joué — quelques secondes de retard, mais des phrases justes et ponctuées, dans l’ordre, sur n’importe quel site et dans Firefox aussi. La reconnaissance du navigateur ne prend la main qu’à la limite du jour de Groq.
- **Les paroles priment sur la musique** (1er déc.) : une réplique n’est écartée, et « Musique » ne s’affiche, que si le son n’est clairement pas une voix ; au moindre doute, les paroles gagnent.
- **On sait quand une nouvelle version existe** : le panneau le dit en une ligne et mène à la page de la version.
- **Calme et lisible** : deux lignes de 42 caractères au plus, réunies sur une même plaque, taille qui suit la vidéo ; en écoute directe, le texte défile ligne par ligne, jamais mot à mot, et seuls les mots nouveaux apparaissent.
- **Une identité à soi : le cuivre de Verbe.** Le style « Signature » (plaque de verre brun, liseré cuivré, police Inter, le mot prononcé qui s’allume en cuivre) est le style par défaut ; le panneau porte les mêmes couleurs. On ne copie pas l’allure de Netflix ou de YouTube (leurs styles restent au choix, rangés dans les réglages fins).
- **Ponctué pour vrai** : en pré-écoute par Whisper ; en écoute directe, tout de suite une majuscule et le « ? » des questions, puis la vraie ponctuation de GPT-OSS (Groq) quand une clé est là, sans changer un mot.
- **Un fichier se recale tout seul sur la voix** (décalage, et vitesse d’un fichier fait pour une autre cadence d’images), sans IA ni Internet ; il ne bouge que s’il est sûr de lui, et la personne qui recale à la main garde la main.
- **Tout au clavier aussi** : allumer ou éteindre, revoir la dernière réplique, recaler, sans ouvrir le panneau.
- **S’installe facilement, dans Chrome, Edge et Firefox** : un seul code, deux paquets (un ZIP pour Chrome et Edge, un .xpi pour Firefox), chacun avec son mode d’emploi en français, sur la page des versions du dépôt ; dans Firefox, aussi depuis sa boutique (fiche publique, mises à jour automatiques, 1er déc.). Le code est public : chacun peut vérifier ce que Réplique fait du son. Dans Firefox, l’écoute gratuite passe par sa reconnaissance vocale sur l’ordinateur, une fois le français et l’anglais téléchargés d’un clic depuis le panneau ; sinon par la clé Groq. Jamais « l’IA écoute » sans rien écrire.
- **Rien ne sort de l’ordinateur sans raison, rien n’est gardé ailleurs** : aucune vidéo téléchargée ni enregistrée. Les sous-titres de chaque film (fichier et décalage) restent dans le navigateur, sur l’ordinateur seulement, pour repartir tels quels au retour sur le film ; 40 films au plus, et « Oublier ce film » dans le panneau (accord du 25 nov.).

## Ce qui est hors de portée

- Les applications de télé, de console ou de téléphone : on n’a accès ni à leur image ni à leur son.
- Contourner une protection anti-copie. Sur Netflix, Disney+ et Prime Video, on s’efface devant leurs propres sous-titres.
- Le doublage (voix traduite).
- Publier ou partager des sous-titres générés.
- Devenir un outil d’apprentissage chargé (cartes, vocabulaire, exercices).
- Les applications Android et iOS, une application web (décision du 24 nov.). La boutique Chrome Web Store : pas encore décidée (la boutique de Firefox est acceptée depuis le 1er déc.).

## Versions de référence

- v0.1 à v0.4 (24 nov.) : versions de travail, jamais commitées (le premier commit est la 0.5.0).
- v0.3 (24 nov.) : style Signature cuivré, mot allumé, vraie ponctuation en écoute directe, extraits sans miettes sur YouTube.
- v0.4 (24 nov.) : nom « Réplique », recalage automatique des fichiers, raccourcis clavier, paquet ZIP à télécharger, interrupteur recentré, langue du film confirmée avant d’être imposée.
- v0.8.14 (7 déc.) : sa capture : le panneau de Firefox annonçait « Réplique 0.8.13 est disponible » alors que Mozilla relisait encore son .xpi à la main (rien à installer). Firefox ne croit plus que la liste des mises à jour (jointe seulement avec le .xpi signé) ; installé depuis la boutique de Mozilla (fiche acceptée le 7 déc.), rien n'est annoncé. Et Firefox qui ne répond jamais sur ses langues (vu au bouclier : un test resté 7 min) ne bloque plus rien : 5 s au plus avant de démarrer, le panneau ne reste plus sur « Téléchargement… ».
- v0.8.15 (8 déc.) : une réplique parlée juste avant une musique s'affichait parfois « ♪ … ♪ » (vu au bouclier, test « Musique sans parole », 1 fois sur 3) : les phrases que Whisper « entend » sur une musique d'instrument faisaient chanter la vraie réplique voisine ; elles ne comptent plus dans la mesure. Et la boutique de Firefox reçoit chaque version sous son propre numéro (0.8.15.1) : Mozilla ne reprend jamais un numéro, et la 0.8.14 était déjà prise par celle de GitHub.
- v0.8.16 (8 déc.) : le bas du panneau de la 0.8.15 disait encore « Réplique 0.8.14 » (vu par la CI, après la publication). C'est la 0.8.16.1 qui part à la boutique de Firefox.
- v0.8.18 (9 déc.) : première mesure d'un film de 2 h, avec et sans Réplique. Deux défauts corrigés. Firefox gardait en mémoire chaque morceau de son envoyé à transcrire (en texte, dans sa messagerie) : il part maintenant en Blob ; après 1 h 15 de film, Réplique ajoute 335 Mo au lieu de 527 (une mesure de chaque version), et Firefox libère presque tout ensuite. La pré-écoute demandait une traduction par extrait, environ 950 par film pour 1 000 permises par jour chez Groq : elles partent par lots (118 au lieu de 715 en 92 min), aucune réplique en retard, 15 s d'avance au moins. Une relecture avant la publication a trouvé, et un test reproduit, quatre défauts corrigés : éteindre puis rallumer perdait les extraits qui attendaient leur lot ; une traduction ratée laissait tout le lot dans la langue d'origine ; les répliques d'une vidéo restaient sur la suivante dans le même lecteur (déjà en 0.8.17) ; rallumée pendant la limite du jour de Groq sur une vidéo simple, Réplique ne démarrait pas l'écoute gratuite (déjà en 0.8.17). Et le script de la page est découpé par métier (extension/page/), sans changer ce qu'il fait.
- v0.8.17 (8 déc.) : dans Chrome et Edge, « Mettre à jour » ouvrait seulement GitHub, et rien ne se passait. Le clic dit maintenant de double-cliquer le raccourci « Mettre à jour Réplique » du bureau (GitHub reste à un second clic) ; panneau ouvert, « Relancer » paraît tout seul dès que le raccourci a fini.
- v0.8.13 (4 déc.) : sa question « est-ce que tu peux reconnaître quand c'est juste de la musique, ou un film avec de la musique ? YouTube met vraiment le symbole de la musique » : comme YouTube et Netflix, les paroles chantées entre deux notes « ♪ … ♪ » (en italique, notes cuivrées), la plaque « Musique » pour la musique seule, un dialogue sur une musique reste du texte. Chant reconnu par les notes de Whisper et par la mesure des notes tenues (une voix qui chante tient ses notes), réglée sur 21 vraies vidéos YouTube : aucun extrait de parole sur 30 pris pour du chant, 71 % des extraits chantés reconnus (94 % avec les notes de Whisper) ; le rap reste du texte. Jamais une phrase inventée sur une musique sans les notes de Whisper (30 nov.).
- v0.8.12 (4 déc.) : en cherchant pourquoi des tests échouaient quand le poste est chargé : Réplique allumée pendant que le navigateur range un morceau de son, ce morceau partait sans la place où il était rangé (sa place n'arrivait qu'après) ; avec un lecteur dont les heures écrites ne disent pas la place, son son et ses sous-titres tombaient ailleurs. Il part maintenant une fois rangé. Les autres échecs « sous charge » venaient du démarrage des navigateurs de test quand d'autres sessions saturaient le poste : le bouclier attend maintenant que le poste soit libre avant chaque commande de test (outils/attendre-calme.mjs).
- v0.8.11 (3 déc.) : Firefox se met à jour tout seul (dix versions en trois jours, chacune installée à la main) : update_url du paquet → updates.json joint à chaque version GitHub (empreinte du fichier signé) ; jamais pendant une vidéo qui a ses sous-titres (onUpdateAvailable : posée à la pause, quand la vidéo se ferme, ou par « Relancer » dans le panneau ; vérifié même quand la partie de fond dort). Pas pour la fiche publique (Mozilla y fait les mises à jour). Et sans clé ni écoute gratuite (Firefox sans ses langues), un film déjà vu repart tout seul avec son fichier gardé.
- v0.8.10 (3 déc.) : une vidéo tirée d'un flux (appel vidéo, caméra), sans son, se figeait vers 20 s quand Réplique était allumée : captureStream() y rend les pistes mêmes de la vidéo, et l'écoute qui abandonnait (« aucun son ») les laissait au ménage du navigateur. Réplique écoute maintenant des copies de ces pistes (écoute gratuite, écoute directe, calage, petite fenêtre).
- v0.8.9 (3 déc.) : sa demande « fais la détection des sous-titres dans l'image » (sa capture : les sous-titres de Réplique sur ceux d'un film nigérian) : Place « Auto » par défaut, sous-titres de Réplique en haut quand la vidéo a déjà les siens dans l'image ; sans OCR (bords de lettres, ligne centrée, claire, qui change sur 15 s) ; réglée sur de vraies vidéos YouTube (erreurs corrigées : carton de TED, nom de l'orateur).
- v0.8.8 (2 déc.) : sa demande « vas-y texte complet » : tout le texte de la vidéo dans le panneau latéral du navigateur (Chrome/Edge sidePanel, barre latérale de Firefox), suivi de la phrase en cours, clic pour y revenir, recherche ; tous les modes, y compris l'écoute gratuite (historique des phrases finies). Couleurs et police communes (jetons.css), choix de la vidéo commun au panneau (lib/cible.js).
- v0.8.7 (2 déc.) : sa demande « commence les sous-titres » : ceux que le créateur a faits sur YouTube, pris par le lecteur lui-même (jeton « pot »), traduits par YouTube au besoin, lecteur remis comme avant ; automatiques non pris. Pas vérifiable sur le vrai YouTube par des tests (sous-titres refusés aux navigateurs pilotés) : son essai réel fera foi.
- v0.8.6 (2 déc.) : sa remarque « il écrit les mots qu'il pense qu'on dit, mais c'était même pas ça » sur les passages dans une autre langue : « [en yoruba] » (convention de Netflix), rien si Whisper doute, écoute libre le temps du passage ; et réglage « Place » (en haut) pour les vidéos qui ont déjà leurs sous-titres dans l'image. Ordre décidé pour la suite (il me l'a laissé) : sous-titres déjà fournis par YouTube, puis le texte complet de la vidéo ; plus tard : boutique Chrome (sa décision), sites protégés (impossible pour l'IA).
- v0.8.5 (2 déc.) : sa question « si je désactive l'extension, ça enlève la barre noire ? » : oui maintenant. Réplique éteinte pendant la petite fenêtre de Chrome, la vraie vidéo y reprend sa place sans la bande ; extension désactivée ou relancée, l'ancien script (que Chrome laisse tourner) retire tout ce qu'il a posé.
- v0.8.4 (2 déc.) : retour de son essai sur YouTube, la petite fenêtre de Firefox restait vide : l'écoute en direct reprend dès que la petite fenêtre est ouverte (elle restait coupée jusqu'à sa sortie), et les sous-titres suivent aussi quand on regarde un autre onglet (la page cachée n'avançait plus).
- v0.8.3 (1er déc., nuit) : sous-titres dans la petite fenêtre de Firefox (piste de sous-titres, conteneur YouTube), panneau qui nomme le bon navigateur, plus annoncée sur Android ; le « gel » de Firefox était un plantage de Firefox 162 bêta, même sans Réplique.
- v0.8.2 (1er déc.) : code public (licence MIT), politique de confidentialité, plus aucune session GitHub envoyée ; fiche publique sur addons.mozilla.org (go du 1er déc.).
- v0.8.1 (1er déc.) : sous-titres dans la petite fenêtre (Chrome, Edge), protection de Firefox pendant la petite fenêtre, mise à jour en un double-clic et « Relancer », les paroles priment sur la musique.
- v0.8.0 (30 nov.) : relais par Whisper (écoute directe précise), mode précis tout seul avec la clé, nouvelle version annoncée dans le panneau.
- v0.7.9 (30 nov.) : plaque « Musique », phrases inventées sur la musique écartées ; v0.7.4 à v0.7.8 (30 nov.) : corrections de l’essai réel (modèles de Groq coupés, lecteur intégré remplacé, langue d’après le titre de l’onglet, en-tête collé, décodeur neuf à chaque saut, langue imposée à tort).
- v0.7.0 (25 nov.) : écoute gratuite dans Firefox 162 (langues téléchargées d’un clic depuis le panneau) ; chaque film retrouve son fichier et son décalage ; les deux langues à la fois.
- v0.6.0 (25 nov., `1d25765`) : sous-titres d’un film trouvés tout seuls sur OpenSubtitles, recalés sur la voix.
- **v0.5.0 (24-25 nov.) : premier commit (`7c37350`), étiquette `v0.5.0`, point de retour en cas de dérive.** Version Firefox (même code, paquet .xpi), testée dans le vrai Firefox Developer Edition. Les deux paquets sont joints à la version 0.5.0 du dépôt privé `landry160/replique`.

## Prochaines phases (dans l’ordre voulu)

1. **Les fonctionnalités d’abord**, dans l’extension : ce qui rend le produit haut de gamme, fluide et précis.
2. Le paquet dans son dépôt (une version = un ZIP et un .xpi à télécharger), à envoyer à qui le veut — en place depuis la 0.5.0.
3. Peut-être une application Windows (à partir de Verbe) pour les vidéos hors du navigateur, si l’usage le justifie.
