# BABI RESIDENCE

*Réservez. Séjournez. Profitez.*

Plateforme de réservation de résidences meublées à Abidjan, **ouverte aux entreprises de gestion** : chaque gestionnaire crée le compte de son entreprise, publie ses résidences sur le site commun et gère ses réservations et ses paiements depuis son propre espace. Site vitrine, réservation en ligne, paiement de l'acompte et du solde (PI-SPI, GeniusPay), recherche intelligente par IA, à l'écrit comme à la voix.

| | |
|---|---|
| **Site** | React 19, React Router 7, Webpack 5 — déployé sur **Vercel** |
| **API** | Node.js, Express 4, MongoDB (driver officiel) — déployée sur **Render** |
| **Base de données** | MongoDB **Atlas** |
| **Paiements** | **PI-SPI** (BCEAO) et **GeniusPay** (Wave, Orange Money, MTN, Moov, carte) |
| **Emails** | API **Brevo** (SMTP Gmail en local) |
| **IA** | Voyage AI `voyage-4-lite` + reconnaissance vocale du navigateur |
| **Qualité et sécurité** | ESLint, tests automatisés, CodeQL, OWASP Dependency-Check, OWASP ZAP, Dependabot, Vercel Analytics |

Mise en ligne : voir [DEPLOIEMENT.md](DEPLOIEMENT.md).

---

## Fonctionnalités

