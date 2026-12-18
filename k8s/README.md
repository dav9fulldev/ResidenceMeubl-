# BABI RESIDENCE sur Kubernetes (en local, Docker Desktop)

Pour apprendre et tester : le site, l'API et une base MongoDB **locale**. La production reste sur Vercel, Render et MongoDB Atlas.

```
navigateur ──► localhost:30080 ──► residence-web (nginx, 2 pods)
                                     │  /api/…
                                     ▼
                                   residence-api (Node) ──► mongo (replica set, volume de 2 Go)
```

- Aucune clé réelle : paiements en **simulation**, pas d'email, pas de Voyage AI.
- La base est vide au départ : créez une entreprise depuis le site, ou connectez-vous en administrateur.

> **zsh (Terminal de macOS)** : par défaut, un `#` tapé ou collé n'est pas un commentaire, il est passé à la commande. Une fois pour toutes :
> ```bash
> echo 'setopt interactivecomments' >> ~/.zshrc && source ~/.zshrc
> ```

## 1. Construire les images

```bash
docker build -t residence-api:local backend
docker build -t residence-web:local client
```

Docker Desktop partage ses images avec Kubernetes : pas de registre à utiliser (`imagePullPolicy: Never`).

## 2. Secret (une seule fois)

```bash
kubectl create namespace babi-residence
kubectl -n babi-residence create secret generic residence-secrets \
  --from-literal=ADMIN_USERNAME=admin \
  --from-literal=ADMIN_PASSWORD="$(openssl rand -hex 12)" \
  --from-literal=ADMIN_TOKEN_SECRET="$(openssl rand -hex 32)"
```

Lire le mot de passe administrateur :

```bash
kubectl -n babi-residence get secret residence-secrets -o jsonpath='{.data.ADMIN_PASSWORD}' | base64 -d; echo
```

## 3. Déployer

```bash
kubectl apply -k k8s
# attendre 1/1 Running partout (Ctrl+C)
kubectl -n babi-residence get pods -w
```

Site : http://localhost:30080 · administration : http://localhost:30080/admin

## Commandes utiles

```bash
kubectl -n babi-residence get all
# journaux de l'API
kubectl -n babi-residence logs deploy/residence-api -f
kubectl -n babi-residence scale deploy/residence-web --replicas=3
# Après une modification du code : reconstruire l'image puis
kubectl -n babi-residence rollout restart deploy/residence-api
kubectl -n babi-residence rollout status deploy/residence-api
```

## Apprendre : Ingress, mise à jour sans coupure, autoscaler, ReplicaSets

À faire dans l'ordre, une fois le site déployé (étapes 1 à 3).

### Leçon 1 : Ingress, le site sur http://babi.localhost

**L'idée.** Un *Service NodePort* ouvre un port par application (30080…). Un **Ingress** est une règle « tel nom → tel service » ; un **contrôleur Ingress** (ici Traefik) écoute sur le port 80 et applique ces règles. Un seul point d'entrée pour tous les sites.

```
navigateur ─► babi.localhost:80 ─► Traefik ─(règle Ingress)─► service residence-web ─► pods nginx
```

#### 1. Installer Helm (gestionnaire de paquets de Kubernetes)

```bash
brew install helm
```

#### 2. Installer le contrôleur Traefik

```bash
helm repo add traefik https://traefik.github.io/charts
helm repo update
helm install traefik traefik/traefik --namespace traefik --create-namespace
kubectl -n traefik get pods,svc
```

Le service `traefik` est de type **LoadBalancer** : Docker Desktop le publie sur `localhost`, ports 80 et 443 (colonne `EXTERNAL-IP` = `localhost`).

```bash
# « traefik » : le nom à mettre dans l'Ingress
kubectl get ingressclass
```

#### 3. Créer la règle

Lisez d'abord [extras/ingress.yaml](extras/ingress.yaml) : hôte `babi.localhost`, chemin `/`, service `residence-web` port 80.

```bash
# FRONTEND_URL accepte maintenant babi.localhost
kubectl apply -k k8s
kubectl apply -f k8s/extras/ingress.yaml
kubectl -n babi-residence get ingress
kubectl -n babi-residence describe ingress residence
```

Ouvrez **http://babi.localhost** (tout nom en `.localhost` désigne votre Mac, rien à configurer).

