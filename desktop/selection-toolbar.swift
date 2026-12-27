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

func frontmostPID() -> pid_t {
    NSWorkspace.shared.frontmostApplication?.processIdentifier ?? 0
}

func selection<T>(pid: pid_t, protectedFocus: () -> Void = {}, read: (AXUIElement) -> T?) -> T? {
    guard pid > 0, pid != ownPID, AXIsProcessTrusted() else { return nil }
    let systemFocus = selectedElement(attribute(system, kAXFocusedUIElementAttribute))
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
    guard !starts.isEmpty else { return nil }
    if starts.contains(where: {
        (attribute($0, kAXSubroleAttribute) as? String) == kAXSecureTextFieldSubrole
    }) { protectedFocus(); return nil }

    var visited = [AXUIElement]()
    for start in starts {
        var element = start
        for _ in 0..<12 {
            guard !visited.contains(where: { CFEqual($0, element) }),
                  AXUIElementGetPid(element, &elementPID) == .success, pid == elementPID else { break }
            visited.append(element)
            AXUIElementSetMessagingTimeout(element, 0.15)
            if (attribute(element, kAXSubroleAttribute) as? String) == kAXSecureTextFieldSubrole {
                protectedFocus()
                return nil
            }
            if let value = read(element) { return value }
            guard let parent = selectedElement(attribute(element, kAXParentAttribute)) else { break }
            element = parent
        }
    }
    return nil
}

