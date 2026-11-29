/**
 * Traductions anglaises des emails envoyés aux voyageurs (voir ../Langue.js).
 * Clé = texte français exact utilisé dans EmailService.js.
 */
module.exports = {
  // Gabarit commun
  'Réservez. Séjournez. Profitez.': 'Book. Stay. Enjoy.',
  'Réservation via BABI RESIDENCE': 'Booked via BABI RESIDENCE',
  'Pour toute question, répondez simplement à cet email.': 'Any questions? Simply reply to this email.',
  'Référence': 'Reference',
  'Résidence': 'Residence',
  'Séjour': 'Stay',
  'du {arrivee} au {depart}': 'from {arrivee} to {depart}',
  'Voyageur': 'Guest',
  'Personnes': 'Guests',
  'Montant du séjour': 'Total for the stay',
  // Moyens de paiement et remboursements
  'GeniusPay (Mobile Money ou carte bancaire)': 'GeniusPay (Mobile Money or bank card)',
  'PI-SPI, par QR code': 'PI-SPI, by QR code',
  'PI-SPI, depuis votre application bancaire': 'PI-SPI, from your banking app',
  'Paiement en ligne': 'Online payment',
  'via GeniusPay (Wave, Orange Money, MTN, Moov ou carte bancaire)': 'via GeniusPay (Wave, Orange Money, MTN, Moov or bank card)',
  'par PI-SPI depuis votre application bancaire': 'by PI-SPI from your banking app',
  ', ou ': ', or ',
  'en ligne': 'online',
  "Annulation demandée moins de {jours} jours avant l'arrivée": 'Cancellation requested less than {jours} days before arrival',
  "Annulation demandée plus de {jours} jours après le paiement de l'acompte": 'Cancellation requested more than {jours} days after the deposit was paid',
  "Votre acompte de {montant} n'est pas remboursable ({raison}), conformément aux conditions acceptées lors du paiement.": 'Your deposit of {montant} is non-refundable ({raison}), in line with the terms accepted at the time of payment.',
  " ({pourcentage} % de votre acompte, selon les conditions d'annulation)": ' ({pourcentage}% of your deposit, in line with the cancellation terms)',
  'Votre acompte vous sera remboursé : {montant}{part}, par notre équipe, sur le moyen utilisé lors du paiement. Nous vous confirmerons le remboursement.': 'Your deposit will be refunded: {montant}{part}, by our team, to the payment method you used. We will confirm once the refund has been made.',
  'Votre acompte vous est remboursé automatiquement : {montant}{part}, sur le compte utilisé pour payer (PI-SPI). Vous recevrez une confirmation par email.': 'Your deposit is being refunded automatically: {montant}{part}, to the account you paid from (PI-SPI). You will receive a confirmation by email.',
  'Sur le compte utilisé pour payer (PI-SPI)': 'To the account you paid from (PI-SPI)',
  'Par virement PI-SPI vers votre compte': 'By PI-SPI transfer to your account',
  'Par notre équipe, sur le moyen utilisé lors du paiement': 'By our team, to the payment method you used',
  'Par notre équipe': 'By our team',
  'puis toujours en entier': 'and in full thereafter',
  'puis à {pourcentage} %': 'then {pourcentage}% thereafter',
  'puis plus du tout': 'and not at all thereafter',
  "En cas d'annulation, l'acompte est remboursé en entier si la demande est faite dans les {apresPaiement} jours suivant le paiement, {suite} ; aucun remboursement à moins de {avantArrivee} jours de l'arrivée.": 'If you cancel, the deposit is refunded in full when the request is made within {apresPaiement} days of payment, {suite}; no refund is given less than {avantArrivee} days before arrival.',

  // Commun
  'Bonjour {prenom},': 'Hello {prenom},',
  'votre résidence': 'your residence',
  'votre réservation': 'your booking',
  'Gérer ma réservation': 'Manage my booking',
  'Voir ma réservation': 'View my booking',
  'Message de notre équipe :': 'Message from our team:',
  'Acompte': 'Deposit',
  'Moyen de paiement': 'Payment method',
  'Date du paiement': 'Payment date',
  'Référence du paiement': 'Payment reference',

  // Nouvelle demande de réservation
  'Votre demande de réservation - {residence}': 'Your booking request - {residence}',
  'Nous avons bien reçu votre demande': 'We have received your request',
  "Votre demande pour {residence} est enregistrée. Aucun paiement n'a été effectué.": 'Your request for {residence} has been recorded. No payment has been taken.',
  "Merci pour votre demande. Nous vérifions la disponibilité et revenons vers vous rapidement par email. Aucun paiement n'a été effectué.": 'Thank you for your request. We are checking availability and will get back to you by email shortly. No payment has been taken.',
  "Une fois votre séjour confirmé, vous pourrez régler l'acompte en ligne depuis « Mes réservations ».": 'Once your stay is confirmed, you can pay the deposit online from “My bookings”.',
  'Suivre ma réservation': 'Track my booking',
  'Vous pouvez aussi retrouver votre réservation sur le site avec votre email et la référence {reference}.': 'You can also find your booking on the website using your email address and the reference {reference}.',

  // Veille de l'arrivée
  'Téléphone': 'Phone',
  "C'est demain ! Votre séjour à {residence}": 'See you tomorrow! Your stay at {residence}',
  'Votre séjour commence demain': 'Your stay starts tomorrow',
  'Arrivée le {date} à {residence}.': 'Arrival on {date} at {residence}.',
  "{prenom} est attendu(e) demain, le <strong>{date}</strong>, à <strong>{residence}</strong>. Voici tout ce qu'il faut pour arriver sereinement.": '{prenom} is expected tomorrow, <strong>{date}</strong>, at <strong>{residence}</strong>. Here is everything needed for a smooth arrival.',
  "Nous vous attendons demain, le <strong>{date}</strong>, à <strong>{residence}</strong>. Voici tout ce qu'il faut pour arriver sereinement.": 'We look forward to welcoming you tomorrow, <strong>{date}</strong>, at <strong>{residence}</strong>. Here is everything you need for a smooth arrival.',
  'Adresse :': 'Address:',
  'Ouvrir dans Google Maps': 'Open in Google Maps',
  "<strong>Contact de {nom}</strong> (pour l'heure d'arrivée et la remise des clés) :": '<strong>Contact details for {nom}</strong> (for your arrival time and key handover):',
  "Pensez à prévenir de votre heure d'arrivée. Bon séjour !": 'Please let them know your arrival time. Enjoy your stay!',

  // Nouveau message
  'Nouveau message de {etablissement} · {residence}': 'New message from {etablissement} · {residence}',
  'Vous avez un nouveau message': 'You have a new message',
  '<strong>{auteur}</strong> vous a écrit au sujet de votre réservation à <strong>{residence}</strong> (réf. {reference}) :': '<strong>{auteur}</strong> has written to you about your booking at <strong>{residence}</strong> (ref. {reference}):',
  "Répondez depuis « Mes réservations ». Pour votre sécurité, ne versez jamais d'argent en dehors du site.": 'Reply from “My bookings”. For your safety, never make a payment outside the website.',
  'Lire et répondre': 'Read and reply',

  // Statut de la réservation
  'Réservation confirmée - {residence}': 'Booking confirmed - {residence}',
  'Réservation annulée - {residence}': 'Booking cancelled - {residence}',
  'Pour garantir votre séjour, réglez un acompte de <strong>{montant}</strong> ({pourcentage} % du séjour) {moyens}.': 'To secure your stay, please pay a deposit of <strong>{montant}</strong> ({pourcentage}% of the stay) {moyens}.',
  'Le solde se règle ensuite en ligne ou à votre arrivée.': 'The balance can then be paid online or on arrival.',
  'Le solde de {montant} que vous aviez réglé vous sera intégralement remboursé par notre équipe, qui vous contactera.': 'The balance of {montant} you paid will be refunded in full by our team, who will be in touch.',
  'Votre réservation est confirmée': 'Your booking is confirmed',
  'Votre réservation est annulée': 'Your booking has been cancelled',
  '{residence} vous attend.': '{residence} is ready for you.',
  'Votre résidence vous attend.': 'Your residence is ready for you.',
  'Votre réservation a été annulée.': 'Your booking has been cancelled.',
  'Bonne nouvelle : votre séjour est confirmé. Nous avons hâte de vous accueillir.': 'Good news: your stay is confirmed. We look forward to welcoming you.',
  "Votre réservation a été annulée. N'hésitez pas à nous contacter ou à choisir d'autres dates.": 'Your booking has been cancelled. Feel free to contact us or choose other dates.',
  "Payer l'acompte": 'Pay the deposit',
  'Voir nos résidences': 'Browse our residences',

  // Refus d'annulation
  "Votre demande d'annulation - {residence}": 'Your cancellation request - {residence}',
  'Votre réservation est maintenue': 'Your booking still stands',
  "Votre demande d'annulation n'a pas pu être acceptée.": 'Your cancellation request could not be accepted.',
  "Votre demande d'annulation n'a pas pu être acceptée : votre réservation est maintenue.": 'Your cancellation request could not be accepted: your booking still stands.',
  'Pour en discuter, répondez simplement à cet email.': 'To discuss it, simply reply to this email.',

  // Acompte reçu
  'Reçu de votre acompte - {residence}': 'Your deposit receipt - {residence}',
  'Acompte reçu, votre séjour est garanti': 'Deposit received, your stay is secured',
  'Nous avons bien reçu votre acompte de {montant}.': 'We have received your deposit of {montant}.',
  'Nous avons bien reçu votre acompte. Votre séjour est garanti.': 'We have received your deposit. Your stay is secured.',
  'Acompte réglé': 'Deposit paid',
  'Reste à régler': 'Balance due',
  'Le solde de {montant} se règle en ligne depuis « Mes réservations » ou à votre arrivée, comme vous le préférez.': 'The balance of {montant} can be paid online from “My bookings” or on arrival, whichever you prefer.',

  // Remboursement
  'Remboursement de votre acompte - {residence}': 'Your deposit refund - {residence}',
  'Votre acompte a été remboursé': 'Your deposit has been refunded',
  '{montant} vous ont été remboursés.': '{montant} has been refunded to you.',
  "Suite à l'annulation de votre réservation, nous vous avons remboursé {pourcentage} % de votre acompte, conformément aux conditions d'annulation.": 'Following the cancellation of your booking, we have refunded {pourcentage}% of your deposit, in line with the cancellation terms.',
  "Suite à l'annulation de votre réservation, nous vous avons remboursé votre acompte.": 'Following the cancellation of your booking, we have refunded your deposit.',
  'Montant remboursé': 'Amount refunded',
  'sur {montant}': 'of {montant}',
  'Remboursé': 'Refunded',
  'Référence du remboursement': 'Refund reference',
  'Selon votre banque ou votre opérateur, le montant peut apparaître sur votre compte sous quelques heures.': 'Depending on your bank or mobile operator, the amount may take a few hours to appear in your account.',

  // Solde reçu
  'Reçu de paiement : séjour réglé - {residence}': 'Payment receipt: stay paid in full - {residence}',
  'Votre séjour est entièrement réglé': 'Your stay is paid in full',
  'Nous avons bien reçu le solde de {montant}.': 'We have received the balance of {montant}.',
  "Nous avons bien reçu le solde de votre séjour. Rien ne vous sera demandé à l'arrivée.": 'We have received the balance for your stay. Nothing more will be asked of you on arrival.',
  'Solde réglé': 'Balance paid',

  // Invitation à laisser un avis
  "Comment s'est passé votre séjour ? - {residence}": 'How was your stay? - {residence}',
  "Comment s'est passé votre séjour ?": 'How was your stay?',
  'Notez {residence} en une minute.': 'Rate {residence} in a minute.',
  "Merci d'avoir séjourné à <strong>{residence}</strong>. Votre avis aide les prochains voyageurs à choisir, et le partenaire à s'améliorer.": 'Thank you for staying at <strong>{residence}</strong>. Your review helps future guests choose, and helps the host improve.',
  "Une note de 1 à 5 étoiles, quatre critères (propreté, conformité à l'annonce, accueil, rapport qualité-prix) et, si vous le souhaitez, un commentaire.": 'A rating from 1 to 5 stars, four criteria (cleanliness, accuracy of the listing, welcome, value for money) and, if you wish, a comment.',
  'Noter mon séjour': 'Rate my stay',
  'Vous pouvez noter ce séjour pendant {jours} jours après votre départ.': 'You can rate this stay for {jours} days after you check out.',

  // Rappel du solde
  'Votre séjour approche - {residence}': 'Your stay is coming up - {residence}',
  'Votre séjour approche': 'Your stay is coming up',
  'Arrivée le {date}. Il reste {montant} à régler.': 'Arrival on {date}. {montant} remains to be paid.',
  'Nous avons hâte de vous accueillir le {date}. Il reste <strong>{montant}</strong> à régler pour votre séjour.': 'We look forward to welcoming you on {date}. <strong>{montant}</strong> remains to be paid for your stay.',
  'Vous pouvez le régler dès maintenant en ligne {moyens}, ou à votre arrivée.': 'You can pay it online now {moyens}, or on arrival.',
  'Il se règle à votre arrivée.': 'It can be paid on arrival.',
  'Payer le solde en ligne': 'Pay the balance online',
  // Livret d'accueil (email de la veille)
  'Votre livret d\'accueil est prêt': 'Your welcome guide is ready',
  'accès, clés, Wi-Fi et règles de la résidence, dans « Mes réservations ».': 'access, keys, Wi-Fi and house rules, in “My bookings”.',
  'Ouvrir mon livret d\'accueil': 'Open my welcome guide',
};
