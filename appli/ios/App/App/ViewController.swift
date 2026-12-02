import UIKit
import Capacitor

/// Contrôleur principal : enregistre le module Bluetooth « Reseau » propre à l'application.
class ViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(ReseauPlugin())
    }
}
