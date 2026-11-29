# partyMusic

Une boîte de nuit en 3D pour écouter de la musique et discuter entre collègues. Chacun se déplace dans le club : plus on s'approche du DJ et de sa ceinture d'enceintes au centre, plus le son est fort, avec un placement gauche/droite. **N'importe qui peut diffuser sa musique** : le dernier qui lance la sienne prend la main.

Dans le club :
- un **DJ** aux platines, avec un vumètre géant, entouré de **8 piles d'enceintes** dont les membranes battent avec la musique ;
- une **foule d'une soixantaine de PNJ** qui dansent (certains se baladent sur la piste) ;
- un **bar** avec deux barmen, des clients au comptoir et un mur de bouteilles ;
- un **carré VIP** (potelets dorés, canapés, seau à champagne) ;
- **4 scènes de pole dance** ;
- des **lumières partagées** que tout le monde peut changer (Ambiance, Disco, Lasers, Arc-en-ciel, 8 couleurs) ;
- **ta propre danse** : 8 styles (Rebond, Balancement, Bras en l'air, Robot, Poulet, Disco, Hélico…) et 3 intensités, visibles par les autres. Toutes les danses suivent le **tempo de la musique**, détecté en direct.

À côté du club, derrière une cloison vitrée avec une porte, l'**open space Gear Productions** (35 × 20 m, vide) :
- un hall d'accueil, puis **10 petites salles vitrées** (Atlas, Boréal, Cobalt…) de part et d'autre d'un couloir, pour 4 à 5 personnes chacune ;
- dans chaque salle, **5 postes à deux écrans** où l'on peut **s'installer** (touche E) : les autres te voient assis au clavier, et un poste occupé est réservé ;
- un **tableau blanc partagé** : feutre, texte et gomme, visible de tous en direct, y compris en 3D ;
- la musique y est presque inaudible : c'est l'endroit pour discuter.

**Chat vocal de proximité** : chacun peut activer son micro (coupé par défaut). On entend les autres d'autant plus fort qu'on est près d'eux. L'anneau de la personne qui parle devient vert ; celui du DJ est vert lui aussi.

**Déplacement au clic** : le personnage calcule le meilleur chemin (contourne les murs et les meubles, passe par les portes) et s'arrête de lui-même si un obstacle l'empêche d'avancer. Quand la musique s'arrête, plus personne ne danse et les platines s'arrêtent.

**Zéro dépendance npm** : uniquement Node.js et le navigateur. La 3D utilise [Three.js](https://threejs.org) 0.170.0 (licence MIT), copié dans `public/vendor/three/` et servi par le serveur : aucun CDN.

## Comment passe le son

La musique et les voix sont compressées en **Opus** dans le navigateur, envoyées au serveur par **WebSocket**, puis relayées :
- la musique du DJ vers tout le monde ;
- la voix de chacun vers les personnes assez proches pour l'entendre (au-delà de 12 m, elle n'est pas envoyée).

Ça fonctionne donc **de partout** (bureau, télétravail, 4G), sans connexion directe entre navigateurs. Il faut un navigateur récent : **Chrome, Edge ou Firefox**. Latence : environ 0,4 s pour la musique, 0,15 s pour les voix.

## Lancer en local (sur ton PC)

Prérequis : Node.js 20+ et `openssl` (fourni avec Git pour Windows) pour générer le certificat au premier lancement.

```powershell
node server.js
```

La console affiche les adresses (`https://localhost:8443/` et `https://<ton-ip>:8443/`), le **code d'accès** (nouveau à chaque lancement) et l'**empreinte SHA-256 du certificat** auto-signé. Options :

```powershell
$env:PORT = "9443"; $env:PARTY_CODE = "MONCODE1"; node server.js
```

Au premier lancement, Windows demande d'autoriser Node.js sur le pare-feu : coche **réseau privé** uniquement. Les navigateurs affichent un avertissement de certificat (il est auto-signé) : *Paramètres avancés → Continuer*, ou importe `certs/cert.pem` dans les certificats de confiance de Windows.

## Déployer sur AlwaysData (mise à jour automatique)

Le serveur passe tout seul en **mode hébergé** quand AlwaysData lui fournit la variable `IP` : il parle HTTP derrière le proxy HTTPS d'AlwaysData (vrai certificat, plus d'avertissement) et lit la vraie IP des visiteurs.

**Une seule fois, sur AlwaysData** (même compte et même utilisateur SSH de déploiement que gastalBike possible) :
1. *Web → Sites → Ajouter un site* : type **Node.js**, commande `node server.js`, répertoire de travail = le dossier de déploiement (ex. `~/www/partymusic`), même version de Node que pour le SSH.
2. Dans *Environnement* du site : `PARTY_CODE` = le code d'accès des collègues (sinon il change à chaque redémarrage).
3. Vérifier que l'utilisateur SSH de déploiement peut écrire dans ce dossier.

**Une seule fois, sur GitHub** : les secrets du dépôt (mêmes noms que gastalBike) :

```powershell
gh secret set ALWAYSDATA_SSH_HOST --repo SoutadeJulien/partyMusic
gh secret set ALWAYSDATA_SSH_USER --repo SoutadeJulien/partyMusic
gh secret set ALWAYSDATA_DEPLOY_PATH --repo SoutadeJulien/partyMusic
Get-Content "$env:USERPROFILE\.ssh\<ta_cle_de_deploiement>" -Raw | gh secret set ALWAYSDATA_SSH_KEY --repo SoutadeJulien/partyMusic
```

