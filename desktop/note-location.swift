import CoreLocation
import Foundation

// Run inside QuanDeck.app so the system attributes consent to the installed application.
final class NoteLocation: NSObject, CLLocationManagerDelegate {
    let manager = CLLocationManager()
    var requested = false

    func finish(_ reply: [String: Any]) -> Never {
        if let data = try? JSONSerialization.data(withJSONObject: reply) {
            FileHandle.standardOutput.write(data)
        }
        exit(0)
    }

    func start() {
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyKilometer
        switch manager.authorizationStatus {
        case .notDetermined: manager.requestWhenInUseAuthorization()
        default: requestIfAllowed()
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 18) { self.finish(["status": "timeout"]) }
    }

    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) { requestIfAllowed() }

    func requestIfAllowed() {
        switch manager.authorizationStatus {
        case .authorizedAlways, .authorizedWhenInUse:
            guard !requested else { return }
            requested = true
            if let recent = manager.location, recent.horizontalAccuracy >= 0,
               abs(recent.timestamp.timeIntervalSinceNow) < 60 {
                use(recent)
            } else {
                manager.requestLocation()
            }
        case .denied, .restricted: finish(["status": "denied"])
        default: break
        }
    }

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let fix = locations.last, fix.horizontalAccuracy >= 0 else { finish(["status": "unavailable"]) }
        use(fix)
    }

    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        finish(["status": (error as? CLError)?.code == .denied ? "denied" : "unavailable"])
    }

    func use(_ fix: CLLocation) {
        let latitude = (fix.coordinate.latitude * 100).rounded() / 100
        let longitude = (fix.coordinate.longitude * 100).rounded() / 100
        finish(["status": "ready", "lat": latitude, "lon": longitude,
                "accuracy": max(1000, fix.horizontalAccuracy)])
    }
}

let locator = NoteLocation()
locator.start()
RunLoop.main.run()
