const Settings = require('./SettingsService');
const nodemailer = require('nodemailer');

// Adresse publique du site (première valeur de FRONTEND_URL), pour les liens et images des emails
const urlSite = () => (process.env.FRONTEND_URL || '').split(',')[0].trim().replace(/\/$/, '');

// Couleur d'accent unique des emails (vert de la charte)
const ACCENT = '#12284C';

// Langue du voyageur (emails aux clients) ; les emails aux partenaires restent en français
const Langue = require('./Langue');
const t = (fr, variables) => Langue.t(fr, variables);

const fcfa = (n) => `${Math.round(Number(n) || 0).toLocaleString(Langue.locale())} FCFA`;
const date = (d) => (d ? new Date(d).toLocaleDateString(Langue.locale(), { day: 'numeric', month: 'long', year: 'numeric' }) : '—');

// ---------- Textes selon le moyen de paiement réellement utilisé ----------
// (traduits par t() quand l'email part dans la langue du voyageur)
const NOMS_MOYENS = {
  geniuspay: 'GeniusPay (Mobile Money ou carte bancaire)',
  qr: 'PI-SPI, par QR code',
  demande: 'PI-SPI, depuis votre application bancaire',
};
const nomMoyen = (methode) => t(NOMS_MOYENS[methode] || 'Paiement en ligne');
const libelleMoyen = (methode) => (methode === 'geniuspay' ? 'via GeniusPay' : ['qr', 'demande'].includes(methode) ? 'par PI-SPI' : 'en ligne');

function referencePaiement(a, { admin = false } = {}) {
  if (a.methode === 'geniuspay') return a.end2endId || a.txId;
  return admin && a.end2endId ? `${a.txId} · identifiant PI-SPI ${a.end2endId}` : a.txId;
}

// Moyens proposés au client, en une phrase (« via GeniusPay (…) ou par PI-SPI (…) »)
function phraseMoyensDisponibles(moyens = []) {
  const textes = moyens.map(m => (m === 'geniuspay'
    ? t('via GeniusPay (Wave, Orange Money, MTN, Moov ou carte bancaire)')
    : t('par PI-SPI depuis votre application bancaire')));
  return textes.length ? textes.join(t(', ou ')) : t('en ligne');
}

// Raison d'un acompte non remboursable (calculée en français par paiement/acompte), dans la langue de l'email
function raisonNonRemboursable(raison) {
  const texte = String(raison || '');
  const avant = texte.match(/^Annulation demandée moins de (\d+) jours avant l'arrivée$/);
  if (avant) return t('Annulation demandée moins de {jours} jours avant l\'arrivée', { jours: avant[1] });
  const apres = texte.match(/^Annulation demandée plus de (\d+) jours après le paiement de l'acompte$/);
  if (apres) return t('Annulation demandée plus de {jours} jours après le paiement de l\'acompte', { jours: apres[1] });
  return texte;
}

// Comment l'acompte d'un séjour annulé est (ou n'est pas) remboursé
function phraseRemboursementAcompte(r) {
  const a = r.acompte;
  const rb = a.remboursement || {};
  if (rb.statut === 'non_remboursable') {
    return t('Votre acompte de {montant} n\'est pas remboursable ({raison}), conformément aux conditions acceptées lors du paiement.', {
      montant: fcfa(a.montant), raison: esc(raisonNonRemboursable(rb.raison).toLowerCase()),
    });
  }
  const montant = fcfa(rb.montant ?? a.montant);
  const part = rb.pourcentage && rb.pourcentage < 100 ? t(' ({pourcentage} % de votre acompte, selon les conditions d\'annulation)', { pourcentage: rb.pourcentage }) : '';
  if (a.methode === 'geniuspay') {
    return t('Votre acompte vous sera remboursé : {montant}{part}, par notre équipe, sur le moyen utilisé lors du paiement. Nous vous confirmerons le remboursement.', { montant, part });
  }
  return t('Votre acompte vous est remboursé automatiquement : {montant}{part}, sur le compte utilisé pour payer (PI-SPI). Vous recevrez une confirmation par email.', { montant, part });
}

function libelleRemboursement(a) {
  const rb = a.remboursement || {};
  if (rb.methode === 'retour') return t('Sur le compte utilisé pour payer (PI-SPI)');
  if (rb.methode === 'paiement') return t('Par virement PI-SPI vers votre compte');
  return a.methode === 'geniuspay' ? t('Par notre équipe, sur le moyen utilisé lors du paiement') : t('Par notre équipe');
}

// Conditions de remboursement de l'acompte : texte de paiement/acompte en français, traduit ici pour le voyageur
function acompteConditions() {
  const acompte = require('./paiement/acompte');
  if (Langue.courante() === 'fr') return acompte.conditionsRemboursement();
  const partiel = acompte.pourcentageRembourse();
  const suite = partiel >= 100 ? t('puis toujours en entier')
    : partiel > 0 ? t('puis à {pourcentage} %', { pourcentage: partiel }) : t('puis plus du tout');
  return t('En cas d\'annulation, l\'acompte est remboursé en entier si la demande est faite dans les {apresPaiement} jours suivant le paiement, {suite} ; aucun remboursement à moins de {avantArrivee} jours de l\'arrivée.', {
    apresPaiement: Settings.get('remboursableApresPaiementJours'),
    avantArrivee: Settings.get('nonRemboursableAvantArriveeJours'),
    suite,
  });
}

// Échapper les données saisies par le client avant de les insérer dans le HTML

const esc = (value) => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

const DELAI_ENVOI_MS = 10000;

/**
 * Service de gestion des emails.
 *
 * Deux modes d'envoi :
 *  - API Brevo (si BREVO_API_KEY est défini) : passe par HTTPS, fonctionne
 *    sur les hébergeurs qui bloquent le SMTP (Render gratuit, etc.)
 *  - SMTP Gmail (EMAIL_USER + EMAIL_PASS) : pratique en local
 *
 * L'expéditeur est EMAIL_FROM, ou à défaut EMAIL_USER. Avec Brevo, cette
 * adresse doit être validée dans Brevo (Senders, domains & dedicated IPs).
 */
class EmailService {
  constructor() {
    this.transporter = null;
    this.initTransporter();
  }

  get mode() {
    return process.env.BREVO_API_KEY ? 'brevo' : 'smtp';
  }

  get expediteur() {
    return process.env.EMAIL_FROM || process.env.EMAIL_USER;
  }

  // Destinataire des alertes : réglé dans le back-office, sinon ADMIN_EMAIL, sinon le compte d'envoi
  get destinataireAdmin() {
    const etab = Settings.etablissement();
    // Une entreprise inscrite reçoit ses alertes à son adresse, jamais à celle de la plateforme
    if (!require('./Tenant').estPrincipale()) return etab.emailNotifications || etab.email;
    return etab.emailNotifications || process.env.ADMIN_EMAIL || process.env.EMAIL_USER;
  }

  // Les réponses des clients vont à l'entreprise qui gère la résidence
  get adresseReponse() {
    return Settings.etablissement().email || this.expediteur;
  }

  get nomEtablissement() {
    return Settings.etablissement().nom || 'BABI RESIDENCE';
  }

  // Initialiser le transporteur SMTP (utilisé seulement sans Brevo)
  initTransporter() {
    try {
      this.transporter = nodemailer.createTransport({
        service: 'gmail',
        auth: {
          user: process.env.EMAIL_USER,
          pass: process.env.EMAIL_PASS, // App Password Gmail
        },
        // Ne jamais faire attendre le client plus de quelques secondes
        connectionTimeout: DELAI_ENVOI_MS,
        greetingTimeout: DELAI_ENVOI_MS,
        socketTimeout: DELAI_ENVOI_MS * 2,
      });
    } catch (error) {
      console.error('Erreur lors de l\'initialisation du transporteur email:', error);
    }
  }

  /**
   * Envoie un email, par l'API Brevo ou par SMTP.
   * @param {{ to: string, subject: string, html: string, replyTo?: string }} message
   */
  async envoyer({ to, subject, html, replyTo }) {
    if (this.mode === 'brevo') {
      const response = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': process.env.BREVO_API_KEY.trim(),
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          sender: { name: this.nomEtablissement, email: this.expediteur },
          to: [{ email: to }],
          ...(replyTo ? { replyTo: { email: replyTo } } : {}),
          subject,
          htmlContent: html,
        }),
        signal: AbortSignal.timeout(DELAI_ENVOI_MS),
      });
      if (!response.ok) {
        let detail = '';
        try { detail = (await response.json()).message || ''; } catch { /* corps vide */ }
        throw new Error(`Brevo ${response.status}${detail ? ` : ${detail}` : ''}`);
      }
      return;
    }

    if (!this.transporter) {
      throw new Error('Transporteur email non initialisé');
    }
    await this.transporter.sendMail({
      from: `"${this.nomEtablissement}" <${this.expediteur}>`,
      to,
      replyTo,
      subject,
      html,
    });
  }

  // ---------- Gabarit commun : sobre, une seule couleur d'accent, compatible avec les clients email ----------

  get etablissement() {
    return Settings.etablissement();
  }

  /**
   * Mise en page de tous les emails.
   * @param {{ titre, intro?, contenu, bouton?, note?, prevue? }} p  prevue = texte d'aperçu dans la boîte de réception
   */
  gabarit({ titre, contenu, bouton, note, prevue = '' }) {
    const e = this.etablissement;
    const coordonnees = [e.telephone, e.email, e.adresse].filter(Boolean).map(esc).join(' &nbsp;·&nbsp; ');
    return `<!DOCTYPE html>
<html lang="${Langue.courante()}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(titre)}</title></head>
<body style="margin:0;padding:0;background:#F4F2EE;">
<span style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(prevue)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F2EE;padding:32px 12px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#FFFFFF;border:1px solid #E6E1D8;border-radius:12px;">
  <tr><td style="padding:28px 36px 20px;border-bottom:3px solid #E0A526;">
    <p style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:20px;font-weight:bold;letter-spacing:1px;color:${ACCENT};">${esc(e.nom)}</p>
    <p style="margin:4px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:12px;font-style:italic;color:#8A8F93;">${require('./Tenant').estPrincipale() ? t('Réservez. Séjournez. Profitez.') : t('Réservation via BABI RESIDENCE')}</p>
  </td></tr>
  <tr><td style="padding:32px 36px 8px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#3A4045;">
    <h1 style="margin:0 0 18px;font-family:Georgia,'Times New Roman',serif;font-size:24px;font-weight:normal;color:#0F1A2E;">${esc(titre)}</h1>
    ${contenu}
    ${bouton ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:28px 0 8px;"><tr><td style="background:${ACCENT};border-radius:8px;">
      <a href="${esc(bouton.url)}" style="display:inline-block;padding:13px 24px;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:bold;color:#FFFFFF;text-decoration:none;">${esc(bouton.texte)}</a>
    </td></tr></table>` : ''}
    ${note ? `<p style="margin:20px 0 0;font-size:13px;color:#8A8F93;">${note}</p>` : ''}
  </td></tr>
  <tr><td style="padding:24px 36px 28px;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.6;color:#8A8F93;border-top:1px solid #EFEBE3;">
    ${esc(e.nom)}${coordonnees ? `<br>${coordonnees}` : ''}<br>${t('Pour toute question, répondez simplement à cet email.')}
  </td></tr>
