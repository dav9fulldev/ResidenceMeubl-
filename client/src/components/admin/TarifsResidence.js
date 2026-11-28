import React, { useEffect, useState } from 'react';
import { FaPlus, FaTrash } from 'react-icons/fa';
import { useResidences } from '../../context/ResidencesContext';

const VIDE = { reductionSemaine: 0, reductionMois: 0, saisons: [] };
const fcfa = (n) => `${Math.round(Number(n) || 0).toLocaleString('fr-FR')} FCFA`;

/** Prix par saison et réductions pour les longs séjours d'une résidence. */
const TarifsResidence = ({ residence }) => {
  const { updateRates } = useResidences();
  const [t, setT] = useState(residence.rates || VIDE);
  const [enCours, setEnCours] = useState(false);
  const [message, setMessage] = useState({ texte: '', erreur: false });

  useEffect(() => { setT(residence.rates || VIDE); setMessage({ texte: '', erreur: false }); }, [residence.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const saison = (i, champ, valeur) => setT(v => ({ ...v, saisons: v.saisons.map((s, j) => (j === i ? { ...s, [champ]: valeur } : s)) }));
  const ajouter = () => setT(v => ({ ...v, saisons: [...v.saisons, { nom: '', debut: '', fin: '', prix: residence.price, annuel: false }] }));
  const retirer = (i) => setT(v => ({ ...v, saisons: v.saisons.filter((_, j) => j !== i) }));

  const enregistrer = async (e) => {
    e.preventDefault();
    setEnCours(true); setMessage({ texte: '', erreur: false });
    try {
      await updateRates(residence.id, {
        reductionSemaine: Number(t.reductionSemaine) || 0,
        reductionMois: Number(t.reductionMois) || 0,
        saisons: t.saisons.map(s => ({ ...s, prix: Number(s.prix) })),
      });
      setMessage({ texte: 'Tarifs enregistrés : ils s\'appliquent aux nouvelles réservations.', erreur: false });
    } catch (err) {
      setMessage({ texte: err.message, erreur: true });
    } finally {
      setEnCours(false);
    }
  };

  const semaine = Math.round(Number(residence.price) * 7 * (1 - (Number(t.reductionSemaine) || 0) / 100));
  const mois = Math.round(Number(residence.price) * 28 * (1 - (Number(t.reductionMois) || 0) / 100));

  return (
    <form className="cal-bloc cal-tarifs" onSubmit={enregistrer}>
      <h3>Tarifs</h3>
      <p>Prix de base : <b>{fcfa(residence.price)}</b> la nuit (modifiable dans Résidences).</p>

      <h4>Longs séjours</h4>
      <div className="cal-champs">
        <label>Dès 7 nuits<input type="number" min="0" max="90" value={t.reductionSemaine} onChange={(e) => setT(v => ({ ...v, reductionSemaine: e.target.value }))} /> % de réduction</label>
        <label>Dès 28 nuits<input type="number" min="0" max="90" value={t.reductionMois} onChange={(e) => setT(v => ({ ...v, reductionMois: e.target.value }))} /> % de réduction</label>
      </div>
      <p className="cal-aide">Exemple : 7 nuits = {fcfa(semaine)} · 28 nuits = {fcfa(mois)}. La réduction au mois remplace celle à la semaine.</p>

      <h4>Saisons</h4>
      <p className="cal-aide">Un prix par nuit différent sur une période (haute saison, fêtes, événements). « Chaque année » répète la période tous les ans.</p>
      {t.saisons.map((s, i) => (
        <fieldset key={i} className="cal-saison">
          <legend className="sr-only">Saison {i + 1}</legend>
          <input aria-label="Nom de la saison" placeholder="Ex. Fêtes de fin d'année" value={s.nom} maxLength={40} onChange={(e) => saison(i, 'nom', e.target.value)} />
          <div className="cal-saison-dates">
            <label>Du<input type="date" required value={s.debut} onChange={(e) => saison(i, 'debut', e.target.value)} /></label>
            <label>au<input type="date" required value={s.fin} onChange={(e) => saison(i, 'fin', e.target.value)} /></label>
          </div>
          <div className="cal-saison-dates">
            <label>Prix / nuit<input type="number" min="1" required value={s.prix} onChange={(e) => saison(i, 'prix', e.target.value)} /> FCFA</label>
            <label className="cal-case-annuel"><input type="checkbox" checked={Boolean(s.annuel)} onChange={(e) => saison(i, 'annuel', e.target.checked)} /> Chaque année</label>
            <button type="button" className="adm-btn" onClick={() => retirer(i)} aria-label={`Retirer la saison ${s.nom || i + 1}`}><FaTrash /></button>
          </div>
        </fieldset>
      ))}
      {t.saisons.length < 12 && <button type="button" className="adm-btn" onClick={ajouter}><FaPlus /> Ajouter une saison</button>}
      <button type="submit" className="adm-btn principal" disabled={enCours}>Enregistrer les tarifs</button>
      {message.texte && <p className={message.erreur ? 'cal-erreur' : 'cal-message'} role="status">{message.texte}</p>}
    </form>
  );
};

export default TarifsResidence;
