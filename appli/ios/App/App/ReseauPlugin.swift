import Foundation
import UIKit
import Capacitor
import CoreBluetooth
import UserNotifications
import AudioToolbox

/// Jeu à plusieurs par Bluetooth basse consommation (BLE), sans réseau — version iPhone.
///
/// Mêmes UUID et même découpage des messages que la version Android (ReseauPlugin.java) :
/// hôte = périphérique (service annoncé, caractéristique écriture + notification),
/// invité = central (recherche, connexion, abonnement, écritures).
/// Un message texte UTF-8 est découpé en paquets : 1er octet 1 = la suite arrive, 0 = dernier paquet.
@objc(ReseauPlugin)
public class ReseauPlugin: CAPPlugin, CAPBridgedPlugin, CBPeripheralManagerDelegate, CBCentralManagerDelegate, CBPeripheralDelegate {
    public let identifier = "ReseauPlugin"
    public let jsName = "Reseau"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "etat", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "demarrerHote", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "chercher", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "arreterRecherche", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "rejoindre", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "envoyer", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "arreter", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "ecranAllume", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "partager", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "surveillerCaptures", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "autoriserNotifications", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "notifier", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "vibrer", returnType: CAPPluginReturnPromise)
    ]

    static let service = CBUUID(string: "6A1F0001-15A5-4C1E-9B1E-0D5A5E150015")
    static let messages = CBUUID(string: "6A1F0002-15A5-4C1E-9B1E-0D5A5E150015")

    // hôte
    private var pm: CBPeripheralManager?
    private var carServeur: CBMutableCharacteristic?
    private var nomHote = "Hôte"
    private var appelHote: CAPPluginCall?
    private var abonnes: [String: CBCentral] = [:]
    private var filesNotif: [String: [Data]] = [:]

    // invité
    private var cm: CBCentralManager?
    private var appelRecherche: CAPPluginCall?
    private var trouves: [String: CBPeripheral] = [:]
    private var derniereAnnonce: [String: Date] = [:]
    private var hote: CBPeripheral?
    private var carHote: CBCharacteristic?
    private var fileEcriture: [Data] = []
    private var ecritureEnCours = false

    // commun
    private var recus: [String: Data] = [:]

    // MARK: outils

    private func journal(_ t: String) { notifyListeners("journal", data: ["texte": t]) }

    private func decoupe(_ texte: String, taille: Int) -> [Data] {
        let b = Data(texte.utf8)
        let n = max(1, min(taille, 508) - 1)
        var l: [Data] = []
        var i = 0
        repeat {
            let k = min(n, b.count - i)
            var p = Data([i + k < b.count ? 1 : 0])
            p.append(b.subdata(in: i..<(i + k)))
            l.append(p)
            i += k
        } while i < b.count
        return l
    }

    private func assemble(_ id: String, _ v: Data?) {
        guard let v = v, !v.isEmpty else { return }
        var f = recus[id] ?? Data()
        f.append(v.dropFirst())
        if v.first == 0 {
            recus[id] = Data()
            let texte = String(decoding: f, as: UTF8.self)
            notifyListeners("message", data: ["id": id, "texte": texte])
            regardeMessage(texte)
        } else {
            recus[id] = f
        }
    }

    private func texteAutorisation() -> String {
        switch CBManager.authorization {
        case .allowedAlways: return "granted"
        case .denied: return "denied"
        case .restricted: return "restricted"
        default: return "prompt"
        }
    }

    private func texteEtat(_ s: CBManagerState) -> String {
        switch s {
        case .poweredOn: return "allumé"
        case .poweredOff: return "éteint"
        case .unauthorized: return "refusé"
        case .unsupported: return "absent"
        default: return "en préparation"
        }
    }

    private func motifRefus(_ s: CBManagerState) -> String? {
        switch s {
        case .poweredOff: return "Le Bluetooth est éteint : allumez-le puis réessayez."
        case .unauthorized: return "Bluetooth refusé : Réglages → 15 → Bluetooth."
        case .unsupported: return "Ce téléphone n'a pas de Bluetooth basse consommation."
        default: return nil
        }
    }

    // MARK: méthodes appelées par la page

    @objc func etat(_ call: CAPPluginCall) {
        let d = UIDevice.current
        var o: [String: Any] = [
            "plateforme": "\(d.systemName) \(d.systemVersion) \(modele())",
            "autorisation": texteAutorisation(),
            "annonceBLE": true
        ]
        o["bluetooth"] = texteEtat(cm?.state ?? pm?.state ?? .unknown)
        call.resolve(o)
    }

    private func modele() -> String {
        var s = utsname()
        uname(&s)
        return withUnsafePointer(to: &s.machine) { $0.withMemoryRebound(to: CChar.self, capacity: 1) { String(cString: $0) } }
    }

    @objc func demarrerHote(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.arreterTout()
            self.nomHote = String((call.getString("nom") ?? "Hôte").prefix(12))
            self.appelHote = call
            if self.pm == nil {
                self.pm = CBPeripheralManager(delegate: self, queue: nil)
            } else {
                self.peripheralManagerDidUpdateState(self.pm!)
            }
        }
    }

    @objc func chercher(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.appelRecherche = call
            if self.cm == nil {
                self.cm = CBCentralManager(delegate: self, queue: nil)
            } else {
                self.centralManagerDidUpdateState(self.cm!)
            }
        }
    }

    @objc func arreterRecherche(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.cm?.stopScan()
            call.resolve()
        }
    }

    @objc func rejoindre(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let id = call.getString("id"), let p = self.trouves[id], let cm = self.cm else {
                call.reject("Partie inconnue.")
                return
            }
            cm.stopScan()
            if let ancien = self.hote { cm.cancelPeripheralConnection(ancien) }
            self.hote = p
            self.carHote = nil
            self.fileEcriture = []
            self.ecritureEnCours = false
            p.delegate = self
            self.journal("connexion à \(id)…")
            cm.connect(p, options: nil)
            call.resolve()
        }
    }

    @objc func envoyer(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.dernierEnvoi = Date()
            let id = call.getString("id") ?? ""
            let texte = call.getString("texte") ?? ""
            if let central = self.abonnes[id] {
                self.filesNotif[id, default: []].append(contentsOf: self.decoupe(texte, taille: central.maximumUpdateValueLength))
                self.pompeNotif()
                call.resolve()
            } else if let p = self.hote, self.carHote != nil, p.identifier.uuidString == id {
                self.fileEcriture.append(contentsOf: self.decoupe(texte, taille: p.maximumWriteValueLength(for: .withoutResponse)))
                self.pompeEcriture()
                call.resolve()
            } else {
                call.reject("Pas de liaison avec \(id)")
            }
        }
    }

    @objc func arreter(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.arreterTout()
            call.resolve()
        }
    }

    @objc func ecranAllume(_ call: CAPPluginCall) {
        let oui = call.getBool("oui") ?? true
        DispatchQueue.main.async {
            UIApplication.shared.isIdleTimerDisabled = oui
            call.resolve()
        }
    }

    @objc func partager(_ call: CAPPluginCall) {
        let texte = call.getString("texte") ?? ""
        DispatchQueue.main.async {
            guard let vc = self.bridge?.viewController else { call.reject("Partage impossible."); return }
            let a = UIActivityViewController(activityItems: [texte], applicationActivities: nil)
            a.popoverPresentationController?.sourceView = vc.view
            vc.present(a, animated: true)
            call.resolve()
        }
    }

    // MARK: notifications quand l'appli est en arrière-plan
    // La page de l'invité peut être endormie par iOS : le natif lit lui-même l'alerte préparée par l'hôte
    // dans chaque message « etat ». Chez l'hôte, la page endormie ne traite plus les coups : si elle ne
    // répond pas à un message dans les 4 s, on prévient que la partie attend.
    private var dejaSignale: [String] = []
    private var dernierEnvoi = Date.distantPast
    private var obsActif: NSObjectProtocol?
    private var controlesEnAttente = 0

    override public func load() {
        obsActif = NotificationCenter.default.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { [weak self] _ in
            self?.dejaSignale.removeAll { $0 == "attente" }
            self?.courante = nil
            UNUserNotificationCenter.current().removeAllPendingNotificationRequests()
            UNUserNotificationCenter.current().removeAllDeliveredNotifications()
        }
    }

    /// motif : durées en ms, vibre / pause / vibre… iOS ne règle pas la durée : une vibration système par
    /// impulsion, espacées comme le motif (secousse du plateau, début de tour, annonces).
    @objc func vibrer(_ call: CAPPluginCall) {
        let motif = (call.getArray("motif") ?? []).compactMap { ($0 as? NSNumber)?.doubleValue }
        DispatchQueue.main.async {
            var t = 0.0
            for (i, ms) in motif.enumerated() {
                if i % 2 == 0 {
                    DispatchQueue.main.asyncAfter(deadline: .now() + t) { AudioServicesPlaySystemSound(kSystemSoundID_Vibrate) }
                }
                t += max(ms, i % 2 == 0 ? 400 : 0) / 1000   // une vibration iOS dure ~0,4 s
            }
            call.resolve()
        }
    }

    @objc func autoriserNotifications(_ call: CAPPluginCall) {
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { accordee, _ in
            call.resolve(["accordee": accordee])
        }
    }

    @objc func notifier(_ call: CAPPluginCall) {
        let cle = call.getString("cle")
        let titre = call.getString("titre") ?? "15"
        let texte = call.getString("texte") ?? ""
        DispatchQueue.main.async {
            self.alerteRecue(cle, titre, texte)
            call.resolve()
        }
    }

    private func regardeMessage(_ texte: String) {
        guard UIApplication.shared.applicationState == .background else { return }
        if carServeur != nil {
            let recu = Date()
            if tacheFond == .invalid {   // quelques secondes de plus pour vérifier, même si iOS veut suspendre l'appli
                tacheFond = UIApplication.shared.beginBackgroundTask { [weak self] in self?.finTacheFond() }
            }
            controlesEnAttente += 1
            DispatchQueue.main.asyncAfter(deadline: .now() + 4) {
                if self.dernierEnvoi < recu {
                    self.signale("attente", "La partie t'attend", "Un joueur a joué : ouvre 15 pour que la partie continue.")
                }
                self.controlesEnAttente = max(0, self.controlesEnAttente - 1)   // remis à 0 si iOS a fermé la tâche
                if self.controlesEnAttente == 0 { self.finTacheFond() }   // la tâche couvre toutes les vérifications en cours
            }
            return
        }
        guard let d = texte.data(using: .utf8),
              let m = try? JSONSerialization.jsonObject(with: d) as? [String: Any],
              m["t"] as? String == "etat" else { return }
        let a = m["alerte"] as? [String: Any]
        alerteRecue(a?["cle"] as? String, a?["titre"] as? String ?? "15", a?["texte"] as? String ?? "")
    }

    // Notification en cours : iOS endort l'appli, les rappels (30 s, 1 min 30, 2 min 30) sont donc programmés d'avance
    // et annulés dès que la vue suivante n'a plus cette alerte, ou au retour dans l'appli.
    private var courante: String?
    private let idsRappels = ["rappel-1", "rappel-2", "rappel-3"]

    private func alerteRecue(_ cle: String?, _ titre: String, _ texte: String) {
        if cle != nil && cle == courante { return }   // déjà affichée et suivie
        // une autre notification était affichée (ex. « La partie t'attend ») : on la remplace, même par une
        // alerte déjà montrée plus tôt, pour ne pas laisser l'écran vide
        if courante != nil, let cle = cle { dejaSignale.removeAll { $0 == cle } }
        retire()
        if let cle = cle { signale(cle, titre, texte) }
    }

    private func retire() {
        guard courante != nil else { return }
        courante = nil
        let c = UNUserNotificationCenter.current()
        c.removePendingNotificationRequests(withIdentifiers: idsRappels)
        c.removeDeliveredNotifications(withIdentifiers: ["partie"] + idsRappels)
    }

    private var tacheFond = UIBackgroundTaskIdentifier.invalid
    private func finTacheFond() {
        if tacheFond != .invalid { UIApplication.shared.endBackgroundTask(tacheFond); tacheFond = .invalid }
        controlesEnAttente = 0
    }

    private func signale(_ cle: String, _ titre: String, _ texte: String) {
        // seulement en arrière-plan (pas « inactive » : alerte d'autorisation, centre de contrôle par-dessus le jeu)
        guard UIApplication.shared.applicationState == .background, !dejaSignale.contains(cle) else { return }
        dejaSignale.append(cle)
        if dejaSignale.count > 100 { dejaSignale.removeFirst() }
        let c = UNMutableNotificationContent()
        c.title = titre
        c.body = texte
        c.sound = .default
        c.threadIdentifier = "partie"
        let centre = UNUserNotificationCenter.current()
        centre.removePendingNotificationRequests(withIdentifiers: idsRappels)
        centre.add(UNNotificationRequest(identifier: "partie", content: c, trigger: nil))
        guard !cle.hasPrefix("fin:") else { courante = nil; return }   // la fin de partie n'attend rien : pas de rappel
        courante = cle
        for (i, delai) in [30.0, 90.0, 150.0].enumerated() {
            let r = UNNotificationRequest(identifier: idsRappels[i], content: c,
                                          trigger: UNTimeIntervalNotificationTrigger(timeInterval: delai, repeats: false))
            centre.add(r)
        }
    }

    // MARK: captures d'écran pendant une partie à plusieurs
    // iOS ne permet pas de les bloquer : on les signale (événement « capture »), la page les annonce
    // à toute la table ; l'enregistrement ou la recopie de l'écran est signalé aussi (type « film »).
    private var obsPhoto: NSObjectProtocol?
    private var obsFilm: NSObjectProtocol?

    private func ecranFilme() -> Bool {
        return bridge?.viewController?.view.window?.windowScene?.screen.isCaptured ?? false
    }

    @objc func surveillerCaptures(_ call: CAPPluginCall) {
        let oui = call.getBool("oui") ?? true
        DispatchQueue.main.async {
            let nc = NotificationCenter.default
            if oui && self.obsPhoto == nil {
                self.obsPhoto = nc.addObserver(forName: UIApplication.userDidTakeScreenshotNotification, object: nil, queue: .main) { [weak self] _ in
                    self?.notifyListeners("capture", data: ["type": "photo"])
                }
                self.obsFilm = nc.addObserver(forName: UIScreen.capturedDidChangeNotification, object: nil, queue: .main) { [weak self] _ in
                    guard let self = self else { return }
                    self.notifyListeners("capture", data: ["type": "film", "actif": self.ecranFilme()])
                }
            } else if !oui {
                if let o = self.obsPhoto { nc.removeObserver(o) }
                if let o = self.obsFilm { nc.removeObserver(o) }
                self.obsPhoto = nil
                self.obsFilm = nil
            }
            call.resolve(["mode": "annonce", "film": self.ecranFilme()])
        }
    }

    private func arreterTout() {
        cm?.stopScan()
        if let p = hote { cm?.cancelPeripheralConnection(p) }
        hote = nil
        carHote = nil
        fileEcriture = []
        ecritureEnCours = false
        if let pm = pm {
            pm.stopAdvertising()
            pm.removeAllServices()
        }
        carServeur = nil
        abonnes = [:]
        filesNotif = [:]
        recus = [:]
    }

    // MARK: hôte (périphérique)

    public func peripheralManagerDidUpdateState(_ p: CBPeripheralManager) {
        journal("Bluetooth (hôte) : \(texteEtat(p.state))")
        guard let call = appelHote else { return }
        if p.state == .poweredOn {
            let c = CBMutableCharacteristic(type: ReseauPlugin.messages, properties: [.write, .notify], value: nil, permissions: [.writeable])
            let s = CBMutableService(type: ReseauPlugin.service, primary: true)
            s.characteristics = [c]
            carServeur = c
            p.removeAllServices()
            p.add(s)
        } else if let motif = motifRefus(p.state) {
            appelHote = nil
            call.reject(motif)
        }
    }

    public func peripheralManager(_ p: CBPeripheralManager, didAdd service: CBService, error: Error?) {
        if let e = error {
            appelHote?.reject("Impossible de créer la partie : \(e.localizedDescription)")
            appelHote = nil
            return
        }
        p.startAdvertising([
            CBAdvertisementDataServiceUUIDsKey: [ReseauPlugin.service],
            CBAdvertisementDataLocalNameKey: nomHote
        ])
    }

    public func peripheralManagerDidStartAdvertising(_ p: CBPeripheralManager, error: Error?) {
        if let e = error {
            journal("échec de l'annonce : \(e.localizedDescription)")
            appelHote?.reject("Impossible d'annoncer la partie : \(e.localizedDescription)")
        } else {
            journal("annonce de la partie en cours")
            appelHote?.resolve()
        }
        appelHote = nil
    }

    public func peripheralManager(_ p: CBPeripheralManager, central: CBCentral, didSubscribeTo c: CBCharacteristic) {
        let id = central.identifier.uuidString
        journal("appareil abonné : \(id), paquets de \(central.maximumUpdateValueLength) octets")
        if abonnes[id] == nil {
            abonnes[id] = central
            notifyListeners("relie", data: ["id": id])
        }
    }

    public func peripheralManager(_ p: CBPeripheralManager, central: CBCentral, didUnsubscribeFrom c: CBCharacteristic) {
        let id = central.identifier.uuidString
        journal("appareil parti : \(id)")
        if abonnes.removeValue(forKey: id) != nil {
            filesNotif[id] = nil
            recus[id] = nil
            notifyListeners("coupe", data: ["id": id])
        }
    }

    public func peripheralManager(_ p: CBPeripheralManager, didReceiveWrite requests: [CBATTRequest]) {
        for r in requests { assemble(r.central.identifier.uuidString, r.value) }
        if let premier = requests.first { p.respond(to: premier, withResult: .success) }
    }

    public func peripheralManagerIsReady(toUpdateSubscribers p: CBPeripheralManager) {
        pompeNotif()
    }

    /// Envoie les paquets en attente ; s'arrête quand la file du système est pleine (reprise par peripheralManagerIsReady).
    private func pompeNotif() {
        guard let pm = pm, let c = carServeur else { return }
        for id in Array(filesNotif.keys) {
            guard let central = abonnes[id] else { filesNotif[id] = nil; continue }
            while let p = filesNotif[id]?.first {
                if pm.updateValue(p, for: c, onSubscribedCentrals: [central]) {
                    filesNotif[id]?.removeFirst()
                } else {
                    return
                }
            }
        }
    }

    // MARK: invité (central)

    public func centralManagerDidUpdateState(_ c: CBCentralManager) {
        journal("Bluetooth (invité) : \(texteEtat(c.state))")
        if c.state == .poweredOn {
            if let call = appelRecherche {
                appelRecherche = nil
                trouves = [:]
                derniereAnnonce = [:]
                c.scanForPeripherals(withServices: [ReseauPlugin.service], options: [CBCentralManagerScanOptionAllowDuplicatesKey: true])
                journal("recherche des parties…")
                call.resolve()
            }
        } else if let motif = motifRefus(c.state) {
            appelRecherche?.reject(motif)
            appelRecherche = nil
            if let p = hote {
                hote = nil
                notifyListeners("coupe", data: ["id": p.identifier.uuidString])
            }
        }
    }

    public func centralManager(_ c: CBCentralManager, didDiscover p: CBPeripheral, advertisementData a: [String: Any], rssi: NSNumber) {
        let id = p.identifier.uuidString
        trouves[id] = p
        if let d = derniereAnnonce[id], Date().timeIntervalSince(d) < 1 { return }
        derniereAnnonce[id] = Date()
        var nom: String?
        if let sd = a[CBAdvertisementDataServiceDataKey] as? [CBUUID: Data], let d = sd[ReseauPlugin.service], !d.isEmpty {
            nom = String(decoding: d, as: UTF8.self)
        }
        if nom == nil { nom = a[CBAdvertisementDataLocalNameKey] as? String }
        if nom == nil { nom = p.name }
        notifyListeners("trouve", data: ["id": id, "nom": nom ?? "partie", "rssi": rssi.intValue])
    }

    public func centralManager(_ c: CBCentralManager, didConnect p: CBPeripheral) {
        journal("connecté à l'hôte, recherche du service…")
        p.discoverServices([ReseauPlugin.service])
    }

    public func centralManager(_ c: CBCentralManager, didFailToConnect p: CBPeripheral, error: Error?) {
        journal("connexion impossible : \(error?.localizedDescription ?? "?")")
        if p == hote { hote = nil }
        notifyListeners("coupe", data: ["id": p.identifier.uuidString])
    }

    public func centralManager(_ c: CBCentralManager, didDisconnectPeripheral p: CBPeripheral, error: Error?) {
        journal("déconnecté de l'hôte : \(error?.localizedDescription ?? "fin normale")")
        if p == hote {
            hote = nil
            carHote = nil
            fileEcriture = []
            ecritureEnCours = false
        }
        recus[p.identifier.uuidString] = nil
        notifyListeners("coupe", data: ["id": p.identifier.uuidString])
    }

    public func peripheral(_ p: CBPeripheral, didDiscoverServices error: Error?) {
        guard let s = p.services?.first(where: { $0.uuid == ReseauPlugin.service }) else {
            journal("service du jeu introuvable")
            cm?.cancelPeripheralConnection(p)
            return
        }
        p.discoverCharacteristics([ReseauPlugin.messages], for: s)
    }

    public func peripheral(_ p: CBPeripheral, didDiscoverCharacteristicsFor s: CBService, error: Error?) {
        guard let c = s.characteristics?.first(where: { $0.uuid == ReseauPlugin.messages }) else {
            journal("canal de messages introuvable")
            cm?.cancelPeripheralConnection(p)
            return
        }
        carHote = c
        journal("paquets de \(p.maximumWriteValueLength(for: .withoutResponse)) octets, abonnement…")
        p.setNotifyValue(true, for: c)
    }

    public func peripheral(_ p: CBPeripheral, didUpdateNotificationStateFor c: CBCharacteristic, error: Error?) {
        if let e = error {
            journal("abonnement refusé : \(e.localizedDescription)")
            cm?.cancelPeripheralConnection(p)
        } else if c.isNotifying {
            notifyListeners("relie", data: ["id": p.identifier.uuidString])
        }
    }

    public func peripheral(_ p: CBPeripheral, didUpdateValueFor c: CBCharacteristic, error: Error?) {
        assemble(p.identifier.uuidString, c.value)
    }

    private func pompeEcriture() {
        guard !ecritureEnCours, let p = hote, let c = carHote, !fileEcriture.isEmpty else { return }
        ecritureEnCours = true
        p.writeValue(fileEcriture.removeFirst(), for: c, type: .withResponse)
    }

    public func peripheral(_ p: CBPeripheral, didWriteValueFor c: CBCharacteristic, error: Error?) {
        ecritureEnCours = false
        if let e = error { journal("écriture : \(e.localizedDescription)") }
        pompeEcriture()
    }
}