#### Pour aller plus loin
- Ajoutez une seconde règle `api.babi.localhost` vers le service `residence-api` port 5001, puis testez `curl http://api.babi.localhost/health`.
- `kubectl -n traefik logs deploy/traefik` : les requêtes passent bien par Traefik.

---

### Leçon 2 : mise à jour sans coupure (rolling update)

**L'idée.** Quand l'image d'un Deployment change, Kubernetes crée un nouveau pod, attend qu'il soit **prêt** (sonde `readinessProbe`), l'ajoute au service, puis arrête un ancien pod — un par un. Réglage dans [web.yaml](web.yaml) :

```yaml
strategy:
  rollingUpdate: { maxSurge: 1, maxUnavailable: 0 }   # 1 pod en plus au maximum, jamais un de moins
```

#### 1. Trois terminaux pour observer

```bash
# Terminal A : les pods
kubectl -n babi-residence get pods -l app=residence-web -w

# Terminal B : le site interrogé 5 fois par seconde (une coupure afficherait 000 ou 502)
while true; do curl -s -o /dev/null -w "%{http_code} " http://babi.localhost/; sleep 0.2; done
```

#### 2. Modifier le code

Un changement visible, par exemple le titre de l'onglet dans `client/public/index.html` (balise `<title>`).

#### 3. Construire une nouvelle version et la déployer (terminal C)

```bash
docker build -t residence-web:v2 client
kubectl -n babi-residence set image deploy/residence-web web=residence-web:v2
kubectl -n babi-residence rollout status deploy/residence-web
```

Terminal A : les nouveaux pods apparaissent, les anciens disparaissent un par un. Terminal B : que des `200`. Rechargez la page : le nouveau titre.

> **Un `504` au milieu des `200` ?** Kubernetes arrête l'ancien pod *en même temps* qu'il le retire du Service ; pendant une fraction de seconde, Traefik peut encore lui envoyer une requête. Le remède est dans [web.yaml](web.yaml) et [api.yaml](api.yaml) : `lifecycle.preStop` attend 5 secondes avant l'arrêt, le temps que plus personne n'envoie de trafic au pod.

#### 4. Historique et retour en arrière

```bash
kubectl -n babi-residence rollout history deploy/residence-web
# retour à la version précédente, sans coupure aussi
kubectl -n babi-residence rollout undo deploy/residence-web
```

> Une étiquette différente à chaque version (`v2`, `v3`…) rend chaque déploiement traçable. Avec toujours `:local`, il faut `kubectl rollout restart`, et l'historique ne dit plus quelle version tourne.

#### Pour aller plus loin
- Cassez volontairement une version (`set image … web=residence-web:inexistante`) : le nouveau pod reste en `ErrImageNeverPull`, **les anciens continuent de servir le site**. Puis `rollout undo`.
- Même exercice sur l'API : `docker build -t residence-api:v2 backend`, `set image deploy/residence-api api=residence-api:v2`.

---

### Leçon 3 : mise à l'échelle automatique (HPA)

**L'idée.** Le **HorizontalPodAutoscaler** lit la consommation de CPU des pods (fournie par **metrics-server**) et ajuste le nombre de pods pour rester proche de la cible : ici 50 % des `100m` de CPU demandés par pod de l'API, entre 1 et 4 pods ([extras/hpa.yaml](extras/hpa.yaml)).

#### 1. Installer metrics-server

```bash
kubectl apply -f https://github.com/kubernetes-sigs/metrics-server/releases/latest/download/components.yaml
# Docker Desktop : le certificat du kubelet n'est pas signé, on l'accepte (en local seulement)
kubectl -n kube-system patch deployment metrics-server --type=json \
  -p '[{"op":"add","path":"/spec/template/spec/containers/0/args/-","value":"--kubelet-insecure-tls"}]'
kubectl -n kube-system rollout status deploy/metrics-server
# au bout d'environ une minute
kubectl top nodes
kubectl -n babi-residence top pods
```

#### 2. Créer l'autoscaler

```bash
kubectl apply -f k8s/extras/hpa.yaml
# TARGETS : cpu: 2%/50% (par exemple)
kubectl -n babi-residence get hpa
```

#### 3. Charger l'API

