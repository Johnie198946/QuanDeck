import AppKit
import MapKit

// One north-up MapKit snapshot for the visible route, never a tile server.
// Read only a viewport from stdin. Place names, routes and location access
// aren't needed to draw the base. The caller supplies the map's coordinates.
struct Viewport: Decodable {
    let lat, lon: Double
    let zoom, width, height: Int

    var valid: Bool {
        return abs(lat) <= 85 && abs(lon) <= 180 && (3...19).contains(zoom)
            && (128...2048).contains(width) && (128...2048).contains(height)
            && width * height <= 3_200_000
    }
}

// Framework diagnostics sometimes go to stdout. Keep the image channel
// separate so a harmless renderer warning cannot corrupt the JPEG.
let output = dup(STDOUT_FILENO)
guard output >= 0, dup2(STDERR_FILENO, STDOUT_FILENO) >= 0 else { exit(2) }
let imageStream = FileHandle(fileDescriptor: output, closeOnDealloc: true)
let data = FileHandle.standardInput.readDataToEndOfFile()
guard data.count <= 512, let view = try? JSONDecoder().decode(Viewport.self, from: data), view.valid else { exit(2) }
_ = NSApplication.shared.setActivationPolicy(.prohibited)
let options = MKMapSnapshotter.Options()
let size = NSSize(width: view.width, height: view.height)
options.size = size
options.appearance = NSAppearance(named: .darkAqua)
if #available(macOS 14, *) {
    options.preferredConfiguration = MKStandardMapConfiguration(elevationStyle: .flat)
}
let center = MKMapPoint(CLLocationCoordinate2D(latitude: view.lat, longitude: view.lon))
let unit = MKMapRect.world.width / (256 * pow(2, Double(view.zoom)))
let rect = MKMapRect(x: center.x - size.width * unit / 2, y: center.y - size.height * unit / 2,
                     width: size.width * unit, height: size.height * unit)
guard MKMapRect.world.contains(rect) else { exit(2) }
options.mapRect = rect

let snapshotter = MKMapSnapshotter(options: options)
snapshotter.start { snapshot, _ in
    guard let snapshot else { exit(3) }
    // MapKit can clamp the camera. Do not put a route over an image with
    // a different projection. NSImage points have a bottom-left origin.
    let nw = snapshot.point(for: rect.origin.coordinate)
    let se = snapshot.point(for: MKMapPoint(x: rect.maxX, y: rect.maxY).coordinate)
    guard hypot(nw.x, nw.y - size.height) < 1.5, hypot(se.x - size.width, se.y) < 1.5,
          let cg = snapshot.image.cgImage(forProposedRect: nil, context: nil, hints: nil),
          let jpeg = NSBitmapImageRep(cgImage: cg).representation(using: .jpeg, properties: [.compressionFactor: 0.94])
    else { exit(4) }
    imageStream.write(jpeg)
    exit(0)
}
DispatchQueue.main.asyncAfter(deadline: .now() + 11) { snapshotter.cancel(); exit(5) }
RunLoop.main.run()
