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

## 1. Construire les images

```bash
docker build -t residence-api:local backend
docker build -t residence-web:local client
```

Docker Desktop partage ses images avec Kubernetes : pas de registre à utiliser (`imagePullPolicy: Never`).

## 2. Secret (une seule fois)

```bash
kubectl create namespace residence
kubectl -n residence create secret generic residence-secrets \
  --from-literal=ADMIN_USERNAME=admin \
  --from-literal=ADMIN_PASSWORD="$(openssl rand -hex 12)" \
  --from-literal=ADMIN_TOKEN_SECRET="$(openssl rand -hex 32)"
```

Lire le mot de passe administrateur :

```bash
kubectl -n residence get secret residence-secrets -o jsonpath='{.data.ADMIN_PASSWORD}' | base64 -d; echo
```

## 3. Déployer

```bash
kubectl apply -k k8s
kubectl -n residence get pods -w      # attendre 1/1 Running partout (Ctrl+C)
```

Site : http://localhost:30080 · administration : http://localhost:30080/admin

## Commandes utiles

```bash
kubectl -n residence get all
kubectl -n residence logs deploy/residence-api -f     # journaux de l'API
kubectl -n residence scale deploy/residence-web --replicas=3
# Après une modification du code : reconstruire l'image puis
kubectl -n residence rollout restart deploy/residence-api
kubectl -n residence rollout status deploy/residence-api
```

## Tout supprimer

```bash
kubectl delete namespace residence    # supprime aussi la base locale
```
