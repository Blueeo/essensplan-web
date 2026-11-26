// Kleine Helfer für den Browser: Speichern der Datenbank in IndexedDB, Export/Import als Datei,
// Service Worker. Wird von der Kotlin-Seite (WebDatenbank.kt) über window.essensplanStore benutzt.
(function () {
    var DB_NAME = "essensplan";
    var STORE = "kv";
    var KEY = "datenbank";

    function oeffneIdb() {
        return new Promise(function (resolve, reject) {
            var req = indexedDB.open(DB_NAME, 1);
            req.onupgradeneeded = function () { req.result.createObjectStore(STORE); };
            req.onsuccess = function () { resolve(req.result); };
            req.onerror = function () { reject(req.error); };
        });
    }

    function idb(modus, aktion) {
        return oeffneIdb().then(function (db) {
            return new Promise(function (resolve, reject) {
                var tx = db.transaction(STORE, modus);
                var req = aktion(tx.objectStore(STORE));
                tx.oncomplete = function () { db.close(); resolve(req ? req.result : undefined); };
                tx.onerror = function () { db.close(); reject(tx.error); };
                tx.onabort = function () { db.close(); reject(tx.error); };
            });
        });
    }

    window.essensplanStore = {
        // Liefert Uint8Array oder null (noch nichts gespeichert / IndexedDB nicht verfügbar)
        load: function () {
            return idb("readonly", function (s) { return s.get(KEY); })
                .then(function (v) { return v ? new Uint8Array(v) : null; })
                .catch(function (e) { console.warn("Laden aus IndexedDB fehlgeschlagen", e); return null; });
        },
        // Das Ergebnis wird als Wahrheitswert zurückgegeben, damit Kotlin nicht mit Ausnahmen umgehen muss
        save: function (bytes) {
            var kopie = bytes.slice(0).buffer;
            return idb("readwrite", function (s) { return s.put(kopie, KEY); })
                .then(function () { return true; })
                .catch(function (e) { console.warn("Speichern in IndexedDB fehlgeschlagen", e); return false; });
        },
        // Teilen-Dialog (iPhone/Android), sonst normaler Download
        exportiere: function (bytes, dateiname) {
            var datei = new File([bytes], dateiname, { type: "application/octet-stream" });
            if (navigator.canShare && navigator.canShare({ files: [datei] })) {
                return navigator.share({ files: [datei], title: dateiname })
                    .then(function () { return true; })
                    .catch(function (e) { return e && e.name === "AbortError"; });
            }
            var url = URL.createObjectURL(datei);
            var a = document.createElement("a");
            a.href = url;
            a.download = dateiname;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
            return Promise.resolve(true);
        },
        // Dateiauswahl; liefert Uint8Array oder null bei Abbruch.
        // Das Eingabefeld hängt dafür kurz im Dokument (manche Browser öffnen den Dialog sonst nicht).
        waehleDatei: function () {
            return new Promise(function (resolve) {
                var input = document.createElement("input");
                input.type = "file";
                input.style.display = "none";
                function aufraeumen() { if (input.parentNode) input.parentNode.removeChild(input); }
                input.onchange = function () {
                    var f = input.files && input.files[0];
                    aufraeumen();
                    if (!f) { resolve(null); return; }
                    f.arrayBuffer().then(function (b) { resolve(new Uint8Array(b)); },
                                         function () { resolve(null); });
                };
                input.oncancel = function () { aufraeumen(); resolve(null); };
                document.body.appendChild(input);
                input.click();
            });
        },
        meldung: function (text) { window.alert(text); },
        bitteUmDauerhaftenSpeicher: function () {
            if (navigator.storage && navigator.storage.persist) {
                navigator.storage.persist().catch(function () {});
            }
        }
    };

    // --- Text-Editor aus echtem HTML ----------------------------------------------------------------
    // Safari öffnet die Tastatur nicht für Textfelder in der Compose-Oberfläche (Canvas). Ein Tipp auf ein
    // Textfeld öffnet deshalb diese Leiste am oberen Rand. Ein Tipp in das Eingabefeld der Leiste öffnet die
    // Tastatur zuverlässig; wo der Browser es erlaubt, wird das Feld gleich automatisch fokussiert.
    var editor = null;
    function baueEditor() {
        var leiste = document.createElement("div");
        leiste.setAttribute("role", "dialog");
        leiste.style.cssText = "position:fixed;left:0;top:0;width:100%;box-sizing:border-box;z-index:2147483647;" +
            "display:none;background:#fff;border-bottom:1px solid #c9d3c6;box-shadow:0 4px 16px rgba(0,0,0,.25);" +
            "padding:10px 12px 12px;font-family:system-ui,-apple-system,Roboto,sans-serif;";
        var titel = document.createElement("div");
        titel.style.cssText = "font-size:13px;font-weight:600;color:#2F4B3C;margin:0 2px 6px;";
        var zeile = document.createElement("div");
        zeile.style.cssText = "display:flex;gap:8px;align-items:center;";
        var eingabe = document.createElement("input");
        eingabe.type = "text";
        var mehrzeiler = document.createElement("textarea");
        mehrzeiler.rows = 8;
        mehrzeiler.setAttribute("autocorrect", "off");
        var feldStil = "flex:1;min-width:0;box-sizing:border-box;font-size:16px;padding:12px 14px;" +
            "border:2px solid #2F4B3C;border-radius:12px;outline:none;background:#fff;color:#1b1b1b;font-family:inherit;";
        mehrzeiler.style.cssText = feldStil + "resize:none;display:none;";
        eingabe.setAttribute("autocomplete", "off");
        eingabe.setAttribute("autocorrect", "off");
        eingabe.setAttribute("enterkeyhint", "done");
        eingabe.style.cssText = "flex:1;min-width:0;box-sizing:border-box;font-size:16px;padding:12px 14px;" +
            "border:2px solid #2F4B3C;border-radius:12px;outline:none;background:#fff;color:#1b1b1b;";
        var fertig = document.createElement("button");
        fertig.type = "button";
        fertig.textContent = "Fertig";
        fertig.style.cssText = "font-size:16px;font-weight:600;padding:12px 18px;border:0;border-radius:12px;" +
            "background:#2F4B3C;color:#fff;";
        zeile.appendChild(eingabe);
        zeile.appendChild(mehrzeiler);
        zeile.appendChild(fertig);
        zeile.style.alignItems = "flex-start";
        leiste.appendChild(titel);
        leiste.appendChild(zeile);
        document.body.appendChild(leiste);

        var rueckruf = null;
        var aktiv = eingabe;
        function positioniere() {
            var vv = window.visualViewport;
            if (!vv) return;
            // Safari verschiebt die sichtbare Fläche, wenn die Tastatur erscheint: Leiste im Blickfeld halten
            leiste.style.top = vv.offsetTop + "px";
            leiste.style.left = vv.offsetLeft + "px";
            leiste.style.width = vv.width + "px";
        }
        function schliessen() {
            leiste.style.display = "none";
            rueckruf = null;
            aktiv.blur();
        }
        eingabe.addEventListener("input", function () { if (rueckruf) rueckruf(eingabe.value); });
        mehrzeiler.addEventListener("input", function () { if (rueckruf) rueckruf(mehrzeiler.value); });
        mehrzeiler.addEventListener("keydown", function (e) {
            if (e.key === "Escape") { e.preventDefault(); schliessen(); }
        });
        eingabe.addEventListener("keydown", function (e) {
            if (e.key === "Enter" || e.key === "Escape") { e.preventDefault(); schliessen(); }
        });
        fertig.addEventListener("click", schliessen);
        if (window.visualViewport) {
            window.visualViewport.addEventListener("resize", positioniere);
            window.visualViewport.addEventListener("scroll", positioniere);
        }
        return {
            oeffnen: function (text, wert, modus, rufZurueck, mehrzeilig) {
                rueckruf = rufZurueck;
                titel.textContent = text;
                aktiv = mehrzeilig ? mehrzeiler : eingabe;
                eingabe.style.display = mehrzeilig ? "none" : "block";
                mehrzeiler.style.display = mehrzeilig ? "block" : "none";
                aktiv.value = wert;
                aktiv.setAttribute("inputmode", modus || "text");
                aktiv.setAttribute("autocapitalize", modus === "text" ? "sentences" : "off");
                leiste.style.display = "block";
                positioniere();
                try { aktiv.focus({ preventScroll: true }); } catch (e) { aktiv.focus(); }
                var ende = aktiv.value.length;
                try { aktiv.setSelectionRange(ende, ende); } catch (e) { /* nicht für alle Typen möglich */ }
            }
        };
    }
    window.essensplanStore.editorOeffnen = function (text, wert, modus, rufZurueck, mehrzeilig) {
        if (!editor) editor = baueEditor();
        editor.oeffnen(text, wert, modus, rufZurueck, !!mehrzeilig);
    };

    if ("serviceWorker" in navigator) {
        window.addEventListener("load", function () {
            navigator.serviceWorker.register("sw.js").catch(function (e) {
                console.warn("Service Worker nicht registriert", e);
            });
        });
    }
})();