Facultatif, pour que le site **redémarre tout seul** après chaque déploiement : `ALWAYSDATA_API_TOKEN` (*Profil → Jetons d'API*), `ALWAYSDATA_ACCOUNT` et `ALWAYSDATA_SITE_ID` (numéro visible dans l'adresse de la page du site). Sans eux, redémarre le site à la main dans l'admin après un déploiement.

**Ensuite** : chaque push ou merge sur `main` lance `.github/workflows/deploy.yml` (vérification, envoi des fichiers par rsync, redémarrage). Suivi dans l'onglet *Actions* du dépôt ; relance manuelle possible avec *Run workflow*.

## Utiliser

1. Ouvrir l'adresse, saisir son prénom et le code d'accès.
2. Se déplacer avec les **flèches**, **ZQSD** (AZERTY) / **WASD** (QWERTY), ou en **cliquant** sur le sol. La **molette** rapproche ou éloigne la caméra, le **clic droit maintenu** la fait tourner, la **touche C** la recentre.
3. **Diffuser** : bouton **🎵 Diffuser** en haut, puis :
   - **Capturer un onglet** (Spotify web, YouTube…) : choisir l'onglet et cocher *Partager l'audio de l'onglet* — conseillé ;
   - **le son du PC** (Spotify Desktop…) : *Écran entier* + *Partager aussi l'audio du système* — tout le son du PC part, notifications comprises ;
   - **Fichiers…** : une playlist de fichiers audio.

   Si quelqu'un diffuse déjà, tu prends sa place (il est prévenu).
4. Choisir sa danse dans la barre « Ma danse » ou avec les **touches 1 à 8**, et son intensité.
5. Changer les lumières avec la barre en bas à droite (pour tout le monde).
6. Parler : bouton **Micro** en haut à droite ou **touche M**. Un **casque** est conseillé, sinon les autres risquent de s'entendre en écho.
7. Écrire au tableau : devant le tableau du hall de l'open space, **touche E** ou clic sur le tableau. Échap pour fermer.
8. S'installer à un poste : près d'une chaise dans une salle, **touche E**. Touche E ou flèches pour se lever.

## Sécurité

| Élément | Protection |
|---|---|
| Accès | Code d'accès obligatoire, comparé en temps constant ; blocage 5 min après 5 échecs par IP (vraie IP derrière le proxy) ; 50 participants max. |
| Session | Cookie aléatoire 256 bits, `HttpOnly`, `Secure`, `SameSite=Strict`, expire en 12 h. |
| Fichiers servis | Liste blanche de fichiers dans `public/` (plus les `.js` de `public/vendor/` présents au démarrage). Aucune navigation possible dans le disque. |
| Transport | HTTPS (certificat auto-signé en local, Let's Encrypt via AlwaysData en ligne). L'audio passe par le WebSocket du même site, chiffré lui aussi. |
| Relais audio | WebSocket réservé aux participants connectés et à la page elle-même (vérification de l'origine) ; seul le DJ du moment peut envoyer de la musique ; paquets limités en taille et en nombre ; voix envoyées seulement aux personnes proches. |
| Navigateur | CSP stricte (aucun script externe ni inline), anti-iframe, anti-CSRF (vérification de l'`Origin`). |
| Messages | Validés champ par champ : position, danse, lumières, éléments de tableau, poste, titre en cours (DJ seulement). |
| Micro | Coupé par défaut, demandé seulement au clic sur « Micro ». La page n'a accès à aucun autre périphérique (caméra, position…). |

Le son passe en clair **par le serveur** (chiffré pendant le transport, mais le serveur pourrait l'écouter). Diffuser Spotify à travers un serveur sort de l'usage personnel prévu par Spotify : garde l'accès réservé à l'équipe avec le code.

## Dépannage

- **On n'entend rien** : quelqu'un doit diffuser (bouton 🎵), et il faut être près du DJ. Vérifier le volume en haut.
- **On n'entend pas un collègue** : il doit avoir activé son micro et être à moins de 12 m.
- **« Ce navigateur ne sait pas lire le son de la salle »** : utiliser Chrome, Edge ou Firefox à jour.
- **Écho** : mettre un casque. Pour diffuser, préférer la capture d'un **onglet** à celle du son système.
- **Salle noire ou message « WebGL désactivé »** : activer l'accélération matérielle du navigateur. Le son fonctionne quand même.

## Structure

```
server.js            serveur web, état de la salle, relais audio WebSocket (Node.js, sans dépendance)
public/index.html    la page (la même pour tout le monde)
public/app.js        connexion, réception de la musique et des voix, volume selon la distance
public/dj.js         diffusion : capture d'onglet / son du PC / fichiers, prise de main
public/voice.js      chat vocal de proximité
public/opus.js       compression / décompression Opus (WebCodecs)
public/pcm-worklet.js capture du son brut pour l'encodeur
public/stream.js     liaison WebSocket avec le serveur
public/room.js       moteur 3D : déplacements, collisions, caméra, lumières, joueurs
public/club.js       décor du club : DJ, enceintes, bar, VIP, pole dance, foule de PNJ
public/humans.js     personnages et animations (marche, danses, assis, DJ, barman, pole)
public/office.js     open space Gear Productions : salles vitrées, postes double écran, accueil, tableau
public/board.js      tableau blanc partagé (rendu et éditeur)
public/beat.js       détection du tempo pour caler les danses
public/pathfind.js   calcul du meilleur chemin (A*) pour le déplacement au clic
public/common.js     constantes de la salle et utilitaires partagés
public/style.css     styles (thème clair/sombre automatique)
.github/workflows/deploy.yml  déploiement automatique sur AlwaysData
```
