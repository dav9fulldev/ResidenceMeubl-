import commun from './commun';
import accueil from './accueil';
import residences from './residences';
import reservation from './reservation';
import client from './client';

// Tous les dictionnaires anglais, chargés à la demande (voir ../index.js)
export default { ...commun, ...accueil, ...residences, ...reservation, ...client };
