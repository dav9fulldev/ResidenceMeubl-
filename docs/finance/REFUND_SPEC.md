# Remboursements

- Déclenchés par l'acceptation d'une demande d'annulation (politique : 100 % dans les 5 jours suivant le paiement, puis 50 %, rien à moins de 3 jours de l'arrivée — réglable par entreprise).
- **PI-SPI** : automatique (retour de fonds ou paiement sortant). **GeniusPay** : pas d'API ; « à rembourser » depuis le tableau de bord GeniusPay de la plateforme, puis marqué remboursé.
- Écriture au moment où le remboursement est **effectué** (statut `rembourse`), dans la même transaction : `REMBOURSEMENT_CLIENT` = crédit `FONDS_PRESTATAIRE`, débits `COMMISSION_BABI` (au prorata) et `DETTE_PROPRIETAIRE`.
- Le montant remboursé ne dépasse jamais le montant payé (calculé depuis l'acompte payé).
- Solde payé sur place puis rendu par l'entreprise : commission rendue (`ANNULATION_COMMISSION`).
- Idempotent : un même remboursement n'est jamais comptabilisé deux fois.

## Demandes d'annulation reçues par PI-SPI (décision 12)
Pendant 90 jours, la banque d'un payeur peut demander l'annulation d'un paiement (`ANNULATION_DEMANDE` : erreur de destinataire ou de montant, service non rendu, doublon, fraude). BABI a **7 jours** pour répondre (Finances > Annulations PI-SPI).
- Alerte à réception, rappel 48 h avant l'échéance.
- **Accepter** : PI-SPI rend automatiquement la totalité du paiement. Le retour est suivi comme un remboursement (acompte, solde ou doublon) et comptabilisé quand il est irrévocable. La réservation n'est pas annulée automatiquement. Refusé si le paiement est déjà remboursé ou en cours de remboursement.
- **Refuser** : le paiement reste acquis. Si PI-SPI rejette la réponse (`ANNULATION_REPONSE_REJETE`), la demande redevient à traiter.

## Fonds renvoyés à BABI (décision 13)
`RETOUR_RECU` : un remboursement partiel ou un reversement envoyé par BABI est revenu (compte bloqué ou clôturé, refus du bénéficiaire). Écriture `FONDS_RETOURNES` (fonds PI-SPI au débit, `TROP_PERCU_CLIENT` au crédit). Le voyageur est de nouveau **à rembourser** ; le nouvel envoi solde le trop-perçu (`RESTITUTION_CLIENT`) sans second remboursement au registre.
