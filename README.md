# partyMusic

Une boîte de nuit en 3D pour écouter de la musique et discuter entre collègues. Chacun se déplace dans le club : plus on s'approche du DJ et de sa ceinture d'enceintes au centre, plus le son est fort, avec un placement gauche/droite. **N'importe qui peut diffuser sa musique** : le dernier qui lance la sienne prend la main.

Dans le club :
- un **DJ** aux platines, avec un vumètre géant, entouré de **8 piles d'enceintes** dont les membranes battent avec la musique ;
- une **foule d'une soixantaine de PNJ** qui dansent (certains se baladent sur la piste) ;
- un **bar** avec deux barmen, des clients au comptoir et un mur de bouteilles ;
- un **carré VIP** (potelets dorés, canapés, seau à champagne) ;
- **4 scènes de pole dance** ;
- des **lumières partagées** que tout le monde peut changer (Ambiance, Disco, Lasers, Arc-en-ciel, 8 couleurs) ;
- **ton personnage** : tiré au hasard de ton prénom, ou réglé dans **Réglages → Mon personnage** (homme ou femme, 21 tenues, tête, peau, cheveux, couleurs du haut et du bas, taille), avec un aperçu 3D ; gardé pour ton prénom, tu le retrouves depuis n'importe quel PC ;
- des **émotes** (saluer, applaudir, rire…), partout, vues de tous ;
- **ta propre danse** : 8 styles (Rebond, Balancement, Bras en l'air, Robot, Poulet, Disco, Hélico…) et 3 intensités, visibles par les autres, choisies dans la **roue des gestes** (touche F maintenue). Toutes les danses suivent le **tempo de la musique**, détecté en direct.

À côté du club, derrière une cloison vitrée avec une porte, l'**open space Gear Productions** (41 × 20 m), avec une cafétéria au sud du hall et un grand jardin tout autour :
- un hall d’accueil, puis **6 box vitrés de 11 × 8 m** (Atlas, Boréal, Cobalt…) de part et d'autre d'un couloir, comme des salons Discord :
  - **9 postes à deux écrans** et une **table de réunion de 11 places** face à une télé murale ; on peut **s'asseoir** à chaque place (touche E) : les autres te voient assis, et une place occupée est réservée ;
  - **tout le monde s'entend à plein volume** dans un box, où qu'il soit (pas de son de proximité) ; dans le couloir, juste derrière la vitre, on entend encore un peu, selon la distance ;
  - **partage d'écran** sur les écrans de partage, son de l'onglet compris : jusqu'à 4 personnes à la fois (mosaïque), visibles seulement dans le box ; un clic sur la télé les montre en grand, un onglet par partage, avec **zoom** (molette, glisser pour se déplacer, double-clic pour revenir) ; **4 qualités** au choix de celui qui partage, modifiables en cours de partage : Économique (≈ 720p, 15 images/s), Standard (≈ 1080p, 30 i/s), Haute (≈ 1440p, 60 i/s) et Maximum (résolution native, 60 i/s) ; elles fixent un nombre de pixels, si bien qu'un écran très large (5120 × 2160…) garde sa forme ; H.264 ou VP9 quand le navigateur sait les encoder, VP8 sinon ; si le décodage matériel d'un spectateur se bloque, il passe tout seul en décodage logiciel ;
  - des **télés à la carte**, posées dans « Aménager le box » (groupe Télés), sur pied ou accrochées au mur (elles se collent à la cloison la plus proche), de 50 % à 200 % de leur taille (− / + dans l'éditeur) : autant qu'on veut, et aucune par défaut sauf l'écran de partage au mur. **Écrans de partage** : tous montrent les partages d'écran du box (un clic : la vue en grand). **Télés de chaînes** : **des milliers de chaînes gratuites du monde entier**, toutes langues (France 24, Arte, Euronews, L'Équipe, chaînes d'infos, de films, de musique, locales…), **chacune sur sa chaîne**, choisie pour tout le box dans un **guide** (recherche par nom, filtres pays, langue et thème ; ‹ › zappent dans le pays de la chaîne en cours) ; une ligne par télé dans le panneau du box ; un clic sur une télé la montre **en grand**, avec le zapping, le plein écran et le lecteur détaché ; chacun lit les flux chez leurs diffuseurs (rien ne passe par le serveur, un flux par chaîne regardée) ; son à part, **réglé télé par télé** (un curseur sous chaque télé dans le panneau, pour soi seul, **coupé par défaut**), toutes entendues à leur volume (seule celle regardée en grand quand on la regarde en grand) ; tout s'éteint quand le box se vide. Les chaînes sont dans `public/tv-channels.json`, généré par `npm run channels` (base d'[iptv-org](https://github.com/iptv-org/api), chaque flux testé : lisible depuis la page, ni chaîne pour adultes, ni rediffusion non officielle de chaînes payantes ou de la TNT) : à relancer de temps en temps, les adresses des flux changent ;
  - une **décoration au choix**, parmi 9 thèmes (Bureau, Jungle zen, Lounge, Café, Bibliothèque, Gaming néon, Espace, Médiéval, Chalet) : sol, table et chaises, meubles, lumières ; choisie par n'importe qui dans le box (panneau Box), vue de tous et gardée d'un redémarrage à l'autre ; les 6 box démarrent avec des thèmes différents ;
  - des **murs à la carte**, dans « Aménager le box » (groupe Aux murs) : **tableaux blancs** (jusqu'à 4 par box, chacun sa page ; en enlever un efface ce qui est écrit dessus, après confirmation), tableaux et cadres photo, toiles abstraites, affiche galaxie, néons (« CAFÉ », « GAME ON », « GG ») et torche qui éclairent la pièce, bannières ; ils se collent à la cloison la plus proche et s'attrapent par leur face. Les thèmes ne posent plus rien aux murs ; un box a d'origine son tableau blanc (cloison ouest) et son écran de partage ;
  - n'importe qui dans le box peut le **renommer** (plaques de la porte, télé, liste des présents) ; le nom est gardé d'un redémarrage à l'autre (nom vide : nom d'origine) ;
  - la **musique du club** y est coupée par défaut, avec son propre volume (panneau du box) ;
- un **tableau blanc partagé** dans le hall : feutre, texte et gomme, visible de tous en direct, y compris en 3D ;
- une **cafétéria**, pièce à part au sud du hall (20 × 14 m, porte depuis le hall, baie vers la terrasse du jardin) : long comptoir (cafés, viennoiseries, frigos), mange-debout, 8 tables rondes de 4 places, suspensions ;
- un grand **jardin** en L (environ 1 500 m²), qu'on rejoint par le bout du couloir ou la terrasse de la cafétéria : fontaine sur une place ronde, bassin aux nénuphars, aire de pique-nique, terrasse, allées éclairées et guirlandes, une quarantaine d'arbres, massifs fleuris ; 40 places assises (bancs, tables) ;
- ailleurs, la musique est presque inaudible : c'est l'endroit pour discuter.

**Chat vocal de proximité** : chacun peut activer son micro (coupé par défaut), filtré par une **réduction de bruit** au choix (RNNoise par défaut, GTCRN, celle du navigateur ou aucune). Les voix reçues sont compressées et remontées, comme sur Discord : une voix faible s'entend aussi bien qu'une forte. On entend les autres d'autant plus fort qu'on est près d'eux (sauf dans un même box : plein volume). Le bouton **casque** (touche H) coupe tout le son, et le micro avec (comme sur Discord) ; au-dessus de la tête de chacun, un micro barré signale un micro coupé et un casque barré un son coupé. L'anneau de la personne qui parle devient vert ; celui du DJ est vert lui aussi.

**Ciel de nuit** tout autour (Kenney, CC0) : il n'y a pas de plafond, on le voit en relevant la caméra.

**Déplacement au clic** : le personnage calcule le meilleur chemin (contourne les murs et les meubles, passe par les portes) et s'arrête de lui-même si un obstacle l'empêche d'avancer. Quand la musique s'arrête, plus personne ne danse et les platines s'arrêtent.

**Dépendances npm** : bienvenues quand elles simplifient le code (installées automatiquement au déploiement). La 3D utilise [Three.js](https://threejs.org) 0.170.0 (licence MIT), copié dans `public/vendor/three/` et servi par le serveur : aucun CDN. Les flux HLS de la télé sont lus par [hls.js](https://github.com/video-dev/hls.js) 1.7.4 (licence Apache 2.0, version « light »), copié de même dans `public/vendor/hls/`.

## Comment passe le son

La musique et les voix sont compressées en **Opus** dans le navigateur, envoyées au serveur par **WebSocket**, puis relayées :
- la musique du DJ vers tout le monde ;
- la voix de chacun vers les personnes assez proches pour l'entendre (au-delà de 12 m, elle n'est pas envoyée), et vers tout son box ;
- les partages d'écran (image **VP8**, son Opus) par un second WebSocket, vers les seules personnes du box.

Ça fonctionne donc **de partout** (bureau, télétravail, 4G), sans connexion directe entre navigateurs. Il faut un navigateur récent : **Chrome, Edge ou Firefox**. Latence : environ 0,4 s pour la musique, 0,15 s pour les voix.

## Lancer en local (sur ton PC)

Prérequis : Node.js 22.13+ (pour la base SQLite intégrée, `node:sqlite`) et `openssl` (fourni avec Git pour Windows) pour générer le certificat au premier lancement.

```powershell
node server.js
```

La console affiche les adresses (`https://localhost:8443/` et `https://<ton-ip>:8443/`), le **code d'accès** (nouveau à chaque lancement) et l'**empreinte SHA-256 du certificat** auto-signé. Options :

```powershell
$env:PORT = "9443"; $env:PARTY_CODE = "MONCODE1"; node server.js
```

Les données gardées d'un lancement à l'autre (noms des box, et plus tard fichiers et liens déposés) sont dans `data/` (base SQLite `partymusic.db`), ou dans le dossier donné par `DATA_DIR`. Ce dossier n'est jamais versionné ni écrasé par le déploiement. Pour une sauvegarde, copier tout `data/` serveur arrêté. Avec un Node sans `node:sqlite`, le serveur démarre quand même, mais ne garde rien (avertissement dans les journaux).

Au premier lancement, Windows demande d'autoriser Node.js sur le pare-feu : coche **réseau privé** uniquement. Les navigateurs affichent un avertissement de certificat (il est auto-signé) : *Paramètres avancés → Continuer*, ou importe `certs/cert.pem` dans les certificats de confiance de Windows.

## Déployer sur AlwaysData (mise à jour automatique)

Le serveur passe tout seul en **mode hébergé** quand AlwaysData lui fournit la variable `IP` : il parle HTTP derrière le proxy HTTPS d'AlwaysData (vrai certificat, plus d'avertissement) et lit la vraie IP des visiteurs.

**Une seule fois, sur AlwaysData** (même compte et même utilisateur SSH de déploiement que gastalBike possible) :
1. *Web → Sites → Ajouter un site* : type **Node.js**, commande `node server.js`, répertoire de travail = le dossier de déploiement (ex. `~/www/partymusic`), même version de Node que pour le SSH.
2. Dans *Environnement* du site : `PARTY_CODE` = le code d'accès des collègues (sinon il change à chaque redémarrage). Facultatif : `PARTY_ALLOWED_IPS` = la **liste blanche** des adresses IP admises (voir plus bas).
3. Vérifier que l'utilisateur SSH de déploiement peut écrire dans ce dossier.

**Une seule fois, sur GitHub** : les secrets du dépôt (mêmes noms que gastalBike) :

```powershell
gh secret set ALWAYSDATA_SSH_HOST --repo SoutadeJulien/partyMusic
gh secret set ALWAYSDATA_SSH_USER --repo SoutadeJulien/partyMusic
gh secret set ALWAYSDATA_DEPLOY_PATH --repo SoutadeJulien/partyMusic
Get-Content "$env:USERPROFILE\.ssh\<ta_cle_de_deploiement>" -Raw | gh secret set ALWAYSDATA_SSH_KEY --repo SoutadeJulien/partyMusic
```

Facultatif, pour que le site **redémarre tout seul** après chaque déploiement : `ALWAYSDATA_API_TOKEN` (*Profil → Jetons d'API*), `ALWAYSDATA_ACCOUNT` et `ALWAYSDATA_SITE_ID` (numéro visible dans l'adresse de la page du site). Sans eux, redémarre le site à la main dans l'admin après un déploiement.

**Ensuite** : chaque push ou merge sur `main` lance `.github/workflows/deploy.yml` (tests, envoi des fichiers par rsync, `npm ci --omit=dev` sur le serveur, redémarrage) ; un test ou une installation qui échoue bloque le déploiement, et l'ancienne version continue de tourner. Suivi dans l'onglet *Actions* du dépôt ; relance manuelle possible avec *Run workflow*.

## Appli de bureau (Windows, Linux, macOS)

Une appli **partyMusic** (Electron, dossier `electron/`) ouvre la salle dans sa propre fenêtre, sans onglet à garder ouvert : le son continue fenêtre réduite. Elle est construite à **chaque release publiée** sur GitHub (`.github/workflows/desktop.yml`) et attachée à la release : installeur `.exe` (Windows), `.AppImage` et `.deb` (Linux), `.dmg` (macOS Apple Silicon et Intel).

- **Adresse du serveur** : figée au build si `PARTYMUSIC_URL` est définie dans le dépôt, en variable ou en secret (*Settings → Secrets and variables → Actions*), sinon demandée au premier lancement ; modifiable par le menu (*Alt* → *partyMusic → Adresse du serveur…*).
- **Partager / diffuser** : l'appli a son propre choix d'écran ou de fenêtre. La case *Partager aussi le son du PC* envoie tout le son du PC (Spotify Desktop…) : **Windows**, **Linux** (PulseAudio ou PipeWire : le « monitor » de la sortie son par défaut) et **macOS 14.2 ou plus récent** (au premier essai, macOS demande l'autorisation *Enregistrement audio du système* ; si elle a été refusée : *Réglages Système → Confidentialité et sécurité*). Le son de partyMusic lui-même part aussi (voix des collègues comprises) : pour diffuser sans les renvoyer, préférer le navigateur (capture d'un onglet).
- **Serveur local** (certificat auto-signé) : l'appli affiche l'empreinte du certificat et la retient après confirmation.
- **Mises à jour** : l'appli vérifie au démarrage puis toutes les 4 h (et par le menu *partyMusic → Rechercher une mise à jour*). **Windows** et **Linux AppImage** : la nouvelle version se télécharge seule, puis l'appli propose de redémarrer (sinon elle s'installe à la fermeture). **macOS** et **Linux .deb** : l'appli signale la nouvelle version et ouvre la page de téléchargement (Apple n'autorise la mise à jour automatique que pour une appli signée avec un compte développeur payant). Publier une release de version plus haute suffit ; les applis en 1.0.0 (sans cette fonction) doivent être réinstallées une fois.
- **Non signée** : au premier lancement, Windows SmartScreen (*Informations complémentaires → Exécuter quand même*), macOS (clic droit → *Ouvrir*, ou `xattr -cr /Applications/partyMusic.app`).
- **Publier** : *Releases → Draft a new release*, tag `v1.2.0` (la version de l'appli), *Publish*. Les fichiers arrivent sous la release en 10 à 15 minutes. Essai sans release : *Actions → Appli de bureau → Run workflow* (fichiers dans les artefacts du run).
- **En local** : `cd electron; npm install; npm start` (ou `npm run dist` pour l'installeur de son système, dans `electron/dist/`).

## Utiliser

1. Ouvrir l'adresse, saisir son prénom et le code d'accès.
2. Se déplacer avec les **flèches**, **ZQSD** (AZERTY) / **WASD** (QWERTY), ou en **cliquant** sur le sol. La **molette** rapproche ou éloigne la caméra, le **clic droit maintenu** la fait tourner, la **touche C** la recentre. La **touche V** passe en **vue à la première personne** (POV) : un clic capture la souris pour regarder autour, ZQSD avance dans la direction du regard, un clic vise au centre de l'écran (sol, tableau, télé) ; **Échap** libère la souris, **V** revient à la vue normale.
   L'interface est repliée en pastilles dans les coins : un clic (ou sa touche) ouvre un panneau, **Échap** replie tout. Le panneau **Réglages** (roue dentée, en bas à droite) a quatre onglets : **Son** (volume des voix, anti-bruit), **Affichage** (graphismes), **Contrôles** (sensibilité de la souris en vue POV) et **Aide** (toutes les commandes).
3. **Diffuser** : panneau **Musique** en haut à gauche, bouton **Diffuser ma musique**, puis :
   - **Capturer un onglet** (Spotify web, YouTube…) : choisir l'onglet et cocher *Partager l'audio de l'onglet* — conseillé ;
   - **le son du PC** (Spotify Desktop…) : *Écran entier* + *Partager aussi l'audio du système* — tout le son du PC part, notifications comprises ;
   - **Fichiers…** : une playlist de fichiers audio.

   Si quelqu'un diffuse déjà, tu prends sa place (il est prévenu).
4. **Roue des gestes** : maintenir la **touche F** (ou cliquer le bouton en bas à gauche), viser un choix à la souris, relâcher F (ou cliquer). Relâcher au centre ne fait rien ; la **molette** ou les onglets changent de page. Trois pages :
   - **Danses** (dans le club) : les 8 danses (aussi aux **touches 1 à 8**), et leur intensité sous la roue ;
   - **Émotes** (partout) : Saluer, Applaudir, Muscles, Rire, Victoire, Bof, Désespoir, Révérence ; un geste de quelques secondes, vu de tous, debout ou assis ; marcher l'interrompt ;
   - **Lumières** (dans le club, pour tout le monde) : 8 couleurs sur la roue, l'effet (Ambiance, Disco, Lasers…) dessous.
   En vue à la première personne, la souris capturée vise directement (un clic prend le choix visé).
6. **Chat écrit** : panneau **Chat** en bas à droite (**touche T**, Entrée pour envoyer, Maj+Entrée pour aller à la ligne). Messages par **salons** : *+* pour en créer un, crayon pour le renommer, corbeille pour le supprimer avec ses messages (pour tout le monde ; « général » reste). Les messages sont gardés sur le serveur (les 1 000 derniers par salon) ; en arrivant, on retrouve les 100 derniers de chaque salon. Une pastille compte les messages non lus. **Mentions** : tape `@` pour choisir un présent (flèches puis Entrée ou Tab), ou `@tous` pour toute la salle ; la personne mentionnée voit le message surligné, reçoit une notification et un petit son (sauf son coupé), et sa pastille passe au rouge (« @1 »). Quand quelqu'un **arrive ou part**, un petit son (montant, ou descendant) et un message bref le signalent ; pas pour une simple reconnexion (nouvel onglet, PC sorti de veille). À couper dans *Réglages → Son*.
7. Parler : bouton **micro** en haut à droite ou **touche M** (barré = coupé). Couper tout le son : bouton **casque** à côté, ou **touche H** (le micro se coupe aussi, et se rouvre quand on remet le son). Le panneau **Présents** (**touche P**) liste les présents ; le volume des voix et l'anti-bruit sont dans **Réglages → Son**. Un **casque** est conseillé, sinon les autres risquent de s'entendre en écho.
8. Écrire au tableau : devant le tableau du hall de l'open space, **touche E** ou clic sur le tableau. Échap pour fermer.
9. Changer de personnage : panneau **Réglages** (roue dentée), **Mon personnage**. *Au hasard* pour s'inspirer, *Celui de mon prénom* pour revenir au personnage d'origine.
10. S'asseoir à un poste, à la table d'un box, à la cafétéria, sur un banc ou à une table du jardin : près d'une chaise, **touche E**. On ne se relève qu'avec **E** (les flèches et les clics ne font plus lever par mégarde).
11. Dans un box, panneau **Box** en haut à gauche (**touche B**) : renommer le box, **Partager mon écran** (choisir un onglet et cocher *Partager l'audio de l'onglet* pour le son), **En grand** (ou clic sur la télé : bouton plein écran, qui sert aussi à le quitter ; *Tout voir* revient à l'écran entier sans zoom ; le bouton en haut à droite d'un écran ouvre un **lecteur détaché**, une fenêtre flottante qui reste au-dessus des autres applis, comme sur Discord, dans Chrome, Edge et l'appli de bureau), volumes des écrans et de la musique du club, et **Décor** pour changer la décoration du box (pour tout le monde). Le partage s'arrête si l'on sort du box. Chrome ou Edge conseillés pour partager : sous Firefox, l'image se fige quand l'onglet partyMusic passe en arrière-plan.

## Sécurité

| Élément | Protection |
|---|---|
| Liste blanche d'IP | Facultative : variable `PARTY_ALLOWED_IPS` (adresses ou plages CIDR, IPv4 ou IPv6, séparées par des virgules : `82.64.12.34, 10.0.0.0/8, 2a01:e0a:12::/48`). Une adresse absente ne reçoit rien (page, API, WebSocket : `403` avec son IP affichée, pour qu'on puisse l'ajouter) ; chaque refus est journalisé. Vide : tout le monde voit la page de connexion. La liste est lue au démarrage (redémarrer le site après un changement) ; le nombre d'entrées et les entrées invalides s'affichent dans les journaux. Attention aux IP qui changent (box internet sans IP fixe, 4G) : préférer une plage, ou l'IP du VPN de l'entreprise. En IPv6, lister le préfixe (`/64`) plutôt que l'adresse, qui change d'elle-même ; et ajouter aussi l'IPv4 : un même PC passe parfois par l'une, parfois par l'autre. |
| Appareils rattachés | Avec une liste blanche, un navigateur **rattaché** passe quelle que soit son adresse (IP qui change tous les jours, IPv6 qui tourne). Rattaché de lui-même à la connexion depuis une adresse de la liste, ou par un **lien d'invitation** (Réglages → **Accès**), que seul l'administrateur crée (appareil rattaché depuis une adresse de la liste ; idée : une seule adresse dans `PARTY_ALLOWED_IPS`, la tienne, puis inviter les autres ; un appareil invité n'invite pas, ne voit pas la liste et ne retire personne) : usage unique, valable 15 min, ouvert par un bouton (l'aperçu automatique d'un lien dans un chat ne le consomme pas). Cookie `pm_device` aléatoire 256 bits, `HttpOnly`, `Secure`, `SameSite=Lax` (un lien vers le site ouvert depuis un mail garde l'accès), 400 jours renouvelés à chaque connexion ; seule son empreinte SHA-256 est en base. Le code d'accès reste demandé. Un appareil se retire depuis le même onglet ; oublié après 400 jours sans visite. Vider ses cookies ou changer de navigateur oblige à le rattacher de nouveau. |
| Accès | Code d'accès obligatoire (8 caractères au moins conseillés : avertissement dans les journaux sinon), comparé en temps constant ; blocage 5 min après 5 échecs par IP ; 50 participants max. Vraie IP du visiteur : en-tête `X-Real-IP`, posé et écrasé par le proxy d'AlwaysData (`X-Forwarded-For`, transmis tel quel par le proxy, serait falsifiable). |
| Session | Cookie aléatoire 256 bits, `HttpOnly`, `Secure`, `SameSite=Strict`. Expire en 12 h, côté navigateur **et côté serveur** (il faut ensuite ressaisir le code) ; onglet fermé entre-temps, on revient sans le code. Seul « Quitter la salle » y met fin plus tôt. Gardée en base (empreinte SHA-256 du jeton, pas le jeton) : un redémarrage du serveur ne déconnecte personne. Un prénom = une personne présente : le même prénom depuis une autre adresse est refusé (pas d'usurpation dans le chat ou la voix) ; depuis la même adresse, il remplace l'ancienne session (nouvel onglet, PC sorti de veille). |
| Fichiers servis | Liste blanche figée au démarrage : les fichiers de `public/` de types connus (`.html`, `.js`, `.css`, images). Aucune navigation possible dans le disque. |
| Transport | HTTPS (certificat auto-signé en local, Let's Encrypt via AlwaysData en ligne). L'audio passe par le WebSocket du même site, chiffré lui aussi. |
| Relais audio | WebSocket réservé aux participants connectés et à la page elle-même (vérification de l'origine) ; seul le DJ du moment peut envoyer de la musique ; paquets limités en taille et en nombre ; voix envoyées seulement aux personnes proches (ou du même box). |
| Partage d'écran | WebSocket à part (`/api/screen`) aux mêmes règles ; accepté seulement de quelqu'un qui a déclaré partager depuis un box (4 au plus par box), relayé aux seules personnes de ce box ; arrêté s'il en sort ; paquets limités à 3 Mo, en nombre (150/s) et en débit selon la qualité déclarée (2,5 fois le débit visé, 1,5 Mo/s au moins : 5 Mo/s en qualité maximale). Comme le son, les images passent en clair par le serveur (chiffrées pendant le transport) : un box n'est pas un lieu confidentiel. |
| Anti-spam | Débit limité par participant (seau à jetons) pour les lumières, le tableau, l'audio, le chat (2 messages/s, salons : 1 toutes les 5 s), la prise de main du DJ et le titre en cours. |
| Navigateur | CSP stricte (aucun script externe ni inline), anti-iframe, anti-CSRF (vérification de l'`Origin`). |
| Chat | Messages et noms de salon nettoyés (caractères de contrôle, longueur bornée), affichés en texte seul (aucun HTML interprété) ; 20 salons au plus ; gardés en base (1 000 derniers par salon), lisibles par toute personne admise : pas d'informations confidentielles. |
| Messages | Validés champ par champ : position, danse, lumières, éléments de tableau, poste, titre en cours (DJ seulement), nom et thème de box (depuis l'intérieur seulement), personnage (seulement les pièces et couleurs proposées). |
| Micro, écran | Micro coupé par défaut, demandé seulement au clic sur « Micro » ; écran demandé seulement au clic sur « Partager mon écran » (le navigateur fait choisir quoi partager). La page n'a accès à aucun autre périphérique (caméra, position…). |

Le son passe en clair **par le serveur** (chiffré pendant le transport, mais le serveur pourrait l'écouter). Diffuser Spotify à travers un serveur sort de l'usage personnel prévu par Spotify : garde l'accès réservé à l'équipe avec le code.

## Dépannage

- **On n'entend rien** : quelqu'un doit diffuser (bouton 🎵), et il faut être près du DJ. Vérifier le volume dans le panneau Musique.
- **On n'entend pas un collègue** : il doit avoir activé son micro et être à moins de 12 m.
- **« Ce navigateur ne sait pas lire le son de la salle »** : utiliser Chrome, Edge ou Firefox à jour.
- **Les voix sont moins fortes que sur Discord** : monter le curseur **Voix** (Réglages → Son) (jusqu'à 300 %). Si un seul PC est concerné, c'est souvent Windows :
  - *Paramètres → Son → Mélangeur de volume* : le navigateur (Chrome, Edge) peut y être réglé plus bas que le reste ;
  - *Panneau de configuration → Son → onglet Communications* : choisir **Ne rien faire**. Sinon Windows baisse le navigateur de 50 à 80 % dès qu'une appli de communication (Discord, Teams, ou le micro de partyMusic) est active ;
  - *Son → (sortie) → Propriétés → Améliorations / Spatial audio* : une « égalisation de volume » ou un son spatial du pilote peut écraser le navigateur ; essayer sans.
- **Les autres entendent mon clavier ou mon ventilateur** : panneau Présents, **Réglages → Son → Anti-bruit** sur *RNNoise* (par défaut) ou *GTCRN* (plus fin, un peu plus gourmand).
- **Ma voix est hachée quand la musique joue** : au casque, cocher **Réglages → Son → Je suis au casque**. L'annulation d'écho du navigateur est alors coupée (elle ne sert que sur haut-parleurs).
- **Mon micro passe déjà par un logiciel** (noiseCanceller, Voicemeeter, NVIDIA Broadcast, Krisp) : choisir sa sortie (ex. *CABLE Output*) dans **Réglages → Son → Micro**. Il est reconnu et envoyé tel quel : l'annulation d'écho du navigateur, qui se cale sur la musique de la salle, hacherait la voix. Pour un autre logiciel, mettre **Anti-bruit** sur *Micro brut (déjà traité)*.
- **Écho** : mettre un casque. Pour diffuser, préférer la capture d'un **onglet** à celle du son système.
- **Salle noire ou message « WebGL désactivé »** : activer l'accélération matérielle du navigateur. Le son fonctionne quand même.

## Structure

```
server.js              point d'entrée : lance le serveur (commande utilisée par AlwaysData)
server/
  app.js               assemble le serveur (fichiers, salle, routes, tâches périodiques)
  config.js            réglages lus dans l'environnement (PORT, PARTY_CODE, PARTY_ALLOWED_IPS, IP, HOSTED)
  allowlist.js         liste blanche d'adresses IP (PARTY_ALLOWED_IPS)
  devices.js           appareils rattachés (cookie pm_device) et liens d'invitation
  routes.js            routes HTTP et WebSocket — le protocole complet est décrit en tête du fichier
  room.js              état partagé de la salle : participants, DJ, lumières, tableau, noms des box, relais audio et écrans
  validate.js          validation de tout ce qui arrive des navigateurs
  auth.js              code d'accès, blocage après échecs, cookie de session
  static.js            fichiers de public/ : liste blanche, cache mémoire, compression, ETag
  websocket.js         WebSocket minimal (RFC 6455)
  http.js              en-têtes de sécurité, réponses, JSON, cookies, SSE
  rate-limit.js        anti-spam (seau à jetons)
  cert.js              certificat auto-signé du mode local
  store.js             données gardées (SQLite node:sqlite dans data/) : noms, thèmes et aménagements des box, personnage choisi par prénom, salons et messages du chat
public/
  shared.js            règles communes au serveur et au navigateur (tailles, danses, lumières, tableau, son)
  index.html           la page (la même pour tout le monde)
  app.js               point d'entrée du navigateur : connexion, réception de la musique et des voix
  api.js               toutes les routes HTTP appelées par le navigateur
  common.js            utilitaires du navigateur (DOM, raccourcis clavier)
  room.js              salle 3D : rendu, déplacements, collisions, caméra, postes, tableau
  club.js              décor du club : DJ, enceintes, bar, VIP, pole dance, foule de PNJ
  office.js            open space Gear Productions : box vitrés (télé, tableau, thème et aménagement), accueil, tableau
  cafeteria.js         cafétéria, au sud du hall (cloisons, comptoir, tables où l'on s'assied, suspensions)
  sky-night.png        ciel de nuit (Skyboxes de Kenney, CC0), généré par scripts/build-sky.js : npm run sky
  garden.js            jardin en L (fontaine, bassin, pique-nique, terrasse, bancs, arbres et fleurs instanciés, guirlandes)
  themes.js            thèmes de décoration des box : sol, style de table et de chaises, meubles, lumières (fusionnés par matériau)
  daylight.js          jour et nuit dehors : ciel (nuit, matin, jour) selon l'heure du PC ou forcé, soleil et ses ombres
  devices.js           périphériques audio : micro et sortie choisis dans Réglages → Son, mémorisés
  lighting.js          éclairage : sources lumineuses du décor, lot fixe de vraies lumières (ombres en Maximale), zones de pénombre
  furniture.js         aménagement des box en 3D : postes, tables, objets posés, revêtement des cloisons (instances partagées)
  box-editor.js        éditeur d'aménagement d'un box : catalogue, glisser-déposer, rotation, chaises d'une table, murs
  boxes.js             panneau du box : renommer, décor, aménager, partager son écran, volumes
  screen.js            partage d'écran : capture, VP8 (WebCodecs), télé en mosaïque, vue en grand
  lightshow.js         jeu de lumières : piste, projecteurs et faisceaux, lasers, boule à facettes et ses reflets, fumée
  shadows.js           ombres douces au sol (personnages, meubles)
  particles.js         particules du club (three.quarks) : canons à CO2 et confettis sur les montées, cierge magique
  avatars.js           avatars des participants (anneau, étiquette, animation)
  humans.js            personnages (assemblés tête/buste/jambes/pieds) et animations : clips marche/course/attente, poses calculées (danses, émotes, assis, DJ, barman, pole)
  panels.js            panneaux repliables des coins (fermés par défaut, état mémorisé)
  wheel.js             roue des gestes (touche F maintenue) : danses et lumières dans le club, émotes partout
  settings.js          panneau Réglages : onglets Son, Affichage, Contrôles, Accès, Aide
  access.js            Réglages → Accès : appareils rattachés, liens d'invitation
  chat.js              chat écrit par salons (créer, renommer, supprimer)
  people.js            panneau « présents »
  look-editor.js       fenêtre « Mon personnage » (réglages et aperçu 3D)
  icons.js             icônes Lucide (ISC), générées par scripts/build-icons.js : npm run icons
  board.js             tableau blanc partagé (rendu et éditeur)
  obstacles.js         obstacles du décor et collisions
  pathfind.js          calcul du meilleur chemin (A*) pour le déplacement au clic
  dj.js                diffusion : capture d'onglet / son du PC / fichiers, prise de main
  voice.js             chat vocal de proximité (plein volume dans un même box), compresseur des voix reçues
  noise.js             réduction de bruit du micro (RNNoise, GTCRN, navigateur, aucune, micro brut)
  stream.js            liaisons WebSocket avec le serveur (audio, partage d'écran)
  opus.js              compression / décompression Opus (WebCodecs)
  pcm-worklet.js       capture du son brut pour l'encodeur
  beat.js              détection du tempo pour caler les danses
  style.css            styles (thème clair/sombre automatique)
  models/characters.glb personnages Quaternius (CC0), générés par scripts/build-models.js : npm run models
  models/props.glb     objets du décor (VNB-Leo, Quaternius), générés par scripts/build-props.js : npm run props
  props.js             chargement des objets du décor : prop(nom), instanced(nom, matrices)
  vendor/three/        Three.js 0.170.0 (MIT), servi tel quel (+ GLTFLoader, SkeletonUtils)
  vendor/noise-suppressor/  @sapphi-red/web-noise-suppressor 0.4.2 (MIT) : RNNoise et GTCRN en WebAssembly (AudioWorklet)
  vendor/quarks/       three.quarks 0.16.0 + quarks.core (MIT), imports redirigés vers vendor/three (0.17+ exige Three 0.182)
electron/               appli de bureau : main.js (fenêtre, permissions, choix de l'écran, certificat), updater.js (mises à jour), preload.js,
                       setup.html (adresse du serveur), picker.html (que partager ?), build/icon.png
test/                  tests (node:test) : syntaxe, modules purs, serveur complet
.github/workflows/     ci.yml (tests sur chaque pull request), deploy.yml (tests puis déploiement), desktop.yml (appli de bureau à chaque release)
```

## Développement

```powershell
npm run dev   # serveur relancé à chaque modification de server/ ; le front est relu à chaque rechargement de page
              # pas de code d'accès : le prénom suffit (option --dev, ignorée en mode hébergé)
npm test      # syntaxe de tous les fichiers, tests unitaires, test d'intégration du serveur (Node 22+)
```

**Graphismes** (Réglages) : *Haute* par défaut (60 images/s au plus : sur un écran à 144 Hz, le fil principal travaille deux fois moins qu'au rythme de l'écran), *Maximale* (au rythme de l'écran), *Équilibrée* (définition 1×), *Économie* (définition 0,75×, sans halo, 30 images/s) pour les PC portables. Les personnages du club hors champ ne sont ni animés ni recalculés.

Pour surveiller les performances, ouvrir la page avec `#stats` à la fin de l'adresse : images par seconde, appels de dessin et triangles s'affichent en haut de l'écran, et, chez un spectateur de partage d'écran, combien de fois il a dû repartir d'une image clé et pourquoi (perte, décodeur bloqué, file pleine…).

Conventions :
- **Dépendances** : autorisées, n'hésite pas si un paquet fait mieux que du code maison. Commite `package-lock.json` ; les dépendances dont le serveur a besoin vont dans `dependencies` (seules installées en prod), les outils de test dans `devDependencies`.
- **Modules ES**, imports relatifs (`./shared.js`) : les modules purs du navigateur (`shared.js`, `obstacles.js`, `pathfind.js`) sont aussi testables sous Node.
- **Une seule source de vérité** : toute règle connue des deux côtés (liste des danses, couleurs du tableau, portée des voix…) va dans `public/shared.js`, importé par le serveur et le navigateur. Le serveur valide tout ce qu'il reçoit (`server/validate.js`).
- **Unités** : positions échangées en « unités salle » (1 unité = 2 cm), la 3D en mètres ; conversions `toUnits` / `toMeters`.
- **Nouvelle route** : l'ajouter dans `server/routes.js` (et sa ligne dans l'en-tête du fichier), son appel dans `public/api.js`, un test dans `test/server.test.js`.
- **Nouveau fichier du front** : rien à déclarer, tout fichier `.html`, `.js`, `.css`, `.svg`, `.png`, `.webp`, `.glb` de `public/` est servi (liste figée au démarrage du serveur : relancer `npm run dev` après avoir ajouté un fichier).
- **Icônes** : uniquement Lucide, via `<span data-icon="nom"></span>` (ou `setIcon`). Pour une nouvelle icône, l'ajouter à la liste de `scripts/build-icons.js`, puis `npm run icons` et commiter `public/icons.js` (un test vérifie qu'aucune icône utilisée ne manque).
- **Personnages** : packs « Ultimate Modular Men » et « Ultimate Modular Women » de [Quaternius](https://quaternius.com) (CC0), à déposer dans `assets/ultimate_modular_men/` et `assets/ultimate_modular_women/` (dossier non versionné). Après un changement de `scripts/build-models.js` : `npm run models`, puis commiter `public/models/characters.glb`. Les tenues (avec leur libellé et leur poids dans le tirage), têtes et couleurs proposées sont dans `public/shared.js` (`OUTFITS`, `SKINS`…), validées par le serveur ; sans choix dans « Mon personnage », un joueur a toujours le même personnage, tiré de son prénom.
- **Objets du décor** : packs « Low Poly Office Set 2 » de [VNB-Leo](https://vnbp.itch.io/) (usage libre, revente interdite), « Ultimate House Interior », « Ultimate Food Pack » et « Junk Food Pack » de Quaternius, « Furniture Kit » de Kenney, « Furniture Bits » et « Restaurant Bits » de KayKit (tous CC0), dans `assets/`. Pour un nouvel objet, l'ajouter à `PROPS` dans `scripts/build-props.js` (fichier, axe vertical, taille voulue, `turn` pour qu'il regarde vers +Z : les modèles Kenney regardent vers -Z), puis `npm run props` et commiter `public/models/props.glb`.
- **Ciel** : image équirectangulaire tirée des « Skyboxes » de Kenney (CC0), à déposer dans `assets/skyboxes/`. Après un changement de `scripts/build-sky.js` : `npm run sky`, puis commiter `public/sky-night.png`.
- **Thèmes des box** : un thème est une fonction de `THEMES` (`public/themes.js`) qui meuble le box dans son repère (u, w) : `floor`, `table` (style et chaise), `put` (objet de props.js), `rect` / `circle` (obstacles), `picture`, `bulb`, `ledStrips`. Seuls les espaces libres décrits en tête du fichier peuvent être meublés (les places assises et les postes ne bougent pas). Ajouter sa clé et son libellé à `BOX_THEMES` (`shared.js`).
- Commentaires et textes en français. Fins de ligne LF, indentation 2 espaces (`.editorconfig`).

### Ne pas casser le déploiement

À vérifier avant chaque merge sur `main` (chaque merge déploie en production) :

1. **Point d'entrée** : AlwaysData lance `node server.js` à la racine. Ne pas le renommer ni le déplacer sans changer la commande du site.
2. **Dépendances** : installées sur le serveur par `npm ci --omit=dev`. Tout paquet importé par le serveur doit être dans `dependencies` et `package-lock.json` doit être à jour (sinon `npm ci` échoue). Aucun `node_modules/` dans le dépôt.
3. **Version de Node** : la prod utilise celle du site AlwaysData, et `npm ci` celle du SSH (*Environnement*) : les deux doivent être identiques, **22.13 ou plus** (`node:sqlite`, intégré à Node : rien à compiler). Le journal du déploiement affiche la version utilisée. Ne pas utiliser d'API plus récente que cette version ; garder `engines` cohérent.
4. **Mode hébergé** : avec la variable `IP`, le serveur écoute en HTTP sur `IP`/`PORT`, prend la vraie IP du visiteur dans l'en-tête `X-Real-IP` (posé et écrasé par le proxy d'AlwaysData ; `X-Forwarded-For`, transmis tel quel, serait falsifiable) et vérifie l'`Origin` contre `https://<hôte>`. Variables : `PORT`, `IP`, `PARTY_CODE`, `PARTY_ALLOWED_IPS` (`HOSTED=1` pour simuler).
5. **Casse des noms de fichiers** : la prod est sous Linux. Chaque import doit avoir exactement la casse du fichier (Windows ne le signale pas).
6. **Fichiers servis** : liste blanche construite au démarrage depuis `public/` (`server/static.js`) ; un nouveau type de fichier doit y être ajouté avec son `Content-Type`.
7. **CSP stricte** : pas de script ni de style inline (ni `style="…"` dans le HTML), pas de CDN, `connect-src 'self'`.
8. **Cookie et WebSocket** : le cookie de session a `Path=/api/` ; les WebSockets doivent rester sous `/api/` (`/api/audio`, `/api/screen`).
9. **`rsync --delete`** : tout ce qui n'est pas dans le dépôt est supprimé du dossier de prod, sauf `certs/`, `data/` (base SQLite), `node_modules/`, `.env*`. Toute autre donnée sur disque doit aller dans `data/` (ou un dossier ajouté aux `--exclude` de `deploy.yml`).
10. **Rien de sensible dans le dépôt** (il est public) : ni `certs/`, ni `.env`, ni clé.
11. **Workflow** : travailler sur une branche avec une pull request (`ci.yml` y lance les tests) ; ne pousser sur `main` que du code testé.
12. **Test manuel en mode hébergé simulé** :
    ```powershell
    $env:HOSTED="1"; $env:PORT="8446"; $env:PARTY_CODE="TEST1234"; node server.js
    ```
    Ouvrir `http://localhost:8446` et `http://127.0.0.1:8446` (deux sessions), entrer des deux côtés, diffuser depuis l'un et vérifier que l'autre entend, que la prise de main marche, et que la console du navigateur n'affiche ni 404 ni erreur CSP.