func report() -> [String: Any] {
    let down = NSEvent.pressedMouseButtons & 1 != 0
    let pid = frontmostPID()
    if !down, let value = selection(pid: pid, read: {
        reportSelection($0, pid: pid)
    }) { return value }
    return ["down": down]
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

func selectedText(_ element: AXUIElement) -> String? {
    if let text = attribute(element, kAXSelectedTextAttribute) as? String, !text.isEmpty { return text }
    if let range = attribute(element, kAXSelectedTextRangeAttribute), CFGetTypeID(range) == AXValueGetTypeID() {
        var span = CFRange()
        if AXValueGetValue(range as! AXValue, .cfRange, &span), span.length > 0,
           let text = parameter(element, kAXStringForRangeParameterizedAttribute, range) as? String,
           !text.isEmpty { return text }
    }
    if let markers = attribute(element, "AXSelectedTextMarkerRange"),
       let text = parameter(element, "AXStringForTextMarkerRange", markers) as? String, !text.isEmpty {
        return text
    }
    return nil
}

func sendText(_ text: String, maxLength: Int) {
    // Keep enough UTF-16 units to report oversize even at a surrogate boundary.
    let bounded = String(decoding: text.utf16.prefix(maxLength + 1), as: UTF16.self)
    if let data = try? JSONEncoder().encode(bounded) { output.write(data) }
}

func capture(maxLength: Int, anchor: String?) {
    let active = frontmostPID()
    let pid = anchor.flatMap { $0.split(separator: ":").first }.flatMap { Int32($0) } ?? active
    guard pid > 0, pid != ownPID, active == pid || active == ownPID else { return }

    var matched = anchor == nil
    if let text = selection(pid: pid, protectedFocus: { matched = false }, read: { element -> String? in
        if let anchor, reportSelection(element, pid: pid)?["id"] as? String != anchor { return nil }
        matched = true
        return selectedText(element)
    }) {
        guard frontmostPID() == active else { return }
        sendText(text, maxLength: maxLength)
        return
    }

    // Some apps expose an AX selection but only offer its content via Copy.
    // Target the source process and give its pasteboard provider time to respond.
    guard matched, AXIsProcessTrusted(), active == pid, frontmostPID() == pid,
          let down = CGEvent(keyboardEventSource: nil, virtualKey: 8, keyDown: true),
          let up = CGEvent(keyboardEventSource: nil, virtualKey: 8, keyDown: false) else { return }
    let board = NSPasteboard.general
    let before = board.changeCount
    for event in [down, up] {
        event.flags = .maskCommand
        event.postToPid(pid)
    }
    for _ in 0..<35 {
        RunLoop.main.run(until: Date(timeIntervalSinceNow: 0.04))
        guard frontmostPID() == pid else { return }
        let version = board.changeCount
        if version == before { continue }
        let text = board.string(forType: .string)
        guard board.changeCount == version, frontmostPID() == pid else { return }
        if let text, !text.isEmpty {
            sendText(text, maxLength: maxLength)
        } else if let data = try? JSONEncoder().encode(["copy": version, "source": Int(pid)]) {
            // Electron reads the bitmap. It must still be this copy when decoded.
            output.write(data)
        }
        return
    }
}

if CommandLine.arguments.count == 3, CommandLine.arguments[2] == "--clipboard-version" {
    let state = ["copy": NSPasteboard.general.changeCount, "source": Int(frontmostPID())]
    if let data = try? JSONEncoder().encode(state) { output.write(data) }
    exit(0)
}

if CommandLine.arguments.count >= 4, CommandLine.arguments[2] == "--capture",
   let limit = Int(CommandLine.arguments[3]), limit > 0 {
    capture(maxLength: limit, anchor: CommandLine.arguments.dropFirst(4).first)
    exit(0)
}

// An idle observer should not traverse another application's accessibility
// tree. Notifications cover keyboard selection. Mouse-up also covers readers
// which expose a selection but never publish a change notification.
var previous: Data?
var delayed: DispatchWorkItem?
var observer: AXObserver?
var observedPID: pid_t = 0
var mouse: Any?
var fallback: Timer?
var paused = Set<Notification.Name>()
var lastInspection: TimeInterval = 0
func emit(_ state: [String: Any]) {
    if let data = try? JSONSerialization.data(withJSONObject: state, options: .sortedKeys), data != previous {
        previous = data
        output.write(data)
        output.write(Data([10]))
    }
}
func inspect(after delay: TimeInterval = 0.08) {
    guard fallback != nil else { return }
    delayed?.cancel()
    let work = DispatchWorkItem {
        delayed = nil
        lastInspection = ProcessInfo.processInfo.systemUptime
        emit(report())
    }
    delayed = work
    DispatchQueue.main.asyncAfter(deadline: .now() + delay, execute: work)
}
func stopInput() {
    delayed?.cancel()
    delayed = nil
    fallback?.invalidate()
    fallback = nil
    if let mouse { NSEvent.removeMonitor(mouse) }
    mouse = nil
}
func startInput() {
    guard fallback == nil else { return }
    mouse = NSEvent.addGlobalMonitorForEvents(matching:[.leftMouseDown,.leftMouseUp,.rightMouseUp]) { event in
        if event.type == .leftMouseDown {
            delayed?.cancel()
            delayed = nil
            emit(["down":true])
        } else {
            observeFocus()
            inspect()
        }
    }
    // Keyboard selection in some readers does not publish an AX notification.
    // Use elapsed time only. Skip events already covered by a notification.
    fallback = Timer.scheduledTimer(withTimeInterval: 0.8, repeats: true) { _ in
        guard delayed == nil else { return }
        let age = min(CGEventSource.secondsSinceLastEventType(.combinedSessionState,eventType:.keyUp),
                      mouse == nil ? CGEventSource.secondsSinceLastEventType(.combinedSessionState,eventType:.leftMouseUp) : .infinity)
        if age <= 1, age < ProcessInfo.processInfo.systemUptime - lastInspection {
            observeFocus()
            inspect()
        }
    }
    fallback?.tolerance = 0.12
}
func observeFocus() {
    let pid = frontmostPID()
    let external = paused.isEmpty && pid > 0 && pid != ownPID && AXIsProcessTrusted()
    if external, observedPID == pid, observer != nil { return }
    if let old = observer {
        CFRunLoopRemoveSource(CFRunLoopGetMain(), AXObserverGetRunLoopSource(old), .commonModes)
        observer = nil
    }
    observedPID = pid
    guard external else {
        stopInput()
        emit(["down":false])
        return
    }
    startInput()
    var created: AXObserver?
    guard AXObserverCreate(pid, { _, _, _, _ in
        if NSEvent.pressedMouseButtons & 1 == 0 { inspect(after: 0.15) }
    }, &created) == .success, let created else { return }
    let app = AXUIElementCreateApplication(pid)
    AXUIElementSetMessagingTimeout(app, 0.15)
    for name in [kAXSelectedTextChangedNotification,kAXSelectedCellsChangedNotification,kAXFocusedUIElementChangedNotification] {
        AXObserverAddNotification(created,app,name as CFString,nil)
    }
    observer = created
    CFRunLoopAddSource(CFRunLoopGetMain(), AXObserverGetRunLoopSource(created), .commonModes)
}
let activation = NSWorkspace.shared.notificationCenter.addObserver(
    forName: NSWorkspace.didActivateApplicationNotification, object: nil, queue: .main
) { _ in
    emit(["down":false])
    observeFocus()
    inspect()
}
for (pause, resume) in [(NSWorkspace.screensDidSleepNotification, NSWorkspace.screensDidWakeNotification),
                        (NSWorkspace.willSleepNotification, NSWorkspace.didWakeNotification),
                        (NSWorkspace.sessionDidResignActiveNotification, NSWorkspace.sessionDidBecomeActiveNotification)] {
    for name in [pause, resume] {
        _ = NSWorkspace.shared.notificationCenter.addObserver(forName: name, object: nil, queue: .main) { _ in
            if name == pause { paused.insert(pause) } else { paused.remove(pause) }
            observeFocus()
            inspect()
        }
    }
}
// Parent lifetime is independent of input and display sleep.
let parent = getppid()
guard parent > 1 else { exit(0) }
let parentExit = DispatchSource.makeProcessSource(identifier: parent, eventMask: .exit, queue: .main)
parentExit.setEventHandler { exit(0) }
parentExit.resume()
guard getppid() == parent else { exit(0) }
observeFocus()
inspect()
RunLoop.main.run()