</table>
</td></tr>
</table>
</body></html>`;
  }

  /** Tableau de détails : [[libellé, valeur HTML], …] */
  details(lignes) {
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:18px 0;border:1px solid #EFEBE3;border-radius:8px;">
      ${lignes.filter(Boolean).map(([libelle, valeur], i) => `<tr>
        <td style="padding:10px 14px;${i ? 'border-top:1px solid #EFEBE3;' : ''}font-size:13px;color:#8A8F93;width:42%;vertical-align:top;">${esc(libelle)}</td>
        <td style="padding:10px 14px;${i ? 'border-top:1px solid #EFEBE3;' : ''}font-size:14px;color:#0F1A2E;vertical-align:top;">${valeur}</td>
      </tr>`).join('')}
    </table>`;
  }

  // Lignes communes décrivant un séjour
  lignesSejour(r, { montant = true } = {}) {
    const res = r.residenceInfo || r.residence || {};
    return [
      [t('Référence'), esc(r.id)],
      [t('Résidence'), `${esc(res.nom)}${res.localisation ? `<br><span style="color:#8A8F93;font-size:13px;">${esc(res.localisation)}</span>` : ''}`],
      [t('Séjour'), t('du {arrivee} au {depart}', { arrivee: date(r.dates.arrivee), depart: date(r.dates.depart) })],
      r.voyageur ? [t('Voyageur'), `${esc(r.voyageur.prenom)} ${esc(r.voyageur.nom)}${r.voyageur.telephone ? `<br>${esc(r.voyageur.telephone)}` : ''}`] : null,
      r.details?.nombrePersonnes ? [t('Personnes'), esc(r.details.nombrePersonnes)] : null,
      montant ? [t('Montant du séjour'), fcfa(r.prixTotal)] : null,
    ];
  }

  // Bouton « Gérer ma réservation » (Service client) : choix du mot de passe tant que le compte
  // n'en a pas, page de connexion ensuite. Le compte est créé s'il n'existe pas encore.
  async lienGestion(client) {
    return require('./ClientService').lienEspace(client);
  }

  // ---------- Nouvelle réservation ----------

  async sendReservationEmail(reservation) {
    const r = reservation.getInfoEmail();
    const avecResidence = { ...r, residenceInfo: r.residence };
    await Promise.all([
      this.envoyer({
        to: this.destinataireAdmin,
        replyTo: r.client.email,
        subject: `Nouvelle demande de réservation - ${r.residence.nom}`,
        html: this.gabarit({
          titre: 'Nouvelle demande de réservation',
          prevue: `${r.client.prenom} ${r.client.nom} souhaite réserver ${r.residence.nom}.`,
          contenu: `<p style="margin:0 0 12px;"><strong>${esc(r.client.prenom)} ${esc(r.client.nom)}</strong> souhaite réserver une résidence. La demande attend votre confirmation.</p>
            ${this.details([
              ...this.lignesSejour(avecResidence),
              ['Client', `${esc(r.client.prenom)} ${esc(r.client.nom)}<br><a href="mailto:${esc(r.client.email)}" style="color:${ACCENT};">${esc(r.client.email)}</a><br>${esc(r.client.telephone)}`],
              r.notes ? ['Demande particulière', esc(r.notes)] : null,
            ])}`,
          bouton: { texte: 'Traiter la demande', url: `${urlSite()}/admin/reservations` },
        }),
      }),
      // Email au voyageur, dans la langue de sa réservation (celui du partenaire reste en français)
      Langue.avec(r.langue, async () => this.envoyer({
        to: r.client.email,
        replyTo: this.adresseReponse,
        subject: t('Votre demande de réservation - {residence}', { residence: r.residence.nom }),
        html: this.gabarit({
          titre: t('Nous avons bien reçu votre demande'),
          prevue: t('Votre demande pour {residence} est enregistrée. Aucun paiement n\'a été effectué.', { residence: r.residence.nom }),
          contenu: `<p style="margin:0 0 12px;">${t('Bonjour {prenom},', { prenom: esc(r.client.prenom) })}</p>
            <p style="margin:0 0 12px;">${t('Merci pour votre demande. Nous vérifions la disponibilité et revenons vers vous rapidement par email. Aucun paiement n\'a été effectué.')}</p>
            ${this.details(this.lignesSejour(avecResidence))}
            <p style="margin:0;">${t('Une fois votre séjour confirmé, vous pourrez régler l\'acompte en ligne depuis « Mes réservations ».')}</p>`,
          bouton: { texte: t('Suivre ma réservation'), url: await this.lienGestion(r.client) },
          note: t('Vous pouvez aussi retrouver votre réservation sur le site avec votre email et la référence {reference}.', { reference: esc(r.id) }),
        }),
      })),
    ]);
    return true;
  }

  // ---------- Accès client ----------

  // « Première connexion ou mot de passe oublié » (Service client)
  async sendLienMotDePasseClient(client, url) {
    const premiere = client.statut !== 'actif';
    await require('./Tenant').run(require('./Tenant').PRINCIPALE, () => this.envoyer({
      to: client.email,
      subject: `${premiere ? 'Choisissez votre mot de passe' : 'Nouveau mot de passe'} - ${this.nomEtablissement}`,
      html: this.gabarit({
        titre: premiere ? 'Accédez à vos réservations' : 'Choisissez un nouveau mot de passe',
        prevue: 'Votre lien personnel, valable 1 heure.',
        contenu: `<p style="margin:0 0 12px;">Bonjour${client.prenom ? ` ${esc(client.prenom)}` : ''},</p>
          <p style="margin:0;">${premiere
            ? 'Votre espace client est prêt. Choisissez votre mot de passe : vous retrouverez ensuite toutes vos réservations, le paiement en ligne et les demandes d\'annulation.'
            : 'Vous avez demandé à changer le mot de passe de votre espace client. Le bouton ci-dessous vous permet d\'en choisir un nouveau.'}</p>`,
        bouton: { texte: 'Choisir mon mot de passe', url },
        note: 'Ce lien est valable 1 heure. Si vous n\'êtes pas à l\'origine de cette demande, ignorez cet email : rien ne change.',
      }),
    }));
  }

  // ---------- Entreprises (plateforme) ----------
  // Ces emails partent toujours au nom de la plateforme (entreprise principale).

  async sendBienvenueEntreprise(entreprise, utilisateur) {
    await require('./Tenant').run(require('./Tenant').PRINCIPALE, () => this.envoyer({
      to: utilisateur.email,
      subject: `Bienvenue sur BABI RESIDENCE - ${entreprise.nom}`,
      html: this.gabarit({
        titre: 'Votre compte entreprise est créé',
        prevue: 'Préparez vos résidences pendant que nous vérifions votre entreprise.',
        contenu: `<p style="margin:0 0 12px;">Bonjour ${esc(utilisateur.prenom)},</p>
          <p style="margin:0 0 12px;">Le compte de <strong>${esc(entreprise.nom)}</strong> est créé. Notre équipe le vérifie avant que vos résidences soient visibles sur le site ; vous recevrez un email dès qu'il sera validé.</p>
          <p style="margin:0;">En attendant, vous pouvez déjà ajouter vos résidences, vos coordonnées et vos moyens de paiement dans votre espace de gestion.</p>`,
        bouton: { texte: 'Ouvrir mon espace de gestion', url: `${urlSite()}/admin/login` },
      }),
    }));
  }

  // Équipe d'un partenaire : invitation d'un collègue (lien valable 7 jours)
  async sendInvitationEquipe(invite, entreprise, inviteur, jeton) {
    const qui = inviteur ? `${esc(inviteur.prenom)} ${esc(inviteur.nom)}` : 'Le responsable';
    await require('./Tenant').run(require('./Tenant').PRINCIPALE, () => this.envoyer({
      to: invite.email,
      subject: `Invitation à rejoindre ${entreprise?.nom || 'une entreprise'} sur BABI RESIDENCE`,
      html: this.gabarit({
        titre: `Rejoignez ${esc(entreprise?.nom || 'votre équipe')}`,
        prevue: 'Votre invitation à l’espace partenaire, valable 7 jours.',
        contenu: `<p style="margin:0 0 12px;">Bonjour ${esc(invite.prenom)},</p>
          <p style="margin:0 0 12px;">${qui} vous invite à rejoindre l'espace partenaire de <strong>${esc(entreprise?.nom || '')}</strong> sur BABI RESIDENCE, en tant que <strong>${invite.role === 'proprietaire' ? 'propriétaire' : 'gestionnaire'}</strong>.</p>
          <p style="margin:0;">Choisissez votre mot de passe pour accéder aux résidences, réservations et clients de l'entreprise.</p>`,
        bouton: { texte: 'Accepter l’invitation', url: `${urlSite()}/admin/invitation?jeton=${encodeURIComponent(jeton)}` },
        note: 'Ce lien est valable 7 jours et ne sert qu’une fois. Si vous ne connaissez pas cette entreprise, ignorez cet email.',
      }),
    }));
  }

  // Vérification de l'email d'un nouveau partenaire : code à 6 chiffres
  async sendCodeVerification(utilisateur, code) {
    await require('./Tenant').run(require('./Tenant').PRINCIPALE, () => this.envoyer({
      to: utilisateur.email,
      subject: `${code} est votre code de vérification - BABI RESIDENCE`,
      html: this.gabarit({
        titre: 'Confirmez votre adresse email',
        prevue: `Votre code : ${code}. Valable 15 minutes.`,
        contenu: `<p style="margin:0 0 12px;">Bonjour ${esc(utilisateur.prenom)},</p>
          <p style="margin:0 0 16px;">Pour activer votre espace partenaire BABI RESIDENCE, saisissez ce code sur la page d'inscription :</p>
          <p style="margin:0 0 16px;text-align:center;"><span style="display:inline-block;padding:14px 22px;border-radius:10px;background:#F3F6FB;font-size:30px;font-weight:700;letter-spacing:8px;color:${ACCENT};font-family:'Courier New',monospace;">${esc(code)}</span></p>
          <p style="margin:0;">Il est valable 15 minutes. Ne le communiquez à personne : BABI RESIDENCE ne vous le demandera jamais par téléphone ou message.</p>`,
        note: 'Si vous n\'êtes pas à l\'origine de cette inscription, ignorez cet email : aucun compte ne sera activé.',
      }),
    }));
  }

  async sendReinitialisationMotDePasse(utilisateur, jeton) {
    await require('./Tenant').run(require('./Tenant').PRINCIPALE, () => this.envoyer({
      to: utilisateur.email,
      subject: 'Réinitialisation de votre mot de passe - BABI RESIDENCE',
      html: this.gabarit({
        titre: 'Choisissez un nouveau mot de passe',
        prevue: 'Votre lien de réinitialisation, valable 1 heure.',
        contenu: `<p style="margin:0 0 12px;">Bonjour ${esc(utilisateur.prenom)},</p>
          <p style="margin:0;">Vous avez demandé à réinitialiser le mot de passe de votre espace partenaire. Le bouton ci-dessous vous permet d'en choisir un nouveau.</p>`,
        bouton: { texte: 'Choisir un nouveau mot de passe', url: `${urlSite()}/admin/mot-de-passe?jeton=${encodeURIComponent(jeton)}` },
        note: 'Ce lien est valable 1 heure et ne sert qu\'une fois. Si vous n\'êtes pas à l\'origine de cette demande, ignorez cet email : votre mot de passe reste inchangé.',
      }),
    }));
  }

  async sendNouvelleEntrepriseAdmin(entreprise, utilisateur) {
    await require('./Tenant').run(require('./Tenant').PRINCIPALE, () => this.envoyer({
      to: this.destinataireAdmin,
      replyTo: utilisateur.email,
      subject: `Nouvelle entreprise à valider : ${entreprise.nom}`,
      html: this.gabarit({
        titre: 'Nouvelle entreprise inscrite',
        prevue: `${entreprise.nom} attend votre validation.`,
        contenu: `<p style="margin:0;">Une entreprise vient de créer son compte. Ses résidences ne seront visibles sur le site qu'après votre validation.</p>
          ${this.details([
            ['Entreprise', esc(entreprise.nom)],
            ['Gestionnaire', `${esc(utilisateur.prenom)} ${esc(utilisateur.nom)}`],
            ['Email', `<a href="mailto:${esc(utilisateur.email)}" style="color:${ACCENT};">${esc(utilisateur.email)}</a>`],
            ['Téléphone', esc(utilisateur.telephone)],
          ])}`,
        bouton: { texte: 'Voir les entreprises', url: `${urlSite()}/admin/entreprises` },
      }),
    }));
  }

  async sendStatutEntreprise(entreprise, gestionnaires) {
    const validee = entreprise.statut === 'validee';
    const suspendue = entreprise.statut === 'suspendue';
    if (!validee && !suspendue) return;
    await require('./Tenant').run(require('./Tenant').PRINCIPALE, () => Promise.all(gestionnaires.map(u => this.envoyer({
      to: u.email,
      subject: validee ? `Votre entreprise est validée - ${entreprise.nom}` : `Compte suspendu - ${entreprise.nom}`,
      html: this.gabarit({
        titre: validee ? 'Votre entreprise est validée' : 'Votre compte est suspendu',
        prevue: validee ? 'Vos résidences actives sont maintenant visibles sur le site.' : 'Vos résidences ne sont plus visibles sur le site.',
        contenu: `<p style="margin:0 0 12px;">Bonjour ${esc(u.prenom)},</p>
          <p style="margin:0;">${validee
            ? `<strong>${esc(entreprise.nom)}</strong> est validée : vos résidences actives sont maintenant proposées aux voyageurs sur BABI RESIDENCE.`
            : `Le compte de <strong>${esc(entreprise.nom)}</strong> est suspendu : vos résidences ne sont plus visibles et l'espace de gestion est fermé.`}</p>
          ${entreprise.motif ? `<p style="margin:12px 0 0;">Message de l'équipe : ${esc(entreprise.motif)}</p>` : ''}`,
        ...(validee ? { bouton: { texte: 'Ouvrir mon espace de gestion', url: `${urlSite()}/admin/login` } } : {}),
      }),
    }))));
  }

  // ---------- Voyageurs : veille de l'arrivée, alerte de disponibilité ----------

  // La veille de l'arrivée : adresse, contacts du partenaire, lien vers la réservation
  async sendRappelVeille(r) {
    return Langue.avec(r.langue, () => this.rappelVeille(r));
  }

  async rappelVeille(r) {
    // Livret d'accueil préparé par le partenaire : mis en avant la veille de l'arrivée
    const livret = await require('./LivretService').livrets.findOne({ _id: Number(r.residenceId) }, { projection: { _id: 1 } }).catch(() => null);
    const e = this.etablissement;
    const res = r.residenceInfo || {};
    const lieu = [res.localisation, res.quartier, res.ville].filter(Boolean).join(', ');
    const carte = lieu ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${res.nom || ''} ${lieu}`.trim())}` : null;
    const contact = [
      e.telephone ? [t('Téléphone'), `<a href="tel:${esc(e.telephone.replace(/\s/g, ''))}" style="color:#0F1A2E;">${esc(e.telephone)}</a>`] : null,
      e.whatsapp ? ['WhatsApp', `<a href="https://wa.me/${esc(e.whatsapp.replace(/\D/g, ''))}" style="color:#0F1A2E;">${esc(e.whatsapp)}</a>`] : null,
      e.email ? ['Email', `<a href="mailto:${esc(e.email)}" style="color:#0F1A2E;">${esc(e.email)}</a>`] : null,
    ];
    const pourAutrui = r.voyageur && `${r.voyageur.prenom} ${r.voyageur.nom}`.trim() !== `${r.client.prenom} ${r.client.nom}`.trim();
    await this.envoyer({
      to: r.client.email,
      replyTo: this.adresseReponse,
      subject: t('C\'est demain ! Votre séjour à {residence}', { residence: res.nom || t('votre résidence') }),
      html: this.gabarit({
        titre: t('Votre séjour commence demain'),
        prevue: t('Arrivée le {date} à {residence}.', { date: date(r.dates.arrivee), residence: res.nom || t('votre résidence') }),
        contenu: `<p style="margin:0 0 12px;">${t('Bonjour {prenom},', { prenom: esc(r.client.prenom) })}</p>
          <p style="margin:0 0 12px;">${pourAutrui
            ? t('{prenom} est attendu(e) demain, le <strong>{date}</strong>, à <strong>{residence}</strong>. Voici tout ce qu\'il faut pour arriver sereinement.', { prenom: esc(r.voyageur.prenom), date: date(r.dates.arrivee), residence: esc(res.nom) })
            : t('Nous vous attendons demain, le <strong>{date}</strong>, à <strong>{residence}</strong>. Voici tout ce qu\'il faut pour arriver sereinement.', { date: date(r.dates.arrivee), residence: esc(res.nom) })}</p>
          ${this.details(this.lignesSejour(r, { montant: false }))}
          ${lieu ? `<p style="margin:0 0 12px;"><strong>${t('Adresse :')}</strong> ${esc(lieu)}${carte ? ` · <a href="${esc(carte)}" style="color:#0F1A2E;">${t('Ouvrir dans Google Maps')}</a>` : ''}</p>` : ''}
          <p style="margin:0 0 4px;">${t('<strong>Contact de {nom}</strong> (pour l\'heure d\'arrivée et la remise des clés) :', { nom: esc(e.nom) })}</p>
          ${this.details(contact)}
          ${livret ? `<p style="margin:0 0 12px;"><strong>${t('Votre livret d\'accueil est prêt')}</strong> : ${t('accès, clés, Wi-Fi et règles de la résidence, dans « Mes réservations ».')}</p>` : ''}
          <p style="margin:0;">${t('Pensez à prévenir de votre heure d\'arrivée. Bon séjour !')}</p>`,
        bouton: { texte: livret ? t('Ouvrir mon livret d\'accueil') : t('Voir ma réservation'), url: await this.lienGestion(r.client) },
      }),
    });
  }

  // Les dates attendues par un voyageur se sont libérées
  async sendAlerteDisponibilite(alerte) {
    const q = new URLSearchParams({ residence: String(alerte.residenceId), arrivee: alerte.arrivee, depart: alerte.depart });
    await this.envoyer({
      to: alerte.email,
      replyTo: this.adresseReponse,
      subject: `Bonne nouvelle : ${alerte.residenceNom} est libre à vos dates`,
      html: this.gabarit({
        titre: 'Vos dates se sont libérées',
        prevue: `${alerte.residenceNom} est libre du ${date(alerte.arrivee)} au ${date(alerte.depart)}.`,
        contenu: `<p style="margin:0 0 12px;">Bonjour,</p>
          <p style="margin:0 0 12px;"><strong>${esc(alerte.residenceNom)}</strong> est de nouveau libre du <strong>${date(alerte.arrivee)}</strong> au <strong>${date(alerte.depart)}</strong>, les dates pour lesquelles vous avez demandé une alerte.</p>
          <p style="margin:0;">Les dates ne sont pas bloquées pour vous : le premier qui réserve les obtient.</p>`,
        bouton: { texte: 'Réserver ces dates', url: `${urlSite()}/reservation?${q.toString()}` },
        note: 'Vous recevez cet email une seule fois, parce que vous avez demandé une alerte sur BABI RESIDENCE. Aucune autre alerte ne vous sera envoyée pour ces dates.',
      }),
    });
  }

  // ---------- Partenaires : résumé de la semaine ----------

  async sendResumeHebdo(entreprise, c, membres) {
    const court = (d) => new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
    const periode = `du ${court(c.debut)} au ${court(new Date(new Date(c.fin).getTime() - 86400000))}`;
    const arrivees = c.arrivees.length
      ? `<ul style="margin:0 0 12px;padding-left:20px;">${c.arrivees.slice(0, 8).map(a => `<li><strong>${court(a.arrivee)}</strong> · ${esc(a.residence)}${a.voyageur ? ` · ${esc(a.voyageur)}` : ''}</li>`).join('')}</ul>${c.arrivees.length > 8 ? `<p style="margin:0 0 12px;">et ${c.arrivees.length - 8} autres.</p>` : ''}`
      : '<p style="margin:0 0 12px;">Aucune arrivée prévue.</p>';
    const actions = [
      c.aTraiter ? `<li><strong>${c.aTraiter} demande${c.aTraiter > 1 ? 's' : ''} de réservation</strong> en attente de votre réponse</li>` : '',
      c.avisSansReponse ? `<li><strong>${c.avisSansReponse} avis</strong> sans réponse : répondre rassure les prochains voyageurs</li>` : '',
    ].filter(Boolean).join('');
    await this.envoyerAuxMembres(membres, (u) => ({
      subject: `Votre semaine sur BABI RESIDENCE - ${c.reservations} réservation${c.reservations > 1 ? 's' : ''}, ${c.occupation} % d'occupation`,
      html: this.gabarit({
        titre: 'Votre semaine en bref',
        prevue: `${entreprise.nom} ${periode} : ${c.reservations} réservations, ${c.occupation} % d'occupation, ${c.visites} visites.`,
        contenu: `<p style="margin:0 0 12px;">Bonjour ${esc(u.prenom)},</p>
          <p style="margin:0 0 12px;">Voici l'activité de <strong>${esc(entreprise.nom)}</strong> ${periode}.</p>
          ${this.details([
            ['Réservations reçues', `<strong>${c.reservations}</strong>${c.montant ? ` · ${fcfa(c.montant)}` : ''}`],
            ['Taux d\'occupation', `<strong>${c.occupation} %</strong> sur ${c.residences} résidence${c.residences > 1 ? 's' : ''}`],
            ['Avis reçus', c.avis ? `<strong>${c.avis}</strong> · note moyenne ${esc(String(c.noteMoyenne).replace('.', ','))}/5` : 'Aucun'],
            ['Vos annonces', `${c.affichages.toLocaleString('fr-FR')} affichages · ${c.visites.toLocaleString('fr-FR')} visites des fiches`],
            ['Boosters en cours', c.boosters.length ? c.boosters.map(b => `${esc(b.residence)} (jusqu'au ${court(b.fin)})`).join('<br>') : 'Aucun'],
          ])}
          ${actions ? `<p style="margin:0 0 4px;"><strong>À faire</strong></p><ul style="margin:0 0 12px;padding-left:20px;">${actions}</ul>` : ''}
          <p style="margin:0 0 4px;"><strong>Arrivées des 7 prochains jours</strong></p>
          ${arrivees}`,
        bouton: { texte: 'Ouvrir mon espace', url: `${urlSite()}/admin/dashboard` },
        note: 'Pour ne plus recevoir ce résumé, décochez « Résumé de la semaine » dans Paramètres de votre espace.',
      }),
    }));
  }

  // ---------- Booster de visibilité ----------

  /** Lignes communes : campagne, période ; et résultats (affichages, visites, réservations, coût par résultat). */
  lignesBooster(b) {
    const OBJ = { visites: 'Plus de visites de la fiche', reservations: 'Plus de réservations' };
    return [
      ['Référence', esc(b.reference)],
      ['Résidence', esc(b.residenceNom)],
      ['Campagne', `${esc(OBJ[b.objectif] || b.objectif)} · ${fcfa(b.budgetJour)} par jour × ${esc(b.duree)} jours`],
      ['Période', `du ${date(b.debut)} au ${date(b.fin)}`],
    ];
  }

  lignesResultats(b, r) {
    if (!r) return [];
    const resultat = b.objectif === 'reservations' ? r.reservations : r.visites;
    return [
      ['Affichages', esc(r.affichages.toLocaleString('fr-FR'))],
      ['Visites de la fiche', esc(r.visites.toLocaleString('fr-FR'))],
      ['Réservations', `${esc(r.reservations)}${r.montantReservations ? ` (${fcfa(r.montantReservations)})` : ''}`],
      [`Coût par ${b.objectif === 'reservations' ? 'réservation' : 'visite'}`, resultat ? fcfa(Math.round(b.montant / resultat)) : '—'],
    ];
  }

  envoyerAuxMembres(membres, message) {
    return require('./Tenant').run(require('./Tenant').PRINCIPALE, () => Promise.all((membres || []).map(u => this.envoyer({ to: u.email, ...message(u) }))));
  }

  // Reçu : paiement reçu, booster actif (ou prolongation programmée)
  async sendBoosterActive(b, membres) {
    const MOYENS = { geniuspay: 'Paiement en ligne (GeniusPay)', mobile_money: 'Mobile Money', virement: 'Virement', especes: 'Espèces', autre: 'Autre' };
    const programme = b.statut === 'programme';
    await this.envoyerAuxMembres(membres, (u) => ({
      subject: `Reçu ${b.reference} - booster ${programme ? 'programmé' : 'actif'} pour ${b.residenceNom}`,
      html: this.gabarit({
        titre: programme ? 'Prolongation programmée' : 'Votre booster est actif',
        prevue: `Paiement de ${fcfa(b.montant)} reçu pour ${b.residenceNom}.`,
        contenu: `<p style="margin:0 0 12px;">Bonjour ${esc(u.prenom)},</p>
          <p style="margin:0 0 12px;">Nous avons bien reçu votre paiement. ${programme
            ? `La prolongation commencera le <strong>${date(b.debut)}</strong>, à la fin du booster en cours.`
            : `<strong>${esc(b.residenceNom)}</strong> est mise en avant sur BABI RESIDENCE avec la mention « Sponsorisé » jusqu'au <strong>${date(b.fin)}</strong>.`}</p>
          ${this.details([
            ...this.lignesBooster(b),
            ['Montant payé', `<strong>${fcfa(b.montant)}</strong>`],
            ['Moyen de paiement', esc(MOYENS[b.paiement?.moyen] || b.paiement?.moyen || '—')],
            ['Référence du paiement', esc(b.paiement?.reference || '—')],
          ])}
          <p style="margin:0;">Conservez cet email : il vaut reçu. Les résultats de la campagne sont visibles à tout moment dans votre espace.</p>`,
        bouton: { texte: 'Voir mes boosters', url: `${urlSite()}/admin/visibilite` },
      }),
    }));
  }

  // 2 jours avant la fin : résultats et proposition de prolonger
  async sendBoosterFinProche(b, resultats, membres) {
    await this.envoyerAuxMembres(membres, (u) => ({
      subject: `Votre booster se termine le ${date(b.fin)} - ${b.residenceNom}`,
      html: this.gabarit({
        titre: 'Votre booster se termine bientôt',
        prevue: `${b.residenceNom} : ${resultats?.visites || 0} visites et ${resultats?.reservations || 0} réservations depuis le début.`,
        contenu: `<p style="margin:0 0 12px;">Bonjour ${esc(u.prenom)},</p>
          <p style="margin:0 0 12px;">Le booster de <strong>${esc(b.residenceNom)}</strong> se termine le <strong>${date(b.fin)}</strong>. Voici ses résultats jusqu'ici :</p>
          ${this.details([...this.lignesResultats(b, resultats), ['Période', `du ${date(b.debut)} au ${date(b.fin)}`]])}
          <p style="margin:0;">Prolongez maintenant : la nouvelle période commencera exactement à la fin de celle-ci, sans interruption de la mise en avant.</p>`,
        bouton: { texte: 'Prolonger le booster', url: `${urlSite()}/admin/visibilite` },
        note: 'Vous recevez cet email parce que vous gérez cette résidence sur BABI RESIDENCE.',
      }),
    }));
  }

  // Fin de campagne : bilan
  async sendBoosterBilan(b, resultats, membres, suite) {
    await this.envoyerAuxMembres(membres, (u) => ({
      subject: `Bilan du booster ${b.reference} - ${b.residenceNom}`,
      html: this.gabarit({
        titre: 'Bilan de votre booster',
        prevue: `${resultats?.affichages || 0} affichages, ${resultats?.visites || 0} visites, ${resultats?.reservations || 0} réservations.`,
        contenu: `<p style="margin:0 0 12px;">Bonjour ${esc(u.prenom)},</p>
          <p style="margin:0 0 12px;">La campagne de <strong>${esc(b.residenceNom)}</strong> est terminée. Voici son bilan :</p>
          ${this.details([...this.lignesBooster(b), ['Montant', fcfa(b.montant)], ...this.lignesResultats(b, resultats)])}
          <p style="margin:0;">${suite
            ? `La prolongation ${esc(suite.reference)} a pris le relais : la résidence reste mise en avant jusqu'au <strong>${date(suite.fin)}</strong>.`
            : 'La résidence n\'est plus mise en avant. Vous pouvez relancer une campagne à tout moment depuis votre espace.'}</p>`,
        bouton: { texte: suite ? 'Voir mes boosters' : 'Relancer un booster', url: `${urlSite()}/admin/visibilite` },
      }),
    }));
  }

  // ---------- Module financier ----------

  async sendAlerteFinance(sujet, message) {
    await require('./Tenant').run(require('./Tenant').PRINCIPALE, () => this.envoyer({
      to: this.destinataireAdmin,
      subject: sujet,
      html: this.gabarit({ titre: sujet, prevue: message, contenu: `<p style="margin:0;">${esc(message)}</p>`, bouton: { texte: 'Ouvrir les finances', url: `${urlSite()}/admin/finances` } }),
    }));
  }

  // ---------- Messagerie ----------

  /**
   * Nouveau message dans la conversation d'une réservation (au plus un email par période, voir MessageService).
   * destinataire : 'voyageur' (email du client) ou 'partenaire' (email des alertes de l'entreprise).
   */
  async sendNouveauMessage(r, message, destinataire) {
    const res = r.residenceInfo || {};
    const extrait = message.texte.length > 400 ? `${message.texte.slice(0, 400)}…` : message.texte;
    const citation = `<blockquote style="margin:0 0 16px;padding:12px 16px;background:#F4F2EE;border-left:3px solid ${ACCENT};white-space:pre-wrap;">${esc(extrait)}</blockquote>`;
    if (destinataire === 'voyageur') {
      await Langue.avec(r.langue, async () => this.envoyer({
        to: r.client.email,
        subject: t('Nouveau message de {etablissement} · {residence}', { etablissement: this.nomEtablissement, residence: res.nom || t('votre réservation') }),
        html: this.gabarit({
          titre: t('Vous avez un nouveau message'),
          prevue: extrait.slice(0, 120),
          contenu: `<p style="margin:0 0 12px;">${t('Bonjour {prenom},', { prenom: esc(r.client.prenom) })}</p>
            <p style="margin:0 0 12px;">${t('<strong>{auteur}</strong> vous a écrit au sujet de votre réservation à <strong>{residence}</strong> (réf. {reference}) :', { auteur: esc(message.auteurNom || this.nomEtablissement), residence: esc(res.nom), reference: esc(r.id) })}</p>
            ${citation}
            <p style="margin:0;">${t('Répondez depuis « Mes réservations ». Pour votre sécurité, ne versez jamais d\'argent en dehors du site.')}</p>`,
          bouton: { texte: t('Lire et répondre'), url: await this.lienGestion(r.client) },
        }),
      }));
      return;
    }
    await this.envoyer({
      to: this.destinataireAdmin,
      subject: `Message de ${r.client.prenom} ${r.client.nom} · ${res.nom || r.id}`,
      html: this.gabarit({
        titre: 'Nouveau message d\'un voyageur',
        prevue: extrait.slice(0, 120),
        contenu: `<p style="margin:0 0 12px;"><strong>${esc(r.client.prenom)} ${esc(r.client.nom)}</strong> vous a écrit au sujet de la réservation ${esc(r.id)} (${esc(res.nom)}, du ${date(r.dates.arrivee)} au ${date(r.dates.depart)}) :</p>
          ${citation}
          <p style="margin:0;">Répondez depuis votre espace partenaire : la conversation reste enregistrée avec la réservation.</p>`,
        bouton: { texte: 'Répondre', url: `${urlSite()}/admin/messages?reservation=${encodeURIComponent(r.id)}` },
      }),
    });
  }

  // ---------- Surveillance ----------

  /** Erreur serveur en production (voir Surveillance) : à la plateforme, ou à ALERTES_EMAIL. */
  async sendIncident(incident) {
    const Tenant = require('./Tenant');
    const quand = (d) => new Date(d).toLocaleString('fr-FR', { timeZone: 'Africa/Abidjan' });
    await Tenant.run(Tenant.PRINCIPALE, () => this.envoyer({
      to: (process.env.ALERTES_EMAIL || '').trim() || this.destinataireAdmin,
      subject: `⚠️ Erreur sur le serveur : ${incident.route}`.slice(0, 150),
      html: this.gabarit({
        titre: 'Erreur sur le serveur',
        prevue: incident.message,
        contenu: `<p style="margin:0;">Une erreur s'est produite sur l'API. Vous ne recevrez pas d'autre email pour cette même erreur pendant une heure ; les répétitions sont comptées.</p>
          ${this.details([
            ['Où', esc(incident.route)],
            ...(incident.statut ? [['Réponse', esc(String(incident.statut))]] : []),
            ['Erreur', esc(incident.message)],
            ['Occurrences', esc(String(incident.nombre))],
            ['Première fois', esc(quand(incident.premiereFois))],
            ['Dernière fois', esc(quand(incident.derniereFois))],
          ])}
          ${incident.pile ? `<pre style="white-space:pre-wrap;font-size:12px;background:#f4f4f4;padding:12px;border-radius:6px;margin:16px 0 0;">${esc(incident.pile.slice(0, 1500))}</pre>` : ''}
          <p style="margin:16px 0 0;font-size:13px;color:#666;">Journaux complets : tableau de bord Render, onglet « Logs ».</p>`,
      }),
    }));
  }

  // ---------- Vérification des résidences ----------

  async sendAlerteVerification(residence, evenement, signalement = null) {
    const MOTIFS = { fausse_annonce: 'Fausse annonce', photos_trompeuses: 'Photos trompeuses', adresse: 'Adresse inexistante ou fausse', paiement_hors_plateforme: 'Paiement demandé hors de BABI RESIDENCE', autre: 'Autre' };
    const entreprise = require('./EntrepriseService').nom(residence.entrepriseId) || '—';
    const titres = {
      soumission: [`Résidence à vérifier : ${residence.nom}`, 'Un dossier de vérification vous attend.'],
      modification: [`Résidence modifiée, à revérifier : ${residence.nom}`, 'L\'adresse, les photos ou les justificatifs ont changé : la résidence est retirée du site jusqu\'à votre décision.'],
      signalement: [`Annonce signalée : ${residence.nom}`, 'Un visiteur a signalé cette annonce.'],
    };
    const [sujet, intro] = titres[evenement] || titres.soumission;
    await require('./Tenant').run(require('./Tenant').PRINCIPALE, () => this.envoyer({
      to: this.destinataireAdmin,
      ...(signalement?.email ? { replyTo: signalement.email } : {}),
      subject: sujet,
      html: this.gabarit({
        titre: sujet,
        prevue: intro,
        contenu: `<p style="margin:0;">${esc(intro)}</p>
          ${this.details([
            ['Résidence', `${esc(residence.nom)} (n° ${esc(residence.id)})`],
            ['Entreprise', esc(entreprise)],
            signalement ? ['Motif', esc(MOTIFS[signalement.motif] || signalement.motif)] : null,
            signalement?.message ? ['Message', esc(signalement.message)] : null,
            signalement?.email ? ['Contact', esc(signalement.email)] : null,
          ])}`,
        bouton: { texte: 'Ouvrir les vérifications', url: `${urlSite()}/admin/verifications` },
      }),
    }));
  }

  async sendDecisionVerification(residence, motif, gestionnaires) {
    const textes = {
      verifiee: ['Votre résidence est vérifiée', 'Elle est maintenant visible sur BABI RESIDENCE avec le badge « Résidence vérifiée ».'],
      a_completer: ['Votre dossier est à compléter', 'Notre équipe a besoin d\'éléments supplémentaires avant de vérifier votre résidence.'],
      refusee: ['Votre résidence n\'a pas été validée', 'Elle ne sera pas publiée en l\'état. Vous pouvez corriger le dossier et le renvoyer.'],
      suspendue: ['Votre résidence est suspendue', 'Elle n\'est plus visible sur le site. Contactez-nous pour en savoir plus.'],
    };
    const t = textes[residence.statutVerification];
    if (!t) return;
    await require('./Tenant').run(require('./Tenant').PRINCIPALE, () => Promise.all(gestionnaires.map(u => this.envoyer({
      to: u.email,
      subject: `${t[0]} - ${residence.nom}`,
      html: this.gabarit({
        titre: t[0],
        prevue: t[1],
        contenu: `<p style="margin:0 0 12px;">Bonjour ${esc(u.prenom)},</p>
          <p style="margin:0;">Résidence <strong>${esc(residence.nom)}</strong> : ${esc(t[1])}</p>
          ${motif ? `<p style="margin:12px 0 0;">Message de l'équipe : ${esc(motif)}</p>` : ''}`,
        bouton: { texte: 'Ouvrir le dossier', url: `${urlSite()}/admin/residences/${residence.id}/verification` },
      }),
    }))));
  }

  // ---------- Statut de la réservation ----------

  async sendStatusEmail(reservation, { message = null } = {}) {
    return Langue.avec(reservation.langue, async () => {
      const confirmee = reservation.statut === 'confirmee';
      const nomResidence = reservation.residenceInfo?.nom || t('votre résidence');
      await this.envoyer({
        to: reservation.client.email,
        replyTo: this.adresseReponse,
        subject: confirmee
          ? t('Réservation confirmée - {residence}', { residence: nomResidence })
          : t('Réservation annulée - {residence}', { residence: nomResidence }),
        html: this.generateStatusEmailHTML(reservation, message, await this.lienGestion(reservation.client)),
      });
    });
  }

  generateStatusEmailHTML(r, message = null, lien = `${urlSite()}/mes-reservations`) {
    const confirmee = r.statut === 'confirmee';
    const acompte = require('./paiement/acompte');
    const etat = acompte.etatAcompte(r);
    const blocs = [];

    if (message) blocs.push(`<p style="margin:0 0 12px;"><strong>${t('Message de notre équipe :')}</strong> ${esc(message)}</p>`);

    if (confirmee && etat.possible) {
      blocs.push(`<p style="margin:0 0 8px;">${t('Pour garantir votre séjour, réglez un acompte de <strong>{montant}</strong> ({pourcentage} % du séjour) {moyens}.', { montant: fcfa(etat.montant), pourcentage: etat.pourcentage, moyens: phraseMoyensDisponibles(etat.moyens) })}</p>
        <p style="margin:0;">${t('Le solde se règle ensuite en ligne ou à votre arrivée.')}</p>`);
    }

    if (!confirmee) {
      if (r.acompte?.paye) blocs.push(`<p style="margin:0 0 12px;">${phraseRemboursementAcompte(r)}</p>`);
      if (r.solde?.paye) blocs.push(`<p style="margin:0 0 12px;">${t('Le solde de {montant} que vous aviez réglé vous sera intégralement remboursé par notre équipe, qui vous contactera.', { montant: fcfa(r.solde.montant) })}</p>`);
    }

    return this.gabarit({
      titre: confirmee ? t('Votre réservation est confirmée') : t('Votre réservation est annulée'),
      prevue: confirmee
        ? (r.residenceInfo?.nom ? t('{residence} vous attend.', { residence: r.residenceInfo.nom }) : t('Votre résidence vous attend.'))
        : t('Votre réservation a été annulée.'),
      contenu: `<p style="margin:0 0 12px;">${t('Bonjour {prenom},', { prenom: esc(r.client.prenom) })}</p>
        <p style="margin:0 0 12px;">${confirmee
          ? t('Bonne nouvelle : votre séjour est confirmé. Nous avons hâte de vous accueillir.')
          : t('Votre réservation a été annulée. N\'hésitez pas à nous contacter ou à choisir d\'autres dates.')}</p>
        ${this.details(this.lignesSejour(r))}
        ${blocs.join('')}`,
      bouton: confirmee
        ? { texte: etat.possible ? t('Payer l\'acompte') : t('Gérer ma réservation'), url: lien }
        : { texte: t('Voir nos résidences'), url: `${urlSite()}/residences` },
    });
  }

  // ---------- Annulation ----------

  async sendDemandeAnnulationAdmin(r) {
    await this.envoyer({
      to: this.destinataireAdmin,
      replyTo: r.client.email,
      subject: `Demande d'annulation - ${r.client.prenom} ${r.client.nom} (${r.residenceInfo?.nom})`,
      html: this.gabarit({
        titre: 'Demande d\'annulation',
        prevue: `${r.client.prenom} ${r.client.nom} demande l'annulation de son séjour.`,
        contenu: `<p style="margin:0 0 12px;"><strong>${esc(r.client.prenom)} ${esc(r.client.nom)}</strong> demande l'annulation de son séjour.</p>
          ${this.details([
            ...this.lignesSejour(r),
            ['Client', `<a href="mailto:${esc(r.client.email)}" style="color:${ACCENT};">${esc(r.client.email)}</a><br>${esc(r.client.telephone)}`],
            ['Motif', r.demandeAnnulation?.motif ? esc(r.demandeAnnulation.motif) : '<span style="color:#8A8F93;">Non précisé</span>'],
            r.acompte?.paye ? ['Acompte', `${fcfa(r.acompte.montant)} payé ${libelleMoyen(r.acompte.methode)}`] : null,
            r.solde?.paye ? ['Solde', `${fcfa(r.solde.montant)} déjà réglé`] : null,
          ])}
          <p style="margin:0;">Acceptez ou refusez la demande depuis le tableau de bord.</p>`,
        bouton: { texte: 'Ouvrir le tableau de bord', url: `${urlSite()}/admin/reservations` },
      }),
    });
  }

  async sendRefusAnnulation(r) {
    return Langue.avec(r.langue, async () => this.envoyer({
      to: r.client.email,
      replyTo: this.adresseReponse,
      subject: t('Votre demande d\'annulation - {residence}', { residence: r.residenceInfo?.nom }),
      html: this.gabarit({
        titre: t('Votre réservation est maintenue'),
        prevue: t('Votre demande d\'annulation n\'a pas pu être acceptée.'),
        contenu: `<p style="margin:0 0 12px;">${t('Bonjour {prenom},', { prenom: esc(r.client.prenom) })}</p>
          <p style="margin:0 0 12px;">${t('Votre demande d\'annulation n\'a pas pu être acceptée : votre réservation est maintenue.')}</p>
          ${r.demandeAnnulation?.reponse ? `<p style="margin:0 0 12px;"><strong>${t('Message de notre équipe :')}</strong> ${esc(r.demandeAnnulation.reponse)}</p>` : ''}
          ${this.details(this.lignesSejour(r))}
          <p style="margin:0;">${t('Pour en discuter, répondez simplement à cet email.')}</p>`,
        bouton: { texte: t('Gérer ma réservation'), url: await this.lienGestion(r.client) },
      }),
    }));
  }

  // ---------- Acompte ----------

  async sendAcompteRecu(r) {
    return Langue.avec(r.langue, async () => {
      const a = r.acompte;
      const reste = Math.max(0, (Number(r.prixTotal) || 0) - (Number(a.montant) || 0));
      await this.envoyer({
        to: r.client.email,
        replyTo: this.adresseReponse,
        subject: t('Reçu de votre acompte - {residence}', { residence: r.residenceInfo?.nom }),
        html: this.gabarit({
          titre: t('Acompte reçu, votre séjour est garanti'),
          prevue: t('Nous avons bien reçu votre acompte de {montant}.', { montant: fcfa(a.montant) }),
          contenu: `<p style="margin:0 0 12px;">${t('Bonjour {prenom},', { prenom: esc(r.client.prenom) })}</p>
            <p style="margin:0 0 12px;">${t('Nous avons bien reçu votre acompte. Votre séjour est garanti.')}</p>
            ${this.details([
              ...this.lignesSejour(r),
              [t('Acompte réglé'), `<strong>${fcfa(a.montant)}</strong>`],
              [t('Moyen de paiement'), esc(nomMoyen(a.methode))],
              [t('Date du paiement'), date(a.payeLe)],
              [t('Référence du paiement'), esc(referencePaiement(a))],
              [t('Reste à régler'), `<strong>${fcfa(reste)}</strong>`],
            ])}
            <p style="margin:0;">${t('Le solde de {montant} se règle en ligne depuis « Mes réservations » ou à votre arrivée, comme vous le préférez.', { montant: fcfa(reste) })}</p>`,
          bouton: { texte: t('Gérer ma réservation'), url: await this.lienGestion(r.client) },
          note: esc(acompteConditions()),
        }),
      });
    });
  }

  async sendAcompteRecuAdmin(r) {
    const a = r.acompte;
    await this.envoyer({
      to: this.destinataireAdmin,
      replyTo: r.client.email,
      subject: `Acompte reçu - ${r.client.prenom} ${r.client.nom} (${fcfa(a.montant)})`,
      html: this.gabarit({
        titre: 'Acompte reçu',
        prevue: `${r.client.prenom} ${r.client.nom} a réglé ${fcfa(a.montant)}.`,
        contenu: `<p style="margin:0 0 12px;"><strong>${esc(r.client.prenom)} ${esc(r.client.nom)}</strong> a réglé l'acompte de son séjour.</p>
          ${this.details([
            ...this.lignesSejour(r),
            ['Acompte', `<strong>${fcfa(a.montant)}</strong>`],
            ['Moyen de paiement', esc(nomMoyen(a.methode))],
            ['Référence', esc(referencePaiement(a, { admin: true }))],
          ])}`,
        bouton: { texte: 'Ouvrir le tableau de bord', url: `${urlSite()}/admin/reservations` },
      }),
    });
  }

  async sendRemboursementEffectue(r) {
    return Langue.avec(r.langue, async () => {
      const a = r.acompte;
      const rb = a.remboursement || {};
      const partiel = rb.pourcentage && rb.pourcentage < 100;
      await this.envoyer({
        to: r.client.email,
        replyTo: this.adresseReponse,
        subject: t('Remboursement de votre acompte - {residence}', { residence: r.residenceInfo?.nom }),
        html: this.gabarit({
          titre: t('Votre acompte a été remboursé'),
          prevue: t('{montant} vous ont été remboursés.', { montant: fcfa(rb.montant ?? a.montant) }),
          contenu: `<p style="margin:0 0 12px;">${t('Bonjour {prenom},', { prenom: esc(r.client.prenom) })}</p>
            <p style="margin:0 0 12px;">${partiel
              ? t('Suite à l\'annulation de votre réservation, nous vous avons remboursé {pourcentage} % de votre acompte, conformément aux conditions d\'annulation.', { pourcentage: rb.pourcentage })
              : t('Suite à l\'annulation de votre réservation, nous vous avons remboursé votre acompte.')}</p>
            ${this.details([
              [t('Référence'), esc(r.id)],
              [t('Résidence'), esc(r.residenceInfo?.nom)],
              [t('Montant remboursé'), `<strong>${fcfa(rb.montant ?? a.montant)}</strong>${partiel ? ` <span style="color:#8A8F93;">${t('sur {montant}', { montant: fcfa(a.montant) })}</span>` : ''}`],
              [t('Remboursé'), esc(libelleRemboursement(a))],
              rb.reference ? [t('Référence du remboursement'), esc(rb.reference)] : null,
            ])}
            <p style="margin:0;">${t('Selon votre banque ou votre opérateur, le montant peut apparaître sur votre compte sous quelques heures.')}</p>`,
        }),
      });
    });
  }

  // ---------- Solde ----------

  async sendSoldeRecu(r) {
    return Langue.avec(r.langue, async () => {
      const s = r.solde;
      await this.envoyer({
        to: r.client.email,
        replyTo: this.adresseReponse,
        subject: t('Reçu de paiement : séjour réglé - {residence}', { residence: r.residenceInfo?.nom }),
        html: this.gabarit({
          titre: t('Votre séjour est entièrement réglé'),
          prevue: t('Nous avons bien reçu le solde de {montant}.', { montant: fcfa(s.montant) }),
          contenu: `<p style="margin:0 0 12px;">${t('Bonjour {prenom},', { prenom: esc(r.client.prenom) })}</p>
            <p style="margin:0 0 12px;">${t('Nous avons bien reçu le solde de votre séjour. Rien ne vous sera demandé à l\'arrivée.')}</p>
            ${this.details([
              ...this.lignesSejour(r),
              [t('Acompte'), fcfa(r.acompte?.montant)],
              [t('Solde réglé'), `<strong>${fcfa(s.montant)}</strong>`],
              [t('Moyen de paiement'), esc(nomMoyen(s.methode))],
              [t('Date du paiement'), date(s.payeLe)],
              [t('Référence du paiement'), esc(s.reference || s.txId)],
            ])}`,
          bouton: { texte: t('Gérer ma réservation'), url: await this.lienGestion(r.client) },
        }),
      });
    });
  }

  async sendSoldeRecuAdmin(r) {
    const s = r.solde;
    await this.envoyer({
      to: this.destinataireAdmin,
      replyTo: r.client.email,
      subject: `Solde reçu - ${r.client.prenom} ${r.client.nom} (${fcfa(s.montant)})`,
      html: this.gabarit({
        titre: 'Solde reçu en ligne',
        prevue: `Le séjour de ${r.client.prenom} ${r.client.nom} est entièrement réglé.`,
        contenu: `<p style="margin:0 0 12px;"><strong>${esc(r.client.prenom)} ${esc(r.client.nom)}</strong> a réglé le solde : le séjour est entièrement payé.</p>
          ${this.details([
            ...this.lignesSejour(r),
            ['Solde', `<strong>${fcfa(s.montant)}</strong>`],
            ['Moyen de paiement', esc(nomMoyen(s.methode))],
            ['Référence', esc(s.reference || s.txId)],
          ])}`,
        bouton: { texte: 'Ouvrir le tableau de bord', url: `${urlSite()}/admin/reservations` },
      }),
    });
  }

  // Service de notation : invitation après le départ
  async sendInvitationAvis(r) {
    return Langue.avec(r.langue, async () => {
      const nomResidence = r.residenceInfo?.nom || t('votre résidence');
      await this.envoyer({
        to: r.client.email,
        replyTo: this.adresseReponse,
        subject: t('Comment s\'est passé votre séjour ? - {residence}', { residence: nomResidence }),
        html: this.gabarit({
          titre: t('Comment s\'est passé votre séjour ?'),
          prevue: t('Notez {residence} en une minute.', { residence: nomResidence }),
          contenu: `<p style="margin:0 0 12px;">${t('Bonjour {prenom},', { prenom: esc(r.client.prenom) })}</p>
            <p style="margin:0 0 12px;">${t('Merci d\'avoir séjourné à <strong>{residence}</strong>. Votre avis aide les prochains voyageurs à choisir, et le partenaire à s\'améliorer.', { residence: esc(nomResidence) })}</p>
            <p style="margin:0;">${t('Une note de 1 à 5 étoiles, quatre critères (propreté, conformité à l\'annonce, accueil, rapport qualité-prix) et, si vous le souhaitez, un commentaire.')}</p>`,
          bouton: { texte: t('Noter mon séjour'), url: await this.lienGestion(r.client) },
          note: t('Vous pouvez noter ce séjour pendant {jours} jours après votre départ.', { jours: require('./AvisService').DELAI_JOURS }),
        }),
      });
    });
  }

  async sendRappelSolde(r) {
    return Langue.avec(r.langue, async () => {
      const reste = Math.max(0, (Number(r.prixTotal) || 0) - (Number(r.acompte?.montant) || 0));
      const etat = require('./paiement/acompte').etatSolde(r);
      await this.envoyer({
        to: r.client.email,
        replyTo: this.adresseReponse,
        subject: t('Votre séjour approche - {residence}', { residence: r.residenceInfo?.nom }),
        html: this.gabarit({
          titre: t('Votre séjour approche'),
          prevue: t('Arrivée le {date}. Il reste {montant} à régler.', { date: date(r.dates.arrivee), montant: fcfa(reste) }),
          contenu: `<p style="margin:0 0 12px;">${t('Bonjour {prenom},', { prenom: esc(r.client.prenom) })}</p>
            <p style="margin:0 0 12px;">${t('Nous avons hâte de vous accueillir le {date}. Il reste <strong>{montant}</strong> à régler pour votre séjour.', { date: date(r.dates.arrivee), montant: fcfa(reste) })}</p>
            ${this.details(this.lignesSejour(r))}
            <p style="margin:0;">${etat.moyens?.length
              ? t('Vous pouvez le régler dès maintenant en ligne {moyens}, ou à votre arrivée.', { moyens: phraseMoyensDisponibles(etat.moyens) })
              : t('Il se règle à votre arrivée.')}</p>`,
          bouton: etat.moyens?.length ? { texte: t('Payer le solde en ligne'), url: await this.lienGestion(r.client) } : null,
        }),
      });
    });
  }

  // Tester la connexion email
  async testConnection() {
    if (this.mode === 'brevo') {
      try {
        const response = await fetch('https://api.brevo.com/v3/account', {
          headers: { 'api-key': process.env.BREVO_API_KEY.trim(), Accept: 'application/json' },
          signal: AbortSignal.timeout(DELAI_ENVOI_MS),
        });
        return response.ok;
      } catch {
        return false;
      }
    }
    if (!this.transporter) {
      return false;
    }

    try {
      await this.transporter.verify();
      return true;
    } catch (error) {
      console.error('Erreur de connexion email:', error);
      return false;
    }
  }
}

module.exports = EmailService;