### Pour les voyageurs (utilisateurs de la plateforme, clients des partenaires)
- **Favoris** retrouvés sur tous les appareils une fois connecté à son compte (fusion avec ceux de l'appareil), toujours affichés avec les prix et disponibilités à jour. **Alerte de disponibilité** : sur la fiche, si les dates choisies sont prises, « Me prévenir » envoie un seul email dès qu'elles se libèrent (annulation, refus ; au plus 5 alertes par adresse). **Rappel la veille de l'arrivée** (à partir de 8 h) : adresse avec lien Google Maps, téléphone, WhatsApp et email du partenaire.
- **Accueil** : recherche par dates, nombre de personnes et quartier ; résidences disponibles mises en avant.
- **Catalogue** filtré par la disponibilité réelle sur les dates choisies.
- **Recherche intelligente** : « une villa avec jardin pour une famille de 6, moins de 90 000 FCFA ». Les critères chiffrés sont compris, les résidences classées par pertinence (français et anglais). **Recherche vocale** par le bouton micro.
- **Fiche résidence** : mosaïque de photos et visionneuse, équipements avec icônes, carte de réservation avec dates et total, « Vous aimerez aussi ».
- **Réservation en 3 étapes** (séjour, coordonnées, vérification) avec récapitulatif : total, acompte, « 0 FCFA à payer maintenant ».
- **Paiement de l'acompte** après confirmation par l'équipe, au choix :
  - **Mobile Money ou carte** via GeniusPay (page de paiement sécurisée) ;
  - **application bancaire** via PI-SPI (QR code ou demande de paiement).
- **Solde du séjour** : en ligne depuis « Mes réservations » (mêmes moyens) ou sur place à l'arrivée ; rappel par email 3 jours avant l'arrivée.
- **Service client : un compte sans inscription.** La première réservation crée le compte du voyageur en arrière-plan. Le bouton « Suivre ma réservation » de ses emails lui fait choisir un mot de passe (nouveau + confirmation) ; ensuite il se connecte avec email + mot de passe, et la session reste ouverte 30 jours sur l'appareil (voir *Service client* plus bas).
- **Réservation pour une autre personne** : connecté, le voyageur retrouve ses coordonnées pré-remplies ; la case « Je réserve pour une autre personne » ajoute le nom et le téléphone de la personne qui séjourne. La réservation reste dans son espace.
- **Mes réservations** : suivi, paiement, **demande d'annulation**, nettoyage de l'historique. Aucun formulaire de connexion pour le public : le client y arrive par sa session ou par les liens de ses emails ; session expirée, il ne saisit que son mot de passe.
- **Notation des séjours (avis vérifiés)** : après son départ, le voyageur note la résidence (1 à 5 étoiles, propreté, conformité à l'annonce, accueil, rapport qualité-prix, commentaire). La fiche affiche la vraie moyenne et les avis ; un email l'invite à noter le lendemain du départ.
- **Remboursement de l'acompte par paliers** (réglables) : 100 % dans les 5 jours suivant le paiement, puis 50 %, rien à moins de 3 jours de l'arrivée.
- **Favoris** enregistrés dans le navigateur.

### Pour les entreprises de gestion (`/admin`)
- **Inscription** sur `/admin/inscription` (lien « Vous gérez des résidences ? Publiez-les » en pied de page) : nom de l'entreprise, gestionnaire, email, mot de passe.
- **Vérification de l'email** : après l'inscription, un **code à 6 chiffres** est envoyé par email (valable 15 minutes, 5 essais, un renvoi par minute et 5 par heure, seule son empreinte est stockée). Sans ce code, pas d'accès à l'espace partenaire ni de validation possible par la plateforme ; une connexion avant vérification renvoie un nouveau code. Les comptes créés avant cette étape restent utilisables.
- **Équipe (plusieurs comptes par entreprise)** : page « Équipe ». Le **propriétaire** invite ses collaborateurs par email (lien valable 7 jours, à usage unique, seule son empreinte est stockée) ; l'invité choisit son mot de passe sur `/admin/invitation` et arrive directement dans l'espace de l'entreprise. Deux rôles : **propriétaire** (tout, y compris l'équipe et le compte de reversement) et **gestionnaire** (résidences, réservations, calendrier, clients, avis, visibilité). Une entreprise garde toujours au moins un propriétaire ; un membre retiré perd l'accès immédiatement. Les invitations en attente ne reçoivent pas les emails de l'entreprise.
- **Résumé de la semaine** par email chaque lundi matin : réservations reçues, demandes à traiter, taux d'occupation, avis (et avis sans réponse), affichages et visites des annonces, boosters en cours, arrivées des 7 prochains jours. Une fois par semaine, désactivable par compte (Paramètres → Emails).
- L'entreprise est **vérifiée par la plateforme** : en attendant, le gestionnaire prépare ses résidences, ses règles d'acompte et ses moyens de paiement ; rien n'est visible sur le site.
- Chaque entreprise ne voit **que ses données** : résidences, réservations, calendrier, statistiques, paramètres.
- **Clients** : les voyageurs qui ont réservé ses résidences (séjours, montant, dernier et prochain séjour, coordonnées), construits à partir de ses seules réservations.
- **Mot de passe oublié** : lien « Mot de passe oublié ? » sur la page de connexion, lien de réinitialisation envoyé par email (voir *Mot de passe oublié* plus bas).
- **Paiements encaissés par la plateforme** : la part de l'entreprise (montant moins la commission de 8 %) lui est reversée 24 h après l'arrivée du client, sur le compte qu'elle déclare dans *Revenus* (vérifié par la plateforme).
- Emails aux clients au nom de l'entreprise (les réponses lui parviennent) ; alertes à son adresse.
- Sur le site, chaque fiche indique « Proposé par … » et applique les règles d'acompte de l'entreprise.
- **Chaque résidence est vérifiée avant publication** (contre les fausses annonces) : photos de l'annonce téléversées, position GPS, justificatifs privés (pièce d'identité, droit d'exploiter le logement : titre, bail, mandat ou autorisation du propriétaire), photos prises sur place avec un code unique et géolocalisées. La plateforme vérifie, demande des compléments, refuse ou suspend. Changer l'adresse, les photos ou les justificatifs d'une résidence vérifiée la renvoie en vérification.

### Pour l'administrateur de la plateforme
Connexion avec les identifiants `ADMIN_USERNAME` / `ADMIN_PASSWORD`. Il **ne gère pas de résidences** : son espace ne contient que la plateforme.

| Page | Contenu |
|---|---|
| Vue d'ensemble | Entreprises à valider, résidences à vérifier, signalements, réservations, encaissements et sommes à reverser |
| Entreprises | Inscriptions : validation, refus, suspension (le gestionnaire est prévenu par email) |
| Utilisateurs | Voyageurs inscrits automatiquement à leur première réservation : compte avec ou sans mot de passe, réservations |
| Avis | Notes des voyageurs sur toutes les résidences ; masquage motivé d'un avis abusif |
| Vérifications | Dossiers des résidences (photos sur place, distance GPS, justificatifs, points à contrôler), décisions, signalements des visiteurs |
| Finances | Encaissements, commissions, sommes dues, reversements manuels avec preuve, registre comptable, rapprochement |
| Paramètres | Identité du site, coordonnées et réseaux sociaux du pied de page, email des alertes, moyens de paiement |

Les résidences de BABI RESIDENCE elle-même sont gérées par l'entreprise interne **BABI RESIDENCE Gestion** (sans commission), avec son propre compte responsable : à créer une fois depuis la vue d'ensemble (« Créer le compte et transférer »).

### Le back-office
Il n'est pas indexé par les moteurs de recherche ; on y accède par **`/admin`** ou par l'application **BABI Admin** installable (ordinateur et téléphone).

| Page | Contenu |
|---|---|
| Vue d'ensemble | Revenus du mois, taux d'occupation, éléments à traiter, acomptes encaissés, activité récente, revenus par mois, résidences les plus rentables |
| Réservations | Tableau filtrable, recherche, panneau de détail ; confirmer, refuser, traiter une annulation, relancer un remboursement, enregistrer un **solde reçu sur place** |
| Calendrier | Disponibilités de toutes les résidences jour par jour ; maintenance et durées de séjour |
| Résidences | Ajout, modification, suppression, maintenance en un clic |
| Statistiques | Chiffre d'affaires, cumul, occupation, panier moyen, classement ; **export Excel (CSV)** |
| Paramètres | Établissement, coordonnées et réseaux sociaux, règles d'acompte et de remboursement, email des alertes, **moyens de paiement** (clés et activation de PI-SPI et GeniusPay), mon compte (mot de passe) |
| Entreprises | *Plateforme uniquement* : inscriptions à valider, entreprises validées et suspendues |

Les statuts « Réservé » / « Occupé » des résidences se calculent automatiquement à partir des réservations confirmées.

### Sécurité et confidentialité
- Coordonnées des clients jamais exposées publiquement ; lecture d'une réservation réservée à l'admin.
- Jetons signés distincts pour le back-office (8 h) et les clients ; limitation des tentatives (connexion, inscription, accès client, paiement, réservation).
- Cloisonnement des entreprises : chaque requête du back-office est limitée aux données de l'entreprise du compte ; mots de passe hachés (scrypt) ; encaissement centralisé avec registre financier immuable (voir docs/finance).
- Paiements validés uniquement après relecture auprès du prestataire ; webhooks signés (HMAC) et horodatés.
- Validation stricte des entrées, taille des requêtes limitée, en-têtes de sécurité et politique de contenu (CSP) sur le site et l'API.
- Statistiques de visite sans le back-office ni les paramètres d'adresse (les liens « Mes réservations » contiennent une clé d'accès personnelle).
- Identifiants et clés uniquement dans les variables d'environnement.