```bash
# Terminal A : l'autoscaler (une seule sorte de ressource par -w)
kubectl -n babi-residence get hpa residence-api -w

# Terminal C : les pods de l'API
kubectl -n babi-residence get pods -l app=residence-api -w

# Terminal B : 4 boucles de requêtes depuis l'intérieur du cluster
kubectl -n babi-residence run charge --rm -it --image=busybox --restart=Never -- \
  sh -c 'for i in 1 2 3 4; do (while true; do wget -q -O /dev/null http://residence-api:5001/health; usleep 2000; done) & done; wait'
```

En une à deux minutes : le CPU dépasse 50 %, `REPLICAS` passe à 2, 3, 4. Arrêtez la charge (Ctrl+C dans le terminal B) : une minute plus tard, retour à 1 pod.

> **`wget: Cannot assign requested address` en rafale ?** Sans le `usleep 2000` (2 ms de pause), le pod `charge` ouvre des connexions si vite qu'il épuise ses ports locaux : chaque port fermé reste bloqué une minute environ. Ce n'est pas l'API qui flanche. `pod terminated (Error)` après Ctrl+C est normal.

```bash
# section Events : chaque décision expliquée
kubectl -n babi-residence describe hpa residence-api
```

#### À retenir
- Sans `resources.requests.cpu`, le HPA ne peut rien calculer (il affiche `<unknown>`).
- Ne faites pas `kubectl scale` sur un Deployment piloté par un HPA : il reprend la main.
- La base MongoDB ne se multiplie pas ainsi : une base a besoin d'un replica set ou d'un service géré (Atlas).

---

### Leçon 4 : manipuler les ReplicaSets

**L'idée.** On ne crée presque jamais un ReplicaSet à la main : c'est le Deployment qui les fabrique.

```
Deployment residence-web             « je veux N pods avec telle image »
   └─ ReplicaSet residence-web-5d66b99649     une version du modèle de pod
        ├─ pod residence-web-5d66b99649-abcde
        └─ pod residence-web-5d66b99649-fghij
```

- **ReplicaSet** : garde en vie le bon nombre de pods identiques, rien de plus. Il reconnaît « ses » pods à leurs **étiquettes** (`app=residence-web`).
- **Deployment** : gère les versions. Chaque nouvelle image crée un nouveau ReplicaSet ; le rolling update (leçon 2) fait glisser les pods de l'ancien vers le nouveau.

Travaillez sur le **site** (`residence-web`) : l'API est pilotée par le HPA (leçon 3), qui annulerait vos changements. Gardez une surveillance ouverte tout au long de la leçon (terminal A) :

```bash
kubectl -n babi-residence get pods -l app=residence-web -w
```

#### 1. Voir la hiérarchie

```bash
kubectl -n babi-residence get deploy,rs,pods -l app=residence-web
kubectl -n babi-residence get rs -l app=residence-web -o wide
```

Le nom de chaque pod commence par celui de son ReplicaSet. Le suffixe (`5d66b99649`) est le `pod-template-hash`, l'empreinte du modèle de pod : même modèle, même empreinte. Gardez le nom du ReplicaSet actif (celui dont `DESIRED` n'est pas 0) dans une variable pour la suite :

```bash
RS=$(kubectl -n babi-residence get rs -l app=residence-web -o jsonpath='{.items[?(@.spec.replicas>0)].metadata.name}')
echo $RS
kubectl -n babi-residence describe rs $RS
```

> Une variable comme `RS` ou `POD` n'existe que dans le terminal où on l'a créée. Dans un autre terminal, `$RS` est vide et kubectl répond `resource(s) were provided, but no name was specified` : recréez-la d'abord.

Ligne `Controlled By: Deployment/residence-web` : le propriétaire. Section Events : chaque pod créé.

#### 2. Supprimer un pod : il revient tout seul

```bash
POD=$(kubectl -n babi-residence get pods -l app=residence-web -o jsonpath='{.items[0].metadata.name}')
kubectl -n babi-residence delete pod $POD
```

Terminal A : un nouveau pod (nouveau nom) apparaît aussitôt. Le ReplicaSet compare sans cesse « prévu » et « existant » et corrige l'écart : c'est la **boucle de réconciliation**, le cœur de Kubernetes.

Plus brutal, tous les pods d'un coup :

