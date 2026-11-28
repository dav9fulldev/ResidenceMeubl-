import React, { useEffect } from 'react';
import { FaPrint, FaTimes } from 'react-icons/fa';
import './DocumentSejour.css';

const fcfa = (n) => `${Math.round(Number(n) || 0).toLocaleString('fr-FR')} FCFA`;
const date = (d) => (d ? new Date(String(d).length === 10 ? `${d}T00:00:00` : d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : '—');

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
      <article className="facture-page" role="dialog" aria-modal="true" aria-label={`${doc.titre} ${doc.numero}`}>
        <div className="facture-actions sans-impression">
          <button type="button" className="btn btn-primary btn-sm" onClick={imprimerDocument}><FaPrint aria-hidden="true" /> Imprimer ou enregistrer en PDF</button>
          <button type="button" className="facture-fermer" onClick={onFermer} aria-label="Fermer"><FaTimes /></button>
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
            <h2>{doc.titre}</h2>
            <p>N° <b>{doc.numero}</b></p>
            <p>Émis le {date(doc.emiseLe)}</p>
            <p className={`facture-statut ${doc.statut === 'Acquittée' ? 'ok' : ''}`}>{doc.statut}</p>
          </div>
        </header>

        <section className="facture-blocs">
          <div>
            <h3>{c.societe ? 'Facturé à' : 'Client'}</h3>
            {c.societe && <p><b>{c.societe}</b></p>}
            {c.adresse && <p>{c.adresse}</p>}
            {c.ncc && <p>NCC {c.ncc}</p>}
            <p>{c.societe ? `À l'attention de ${c.nom}` : <b>{c.nom}</b>}</p>
            <p>{c.email}{c.telephone ? ` · ${c.telephone}` : ''}</p>
          </div>
          <div>
            <h3>Séjour</h3>
            <p><b>{s.residence}</b>{s.lieu ? `, ${s.lieu}` : ''}</p>
            <p>Du {date(s.arrivee)} au {date(s.depart)} · {s.nuits} nuit{s.nuits > 1 ? 's' : ''}{s.personnes ? ` · ${s.personnes} pers.` : ''}</p>
            {s.voyageur && <p>Voyageur : {s.voyageur}</p>}
            <p>Réservation {s.reference}</p>
          </div>
        </section>

        <table className="facture-table">
          <thead><tr><th scope="col">Désignation</th><th scope="col">Nuits</th><th scope="col">Prix / nuit</th><th scope="col">Montant</th></tr></thead>
          <tbody>
            {doc.lignes.map((l, i) => (
              <tr key={i}><td>{l.libelle}</td><td>{l.quantite}</td><td>{fcfa(l.prixUnitaire)}</td><td>{fcfa(l.montant)}</td></tr>
            ))}
          </tbody>
          <tfoot>
            {doc.reduction && <>
              <tr><td colSpan={3}>Sous-total</td><td>{fcfa(doc.sousTotal)}</td></tr>
              <tr><td colSpan={3}>{doc.reduction.libelle}</td><td>−{fcfa(doc.reduction.montant)}</td></tr>
            </>}
            <tr className="facture-total"><td colSpan={3}>Total du séjour</td><td>{fcfa(doc.total)}</td></tr>
          </tfoot>
        </table>

        <section className="facture-paiements">
          <h3>Paiements reçus</h3>
          <table className="facture-table">
            <tbody>
              {doc.paiements.map((p, i) => (
                <tr key={i}><td>{p.libelle} · {date(p.date)} · {p.moyen}{p.reference ? <small> (réf. {p.reference})</small> : null}</td><td>{fcfa(p.montant)}</td></tr>
              ))}
              {doc.remboursements.map((p, i) => (
                <tr key={`r${i}`}><td>{p.libelle} · {date(p.date)}</td><td>−{fcfa(p.montant)}</td></tr>
              ))}
            </tbody>
            <tfoot>
              <tr><td>Total réglé</td><td>{fcfa(doc.paye)}</td></tr>
              {doc.reste > 0 && <tr className="facture-total"><td>Reste à régler</td><td>{fcfa(doc.reste)}</td></tr>}
            </tfoot>
          </table>
        </section>

        <footer className="facture-pied">
          <p>Montants en francs CFA (XOF). Paiements en ligne encaissés pour le compte de {e.nomCommercial || e.nom} par {doc.plateforme.raisonSociale || doc.plateforme.nom}{doc.plateforme.raisonSociale && doc.plateforme.raisonSociale !== doc.plateforme.nom ? ` (${doc.plateforme.nom})` : ''}.</p>
          {doc.type === 'recu' && <p>Ce reçu atteste des paiements enregistrés pour ce séjour.</p>}
        </footer>
      </article>
    </div>
  );
};

export default DocumentSejour;