### Pages légales et acceptation des conditions
- Trois pages publiques, liées depuis le pied de page : **Conditions générales** (`/conditions`, dont les conditions propres aux partenaires), **Politique de confidentialité** (`/confidentialite`, loi ivoirienne n° 2013-450) et **Mentions légales** (`/mentions-legales`).
- Les informations de l'éditeur (raison sociale, forme juridique, capital, RCCM, compte contribuable, siège, directeur de la publication, déclaration ARTCI, email « données personnelles ») se saisissent dans **Paramètres → Informations légales** (administrateur de la plateforme). Un champ vide n'est pas affiché ; les règles d'acompte affichées viennent des Paramètres.
- Case « J'accepte les conditions générales et la politique de confidentialité » obligatoire pour envoyer une demande de réservation et pour inscrire une entreprise ; l'API refuse sans elle. La version acceptée et la date sont enregistrées (`reservations.conditions`, `entreprises.conditions`).
- Changer les conditions : modifier `client/src/pages/Legal.js` et, si le changement est important, la date de version dans ce fichier **et** dans `backend/services/Conditions.js`.
- Les textes sont une base de travail : à faire relire par un juriste avant l'ouverture au public.

### Tarifs : saisons et longs séjours
- Dans **Calendrier**, en ouvrant une résidence : réduction en % dès 7 nuits et dès 28 nuits (la seconde remplace la première), et jusqu'à 12 saisons (prix par nuit sur une période, éventuellement « chaque année », y compris à cheval sur le 31 décembre).
- Le prix d'un séjour est calculé par l'API (`backend/services/Tarifs.js`, `GET /api/residences/:id/devis`) : la fiche résidence et la page de réservation affichent ce devis, la réservation enregistre le même montant et son détail (`reservations.tarification`).
- Liens « Courte durée », « Longue durée », « Résidences de standing » du pied de page : `/residences?sejour=court|long|standing` (standing = le quart le plus cher du catalogue).

### Livret d'accueil
- Dans **Calendrier**, en ouvrant une résidence : « Livret d'accueil » (adresse précise, itinéraire, arrivée et clés, départ, Wi-Fi, règles de la maison, contacts utiles, bon à savoir).
- Remis au voyageur d'un séjour **confirmé** dans « Mes réservations », de 2 jours avant l'arrivée au lendemain du départ, et mis en avant dans l'email de la veille. Jamais affiché sur la fiche publique (collection `livrets`, `backend/services/LivretService.js`).

### Carte des résidences
- Page Résidences : choix **Liste / Carte** (`?vue=carte`), carte Leaflet sur fond OpenStreetMap, repères au prix, fiche en fenêtre ; suit les filtres et la recherche.
- Positions toujours approximatives (`GET /api/residences/carte`) : GPS vérifié décalé de 150 à 300 m, sinon centre du quartier trouvé avec OpenStreetMap (Nominatim, mis en cache dans `geocodage`). L'adresse exacte n'est donnée que dans le livret d'accueil.

