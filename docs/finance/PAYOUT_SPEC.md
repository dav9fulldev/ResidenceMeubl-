# Reversements

## Sommes dues
Créées à chaque paiement confirmé (une par réservation, cumulée). Versables **24 h après l'arrivée prévue** (14 h + 24 h), sauf annulation en cours, entreprise suspendue ou litige.

## Coordonnées de versement
Saisies par l'entreprise (*Revenus*) : Mobile Money, virement ou PI-SPI, au nom de l'entreprise ou de son gérant. Toute modification les repasse **à vérifier** et alerte la plateforme. Aucun reversement sans coordonnées vérifiées.

## Étapes
| Étape | Qui | Effet |
|---|---|---|
| Préparer | plateforme | montant ≤ versable ; répartition : d'abord les commissions à déduire, puis les sommes les plus anciennes ; un seul reversement en cours par entreprise |
| Approuver | plateforme | |
| Exécuter | plateforme, après le virement hors du site | référence obligatoire, source des fonds ; sommes dues revérifiées ; écriture `REVERSEMENT_PROPRIETAIRE` |
| Joindre la preuve | plateforme | PDF ou image |
| Confirmer | plateforme | preuve obligatoire ; au-delà de `FINANCE_SEUIL_DOUBLE_VALIDATION`, une autre personne que l'exécutant |
| Rejeter / annuler | plateforme | avant exécution |
| Échec | plateforme | contre-passation, sommes de nouveau dues |

## Envoi par PI-SPI (décision 11)
Activé par `PISPI_REVERSEMENTS=actif`, en plus des clés PI-SPI. Le virement manuel reste possible tant qu'aucun envoi PI-SPI n'est en cours.

| Étape | Qui | Effet |
|---|---|---|
| Envoyer par PI-SPI | plateforme, reversement approuvé | `POST /paiements-envoyes` avec `confirmation: true` : PI-SPI vérifie le compte et renvoie le **nom du titulaire**, sans envoyer d'argent (valable 24 h) |
| Envoyer le montant | plateforme, après lecture du nom | `PUT …/confirmations` ; écriture `REVERSEMENT_PROPRIETAIRE` (source `pispi`) dès l'envoi accepté ; au-delà de `FINANCE_SEUIL_DOUBLE_VALIDATION`, une autre personne que l'approbateur |
| Abandonner | plateforme | rien n'est envoyé ; nouvel essai ou virement manuel possible |
| Confirmé | automatique | statut `IRREVOCABLE` (notification ou vérification) ; la preuve est l'identifiant PI-SPI |
| Échec | automatique | rejet PI-SPI, ou fonds renvoyés plus tard (`RETOUR_RECU`) : contre-passation, sommes de nouveau dues ; un retour repasse les coordonnées **à vérifier** |

Bénéficiaire : adresse PI-SPI (`payeAlias`), IBAN d'une banque (`payeIban`) ou numéro de compte / Mobile Money (`payeOther`) avec l'établissement choisi dans la liste officielle (`GET /participants`). Un établissement identique à celui de BABI exige l'adresse PI-SPI. Plafond par paiement : 10 000 000 FCFA (100 000 000 si l'adresse appartient à une entreprise).

## Vérification des coordonnées
- Adresse PI-SPI : contrôlée à la saisie (`GET /alias/{cle}`) ; adresse inconnue refusée ; le nom du titulaire et sa concordance avec le nom déclaré sont montrés à la plateforme.
- Mobile Money et virement : établissement choisi dans la liste PI-SPI quand elle est disponible (sinon saisie libre, reversement manuel uniquement).
