import React, { useEffect } from 'react';
import { FaPrint, FaTimes } from 'react-icons/fa';
import './DocumentSejour.css';
import useLangue, { locale } from '../i18n';

const fcfa = (n) => `${Math.round(Number(n) || 0).toLocaleString(locale())} FCFA`;
const date = (d) => (d ? new Date(String(d).length === 10 ? `${d}T00:00:00` : d).toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric' }) : '—');

/** Imprime seulement le document (le navigateur propose « Enregistrer en PDF »). */
export const imprimerDocument = () => {
  document.body.classList.add('impression-facture');
  const fin = () => { document.body.classList.remove('impression-facture'); window.removeEventListener('afterprint', fin); };
  window.addEventListener('afterprint', fin);
  window.print();
};

/**
 * Facture ou reçu d'un séjour, en fenêtre, à imprimer ou enregistrer en PDF.
 * `doc` : réponse de /facture (voir backend/services/FactureService.js).
 */
const DocumentSejour = ({ doc, onFermer }) => {
  const { t, pluriel } = useLangue();
  useEffect(() => {
    const touche = (e) => { if (e.key === 'Escape') onFermer(); };
    document.addEventListener('keydown', touche);
    return () => document.removeEventListener('keydown', touche);
  }, [onFermer]);

  const e = doc.emetteur;
  const c = doc.client;
  const s = doc.sejour;
  const legal = [e.formeJuridique, e.capitalSocial && `Capital ${e.capitalSocial}`, e.rccm && `RCCM ${e.rccm}`, e.ncc && `NCC ${e.ncc}`].filter(Boolean);

  return (
    <div className="facture-voile" onClick={(ev) => { if (ev.target === ev.currentTarget) onFermer(); }}>
      <article className="facture-page" role="dialog" aria-modal="true" aria-label={`${t(doc.titre)} ${doc.numero}`}>
        <div className="facture-actions sans-impression">
          <button type="button" className="btn btn-primary btn-sm" onClick={imprimerDocument}><FaPrint aria-hidden="true" /> {t('Imprimer ou enregistrer en PDF')}</button>
          <button type="button" className="facture-fermer" onClick={onFermer} aria-label={t('Fermer')}><FaTimes /></button>
        </div>

        <header className="facture-tete">
          <div>
            <p className="facture-emetteur">{e.nom}</p>
            {e.nomCommercial && e.nomCommercial !== e.nom && <p>{e.nomCommercial}</p>}
            {e.adresse && <p>{e.adresse}</p>}
            {(e.telephone || e.email) && <p>{[e.telephone, e.email].filter(Boolean).join(' · ')}</p>}
            {legal.length > 0 && <p className="facture-legal">{legal.join(' · ')}</p>}
          </div>
          <div className="facture-titre">
            <h2>{t(doc.titre)}</h2>
            <p>{t('N°')} <b>{doc.numero}</b></p>
            <p>{t('Émis le {date}', { date: date(doc.emiseLe) })}</p>
            <p className={`facture-statut ${doc.statut === 'Acquittée' ? 'ok' : ''}`}>{t(doc.statut)}</p>
          </div>
        </header>

        <section className="facture-blocs">
          <div>
            <h3>{c.societe ? t('Facturé à') : t('Client')}</h3>
            {c.societe && <p><b>{c.societe}</b></p>}
            {c.adresse && <p>{c.adresse}</p>}
            {c.ncc && <p>NCC {c.ncc}</p>}
            <p>{c.societe ? t('À l\'attention de {nom}', { nom: c.nom }) : <b>{c.nom}</b>}</p>
            <p>{c.email}{c.telephone ? ` · ${c.telephone}` : ''}</p>
          </div>
          <div>
            <h3>{t('Séjour')}</h3>
            <p><b>{s.residence}</b>{s.lieu ? `, ${s.lieu}` : ''}</p>
            <p>{t('Du {debut} au {fin}', { debut: date(s.arrivee), fin: date(s.depart) })} · {pluriel(s.nuits, 'nuit', 'nuits')}{s.personnes ? ` · ${t('{n} pers.', { n: s.personnes })}` : ''}</p>
            {s.voyageur && <p>{t('Voyageur : {nom}', { nom: s.voyageur })}</p>}
            <p>{t('Réservation {ref}', { ref: s.reference })}</p>
          </div>
        </section>

        <table className="facture-table">
          <thead><tr><th scope="col">{t('Désignation')}</th><th scope="col">{t('Nuits')}</th><th scope="col">{t('Prix / nuit')}</th><th scope="col">{t('Montant')}</th></tr></thead>
          <tbody>
            {doc.lignes.map((l, i) => (
              <tr key={i}><td>{l.libelle}</td><td>{l.quantite}</td><td>{fcfa(l.prixUnitaire)}</td><td>{fcfa(l.montant)}</td></tr>
            ))}
          </tbody>
          <tfoot>
            {(doc.reduction || doc.promo) && !doc.reduction && <tr><td colSpan={3}>{t('Sous-total')}</td><td>{fcfa(doc.sousTotal)}</td></tr>}
            {doc.reduction && <>
              <tr><td colSpan={3}>{t('Sous-total')}</td><td>{fcfa(doc.sousTotal)}</td></tr>
              <tr><td colSpan={3}>{doc.reduction.libelle}</td><td>−{fcfa(doc.reduction.montant)}</td></tr>
            </>}
            {doc.promo && <tr><td colSpan={3}>{doc.promo.libelle}</td><td>−{fcfa(doc.promo.montant)}</td></tr>}
            <tr className="facture-total"><td colSpan={3}>{t('Total du séjour')}</td><td>{fcfa(doc.total)}</td></tr>
          </tfoot>
        </table>

        <section className="facture-paiements">
          <h3>{t('Paiements reçus')}</h3>
          <table className="facture-table">
            <tbody>
              {doc.paiements.map((p, i) => (
                <tr key={i}><td>{t(p.libelle)} · {date(p.date)} · {t(p.moyen)}{p.reference ? <small> ({t('réf. {ref}', { ref: p.reference })})</small> : null}</td><td>{fcfa(p.montant)}</td></tr>
              ))}
              {doc.remboursements.map((p, i) => (
                <tr key={`r${i}`}><td>{t(p.libelle)} · {date(p.date)}</td><td>−{fcfa(p.montant)}</td></tr>
              ))}
            </tbody>
            <tfoot>
              <tr><td>{t('Total réglé')}</td><td>{fcfa(doc.paye)}</td></tr>
              {doc.reste > 0 && <tr className="facture-total"><td>{t('Reste à régler')}</td><td>{fcfa(doc.reste)}</td></tr>}
            </tfoot>
          </table>
        </section>

        <footer className="facture-pied">
          <p>{t('Montants en francs CFA (XOF). Paiements en ligne encaissés pour le compte de {partenaire} par {plateforme}.', { partenaire: e.nomCommercial || e.nom, plateforme: `${doc.plateforme.raisonSociale || doc.plateforme.nom}${doc.plateforme.raisonSociale && doc.plateforme.raisonSociale !== doc.plateforme.nom ? ` (${doc.plateforme.nom})` : ''}` })}</p>
          {doc.type === 'recu' && <p>{t('Ce reçu atteste des paiements enregistrés pour ce séjour.')}</p>}
        </footer>
      </article>
    </div>
  );
};

export default DocumentSejour;
