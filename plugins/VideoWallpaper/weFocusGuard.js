(function () {
    "use strict";
    var w = window;
    if (w.__weFocusGuard) return;
    var guard = {
        calls: 0,
        blocked: 0,
        allowed: 0,
        installed: false,
        allow: false,
        elCalls: 0,
        elAllowed: 0,
        elBlocked: 0,
        elInstalled: false,
        svgInstalled: false,
        gestureAt: 0,
        gestureWindowMs: 1000,
        gestureIgnored: 0,
        injectDepth: 0
    };
    w.__weFocusGuard = guard;

    var rawFocus = null;
    try { rawFocus = w.focus; } catch { rawFocus = null; }
    if (typeof rawFocus === "function") {
        var patchedFocus = function () {
            guard.calls += 1;
            if (guard.allow) {
                guard.allowed += 1;
                return rawFocus.apply(w, arguments);
            }
            guard.blocked += 1;
            return undefined;
        };
        try { w.focus = patchedFocus; } catch { /* readonly */ }
        if (w.focus !== patchedFocus) {
            try {
                Object.defineProperty(w, "focus", { configurable: true, writable: true, value: patchedFocus });
            } catch { /* ignore */ }
        }
        guard.installed = w.focus === patchedFocus;
    }

    try {
        var doc = w.document;
        var mark = function (ev) {
            if (guard.injectDepth > 0 || (ev && ev.isTrusted === true)) {
                guard.gestureAt = Date.now();
                return;
            }
            guard.gestureIgnored += 1;
        };

        try {
            var rawPush = w.__wePushPointer;
            if (typeof rawPush === "function" && rawPush.__weFocusGuardWrapped !== true) {
                var wrappedPush = function () {
                    guard.injectDepth += 1;
                    try {
                        return rawPush.apply(this, arguments);
                    } finally {
                        guard.injectDepth -= 1;
                    }
                };
                wrappedPush.__weFocusGuardWrapped = true;
                w.__wePushPointer = wrappedPush;
            }
        } catch { /* ignore */ }

        var names = ["pointerdown", "mousedown", "touchstart", "keydown"];
        for (var i = 0; i < names.length; i++) {
            try { w.addEventListener(names[i], mark, true); } catch { /* ignore */ }
        }

        var fenceElementProto = function (proto, key) {
            if (!doc || !proto || typeof proto.focus !== "function") return false;
            var rawEl = proto.focus;
            var elPatched = function () {
                guard.elCalls += 1;
                var win = guard.gestureWindowMs > 0 ? guard.gestureWindowMs : 1000;
                var fresh = guard.gestureAt > 0 && (Date.now() - guard.gestureAt) <= win;
                if (guard.allow || fresh) {
                    guard.elAllowed += 1;
                    return rawEl.apply(this, arguments);
                }
                guard.elBlocked += 1;
                return;
            };
            try { proto.focus = elPatched; } catch { /* ignore */ }
            if (proto.focus !== elPatched) {
                try {
                    Object.defineProperty(proto, "focus", { configurable: true, writable: true, value: elPatched });
                } catch { /* ignore */ }
            }
            guard[key] = proto.focus === elPatched;
            return guard[key];
        };

        if (w.HTMLElement && w.HTMLElement.prototype) fenceElementProto(w.HTMLElement.prototype, "elInstalled");
        if (w.SVGElement && w.SVGElement.prototype) fenceElementProto(w.SVGElement.prototype, "svgInstalled");
    } catch { /* ignore */ }
})();
