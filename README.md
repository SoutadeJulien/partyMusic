# partyMusic

Diffusez la musique de votre PC à vos collègues sur le réseau local. Chacun se déplace dans une boîte de nuit en 3D : plus on s'approche du DJ et de sa ceinture d'enceintes au centre, plus le son est fort. Le son est aussi spatialisé gauche/droite.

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

**Chat vocal de proximité** : chacun peut activer son micro (coupé par défaut). On entend les autres d'autant plus fort qu'on est près d'eux, à gauche ou à droite selon leur position. L'anneau de la personne qui parle devient vert.

**Déplacement au clic** : le personnage calcule le meilleur chemin (contourne les murs et les meubles, passe par les portes pour changer de salle) et s'arrête de lui-même si un obstacle l'empêche d'avancer.

Quand la musique s'arrête, plus personne ne danse et les platines du DJ s'arrêtent. Ton personnage ne danse que là où il entend la musique.

L'hôte est dans la salle lui aussi.

- **Zéro service tiers, zéro dépendance npm** : uniquement Node.js et le navigateur. La 3D utilise [Three.js](https://threejs.org) 0.170.0 (licence MIT), copié dans `public/vendor/three/` et servi par votre serveur : aucun CDN.
- **Hébergé chez vous** : votre PC sert la page et envoie l'audio.

## Lancer

Prérequis : Node.js 20+ et `openssl` (fourni avec Git pour Windows) pour générer le certificat au premier lancement.

```powershell
node server.js
```

La console affiche :
- l'adresse de la **page hôte** : `https://localhost:8443/host` (accessible uniquement depuis votre PC) ;
- les **adresses à donner aux collègues** (`https://<votre-ip>:8443/`) ;
- le **code d'accès** (nouveau à chaque lancement) ;
- l'**empreinte SHA-256 du certificat**.

Options (variables d'environnement) :

```powershell
$env:PORT = "9443"; $env:PARTY_CODE = "MONCODE1"; node server.js
```

Au premier lancement, Windows demande d'autoriser Node.js sur le pare-feu : cochez **réseau privé** uniquement.

## Diffuser (hôte)

Ouvrez `https://localhost:8443/host` dans **Chrome ou Edge**. La page affiche la salle (vous y êtes, en vert pour les autres) et les réglages à droite.

Sources possibles :

| Source | Comment | Ce que vous entendez |
|---|---|---|
| **Spotify Desktop** (ou toute appli) | *Capturer Spotify / son du PC* → *Écran entier* → cocher *Partager aussi l'audio du système* | Le son directement, **sans effet de distance** |
| **Onglet** (Spotify web, YouTube…) | *Capturer…* → onglet *Onglet Chrome* → cocher *Partager l'audio de l'onglet* | Avec effet de distance |
| **Fichiers locaux** | *Fichiers…* | Avec effet de distance |

Pourquoi pas d'effet de distance pour Spotify Desktop ? Windows ne laisse pas un navigateur capturer une seule application : on capture tout le son du système, qui sort déjà de vos haut-parleurs. Le rejouer avec l'effet de distance le doublerait et créerait un écho en boucle. Conséquence aussi : **les notifications, Teams, etc. sont diffusés** pendant la capture. Le lecteur web Spotify dans un onglet évite ces deux problèmes.

Gardez cet onglet ouvert : c'est lui qui envoie la musique.

## Écouter (collègues)

1. Ouvrir l'adresse donnée par l'hôte.
2. Le navigateur affiche un avertissement de certificat (il est auto-signé) : *Paramètres avancés → Continuer*. Pour vérifier qu'il s'agit bien du vôtre, comparez l'empreinte SHA-256 (cadenas → certificat) avec celle affichée par la console.
3. Saisir son prénom et le code d'accès.
4. Se déplacer avec les **flèches**, **ZQSD** (AZERTY) / **WASD** (QWERTY), ou en **cliquant** sur le sol. La **molette** rapproche ou éloigne la caméra, le **clic droit maintenu** la fait tourner autour de soi, et la **touche C** la remet par défaut. Les déplacements au clavier suivent l'orientation de la caméra.
5. Choisir sa danse dans la barre « Ma danse » ou avec les **touches 1 à 8**, et son intensité (Doucement, Normal, À fond). On danse dès qu'on s'arrête de marcher.
6. Changer les lumières avec la barre en bas à droite : le changement s'applique chez tout le monde, avec le nom de la personne qui l'a fait.
7. Parler : bouton **Micro** en haut à droite ou **touche M**. Le navigateur demande l'autorisation la première fois. Un **casque** est conseillé, sinon les autres risquent d'entendre la musique et leur propre voix en écho.
8. Écrire au tableau : aller devant le tableau du hall de l'open space, puis **touche E** ou clic sur le tableau. Échap pour fermer.
9. S'installer à un poste : s'approcher d'une chaise dans une salle, puis **touche E**. Touche E ou flèches pour se lever.

## Sécurité

Ce que le serveur expose, et rien d'autre :

| Élément | Protection |
|---|---|
| Fichiers servis | Liste blanche de 15 fichiers dans `public/`, plus les `.js` de `public/vendor/` présents au démarrage. Aucune navigation possible dans le disque. |
| Page et API hôte (`/host`, `/api/host/*`) | Répondent **uniquement aux connexions venant du PC lui-même** (127.0.0.1). Personne d'autre ne peut diffuser ni lire le code. |
| Accès auditeurs | Code d'accès obligatoire, comparé en temps constant ; blocage 5 min après 5 échecs par IP ; 50 auditeurs max. |
| Session | Cookie aléatoire 256 bits, `HttpOnly`, `Secure`, `SameSite=Strict`, expire en 12 h. |
| Transport | HTTPS (TLS 1.2+). L'audio passe en WebRTC, toujours chiffré (DTLS-SRTP), directement de votre navigateur à ceux des collègues. |
| Navigateur | CSP stricte (aucun script externe ni inline), anti-iframe, anti-CSRF (vérification de l'`Origin`). |
| Messages relayés | Validés champ par champ ; un auditeur ne peut qu'envoyer une réponse WebRTC, des candidats réseau, sa position, sa danse (style pris dans une liste fixe, intensité 0 à 2) un réglage de lumière (effet pris dans une liste fixe, couleur `#rrggbb`, 1 changement max toutes les 300 ms), des éléments de tableau (couleurs, tailles et coordonnées contrôlées, texte de 120 caractères max, tableau plafonné) des messages WebRTC « voix » adressés à un participant présent, et un numéro de poste (un poste ne peut être pris que par une personne à la fois). |
| Micro | Coupé par défaut, demandé seulement au clic sur « Micro ». La voix va directement d'un navigateur à l'autre (chiffrée), jamais par le serveur. La page n'a accès à aucun autre périphérique (caméra, position…). |

Les collègues n'ont donc accès qu'au flux audio et aux positions/prénoms des autres personnes présentes dans la salle. Votre navigateur hôte n'accepte aucun flux entrant : les connexions WebRTC sont en émission seule.

Le certificat est régénéré si vous supprimez le dossier `certs/` (utile si votre IP change).

## Dépannage

- **On n'entend pas un collègue** : il doit avoir activé son micro et être assez près (au-delà de 12 m, on ne l'entend plus).
- **Écho de la musique dans les voix** : mettre un casque. Côté hôte, préférer la capture d'un **onglet** à celle du son système, sinon les voix repartent dans la musique.
- **Salle noire ou message « WebGL désactivé »** : activer l'accélération matérielle du navigateur (Paramètres → Système). Le son fonctionne quand même.

- **Pas de son chez un collègue** : vérifier qu'il a cliqué sur *Entrer dans la salle* (le navigateur exige un clic pour jouer du son) et qu'il est proche de l'enceinte.
- **Connexion bloquée sur « connexion… »** : le pare-feu Windows bloque probablement WebRTC. Autorisez Chrome/Edge et Node.js sur les réseaux privés. Certains réseaux d'entreprise isolent les postes entre eux (« client isolation ») : dans ce cas aucune solution locale ne fonctionnera.
- **Capture sans son** : la case *Partager l'audio* n'était pas cochée dans la fenêtre de partage.

## Structure

```
server.js          serveur HTTPS + signalisation (Node.js, sans dépendance)
public/index.html  salle 2D pour les auditeurs
public/app.js      connexion, volume selon la distance, réception WebRTC
public/host.html   page de diffusion
public/host.js     capture / playlist, mixage, envoi WebRTC à chaque auditeur
public/room.js     moteur 3D partagé : déplacements, collisions, caméra, lumières, joueurs
public/club.js     décor du club : DJ, enceintes, bar, VIP, pole dance, foule de PNJ
public/humans.js   personnages et animations (marche, danses, assis, DJ, barman, pole)
public/office.js   open space Gear Productions : salles vitrées, postes double écran, accueil, tableau
public/board.js    tableau blanc partagé (rendu et éditeur)
public/voice.js    chat vocal de proximité (WebRTC entre participants)
public/beat.js     détection du tempo pour caler les danses
public/pathfind.js calcul du meilleur chemin (A*) pour le déplacement au clic
public/vendor/     Three.js 0.170.0 (build + bloom + environnement), intégrité vérifiée
public/common.js   constantes de la salle et utilitaires partagés
public/style.css   styles (thème clair/sombre automatique)
```
