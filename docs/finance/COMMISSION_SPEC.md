# Commissions

- Taux en **points de base** (800 = 8 %), stocké en entier.
- `commission = arrondi(montant × taux / 10 000)` au FCFA le plus proche (0,5 au-dessus).
- Calculée **sur chaque paiement** encaissé (acompte, solde en ligne) et sur le **solde reçu sur place** (déduite ensuite des reversements).
- Taux **figé** sur la réservation à sa création (`conditionsFinancieres`). Un nouveau taux (Finances → Commission et journal) ne s'applique qu'aux réservations créées après. Les réservations antérieures au module reçoivent le taux en vigueur à leur date de création.
- Remboursement de R : commission rendue = arrondi(R × taux). BABI garde la commission sur la part non remboursée.
- Résidences de la plateforme : pas de commission (`REVENU_PLATEFORME`).

## Codes promo

- **Code d'un partenaire** : la réduction est retirée du prix ; la commission porte sur ce que paie le voyageur (prix réduit).
- **Code de la plateforme** : BABI paie la réduction D. Pour chaque paiement m (prix réduit P'), BABI ajoute s = part de D au prorata (arrondie de façon que la somme des parts soit exactement D) ; la commission porte sur m + s et le partenaire reçoit m + s − commission. Écritures : `FONDS_PRESTATAIRE` débit m, `PROMOTIONS_BABI` débit s, `COMMISSION_BABI` crédit, `DETTE_PROPRIETAIRE` crédit. Solde sur place : s est dû par BABI au partenaire (`PROMOTIONS_BABI` débit / `DETTE_PROPRIETAIRE` crédit). Remboursement : la part s correspondante est reprise.
- Si la réduction dépasse la commission, BABI verse au partenaire plus que ce qu'elle a encaissé pour ce séjour : la différence vient de ses commissions.

Exemple (8 %, code plateforme −10 %) : séjour de 200 000, le voyageur paie 180 000. Acompte 54 000 → BABI ajoute 6 000, commission 4 800, dû 55 200. Solde de 126 000 sur place → BABI doit 14 000, commission 11 200 : dû +2 800. Le partenaire touche 126 000 + 55 200 + 2 800 = 184 000 = 200 000 − 16 000.

Exemple (8 %) : acompte 45 000 → commission 3 600, dû 41 400. Solde de 105 000 payé sur place → commission 8 400 déduite : dû 33 000.