### what3words (localisation précise des résidences)
- Vérification d'une résidence (étape « Localisation exacte ») : le partenaire peut saisir l'adresse **what3words** du logement (`///trois.mots.ici`, carré de 3 m) ; le serveur la convertit en position GPS avec l'API what3words, refuse un lieu hors de Côte d'Ivoire, et l'équipe de vérification dispose d'un lien direct. Quand des coordonnées sont saisies, les trois mots correspondants sont ajoutés.
- Livret d'accueil : champ what3words (sinon celui de la vérification) avec un bouton « Ouvrir dans what3words » pour le voyageur et son chauffeur.
- Variable `W3W_API_KEY` (clé créée sur developer.what3words.com) à ajouter sur Render. Sans clé, la saisie par trois mots est masquée et tout le reste fonctionne. La carte publique n'utilise jamais what3words (positions volontairement approximatives).

### Codes promo
- Espace partenaire → **Codes promo** : réduction en % ou en FCFA, période de validité (jour de la réservation), nombre d'utilisations, séjour minimum, résidences concernées ; désactivation, suppression.
- Le voyageur saisit le code dans le récapitulatif de la réservation ; le devis (`/devis?code=`) et la réservation appliquent la réduction après celle des longs séjours. Elle est retirée du prix total : acompte, solde, commission et facture en tiennent compte (la commission est calculée sur le prix réduit).
- Une réservation envoyée compte une utilisation (même refusée ou annulée ensuite). Collection `codes_promo`, `backend/services/PromoService.js`.
- **La réduction est payée par celui qui donne le code.** Administration de la plateforme → **Codes promo** : codes de BABI RESIDENCE, valables pour toutes les résidences. Le voyageur paie le prix réduit, mais le partenaire reçoit le prix normal moins la commission (calculée sur le prix normal) : BABI ajoute la réduction à sa place, au prorata de chaque paiement (compte `PROMOTIONS_BABI` du registre, total dans Finances). Un même code ne peut pas être à la fois celui de la plateforme et celui d'un partenaire.

### Version anglaise du site
- Bouton **FR / EN** dans l'en-tête ; le choix est gardé sur l'appareil, et la langue du navigateur décide à la première visite. Tout le parcours du voyageur est traduit (accueil, recherche, fiche, réservation, paiement, « Mes réservations », messages, facture).
- Traductions dans `client/src/i18n/en/*.js` : la clé est le texte français exact (`t('Nos résidences')`), un texte non traduit s'affiche en français. Dates et montants au format de la langue.
- La réservation enregistre la langue (`reservations.langue`) : les emails au voyageur partent dans sa langue (`backend/services/Langue.js`, `backend/services/i18n/en.js`). Les emails aux partenaires, l'espace partenaire et les pages légales (texte qui fait foi) restent en français ; les contenus saisis par les partenaires (noms, descriptions) ne sont pas traduits.

### Notifications sur le téléphone du partenaire
- Paramètres → **Notifications** → « Activer les notifications » : nouvelle demande de réservation, message d'un voyageur, acompte reçu, demande d'annulation, sur chaque appareil activé (en plus des emails). Toucher la notification ouvre la bonne page.
- Web Push (`web-push`, `backend/services/PushService.js`, service worker `client/public/admin/sw.js`). Clés VAPID : `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` (et `VAPID_SUBJECT`, ex. `mailto:contact@…`) si définies, sinon générées une fois et gardées en base.
- iPhone : l'application doit être installée sur l'écran d'accueil (iOS 16.4 ou plus récent). Abonnements expirés supprimés automatiquement.

### Facture et reçu de séjour
- Dès le premier paiement (acompte), le voyageur ouvre son document depuis « Mes réservations » et le partenaire depuis la réservation (« Facture / reçu ») ; bouton « Imprimer ou enregistrer en PDF ».
- Émis par l'entreprise qui propose la résidence : **Facture** si elle a renseigné sa raison sociale et son n° de compte contribuable (Paramètres → Informations légales, ouvert aux partenaires), sinon **Reçu de paiement**.
- Numéro chronologique par entreprise et par année (`BR-AAAA-00001`), attribué à la première émission puis figé ; le voyageur peut d'abord indiquer l'entreprise à facturer (mission, ONG…).
- Détail : nuits par tarif, réduction, paiements (acompte, solde, moyen, référence), remboursements, reste à régler, statut (acquittée, partiellement réglée, séjour annulé). `backend/services/FactureService.js`.

