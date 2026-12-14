import AppKit
import ApplicationServices

let ownPID = CommandLine.arguments.dropFirst().first.flatMap(Int32.init) ?? 0
let system = AXUIElementCreateSystemWide()
AXUIElementSetMessagingTimeout(system, 0.15)
let output = FileHandle.standardOutput

func attribute(_ element: AXUIElement, _ name: String) -> CFTypeRef? {
    var value: CFTypeRef?
    return AXUIElementCopyAttributeValue(element, name as CFString, &value) == .success ? value : nil
}

func parameter(_ element: AXUIElement, _ name: String, _ input: CFTypeRef) -> CFTypeRef? {
    var value: CFTypeRef?
    return AXUIElementCopyParameterizedAttributeValue(element, name as CFString, input, &value) == .success ? value : nil
}

func addBounds(_ bounds: CFTypeRef?, to result: inout [String: Any]) {
    var rect = CGRect.zero
    if let bounds, CFGetTypeID(bounds) == AXValueGetTypeID(),
       AXValueGetValue(bounds as! AXValue, .cgRect, &rect), !rect.isEmpty {
        result["x"] = rect.midX
        result["y"] = rect.minY
        result["bottom"] = rect.maxY
    }
}

func selectedElement(_ value: CFTypeRef?) -> AXUIElement? {
    guard let value, CFGetTypeID(value) == AXUIElementGetTypeID() else { return nil }
    return (value as! AXUIElement)
}

func boundsForCell(_ element: AXUIElement, to result: inout [String: Any]) {
    guard let position = attribute(element, kAXPositionAttribute), CFGetTypeID(position) == AXValueGetTypeID(),
          let size = attribute(element, kAXSizeAttribute), CFGetTypeID(size) == AXValueGetTypeID() else { return }
    var point = CGPoint.zero
    var dimensions = CGSize.zero
    if AXValueGetValue(position as! AXValue, .cgPoint, &point),
       AXValueGetValue(size as! AXValue, .cgSize, &dimensions), dimensions.width > 0, dimensions.height > 0 {
        result["x"] = point.x + dimensions.width / 2
        result["y"] = point.y
        result["bottom"] = point.y + dimensions.height
    }
}

func report() -> [String: Any] {
    let down = NSEvent.pressedMouseButtons & 1 != 0
    let empty: [String: Any] = ["down": down]
    guard !down, AXIsProcessTrusted() else { return empty }

    let systemFocus = selectedElement(attribute(system, kAXFocusedUIElementAttribute))
    let focusedApp = selectedElement(attribute(system, kAXFocusedApplicationAttribute))
    var pid = NSWorkspace.shared.frontmostApplication?.processIdentifier ?? 0
    if pid == 0, let focusedApp { AXUIElementGetPid(focusedApp, &pid) }
    if pid == 0, let systemFocus { AXUIElementGetPid(systemFocus, &pid) }
    guard pid > 0, pid != ownPID else { return empty }

    let app = AXUIElementCreateApplication(pid)
    AXUIElementSetMessagingTimeout(app, 0.15)
    let focusedWindow = selectedElement(attribute(app, kAXFocusedWindowAttribute))
    let appFocus = selectedElement(attribute(app, kAXFocusedUIElementAttribute))
    // Some document readers only expose selection through system focus, while
    // others expose it on a separate container in their focused window.
    var elementPID: pid_t = 0
    let starts = [appFocus,systemFocus,focusedWindow].compactMap { $0 }.filter {
        AXUIElementGetPid($0, &elementPID) == .success && elementPID == pid
    }
    guard !starts.isEmpty, !starts.contains(where: {
        (attribute($0, kAXSubroleAttribute) as? String) == kAXSecureTextFieldSubrole
    }) else { return empty }

    var visited = [AXUIElement]()
    for start in starts {
        var element = start
        for _ in 0..<12 {
            guard !visited.contains(where: { CFEqual($0, element) }),
                  AXUIElementGetPid(element, &elementPID) == .success, pid == elementPID else { break }
            visited.append(element)
            AXUIElementSetMessagingTimeout(element, 0.15)
            if (attribute(element, kAXSubroleAttribute) as? String) == kAXSecureTextFieldSubrole { return empty }
            if let selection = reportSelection(element, pid: pid) { return selection }
            guard let parent = selectedElement(attribute(element, kAXParentAttribute)) else { break }
            element = parent
        }
    }
    return empty
}

func reportSelection(_ element: AXUIElement, pid: pid_t) -> [String: Any]? {
    let identity = "\(pid):\(CFHash(element))"
    if let value = attribute(element, kAXSelectedTextRangeAttribute), CFGetTypeID(value) == AXValueGetTypeID() {
        var range = CFRange()
        if AXValueGetValue(value as! AXValue, .cfRange, &range), range.length > 0 {
            var result: [String: Any] = ["down": false, "id": "\(identity):\(range.location):\(range.length)"]
            addBounds(parameter(element, kAXBoundsForRangeParameterizedAttribute, value), to: &result)
            return result
        }
    }
    let markers = attribute(element, "AXSelectedTextMarkerRange")
    let markerLength = markers.flatMap { parameter(element, "AXLengthForTextMarkerRange", $0) as? NSNumber }?.intValue
    if let markers, let markerLength, markerLength > 0 {
        var result: [String: Any] = ["down": false]
        addBounds(parameter(element, "AXBoundsForTextMarkerRange", markers), to: &result)
        result["id"] = "\(identity):marker:\(markerLength):\(result["x"] ?? ""):\(result["y"] ?? "")"
        return result
    }
    // Some document providers only report that they have selected text via
    // AXSelectedText. Use it to identify the selection without sending its text.
    if let text = attribute(element, kAXSelectedTextAttribute), CFGetTypeID(text) == CFStringGetTypeID(),
       CFStringGetLength((text as! CFString)) > 0 {
        var result: [String: Any] = ["down": false, "id": "\(identity):text:\(CFHash(text))"]
        if let markers { addBounds(parameter(element, "AXBoundsForTextMarkerRange", markers), to: &result) }
        return result
    }
    let role = attribute(element, kAXRoleAttribute) as? String
    let cellAttributes = role == "AXTable" || role == "AXGrid"
        ? ["AXSelectedCells", "AXSelectedRows", "AXSelectedColumns"] : ["AXSelectedCells"]
    for name in cellAttributes {
        if let items = attribute(element, name) as? [AXUIElement], items.count > 1,
           let first = items.first, let last = items.last {
            var result: [String: Any] = ["down": false, "id": "\(identity):\(name):\(items.count):\(CFHash(first)):\(CFHash(last))"]
            boundsForCell(first, to: &result)
            return result
        }
    }
    return nil
}

// Workspace activation notifications are delivered on the main run loop.
var previous: Data?
_ = Timer.scheduledTimer(withTimeInterval: 0.10, repeats: true) { _ in
    guard getppid() > 1 else { exit(0) }
    let state = report()
    if let data = try? JSONSerialization.data(withJSONObject: state, options: .sortedKeys), data != previous {
        previous = data
        output.write(data)
        output.write(Data([10]))
    }
}
RunLoop.main.run()
