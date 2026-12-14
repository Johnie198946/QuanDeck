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

func report() -> [String: Any] {
    let down = NSEvent.pressedMouseButtons & 1 != 0
    let empty: [String: Any] = ["down": down]
    guard AXIsProcessTrusted(),
          let pid = NSWorkspace.shared.frontmostApplication?.processIdentifier, pid != ownPID,
          let focused = attribute(system, kAXFocusedUIElementAttribute), CFGetTypeID(focused) == AXUIElementGetTypeID()
    else { return empty }

    var element = focused as! AXUIElement
    var elementPID: pid_t = 0
    guard AXUIElementGetPid(element, &elementPID) == .success, pid == elementPID else { return empty }
    AXUIElementSetMessagingTimeout(element, 0.15)
    if (attribute(element, kAXSubroleAttribute) as? String) == kAXSecureTextFieldSubrole { return empty }

    for _ in 0..<4 {
        if let value = attribute(element, kAXSelectedTextRangeAttribute), CFGetTypeID(value) == AXValueGetTypeID() {
            var range = CFRange()
            if AXValueGetValue(value as! AXValue, .cfRange, &range), range.length > 0 {
                var result: [String: Any] = ["down": down, "id": "\(pid):\(CFHash(element)):\(range.location):\(range.length)"]
                addBounds(parameter(element, kAXBoundsForRangeParameterizedAttribute, value), to: &result)
                return result
            }
        }
        if let markers = attribute(element, "AXSelectedTextMarkerRange"),
           let length = parameter(element, "AXLengthForTextMarkerRange", markers) as? NSNumber,
           length.intValue > 0 {
            var result: [String: Any] = ["down": down, "id": "\(pid):marker:\(CFHash(element)):\(CFHash(markers))"]
            addBounds(parameter(element, "AXBoundsForTextMarkerRange", markers), to: &result)
            return result
        }
        if let cells = attribute(element, "AXSelectedCells") as? [AXUIElement], (2...512).contains(cells.count) {
            let cellsID = cells.map { String(CFHash($0)) }.joined(separator: ":")
            return ["down":down, "id":"\(pid):cells:\(cellsID)"]
        }
        guard let parent = attribute(element, kAXParentAttribute), CFGetTypeID(parent) == AXUIElementGetTypeID() else { break }
        element = parent as! AXUIElement
    }
    return empty
}

var previous: Data?
while getppid() > 1 {
    let state = report()
    if let data = try? JSONSerialization.data(withJSONObject: state, options: .sortedKeys), data != previous {
        previous = data
        output.write(data)
        output.write(Data([10]))
    }
    Thread.sleep(forTimeInterval: 0.10)
}