```bash
kubectl -n babi-residence delete pods -l app=residence-web
```

Ils reviennent tous. Pendant quelques secondes le site ne répond plus : contrairement au rolling update, rien n'attend que les nouveaux soient prêts.

#### 3. Supprimer le ReplicaSet : il revient aussi

```bash
kubectl -n babi-residence delete rs $RS
kubectl -n babi-residence get rs -l app=residence-web
```

Ses pods disparaissent avec lui, puis le Deployment recrée un ReplicaSet **du même nom** (même modèle, même empreinte) et ses pods.

#### 4. Qui commande ? Changer le nombre de pods

Directement sur le ReplicaSet :

```bash
kubectl -n babi-residence scale rs/$RS --replicas=5
kubectl -n babi-residence get rs -l app=residence-web
```

Quelques pods démarrent puis s'arrêtent aussitôt : le Deployment remet son ReplicaSet au nombre qu'il a décidé. La bonne manière :

```bash
kubectl -n babi-residence scale deploy/residence-web --replicas=4
kubectl -n babi-residence get deploy,rs -l app=residence-web
```

Le fichier reste la référence : le prochain `kubectl apply -k k8s` remet le nombre écrit dans [web.yaml](web.yaml) (`replicas`).

#### 5. Mettre un pod en quarantaine

Changez l'étiquette d'un pod :

```bash
POD=$(kubectl -n babi-residence get pods -l app=residence-web -o jsonpath='{.items[0].metadata.name}')
kubectl -n babi-residence label pod $POD app=quarantaine --overwrite
kubectl -n babi-residence get pods --show-labels
```

- Le ReplicaSet ne le reconnaît plus et crée un remplaçant pour garder le compte.
- Le Service ne lui envoie plus de trafic (il choisit aussi les pods par `app=residence-web`).
- Le pod tourne toujours : on peut l'examiner tranquillement, sans gêner les visiteurs.

```bash
kubectl -n babi-residence exec -it $POD -- sh
```

Dans le pod : `ls /usr/share/nginx/html`, `cat /etc/nginx/conf.d/default.conf`, puis `exit`. Ensuite :

```bash
kubectl -n babi-residence delete pod $POD
```

C'est la technique pour garder un pod malade sous la main sans qu'il serve le site.

#### 6. Les anciens ReplicaSets sont l'historique

Après la leçon 2 (images `v2`, `v3`…) :

```bash
kubectl -n babi-residence get rs -l app=residence-web -o wide
kubectl -n babi-residence rollout history deploy/residence-web
```

Une révision = un ReplicaSet conservé avec 0 pod (colonne `IMAGES` : la version qu'il porte). `rollout undo` remet simplement des pods dans l'ancien. Le Deployment en garde 10 (`revisionHistoryLimit`).

#### 7. Supprimer le Deployment sans ses pods

```bash
kubectl -n babi-residence delete deploy residence-web --cascade=orphan
kubectl -n babi-residence get deploy,rs,pods -l app=residence-web
```

Plus de Deployment, mais le ReplicaSet et les pods sont toujours là, orphelins : le site marche encore. Recréez le Deployment :

```bash
kubectl apply -k k8s
kubectl -n babi-residence describe rs $RS
```

Il **adopte** le ReplicaSet existant (même empreinte) : `Controlled By` réapparaît, aucun pod n'est recréé. Sans `--cascade=orphan`, supprimer un Deployment supprime tout ce qu'il possède.

#### À retenir
- Pod → ReplicaSet → Deployment : chacun surveille le niveau du dessous et corrige les écarts.
- On agit sur le **Deployment** (ou mieux, sur le fichier) ; jamais directement sur un ReplicaSet.
- Les étiquettes font le lien : un pod qui perd la sienne sort du ReplicaSet et du Service.
- Un pod tout seul (`kubectl run`, comme `charge` en leçon 3) n'a pas de ReplicaSet : supprimé, il ne revient pas.

---

## Tout supprimer

```bash
# supprime aussi la base locale
kubectl delete namespace babi-residence
# Si vous avez suivi les leçons :
helm uninstall traefik -n traefik && kubectl delete namespace traefik
kubectl delete -f https://github.com/kubernetes-sigs/metrics-server/releases/latest/download/components.yaml
```