### Synchronisation des calendriers (Airbnb, Booking…)
- Dans **Calendrier**, en ouvrant une résidence : « Synchroniser avec Airbnb, Booking… ».
- **Export** : un lien secret `…/api/calendrier/<jeton>.ics` par résidence, à coller dans Airbnb ou Booking ; leurs calendriers bloquent alors les séjours BABI (confirmés et demandes en cours). Aucune donnée personnelle dans le fichier. Le lien peut être remplacé (l'ancien cesse de fonctionner).
- **Import** : jusqu'à 5 liens iCal par résidence ; les nuits réservées ailleurs deviennent indisponibles sur BABI (réservation refusée, résidence absente de la recherche par dates) et apparaissent hachurées dans le calendrier. Relus chaque heure, ou à la demande ; une double réservation déjà existante est signalée.
- Sécurité : liens https uniquement, adresses internes refusées (y compris après redirection), 10 s et 2 Mo au maximum.
- Collections `calendriers_externes`, `indisponibilites`, `calendrier_exports`.

### Messagerie voyageur ↔ partenaire
- Une conversation par réservation, de la demande jusqu'à 30 jours après le départ. Le voyageur écrit depuis « Mes réservations » (« Écrire au partenaire »), le partenaire depuis **Messages** dans son espace (ou le bouton « Message » d'une réservation).
- Pastilles de messages non lus (menu du partenaire, carte de la réservation du voyageur), accusé de lecture, rafraîchissement automatique.
- L'autre partie est prévenue par email, au plus une fois toutes les 15 minutes par conversation (email du client ; email des alertes de l'entreprise).
- Rappel permanent « ne payez jamais en dehors du site » ; un message qui contient un numéro, un email ou un moyen de paiement (Wave, Orange Money, virement…) est signalé au voyageur (il n'est pas bloqué).
- Texte de 2 000 caractères au maximum, 30 messages par 15 minutes ; collections `messages` et `conversations`.

### Référencement
- `/sitemap.xml` et `/robots.txt` sont générés par l'API (`backend/routes/seo.js`, adresse du site tirée de `FRONTEND_URL`) et relayés par Vercel (`client/vercel.json`). Déclarer `https://<site>/sitemap.xml` dans Google Search Console.
- Liens partagés sur WhatsApp, Facebook, X, LinkedIn, Telegram… : Vercel envoie à leurs robots une page d'aperçu (titre, prix, description, photo de la résidence). Accueil : balises Open Graph dans `index.html` (adresse fournie par Vercel au build, ou `SITE_URL`).
- Chaque page a son titre, sa description et son adresse canonique ; les fiches résidences portent les données structurées schema.org (`Accommodation` : prix, équipements, note des avis). Réservation, favoris et espace client ne sont pas indexés.

### Surveillance des erreurs
- Toute réponse 5xx de l'API, et toute erreur non gérée du serveur, est enregistrée dans la collection `incidents` (route, message, nombre, première et dernière fois) et envoyée par email à la plateforme.
- Même erreur : un seul email par heure (les répétitions sont comptées) ; 20 emails par jour au maximum.
- Destinataire : variable `ALERTES_EMAIL`, sinon l'email des alertes de la plateforme (Paramètres → Emails).
- Emails, numéros de téléphone, jetons et identifiants MongoDB sont masqués dans les messages enregistrés.
- Les erreurs des 7 derniers jours apparaissent dans la page **Plateforme** du super admin.
- `GET /health` interroge aussi la base : 503 si elle ne répond pas. À brancher sur un service de surveillance gratuit (ex. UptimeRobot, vérification toutes les 5 min) pour être prévenu si le site tombe ; cela garde aussi le serveur Render éveillé.

### Sauvegardes
- Chaque nuit (2 h 30), la tâche GitHub **Sauvegarde de la base** (`.github/workflows/sauvegarde.yml`) copie toute la base, photos et justificatifs compris, dans un fichier **chiffré** (AES-256-GCM) conservé 30 jours dans l'onglet *Actions* du dépôt. Le dépôt étant public, le fichier est illisible sans la phrase secrète.
- À configurer une fois dans GitHub → *Settings → Secrets and variables → Actions* : `MONGODB_URI`, `SAUVEGARDE_CLE` (phrase secrète de 20 caractères minimum, **à garder aussi dans un gestionnaire de mots de passe** : sans elle, aucune restauration possible) et, si besoin, `MONGODB_DB`. MongoDB Atlas doit accepter les connexions depuis GitHub (*Network Access*). Sans ces secrets, la tâche ne fait rien et l'indique.
- Sauvegarde à la main : `cd backend && SAUVEGARDE_CLE=… node scripts/sauvegarde.js --sortie sauvegardes`.
- Restauration : télécharger l'artefact, puis `node scripts/restaurer.js <fichier> --base sankofart_restauration` (lecture seule), ajouter `--appliquer` pour écrire dans cette base vide, vérifier, puis seulement ensuite basculer `MONGODB_DB` ou restaurer en production avec `--ecraser`.

### Service client (comptes des utilisateurs)

> **Vocabulaire.** Les **clients** de BABI RESIDENCE sont les **partenaires** (entreprises qui publient leurs résidences). Les voyageurs qui réservent sont des **utilisateurs** de la plateforme, et les **clients des partenaires**. « Service client » est le nom du module qui gère leurs comptes.

```
Visiteur          Site                                   API                                       MongoDB
────────          ────                                   ───                                       ───────
navigue      ──►  pages publiques (aucune connexion)
réserve      ──►  /reservation                     ──►   POST /api/reservations             ──►   clients : compte créé
                                                         compte connecté ? il réserve               « sans_mot_de_passe »
                                                         sinon coordonnées saisies                 reservations : clientId,
                                                         ◄── accès à cette seule réservation         voyageur (si autrui)
email        ◄──  « Suivre ma réservation »              lien ?mdp=… (jeton signé, 7 jours)
clique       ──►  /mes-reservations?mdp=…          ──►   POST /api/client/mot-de-passe      ──►   statut « actif »,
                  nouveau + confirmation                 ◄── session 30 jours                       motDePasseLe = maintenant
revient      ──►  /mes-reservations                ──►   POST /api/client/connexion
                  ou /reservation (pré-rempli)           GET  /api/client/moi
```

| Fichier | Rôle |
|---|---|
| `backend/services/ClientService.js` | Comptes : création en arrière-plan, liens, mot de passe, connexion, liste pour la plateforme |
| `backend/routes/client.js` | `/connexion`, `/mot-de-passe`, `/mot-de-passe/lien`, `/moi`, réservations du client |
| `backend/routes/reservations.js` | Réservation par le compte connecté ou création du compte ; voyageur différent |
| `backend/middleware/requireClient.js` | Session de compte (fermée si le mot de passe change) ou accès à une réservation |
| `client/src/pages/MesReservations.js` | Aucun formulaire pour le public : réservations si session ; choix du mot de passe (lien `?mdp=`) ; mot de passe seul si l'email est connu (appareil ou lien `#email=`) ; sinon invitation à découvrir les résidences |
| `client/src/pages/Reservation.js` | Pré-remplissage si connecté, « Je réserve pour une autre personne » |
| `client/src/pages/AdminClientsPage.js` | Partenaire : ses **clients** (voyageurs ayant réservé ses résidences) ; `GET /api/admin/clients`, refusé à la plateforme |
| `client/src/pages/AdminUtilisateursPage.js` | Super admin : liste des **utilisateurs** (les voyageurs ; clients des partenaires), statut du compte, nombre de réservations |

Règles :
1. **Le mot de passe ne se choisit que depuis un lien reçu par email** : connaître l'email de quelqu'un ne suffit pas pour s'approprier son compte.
2. **Un lien ne sert plus dès que le mot de passe a changé** : le jeton porte sa date de création, rien n'est stocké.
3. **Aucun pré-remplissage à partir d'un email** : seulement pour le compte connecté sur l'appareil.
4. **Réserver avec l'email d'un compte ne connecte personne** : la réservation est rattachée au compte, dont les coordonnées ne changent pas ; la personne n'accède qu'à cette réservation.
5. **Même réponse que le compte existe ou non** pour les demandes de lien ; tentatives limitées (10 par 15 minutes).
6. **Changer de mot de passe ferme les sessions ouvertes avant.**
7. **Rien de visible pour le public** : « Mes réservations » n'apparaît dans le menu et le pied de page que sur l'appareil d'un client qui a une session (après une réservation, une connexion ou le lien d'un email). La page reste accessible par ces liens.

