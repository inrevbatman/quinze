"""Distribue un build iPhone aux testeurs externes TestFlight (accord de Bruno du 04/12/2026 : à chaque fois).

Usage : python testflight.py <numéro de build>
Attend que le build soit traité par Apple, l'ajoute à tous les groupes de testeurs externes,
puis le soumet à la vérification TestFlight (Beta App Review). Clé d'API dans ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY.
"""
import os, sys, time
import jwt, requests

API = "https://api.appstoreconnect.apple.com/v1/"
BUNDLE = "io.github.inrevbatman.quinze"


def entete():
    t = int(time.time())
    jeton = jwt.encode({"iss": os.environ["ASC_ISSUER_ID"], "iat": t, "exp": t + 900, "aud": "appstoreconnect-v1"},
                       os.environ["ASC_KEY"], algorithm="ES256", headers={"kid": os.environ["ASC_KEY_ID"]})
    return {"Authorization": "Bearer " + jeton, "Content-Type": "application/json"}


def appel(methode, chemin, **kw):
    r = requests.request(methode, API + chemin, headers=entete(), timeout=60, **kw)
    if r.status_code >= 400:
        raise SystemExit(f"Erreur {r.status_code} sur {methode} {chemin} : {r.text[:800]}")
    return r.json() if r.content else {}


def main():
    numero = sys.argv[1]
    app = appel("GET", "apps", params={"filter[bundleId]": BUNDLE})["data"][0]["id"]

    # 1. attendre que le build soit traité (VALID)
    for essai in range(60):
        builds = appel("GET", "builds", params={"filter[app]": app, "filter[version]": numero})["data"]
        etat = builds[0]["attributes"]["processingState"] if builds else "pas encore visible"
        print(f"build {numero} : {etat}", flush=True)
        if etat == "VALID":
            break
        if etat in ("FAILED", "INVALID"):
            raise SystemExit("Apple a refusé le build au traitement.")
        time.sleep(30)
    else:
        raise SystemExit("Build toujours pas traité après 30 minutes.")
    build = builds[0]["id"]

    # 2. l'ajouter à tous les groupes externes
    groupes = [g for g in appel("GET", "betaGroups", params={"filter[app]": app})["data"]
               if not g["attributes"]["isInternalGroup"]]
    if not groupes:
        raise SystemExit("Aucun groupe de testeurs externes.")
    for g in groupes:
        # juste après VALID, Apple répond parfois que le build n'existe pas encore (404, vu le 07/12/2026) : on réessaie
        for essai in range(10):
            r = requests.post(API + f"betaGroups/{g['id']}/relationships/builds", headers=entete(), timeout=60,
                              json={"data": [{"type": "builds", "id": build}]})
            if r.status_code != 404:
                break
            print("build pas encore rattachable, nouvel essai dans 30 s", flush=True)
            time.sleep(30)
        if r.status_code >= 400:
            raise SystemExit(f"Erreur {r.status_code} en ajoutant le build au groupe : {r.text[:800]}")
        print(f"ajouté au groupe « {g['attributes']['name']} »")

    # 3. le soumettre à la vérification TestFlight (sauf si déjà fait)
    detail = appel("GET", f"builds/{build}/buildBetaDetail")["data"]["attributes"]
    print("état externe :", detail.get("externalBuildState"))
    if detail.get("externalBuildState") == "READY_FOR_BETA_SUBMISSION":
        appel("POST", "betaAppReviewSubmissions", json={"data": {"type": "betaAppReviewSubmissions",
              "relationships": {"build": {"data": {"type": "builds", "id": build}}}}})
        print("soumis à la vérification TestFlight")


if __name__ == "__main__":
    main()
