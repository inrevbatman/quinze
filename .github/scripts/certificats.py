"""Révoque les certificats de développement laissés par les fabrications précédentes (accord de Bruno du 07/12/2026).

La signature automatique sur les Mac de GitHub crée à chaque fois un certificat « Apple Development » dont la clé privée
disparaît avec la machine ; Apple en limite le nombre (10 atteints le 07/12/2026 : fabrication refusée). On révoque donc,
avant chaque fabrication, tous les certificats DEVELOPMENT nommés « Created via API » : ils sont inutilisables.
Ne touche pas aux certificats de distribution ni à ceux créés depuis un Mac. Clé d'API dans ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY.
"""
import os, time
import jwt, requests

API = "https://api.appstoreconnect.apple.com/v1/"


def entete():
    t = int(time.time())
    jeton = jwt.encode({"iss": os.environ["ASC_ISSUER_ID"], "iat": t, "exp": t + 600, "aud": "appstoreconnect-v1"},
                       os.environ["ASC_KEY"], algorithm="ES256", headers={"kid": os.environ["ASC_KEY_ID"]})
    return {"Authorization": "Bearer " + jeton}


r = requests.get(API + "certificates", headers=entete(), params={"limit": 200}, timeout=30)
r.raise_for_status()
vieux = [c for c in r.json()["data"]
         if c["attributes"].get("certificateType") == "DEVELOPMENT" and c["attributes"].get("displayName") == "Created via API"]
print(f"{len(r.json()['data'])} certificats, {len(vieux)} à révoquer")
for c in vieux:
    d = requests.delete(API + "certificates/" + c["id"], headers=entete(), timeout=30)
    print("révoqué" if d.status_code == 204 else f"échec {d.status_code} {d.text[:300]}", c["id"],
          c["attributes"].get("expirationDate"))