### Service de notation (avis des voyageurs)

```
Séjour terminé ──► email « Comment s'est passé votre séjour ? » (tâche horaire, une fois, jusqu'à 7 jours après le départ)
               ──► Mes réservations : « Noter mon séjour » ──► POST /api/client/reservations/:id/avis ──► collection avis
Fiche résidence ◄── GET /api/residences/:id/avis (moyenne, critères, avis visibles, réponses)
Partenaire     ──► Avis : réponse publique      PUT /api/admin/avis/:id/reponse
Super admin    ──► Avis : masquer (motif)       PUT /api/admin/avis/:id/masquage
```

| Règle | Détail |
|---|---|
| Avis vérifiés | Seule une réservation **confirmée**, au **séjour terminé**, peut être notée, par la personne qui y a accès (compte ou référence) |
| Une fois | Un avis par réservation (index unique), non modifiable |
| Délai | Jusqu'à 90 jours après le départ |
| Contenu | Note globale et 4 critères de 1 à 5 ; commentaire facultatif (1000 caractères) |
| Confidentialité | Affiché sous « Prénom I. » ; jamais l'email ni le nom complet |
| Moyenne | Calculée sur les avis visibles ; une résidence sans avis n'affiche pas de note |
| Modération | Le partenaire répond (réponse publique, modifiable) ; le super admin masque un avis abusif avec un motif, l'avis reste en base |

Fichiers : `backend/services/AvisService.js`, `client/src/components/Avis.js`, `client/src/pages/AdminAvisPage.js`.

**Comparateur : les partenaires les mieux notés d'abord.**
- **Note d'un partenaire** = moyenne des avis visibles sur toutes ses résidences (`AvisService.parEntreprise`).
- **Score de recommandation** d'une résidence = 60 % sa note + 40 % la note de son partenaire, chacune en *moyenne bayésienne* : `(3 × 4 + n × moyenne) / (3 + n)`. Avec peu d'avis, le score reste proche de 4 (neutre) : un seul 5/5 ne dépasse pas 40 avis à 4,7, et une résidence sans avis n'est ni pénalisée ni favorisée.
- Le **catalogue** (`GET /api/residences`) est trié par ce score ; l'accueil met en avant les résidences disponibles dans cet ordre.
- **« Partenaire recommandé »** (badge sur les cartes et la fiche) : au moins 5 avis et 4,5 de moyenne.
- **Plateforme** : la page *Avis* classe les partenaires en cartes (rang, moyenne, nombre d'avis et de résidences notées, critères) ; *Entreprises* affiche la note de chacun.
- **Booster de visibilité** (parcours inspiré du « Booster la publication » de Facebook) : le partenaire crée une campagne en étapes : **résidence** → **objectif** (plus de visites de la fiche, ou plus de réservations) → **audience** (tout le site, ou seulement les voyageurs qui cherchent dans le quartier / la ville de la résidence) → **budget par jour** (bornes réglées par la plateforme, par pas de 500 FCFA) et **durée** (3, 7, 14 ou 30 jours), avec une **estimation des affichages et des visites** → récapitulatif et **aperçu de l'annonce** → paiement (**GeniusPay** : Mobile Money ou carte, activation automatique et écriture `FONDS_PRESTATAIRE` → `REVENU_VISIBILITE` ; ou virement / espèces activé par le super admin). Bonus de classement de **+0,3 à +0,8** selon le budget (refusé sous une note pondérée de 3), mention **« Sponsorisé »** là où le booster s'applique. **Résultats** par booster : affichages (comptés quand une annonce est visible à l'écran), visites de la fiche, taux de clic, réservations et coût par résultat ; **« Prolonger »** enchaîne un nouveau booster à la fin du précédent (statut « Programmé » jusqu'à son début). **Emails automatiques** aux comptes actifs de l'entreprise : **reçu** à l'activation (aussi imprimable depuis la page Visibilité, bouton « Reçu »), **rappel 2 jours avant la fin** (1 jour pour un booster de 3 jours) avec les résultats et un lien « Prolonger », sauf si une prolongation est déjà programmée, puis **bilan** à la fin de la campagne ; chaque email part une seule fois, et un envoi en échec est réessayé l'heure suivante. `backend/services/BoosterService.js`, `client/src/utils/booster.js`, `client/src/utils/statistiques.js`.

### Mot de passe oublié (partenaires)

```
Partenaire             Site (React)                       API (Express)                               MongoDB
──────────             ────────────                       ─────────────                               ───────
« Mot de passe   ──►  /admin/mot-de-passe          ──►  POST /api/entreprises/mot-de-passe/oubli  ──►  utilisateurs.reinitialisation
  oublié ? »          (saisie de l'email)               jeton aléatoire 32 octets                      { empreinte SHA-256, expireLe +1 h }
                                                         réponse identique, compte connu ou non
                                                                │
Email reçu  ◄──────────────────────────────────────────  EmailService.sendReinitialisationMotDePasse
(lien ?jeton=…)

Clique le lien   ──►  /admin/mot-de-passe?jeton=…  ──►  POST /api/entreprises/                  ──►  en une seule opération :
                      (nouveau mot de passe)            mot-de-passe/reinitialisation                 nouveau mot de passe (scrypt),
                                                                                                      sessionsInvalideesLe = maintenant,
                                                                                                      jeton supprimé

Ancienne session ──►  page du back-office      ──►  requireAdmin : iat du jeton < sessionsInvalideesLe → 401
```

| Couche | Fichier | Rôle |
|---|---|---|
| Page | `client/src/pages/AdminMotDePasse.js` | Sans jeton : demande de l'email ; avec `?jeton=` : choix du nouveau mot de passe |
| Page | `client/src/pages/AdminLogin.js` | Lien « Mot de passe oublié ? » |
| Routes | `backend/routes/entreprises.js` | `/mot-de-passe/oubli` et `/mot-de-passe/reinitialisation` (publiques, 5 demandes / 15 min) |
| Logique | `backend/services/EntrepriseService.js` | `demanderReinitialisation()` et `reinitialiserMotDePasse()` |
| Email | `backend/services/EmailService.js` | `sendReinitialisationMotDePasse()` au nom de BABI RESIDENCE |
| Sessions | `backend/services/AuthService.js`, `backend/middleware/requireAdmin.js` | Date de création (`iat`) dans le jeton ; sessions ouvertes avant la réinitialisation refusées |

Protections :
1. **Aucun compte révélé** : même réponse que l'email existe ou non.
2. **Jeton jamais stocké en clair** : seule son empreinte SHA-256 est en base ; une fuite de la base est inutile.
3. **Valable 1 heure.**
4. **Usage unique** : le jeton est supprimé dans la même opération que le changement de mot de passe.
5. **Sessions fermées** : les sessions ouvertes avant la réinitialisation ne valent plus rien (un voleur d'accès est déconnecté).
6. **Demandes limitées** : 5 par 15 minutes et par visiteur (pas d'envoi d'emails en masse ni d'essais de jetons).

Le super-administrateur n'est pas concerné : son mot de passe est la variable `ADMIN_PASSWORD` sur Render.

---

## Structure

```text
RESIDENCE/
├── .github/
│   ├── workflows/
│   │   ├── ci.yml                    # Lint, tests de l'API + compilation du site
│   │   ├── codeql-analysis.yml       # Analyse du code (SAST)
│   │   ├── dependency-check.yml      # OWASP Dependency-Check (failles des dépendances)
│   │   └── zap-baseline.yml          # OWASP ZAP, analyse passive hebdomadaire de la production
│   ├── dependabot.yml                # Mises à jour automatiques des dépendances
│   └── dependency-check-suppressions.xml
├── .zap/rules.tsv                    # Faux positifs acceptés par ZAP
├── render.yaml                       # Configuration Render (API)
├── DEPLOIEMENT.md                    # Mise en ligne Render + Vercel
├── backend/                          # API Express → backend/README.md
└── client/                           # Site React → client/README.md
```

---

### Données : tout vient de la base

Aucune résidence, photo, note ou coordonnée n'est écrite dans le code : les résidences et leurs photos (GridFS, servies par `/api/photos/:id`) sont ajoutées par les partenaires, les notes viennent des avis vérifiés, et le nom, le slogan, le téléphone, l'email et l'adresse se règlent dans **Paramètres** (un champ vide n'est pas affiché). Le catalogue d'exemple (`backend/tests/fixtures/residences.js`) ne sert qu'aux tests. Les anciennes photos servies comme fichiers du site se migrent en base avec `node scripts/migrer-photos-statiques.js --api https://<api> [--appliquer]` (à blanc sans `--appliquer`).

## Lancer le projet en local

Prérequis : **Node.js 24 (version 24.24.0 ou plus récente, correctifs de sécurité de décembre 2026)**, un cluster MongoDB Atlas (gratuit) et votre IP autorisée dans *Atlas → Network Access*.

**1. API** (terminal 1)
```bash
cd backend
npm install
cp .env.example .env      # puis remplir les valeurs (voir backend/README.md)
npm run dev               # http://localhost:5001
```
Au premier démarrage, les 10 résidences du catalogue sont insérées dans la base. Pour tester les paiements sans prestataire : `PAIEMENT_MODE=simulation`.

**2. Site** (terminal 2)
```bash
cd client
npm install
cp .env.example .env      # REACT_APP_API_URL=http://localhost:5001/api
npm start                 # http://localhost:3001
```

**3. Tests**
```bash
cd backend && npm test    # MongoDB en mémoire, aucun appel aux prestataires
```

**4. Lint (ESLint)**
```bash
cd backend && npm run lint     # ou npm run lint:fix pour corriger ce qui peut l'être automatiquement
cd client  && npm run lint
```
Règles dans `backend/eslint.config.js` et `client/eslint.config.js` (règles recommandées d'ESLint, React et hooks React). Une erreur bloque la CI ; un avertissement non.

> **macOS et iCloud** : si le projet est dans `Documents` synchronisé avec iCloud, iCloud peut vider des fichiers de `node_modules` et bloquer Node. Supprimez `node_modules` puis relancez `npm install`.

---

## Contribuer

1. Partir de `main` à jour : `git checkout main && git pull`, puis créer une branche.
2. Ouvrir une PR vers `main` : le lint, les tests, la compilation, CodeQL et Dependency-Check s'exécutent.
3. **Ne fusionner que si toutes les vérifications sont au vert.** Une croix rouge sur « Backend - lint et tests » ou « Frontend - lint et build » signifie que le site ne fonctionnera plus.
4. PR de Dependabot : fusionner les mises à jour mineures au vert ; les versions majeures d'Express et de Babel sont ignorées (migrations à planifier).

---

## Documentation

- [DEPLOIEMENT.md](DEPLOIEMENT.md) — mise en ligne, prestataires de paiement, sécurité continue, dépannage
- [backend/README.md](backend/README.md) — variables d'environnement, routes de l'API, fonctionnement des paiements
- [client/README.md](client/README.md) — pages, charte graphique, fichiers clés
- [docs/finance/](docs/finance/README.md) — module financier : encaissement, commission, reversements, registre
- [.github/SECURITY.md](.github/SECURITY.md) — signaler une faille de sécurité

---

Développé par David YAO.
